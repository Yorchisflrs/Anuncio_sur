import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { isolatedApp, jsonRequest, cookieFrom, TEST_PASSWORD, testPicture } from './support.mjs';
import { classifyText, recognizePhoto } from '../src/photo-import.mjs';
import { createBackup, verifyBackup } from '../../scripts/backup.mjs';
import { paymentsReady } from '../src/payments.mjs';
const origin = 'https://avisosur-test.example';

test('Recuperación: respuesta genérica, token en hash, uso único y cierre de sesiones', async t => {
  const mails = [], app = await isolatedApp(t, { appOrigin: origin, sendMail: async m => mails.push(m) });
  const user = await app.register('correo');
  const real = await app.request('/auth/recuperar', jsonRequest({ correo: user.correo }));
  const absent = await app.request('/auth/recuperar', jsonRequest({ correo: 'no-existe@example.test' }));
  assert.equal(real.response.status, 200); assert.deepEqual(real.body, absent.body); assert.equal(mails.length, 1);
  const token = mails[0].text.match(/#([a-f0-9]{64})/)[1];
  const record = await app.db.get('SELECT * FROM cuenta_tokens WHERE usuario_id = ?', user.id);
  assert.notEqual(record.token_hash, token); assert(!JSON.stringify(record).includes(token));
  const body = { token, password: 'NuevaClaveMuySegura2026!', confirmacion: 'NuevaClaveMuySegura2026!' };
  const responses = await Promise.all([app.request('/auth/restablecer', jsonRequest(body)), app.request('/auth/restablecer', jsonRequest(body))]);
  assert.deepEqual(responses.map(r => r.response.status).sort(), [200, 422]);
  assert.equal((await app.request('/perfil/anuncios', { headers: { Cookie: user.cookie } })).response.status, 401);
  assert((await app.login(user.correo, body.password)).length > 0);
});
test('Recuperación: enlace vencido, origen ajeno y proveedor no configurado', async t => {
  const mails = [], app = await isolatedApp(t, { sendMail: async mail => mails.push(mail) }), user = await app.register('vencido');
  await app.request('/auth/recuperar', jsonRequest({ correo: user.correo }));
  const record = await app.db.get('SELECT * FROM cuenta_tokens WHERE usuario_id = ?', user.id);
  await app.db.run('UPDATE cuenta_tokens SET expira = ? WHERE token_hash = ?', '2000-01-01T00:00:00.000Z', record.token_hash);
  const token = mails[0].text.match(/#([a-f0-9]{64})/)[1];
  assert.equal((await app.request('/auth/restablecer', jsonRequest({ token, password: TEST_PASSWORD, confirmacion: TEST_PASSWORD }))).response.status, 422);
  const req = jsonRequest({ correo: user.correo }); req.headers.Origin = 'https://otro.example';
  assert.equal((await app.request('/auth/recuperar', req)).response.status, 403);
  const off = await isolatedApp(t, { mailApiKey: '', mailFrom: '' });
  assert.equal((await off.request('/auth/recuperar', jsonRequest({ correo: 'nobody@example.test' }))).response.status, 503);
});
test('Administración: segundo factor no crea sesión antes del código y evita reutilizarlo', async t => {
  const mails = [], app = await isolatedApp(t, { adminEmail2fa: true, sendMail: async m => mails.push(m) }), admin = await app.administrator();
  const login = await app.request('/auth/login', jsonRequest({ identificador: admin.correo, password: TEST_PASSWORD }));
  assert.equal(login.response.status, 202); assert(!cookieFrom(login.response)); assert.equal(login.body.segundoFactor, true);
  const code = mails[0].text.match(/\b\d{6}\b/)[0];
  const wrong = await app.request('/auth/segundo-factor', jsonRequest({ desafio: login.body.desafio, codigo: 'wrong' })); assert.equal(wrong.response.status, 401);
  const confirmed = await app.request('/auth/segundo-factor', jsonRequest({ desafio: login.body.desafio, codigo: code }));
  assert.equal(confirmed.response.status, 200); assert(cookieFrom(confirmed.response));
  assert.equal((await app.request('/auth/segundo-factor', jsonRequest({ desafio: login.body.desafio, codigo: code }))).response.status, 401);
});
test('Cambiar contraseña verifica la actual y cierra las otras sesiones', async t => {
  const app = await isolatedApp(t), user = await app.register('cambio'), other = await app.login(user.correo);
  const body = { actual: TEST_PASSWORD, password: 'FraseNuevaSegura2026!', confirmacion: 'FraseNuevaSegura2026!' };
  assert.equal((await app.request('/perfil/password', jsonRequest({ ...body, actual: 'incorrecta' }, user.cookie))).response.status, 422);
  const changed = await app.request('/perfil/password', jsonRequest(body, user.cookie)); assert.equal(changed.response.status, 200);
  assert(cookieFrom(changed.response)); assert.equal((await app.request('/perfil/anuncios', { headers: { Cookie: other } })).response.status, 401);
});
test('Verificación SMS: envío al número de la cuenta, código incorrecto y confirmación', async t => {
  const calls = [], app = await isolatedApp(t, { twilioAccountSid: 'test', twilioAuthToken: 'test', twilioVerifySid: 'test', phoneRequest: async (endpoint, body) => { calls.push({ endpoint, body }); return { status: endpoint === 'VerificationCheck' ? (body.Code === '123456' ? 'approved' : 'pending') : 'pending' }; } });
  const user = await app.register('sms', {}, { verificado: false });
  const sent = await app.request('/perfil/verificacion/sms', jsonRequest({}, user.cookie)); assert.equal(sent.response.status, 200); assert.equal(sent.body.canal, 'sms');
  assert.equal(calls[0].body.To, '+51' + user.celular);
  assert.equal((await app.request('/perfil/verificacion/sms', jsonRequest({}, user.cookie))).response.status, 429);
  assert.equal((await app.request('/perfil/verificacion/sms/confirmar', jsonRequest({ codigo: '111111' }, user.cookie))).response.status, 422);
  const result = await app.request('/perfil/verificacion/sms/confirmar', jsonRequest({ codigo: '123456' }, user.cookie)); assert.equal(result.response.status, 200); assert.equal(result.body.usuario.celularVerificado, true);
});
async function paymentSetup(t, webhookSecret = 'webhook-test') {
  const calls = [], requests = [], preferences = [], payment = { id: 771, status: 'approved', currency_id: 'PEN', transaction_amount: 5, live_mode: false, collector_id: 123 };
  const attempts = [payment];
  const app = await isolatedApp(t, { appOrigin: origin, mpAccessToken: 'test-local', mpWebhookSecret: webhookSecret, mpCollectorId: '123', mpLive: false, paymentRequest: async (url, options) => {
    calls.push(url);
    requests.push({ url, options });
    if (url === '/users/me') return { id: 123, site_id: 'MPE', tags: ['test_user'] };
    if (url.startsWith('/v1/payments/search?')) return { results: attempts };
    if (url === '/checkout/preferences') { const preference = JSON.parse(options.body); preferences.push(preference); payment.external_reference = preference.external_reference; return { id: 'pref-local', init_point: 'https://www.mercadopago.com.pe/checkout/test' }; }
    if (url === '/checkout/preferences/pref-local' && options?.method === 'PUT') return { id: 'pref-local', init_point: 'https://www.mercadopago.com.pe/checkout/test' };
    return payment;
  } });
  const user = await app.register('pagador'), created = await app.listing(user.cookie);
  const webhook = () => { const id = String(payment.id), ts = String(Date.now()), requestId = 'local-request'; const v1 = createHmac('sha256', 'webhook-test').update(`id:${id};request-id:${requestId};ts:${ts};`).digest('hex'); return app.request('/pagos/webhook?data.id=' + id, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-request-id': requestId, 'x-signature': `ts=${ts},v1=${v1}` }, body: JSON.stringify({ type: 'payment' }) }); };
  return { app, user, ad: created.body, payment, calls, requests, preferences, attempts, webhook };
}
test('Pago: solo se habilita con un origen HTTPS público', () => {
  const config = { mpAccessToken: 'test-local', mpWebhookSecret: 'webhook-test', mpCollectorId: '123', mpLive: false };
  assert.equal(paymentsReady({ ...config, appOrigin: 'https://localhost:3001' }), false);
  assert.equal(paymentsReady({ ...config, appOrigin: 'https://127.0.0.1:3001' }), false);
  assert.equal(paymentsReady({ ...config, appOrigin: 'http://avisosur-test.example' }), false);
  assert.equal(paymentsReady({ ...config, appOrigin: origin, mpCollectorId: '' }), false);
  assert.equal(paymentsReady({ ...config, appOrigin: origin }), true);
  assert.equal(paymentsReady({ ...config, appOrigin: origin, mpWebhookSecret: '' }), true);
});
test('Pago: sin firma de webhook, Checkout Pro y consulta directa confirman el pago sin publicar el aviso', async t => {
  const { app, user, ad, preferences, payment } = await paymentSetup(t, '');
  assert.equal((await app.request('/pagos/opciones')).body.disponible, true);
  assert.equal((await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({}, user.cookie))).response.status, 200);
  assert.equal(preferences[0].notification_url, undefined);
  assert.equal((await app.request('/pagos/webhook?data.id=771', jsonRequest({ type: 'payment' }))).response.status, 503);
  assert.equal(await app.payments.reconcile(), 1);
  const row = await app.db.get('SELECT estado_pago, moderacion FROM anuncios WHERE id = ?', ad.id);
  assert.equal(row.estado_pago, 'confirmado');
  assert.equal(row.moderacion, 'pendiente');
  assert.equal((await app.request('/anuncios')).body.total, 0);
  assert.equal(await app.payments.reconcile(), 1);
  payment.status = 'refunded';
  assert.equal(await app.payments.reconcile(), 1);
  assert.equal((await app.db.get('SELECT estado_pago FROM anuncios WHERE id = ?', ad.id)).estado_pago, 'en_revision');
  assert.equal((await app.request('/anuncios')).body.total, 0);
});
test('Pago: un ID de aplicación distinto del titular bloquea el checkout', async t => {
  const calls = [];
  const app = await isolatedApp(t, { appOrigin: origin, mpAccessToken: 'test-local', mpWebhookSecret: 'webhook-test', mpCollectorId: '6677667346918513', mpLive: false, paymentRequest: async url => {
    calls.push(url);
    if (url === '/users/me') return { id: 123, site_id: 'MPE', tags: ['test_user'] };
    throw new Error('No debe crearse una preferencia con un cobrador incorrecto.');
  } });
  const options = await app.request('/pagos/opciones');
  assert.equal(options.body.disponible, false);
  const user = await app.register('titular-ajeno'), ad = await app.listing(user.cookie);
  const attempt = await app.request('/anuncios/' + ad.body.id + '/checkout', jsonRequest({}, user.cookie));
  assert.equal(attempt.response.status, 503);
  assert.deepEqual(calls, ['/users/me']);
});
test('Pago: una cuenta de prueba no se acepta como cobrador productivo', async t => {
  const app = await isolatedApp(t, { appOrigin: origin, mpAccessToken: 'test-local', mpWebhookSecret: '', mpCollectorId: '123', mpLive: true,
    paymentRequest: async url => {
      assert.equal(url, '/users/me');
      return { id: 123, site_id: 'MPE', tags: ['test_user'] };
    } });
  assert.equal((await app.request('/pagos/opciones')).body.disponible, false);
  const user = await app.register('modo-incorrecto'), ad = await app.listing(user.cookie);
  assert.equal((await app.request('/anuncios/' + ad.body.id + '/checkout', jsonRequest({}, user.cookie))).response.status, 503);
});
test('Pago: importe del servidor, checkout reutilizado y acceso privado', async t => {
  const { app, user, ad, calls, preferences, attempts } = await paymentSetup(t);
  attempts.length = 0;
  const first = await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({ monto: 0.01 }, user.cookie));
  const repeat = await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({}, user.cookie));
  assert.equal(first.response.status, 200); assert.equal(first.body.url, repeat.body.url); assert.equal(calls.filter(c => c === '/checkout/preferences').length, 1);
  assert.equal(first.body.url, 'https://www.mercadopago.com.pe/checkout/test');
  assert.equal(preferences[0].auto_return, 'approved');
  assert.equal((await app.db.get('SELECT * FROM ordenes_pago WHERE anuncio_id = ?', ad.id)).monto_centimos, 500);
  const stranger = await app.register('ajeno'); assert.equal((await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({}, stranger.cookie))).response.status, 403);
});

