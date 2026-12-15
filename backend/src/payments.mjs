import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { ApiError } from './validation.mjs';
import { audit } from './account-security.mjs';
import { notifyListing } from './mail.mjs';
import { recordPublicationEvent } from './publication-history.mjs';
function publicHttpsOrigin(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    return url.protocol === 'https:' && url.origin === url.href.replace(/\/$/, '')
      && host !== 'localhost' && !host.endsWith('.localhost')
      && !/^127\./.test(host) && !['0.0.0.0', '[::1]'].includes(host);
  } catch { return false; }
}
export const paymentsReady = c => Boolean(c.mpAccessToken && publicHttpsOrigin(c.appOrigin) && /^\d+$/.test(String(c.mpCollectorId || '')));
const webhookReady = c => Boolean(c.mpWebhookSecret && !/^(APP_USR-|TEST-)/.test(c.mpWebhookSecret));
async function mp(config, endpoint, options = {}) {
  if (config.paymentRequest) return config.paymentRequest(endpoint, options);
  let response;
  try { response = await fetch('https://api.mercadopago.com' + endpoint, { ...options, signal: AbortSignal.timeout(15000), headers: { Authorization: 'Bearer ' + config.mpAccessToken, 'Content-Type': 'application/json', ...options.headers } }); }
  catch { throw new ApiError(503, 'Mercado Pago no respondió. Revisa el estado antes de volver a pagar.'); }
  if (!response.ok) throw new ApiError(503, 'No pudimos consultar Mercado Pago. Inténtalo nuevamente.');
  return response.json();
}
function validateCheckout(value) {
  try { const u = new URL(value); if (u.protocol === 'https:' && /(^|\.)mercadopago\.(com|com\.pe)$/.test(u.hostname)) return u.href; } catch {}
  throw new ApiError(503, 'No recibimos un enlace de pago válido.');
}
function checkoutContext(req, ad, config, order) {
  const deviceId = req.get('x-meli-session-id');
  if (deviceId && !/^[a-zA-Z0-9._-]{8,1024}$/.test(deviceId)) throw new ApiError(422, 'No pudimos validar este navegador. Recarga la página de pago.');
  const back = `${config.appOrigin}/mis-anuncios/${ad.id}/pago`;
  return {
    headers: deviceId ? { 'X-meli-session-id': deviceId } : {},
    body: {
      items: [{ id: String(ad.id), title: 'Publicación en AvisoSur: ' + ad.titulo, description: `Servicio de publicación de un anuncio durante ${ad.dias_vigencia} días. Revisión administrativa incluida.`, category_id: 'services', quantity: 1, currency_id: 'PEN', unit_price: order.monto_centimos / 100 }],
      payer: { email: req.user.correo },
      statement_descriptor: 'AVISOSUR',
      external_reference: order.id,
      ...(webhookReady(config) ? { notification_url: config.appOrigin + '/api/pagos/webhook' } : {}),
      back_urls: { success: back + '?retorno=aprobado', failure: back + '?retorno=fallido', pending: back + '?retorno=pendiente' },
      // Las URL locales como https://localhost no admiten retorno automático.
      ...(publicHttpsOrigin(config.appOrigin) ? { auto_return: 'approved' } : {}),
    },
  };
}
function paymentFeedback(payment) {
  const state = String(payment.status);
  let message = 'El estado de tu pago fue consultado con Mercado Pago.';
  if (state === 'rejected') message = payment.status_detail === 'cc_rejected_high_risk'
    ? 'Mercado Pago rechazó este intento por seguridad. Tu anuncio sigue guardado. Elige otro medio en Mercado Pago o consulta a su soporte con el número de operación.'
    : payment.status_detail === 'cc_rejected_insufficient_amount'
      ? 'El medio de pago no tiene saldo suficiente. Revisa tu saldo o elige otro medio en Mercado Pago.'
      : 'Mercado Pago rechazó este intento. Tu anuncio sigue guardado; puedes elegir otro medio de pago.';
  if (['pending', 'in_process', 'authorized'].includes(state)) message = 'Mercado Pago está procesando tu pago. Consulta el estado antes de volver a pagar.';
  if (state === 'approved') message = 'Pago confirmado. Administración revisará tu anuncio antes de publicarlo.';
  if (['refunded', 'charged_back', 'cancelled'].includes(state)) message = 'Mercado Pago informa que el pago fue devuelto o anulado. Administración debe revisar la publicación.';
  return { id: String(payment.id), estado: state, detalle: String(payment.status_detail || ''), medio: String(payment.payment_method_id || ''), fecha: payment.date_created || '', mensaje: message };
}
export function validSignature(req, secret) {
  const id = String(req.query['data.id'] || '').toLowerCase(), requestId = req.get('x-request-id') || '';
  const parts = Object.fromEntries(String(req.get('x-signature') || '').split(',').map(s => s.trim().split('=')));
  if (!/^[a-z0-9-]{1,100}$/.test(id) || !requestId || !/^\d{10,13}$/.test(parts.ts || '') || !/^[a-f0-9]{64}$/.test(parts.v1 || '')) return false;
  const time = Number(parts.ts) * (parts.ts.length === 10 ? 1000 : 1);
  if (Math.abs(Date.now() - time) > 15 * 60000) return false;
  const expected = createHmac('sha256', secret).update(`id:${id};request-id:${requestId};ts:${parts.ts};`).digest('hex');
  return timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1));
}
async function ownListing(db, id, user) {
  const ad = await db.get('SELECT * FROM anuncios WHERE id = ?', Number(id) || 0);
  if (!ad) throw new ApiError(404, 'No encontramos el anuncio.');
  if (ad.usuario_id !== user.id && user.rol !== 'admin') throw new ApiError(403, 'Solo puedes consultar el pago de tu anuncio.');
  return ad;
}
export function registerPayments(app, db, auth, config) {
  const limit = rateLimit({ windowMs: 10 * 60000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Espera un momento antes de reintentar el pago.' } });
  let accountCheckedAt = 0, accountMatches = false;
  async function accountReady() {
    if (!paymentsReady(config)) return false;
    if (Date.now() - accountCheckedAt < 30000) return accountMatches;
    try {
      const account = await mp(config, '/users/me');
      const testAccount = Array.isArray(account.tags) && account.tags.includes('test_user');
      accountMatches = account.site_id === 'MPE' && String(account.id) === String(config.mpCollectorId)
        && testAccount === !config.mpLive;
    } catch { accountMatches = false; }
    accountCheckedAt = Date.now();
    return accountMatches;
  }
  app.get('/api/pagos/opciones', async (_req, res) => {
    const disponible = await accountReady();
    res.json({ disponible, pruebas: !config.mpLive, proveedor: 'Mercado Pago', mensaje: disponible ? '' : 'El pago con Mercado Pago no está disponible en esta dirección. Puedes pagar con Yape y adjuntar tu comprobante.' });
  });
  app.post('/api/anuncios/:id/checkout', auth.requireUser, limit, async (req, res) => {
    if (!await accountReady()) throw new ApiError(503, 'La cuenta de cobro no está lista. Puedes usar el QR y enviar tu comprobante.');
    const ad = await ownListing(db, req.params.id, req.user);
    if (ad.estado !== 'activo' || ad.estado_pago === 'confirmado' || ad.moderacion === 'rechazado' || ad.es_demo) throw new ApiError(409, 'Este anuncio no admite un nuevo pago. Revisa su estado.');
    // Validar antes de reservar una orden: un dato incorrecto del navegador no deja una orden huérfana.
    checkoutContext(req, ad, config, { id: '', monto_centimos: ad.monto_publicacion_centimos });
    const order = await db.transaction(async tx => {
      const locked = await tx.get('SELECT * FROM anuncios WHERE id = ?' + (tx.kind === 'mysql' ? ' FOR UPDATE' : ''), ad.id);
      if (locked.estado_pago === 'confirmado' || locked.estado !== 'activo') throw new ApiError(409, 'El anuncio ya cambió de estado.');
      const existing = await tx.get("SELECT * FROM ordenes_pago WHERE anuncio_id = ? AND estado IN ('creando','pendiente','pending','in_process','authorized','rejected') ORDER BY creado DESC LIMIT 1", ad.id);
      if (existing?.checkout_url) return existing;
      // Un timeout puede haber creado la preferencia en el proveedor: no se crea otra automáticamente.
      if (existing) throw new ApiError(409, 'Hay un pago en preparación. Administración debe revisar la orden antes de reintentarlo.');
      const id = randomUUID(), now = new Date().toISOString();
      await tx.run('INSERT INTO ordenes_pago (id, anuncio_id, monto_centimos, creado, actualizado) VALUES (?, ?, ?, ?, ?)', id, ad.id, ad.monto_publicacion_centimos, now, now);
      return { id, monto_centimos: ad.monto_publicacion_centimos };
    });
    const context = checkoutContext(req, ad, config, order);
    if (order.checkout_url) {
      const attempts = await syncOrder(order);
      const current = await db.get('SELECT estado_pago FROM anuncios WHERE id = ?', ad.id);
      if (current.estado_pago === 'confirmado') throw new ApiError(409, 'Tu pago ya está confirmado. Actualiza el estado de tu publicación.');
      if (attempts.some(p => ['pending', 'in_process', 'authorized'].includes(p.estado))) throw new ApiError(409, 'Mercado Pago está procesando un pago. Consulta su estado antes de volver a pagar.');
      // El rechazo de un intento no invalida la preferencia: conservarla evita crear cobros paralelos.
      await mp(config, '/checkout/preferences/' + encodeURIComponent(order.preferencia), { method: 'PUT', headers: context.headers, body: JSON.stringify(context.body) });
      return res.json({ url: order.checkout_url, orden: order.id, pruebas: !config.mpLive });
    }
    const pref = await mp(config, '/checkout/preferences', { method: 'POST', headers: context.headers, body: JSON.stringify(context.body) });
    const checkout = validateCheckout(pref.init_point);
    await db.run("UPDATE ordenes_pago SET preferencia = ?, checkout_url = ?, estado = 'pendiente', actualizado = ? WHERE id = ?", String(pref.id), checkout, new Date().toISOString(), order.id);
    res.json({ url: checkout, orden: order.id, pruebas: !config.mpLive });
  });
  app.get('/api/anuncios/:id/pagos', auth.requireUser, async (req, res) => {
    await ownListing(db, req.params.id, req.user);
    res.json(await db.all('SELECT id, estado, monto_centimos, creado, actualizado FROM ordenes_pago WHERE anuncio_id = ? ORDER BY creado DESC', Number(req.params.id)));
  });
  async function applyPayment(paymentId) {
    const payment = await mp(config, '/v1/payments/' + encodeURIComponent(paymentId));
    if (String(payment.id) !== paymentId || payment.currency_id !== 'PEN' || Boolean(payment.live_mode) !== Boolean(config.mpLive) || (config.mpCollectorId && String(payment.collector_id) !== config.mpCollectorId)) throw new ApiError(422, 'El pago no corresponde a esta cuenta o entorno.');
    const changed = await db.transaction(async tx => {
      const order = await tx.get('SELECT * FROM ordenes_pago WHERE id = ?' + (tx.kind === 'mysql' ? ' FOR UPDATE' : ''), String(payment.external_reference || ''));
      if (!order || Math.round(Number(payment.transaction_amount) * 100) !== order.monto_centimos) throw new ApiError(422, 'La orden o el importe no coincide.');
      const ad = await tx.get('SELECT * FROM anuncios WHERE id = ?' + (tx.kind === 'mysql' ? ' FOR UPDATE' : ''), order.anuncio_id);
      const state = String(payment.status);
      // Una preferencia puede tener intentos rechazados antes de un pago aprobado.
      // Solo el pago aprobado queda vinculado a la orden.
      if (order.pago_id && order.pago_id !== paymentId) {
        if (state === 'approved' && !await tx.get('SELECT id FROM auditoria WHERE accion = ? AND recurso = ?', 'pago.adicional_revisar', paymentId)) {
          await audit(tx, null, 'pago.adicional_revisar', paymentId);
        }
        return null;
      }
      if (order.estado === state) return null;
      if (ad.estado_pago === 'confirmado' && ad.referencia_pago !== 'MP:' + paymentId) {
        if (state === 'approved') {
          await tx.run("UPDATE ordenes_pago SET estado = 'aprobado_duplicado', pago_id = ?, actualizado = ? WHERE id = ?", paymentId, new Date().toISOString(), order.id);
          if (!await tx.get('SELECT id FROM auditoria WHERE accion = ? AND recurso = ?', 'pago.adicional_revisar', paymentId)) {
            await audit(tx, null, 'pago.adicional_revisar', paymentId);
          }
        }
        return null;
      }
      await tx.run('UPDATE ordenes_pago SET estado = ?, pago_id = ?, actualizado = ? WHERE id = ?', state, state === 'approved' || order.pago_id === paymentId ? paymentId : null, new Date().toISOString(), order.id);
      if (state === 'approved') {
        if (ad.estado_pago !== 'confirmado') {
          await tx.run("UPDATE anuncios SET estado_pago = 'confirmado', fecha_confirmacion = ?, referencia_pago = ? WHERE id = ?", new Date().toISOString(), 'MP:' + paymentId, ad.id);
          await audit(tx, null, 'pago.confirmado', order.id);
          await recordPublicationEvent(tx,ad.id,'pago_confirmado',{tipo:payment.live_mode?'real':'simulado',montoCentimos:order.monto_centimos,referencia:'MP:'+paymentId,
            metodo:payment.live_mode?'Mercado Pago':'Mercado Pago · prueba',clave:'mp:'+paymentId+':approved',detalle:payment.live_mode?'Pago aprobado, consultado y validado con Mercado Pago.':'Pago del entorno de prueba de Mercado Pago. No se incorpora a los cobros reales.'});
          return ad.id;
        }
      } else if (['refunded', 'charged_back', 'cancelled'].includes(state) && ad.referencia_pago === 'MP:' + paymentId) {
        await tx.run("UPDATE anuncios SET estado_pago = 'en_revision', moderacion = 'pendiente', motivo_revision = ? WHERE id = ?", 'El pago fue devuelto o anulado. Administración debe revisarlo.', ad.id);
        await audit(tx, null, 'pago.revisar', order.id);
        await recordPublicationEvent(tx,ad.id,'pago_revertido',{tipo:payment.live_mode?'real':'simulado',montoCentimos:-Number(order.monto_centimos),referencia:'MP:'+paymentId,
          metodo:'Mercado Pago',clave:'mp:'+paymentId+':revertido',detalle:'Mercado Pago informó devolución, contracargo o anulación. El anuncio requiere revisión.'});
      }
      return null;
    });
    if (changed) await notifyListing(db, config, changed, 'Tu pago fue confirmado. Administración revisará el contenido antes de publicarlo.');
    return paymentFeedback(payment);
  }
  async function syncOrder(order) {
    const result = await mp(config, '/v1/payments/search?external_reference=' + encodeURIComponent(order.id));
    const ids = new Set((result.results || []).map(payment => String(payment.id)));
    if (order.pago_id) ids.add(String(order.pago_id));
    const feedback = [];
    for (const id of ids) feedback.push(await applyPayment(id));
    if (!order.preferencia && order.estado === 'creando') {
      const preferences = await mp(config, '/checkout/preferences/search?external_reference=' + encodeURIComponent(order.id));
      const found = preferences.elements?.[0];
      if (found) {
        const pref = await mp(config, '/checkout/preferences/' + encodeURIComponent(found.id));
        const checkout = validateCheckout(pref.init_point);
        await db.run("UPDATE ordenes_pago SET preferencia = ?, checkout_url = ?, estado = 'pendiente', actualizado = ? WHERE id = ? AND estado = 'creando'", String(pref.id), checkout, new Date().toISOString(), order.id);
      } else if (Date.now() - Date.parse(order.creado) > 15 * 60000 && !ids.size) {
        await db.run("UPDATE ordenes_pago SET estado = 'no_creada', actualizado = ? WHERE id = ? AND estado = 'creando'", new Date().toISOString(), order.id);
      }
    }
    return feedback;
  }
  app.post('/api/anuncios/:id/pagos/sincronizar', auth.requireUser, limit, async (req, res) => {
    if (!paymentsReady(config)) throw new ApiError(503, 'El pago automático todavía no está habilitado.');
    const ad = await ownListing(db, req.params.id, req.user);
    const orders = await db.all('SELECT * FROM ordenes_pago WHERE anuncio_id = ? ORDER BY creado DESC LIMIT 5', ad.id);
    const results = [];
    for (const order of orders) results.push(...await syncOrder(order));
    results.sort((a, b) => (Date.parse(b.fecha) || 0) - (Date.parse(a.fecha) || 0) || b.id.localeCompare(a.id, 'en', { numeric: true }));
    res.json({ message: 'Estado consultado directamente con Mercado Pago.', resultado: results[0] || null });
  });
  app.post('/api/pagos/webhook', async (req, res) => {
    if (!paymentsReady(config)) throw new ApiError(503, 'Pagos sin configurar.');
    if (!webhookReady(config)) throw new ApiError(503, 'La firma del webhook no está configurada.');
    if (!validSignature(req, config.mpWebhookSecret)) throw new ApiError(401, 'Notificación no válida.');
    const paymentId = String(req.query['data.id']);
    if (req.body?.type && req.body.type !== 'payment') return res.sendStatus(200);
    await applyPayment(paymentId);
    res.sendStatus(200);
  });
  let reconciling = false;
  async function reconcile() {
    if (reconciling || !await accountReady()) return 0;
    reconciling = true;
    try {
      const orders = await db.all("SELECT * FROM ordenes_pago WHERE estado NOT IN ('no_creada','aprobado_duplicado') ORDER BY actualizado ASC, id ASC LIMIT 20");
      for (const order of orders) {
        try { await syncOrder(order); }
        catch (error) { console.error('[AvisoSur] No se pudo consultar la orden ' + order.id + ': ' + error.message); }
        finally { await db.run('UPDATE ordenes_pago SET actualizado = ? WHERE id = ?', new Date().toISOString(), order.id); }
      }
      return orders.length;
    } finally { reconciling = false; }
  }
  return { reconcile };
}