test('Pago: envía el correo autenticado, el servicio y el dispositivo sin aceptar el importe del navegador', async t => {
  const { app, user, ad, preferences, requests } = await paymentSetup(t);
  const request = jsonRequest({ monto: 0.01, payer: { email: 'ajeno@example.com' } }, user.cookie);
  request.headers['X-Meli-Session-Id'] = 'dispositivo.real-del-navegador.123';
  assert.equal((await app.request('/anuncios/' + ad.id + '/checkout', request)).response.status, 200);
  assert.equal(preferences[0].payer.email, user.correo);
  assert.equal(preferences[0].payer.phone, undefined, 'El celular de contacto del aviso no se presume como la billetera de pago.');
  assert.equal(preferences[0].items[0].unit_price, 5);
  assert.equal(preferences[0].items[0].category_id, 'services');
  assert.match(preferences[0].items[0].description, /publicación.*7 días/i);
  assert.equal(preferences[0].statement_descriptor, 'AVISOSUR');
  assert.equal(requests.find(r => r.url === '/checkout/preferences').options.headers['X-meli-session-id'], request.headers['X-Meli-Session-Id']);
});

test('Pago: identificador de dispositivo inválido no reserva una orden', async t => {
  const { app, user, ad, calls } = await paymentSetup(t);
  const request = jsonRequest({}, user.cookie); request.headers['X-Meli-Session-Id'] = 'identificador con espacios';
  assert.equal((await app.request('/anuncios/' + ad.id + '/checkout', request)).response.status, 422);
  assert.equal((await app.db.get('SELECT COUNT(*) AS n FROM ordenes_pago')).n, 0);
  assert(!calls.includes('/checkout/preferences'));
});

test('Pago: devuelve el rechazo verificado y reutiliza la preferencia para elegir otro medio', async t => {
  const { app, user, ad, payment, preferences, requests } = await paymentSetup(t);
  const first = await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({}, user.cookie));
  payment.status = 'rejected'; payment.status_detail = 'cc_rejected_high_risk'; payment.payment_method_id = 'yape';
  const sync = await app.request('/anuncios/' + ad.id + '/pagos/sincronizar', jsonRequest({ status: 'approved', payment_id: '999' }, user.cookie));
  assert.equal(sync.response.status, 200);
  assert.deepEqual(sync.body.resultado, { id: '771', estado: 'rejected', detalle: 'cc_rejected_high_risk', medio: 'yape', fecha: '', mensaje: 'Mercado Pago rechazó este intento por seguridad. Tu anuncio sigue guardado. Elige otro medio en Mercado Pago o consulta a su soporte con el número de operación.' });
  assert.equal((await app.db.get('SELECT estado_pago FROM anuncios WHERE id = ?', ad.id)).estado_pago, 'pendiente');
  const retry = await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({}, user.cookie));
  assert.equal(retry.response.status, 200); assert.equal(retry.body.orden, first.body.orden); assert.equal(retry.body.url, first.body.url);
  assert.equal(preferences.length, 1); assert.equal((await app.db.get('SELECT COUNT(*) AS n FROM ordenes_pago')).n, 1);
  assert(requests.some(r => r.url === '/checkout/preferences/pref-local' && r.options.method === 'PUT'));
});

test('Pago: un pago en proceso bloquea nuevos intentos sin crear otra preferencia', async t => {
  const { app, user, ad, payment, preferences } = await paymentSetup(t);
  await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({}, user.cookie));
  payment.status = 'pending';
  const repeat = await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({}, user.cookie));
  assert.equal(repeat.response.status, 409); assert.match(repeat.body.message, /procesando/);
  assert.equal(preferences.length, 1); assert.equal((await app.db.get('SELECT COUNT(*) AS n FROM ordenes_pago')).n, 1);
});

test('Pago: reconoce un pago aprobado antes de volver a abrir el checkout', async t => {
  const { app, user, ad, preferences } = await paymentSetup(t);
  await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({}, user.cookie));
  const repeat = await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({}, user.cookie));
  assert.equal(repeat.response.status, 409); assert.match(repeat.body.message, /confirmado/);
  assert.equal(preferences.length, 1);
  assert.equal((await app.db.get('SELECT estado_pago FROM anuncios WHERE id = ?', ad.id)).estado_pago, 'confirmado');
  assert.equal((await app.request('/anuncios')).body.total, 0, 'El pago no sustituye la aprobación de administración.');
});
test('Pago: firma falsa no confirma; webhook repetido no publica ni extiende vigencia', async t => {
  const { app, user, ad, webhook } = await paymentSetup(t);
  await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({}, user.cookie));
  assert.equal((await app.request('/pagos/webhook?data.id=771', jsonRequest({ status: 'approved' }))).response.status, 401);
  assert.equal((await webhook()).response.status, 200); assert.equal((await webhook()).response.status, 200);
  let row = await app.db.get('SELECT * FROM anuncios WHERE id = ?', ad.id); assert.equal(row.estado_pago, 'confirmado'); assert.equal(row.moderacion, 'pendiente'); assert.equal(row.fecha_aprobacion, null);
  assert.equal((await app.request('/anuncios')).body.total, 0);
  const approved = await app.approve((await app.admin()).cookie, ad.id, { referenciaPago: '' }); assert.equal(approved.response.status, 200);
  const expires = approved.body.fechaVencimiento; await webhook();
  row = await app.db.get('SELECT * FROM anuncios WHERE id = ?', ad.id); assert.equal(row.fecha_vencimiento, expires); assert.equal(row.referencia_pago, 'MP:771');
  assert.equal((await app.request('/anuncios')).body.total, 1);
});
test('Pago: un intento rechazado no bloquea otro aprobado de la misma preferencia', async t => {
  const { app, user, ad, payment, webhook } = await paymentSetup(t);
  await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({}, user.cookie));
  payment.status = 'rejected';
  assert.equal((await webhook()).response.status, 200);
  let order = await app.db.get('SELECT * FROM ordenes_pago WHERE anuncio_id = ?', ad.id);
  assert.equal(order.pago_id, null);
  payment.id = 772; payment.status = 'approved';
  assert.equal((await webhook()).response.status, 200);
  order = await app.db.get('SELECT * FROM ordenes_pago WHERE anuncio_id = ?', ad.id);
  assert.equal(order.pago_id, '772');
  assert.equal((await app.db.get('SELECT estado_pago FROM anuncios WHERE id = ?', ad.id)).estado_pago, 'confirmado');
});
test('Pago: un cobro posterior a la confirmación manual queda registrado para revisión', async t => {
  const { app, user, ad, webhook } = await paymentSetup(t);
  await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({}, user.cookie));
  const admin = await app.admin();
  const manual = await app.approve(admin.cookie, ad.id, { referenciaPago: 'YAPE-1234' });
  assert.equal(manual.response.status, 200);
  const expiry = manual.body.fechaVencimiento;
  assert.equal((await webhook()).response.status, 200);
  assert.equal((await webhook()).response.status, 200);
  const order = await app.db.get('SELECT * FROM ordenes_pago WHERE anuncio_id = ?', ad.id);
  assert.equal(order.estado, 'aprobado_duplicado');
  const published = await app.db.get('SELECT referencia_pago, fecha_vencimiento FROM anuncios WHERE id = ?', ad.id);
  assert.equal(published.referencia_pago, 'YAPE-1234'); assert.equal(published.fecha_vencimiento, expiry);
  const audits = await app.db.all("SELECT id FROM auditoria WHERE accion = 'pago.adicional_revisar' AND recurso = '771'");
  assert.equal(audits.length, 1);
});
test('Pago: importe/moneda/entorno incorrectos se rechazan y un reembolso oculta el aviso', async t => {
  const { app, user, ad, payment, webhook } = await paymentSetup(t);
  await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({}, user.cookie));
  payment.transaction_amount = 1; assert.equal((await webhook()).response.status, 422);
  payment.transaction_amount = 5; payment.currency_id = 'USD'; assert.equal((await webhook()).response.status, 422);
  payment.currency_id = 'PEN'; payment.live_mode = true; assert.equal((await webhook()).response.status, 422);
  payment.live_mode = false; await webhook(); await app.approve((await app.admin()).cookie, ad.id);
  payment.status = 'refunded'; assert.equal((await webhook()).response.status, 200); assert.equal((await app.request('/anuncios')).body.total, 0);
  const refunded = await app.db.get('SELECT moderacion, estado_pago FROM anuncios WHERE id = ?', ad.id);
  assert.equal(refunded.moderacion, 'pendiente'); assert.equal(refunded.estado_pago, 'en_revision');
});
test('Un aviso pagado puede devolverse para corrección sin perder su pago', async t => {
  const { app, user, ad, webhook } = await paymentSetup(t);
  await app.request('/anuncios/' + ad.id + '/checkout', jsonRequest({}, user.cookie)); await webhook();
  const admin = await app.admin();
  const rejected = await app.request('/admin/anuncios/' + ad.id + '/rechazar', jsonRequest({ motivo: 'Corrige la descripción de tu aviso.' }, admin.cookie));
  assert.equal(rejected.response.status, 200); assert.equal(rejected.body.estadoPago, 'confirmado'); assert.equal(rejected.body.moderacion, 'rechazado');
  const edit = await app.request('/anuncios/' + ad.id, jsonRequest({ descripcion: 'Descripción corregida para la revisión.' }, user.cookie, 'PATCH'));
  assert.equal(edit.response.status, 200); assert.equal(edit.body.estadoPago, 'confirmado'); assert.equal(edit.body.moderacion, 'pendiente');
  assert.equal((await app.approve(admin.cookie, ad.id, { referenciaPago: '' })).response.status, 200);
});
test('OCR real en español: lee una imagen y sugiere categoría, precio y teléfono', async () => {
  const svg = `<svg width="1400" height="500"><rect width="100%" height="100%" fill="white"/><g font-family="Arial" font-size="64" fill="black"><text x="40" y="100">SE ALQUILA CUARTO EN PUNO</text><text x="40" y="210">Cerca de la UNA Puno</text><text x="40" y="310">S/ 350</text><text x="40" y="420">Celular: 900000003</text></g></svg>`;
  const result = await recognizePhoto(await sharp(Buffer.from(svg)).png().toBuffer(), [{ left: 0, top: 0, width: 1400, height: 500 }]);
  assert.match(result[0].text, /CUARTO/i);
  const fields = classifyText(result[0].text, [{ id: 2, nombre: 'Inmuebles' }]); assert.equal(fields.categoriaId, '2'); assert.equal(fields.precio, '350'); assert.equal(fields.contacto, '900000003');
});
test('Clasificación no inventa sueldo, celular ni categoría desconocida', () => {
  const job = classifyText('Se necesita ayudante de cocina', [{ id: 4, nombre: 'Empleos' }]); assert.equal(job.categoriaId, '4'); assert.equal(job.precio, ''); assert.equal(job.contacto, '');
  assert.equal(classifyText('Texto ilegible sin contexto', []).categoriaId, '');
  assert.equal(classifyText('Alquilo un cuarto en Puno', []).referencia, '');
  assert.equal(classifyText('Precio: 350,50', []).precio, '350.50');
  assert.equal(classifyText('S/ 1.200,50', []).precio, '1200.50');
  assert.equal(classifyText('S/ 1,200.50', []).precio, '1200.50');
});
test('Fotos: permisos, borrador privado, revisión explícita y envío único', async t => {
  const app = await isolatedApp(t, { recognizePhoto: async () => [{ text: 'SE ALQUILA CUARTO\nPuno cerca de UNA Puno\nS/ 350\n900000003', confidence: 85 }] });
  const importer = await app.register('importador'), outsider = await app.register('fuera'), admin = await app.admin();
  assert.equal((await app.request('/importaciones', { headers: { Cookie: importer.cookie } })).response.status, 403);
  await app.request('/admin/importadores/' + importer.id, jsonRequest({ permitido: true }, admin.cookie, 'PUT'));
  const form = new FormData(); form.append('foto', new Blob([await testPicture()], { type: 'image/png' }), 'hoja.png'); form.append('origen', 'Tablón ficticio de pruebas');
  const upload = await app.request('/importaciones', { method: 'POST', headers: { Cookie: importer.cookie }, body: form }); assert.equal(upload.response.status, 201);
  const drafts = await app.request('/importaciones', { headers: { Cookie: importer.cookie } }), draft = drafts.body[0];
  assert.equal((await app.request('/anuncios')).body.total, 0);
  assert.equal((await app.request('/importaciones/' + draft.importacionId + '/foto')).response.status, 401);
  await app.request('/admin/importadores/' + outsider.id, jsonRequest({ permitido: true }, admin.cookie, 'PUT'));
  assert.equal((await app.request('/importaciones/' + draft.importacionId + '/foto', { headers: { Cookie: outsider.cookie } })).response.status, 404);
  assert.equal((await app.request('/importaciones/borradores/' + draft.id + '/enviar', jsonRequest({}, importer.cookie))).response.status, 422);
  const body = { revisado: true, recorteRevisado: true };
  const results = await Promise.all([app.request('/importaciones/borradores/' + draft.id + '/enviar', jsonRequest(body, importer.cookie)), app.request('/importaciones/borradores/' + draft.id + '/enviar', jsonRequest(body, importer.cookie))]);
  assert(results.every(r => r.response.status === 201), JSON.stringify(results.map(r => r.body))); assert.equal(results[0].body.id, results[1].body.id);
  assert.equal(results[0].body.fuente, 'tablon_fisico'); assert.equal(results[0].body.vendedorVerificado, false); assert.equal((await app.request('/anuncios')).body.total, 0);
});
test('Tablero: buscar referencias y QR solo de avisos públicos', async t => {
  const app = await isolatedApp(t), user = await app.register('barrio'), ad = await app.publish(user.cookie, { referencia: 'Mercado Central de Puno' });
  assert.equal((await app.request('/anuncios?cerca=mercado%20central')).body.total, 1);
  assert.equal((await app.request('/anuncios?cerca=Laikakota')).body.total, 0);
  assert.equal((await app.request('/anuncios/' + ad.id + '/qr')).response.headers.get('content-type'), 'image/png');
  const pending = await app.listing(user.cookie); assert.equal((await app.request('/anuncios/' + pending.body.id + '/qr')).response.status, 404);
});
test('Respaldo: restaura SQLite y fotos aisladas, verifica hashes y detecta corrupción', async t => {
  const app = await isolatedApp(t), user = await app.register('respaldo'); await app.publish(user.cookie);
  const target = path.join(app.temporary, 'respaldo'); await createBackup(app.settings, target);
  const result = await verifyBackup(target); assert.equal(result.integrity, true); assert.equal(result.databaseRestore, true);
  await fs.appendFile(path.join(target, 'database.sqlite'), 'alterado'); await assert.rejects(verifyBackup(target), /integridad/);
  await assert.rejects(createBackup(app.settings, path.join(app.settings.uploadDir, 'backup')), /fuera/);
});
