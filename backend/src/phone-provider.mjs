import { rateLimit } from 'express-rate-limit';
import { ApiError } from './validation.mjs';
import { markVerified, verificationStatus } from './verification.mjs';
import { publicUser } from './auth.mjs';
export const phoneReady = c => Boolean(c.twilioAccountSid && c.twilioAuthToken && c.twilioVerifySid);
async function provider(config, endpoint, body) {
  if (config.phoneRequest) return config.phoneRequest(endpoint, body);
  let response;
  try { response = await fetch(`https://verify.twilio.com/v2/Services/${encodeURIComponent(config.twilioVerifySid)}/${endpoint}`, { method: 'POST', signal: AbortSignal.timeout(12000), headers: { Authorization: 'Basic ' + Buffer.from(config.twilioAccountSid + ':' + config.twilioAuthToken).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }); }
  catch { throw new ApiError(503, 'No pudimos enviar o comprobar el código. Inténtalo en unos minutos.'); }
  if (!response.ok) throw new ApiError(422, 'No pudimos comprobar el código. Revisa el número, el código o pide otro.');
  return response.json();
}
export function registerPhoneProvider(app, db, auth, config) {
  const limit = rateLimit({ windowMs: 15 * 60000, limit: 6, keyGenerator: req => String(req.user.id), standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Espera unos minutos antes de pedir o comprobar otro código.' } });
  app.get('/api/verificacion/opciones', (_req, res) => res.json({ smsDisponible: phoneReady(config) }));
  app.post('/api/perfil/verificacion/sms', auth.requireUser, limit, async (req, res) => {
    if (!phoneReady(config)) throw new ApiError(503, 'El envío automático todavía no está habilitado. Puedes pedir el código a administración.');
    if (req.user.celular_verificado || req.user.es_demo) throw new ApiError(409, 'Esta cuenta no necesita o no admite verificación.');
    if (!/^9\d{8}$/.test(req.user.celular || '')) throw new ApiError(422, 'La cuenta todavía no tiene un celular para verificar.');
    const previous = await db.get('SELECT * FROM verificaciones_celular WHERE usuario_id = ?', req.user.id);
    if (previous?.enviado && Date.now() - Date.parse(previous.enviado) < 60000) throw new ApiError(429, 'Espera un minuto antes de pedir otro código.');
    await provider(config, 'Verifications', { To: '+51' + req.user.celular, Channel: 'sms', Locale: 'es' });
    const now = new Date().toISOString(), expires = new Date(Date.now() + 10 * 60000).toISOString();
    const clause = db.kind === 'mysql' ? "ON DUPLICATE KEY UPDATE proveedor='sms', codigo_hash=NULL, expira=VALUES(expira), intentos=0, enviado=VALUES(enviado)" : "ON CONFLICT(usuario_id) DO UPDATE SET proveedor='sms', codigo_hash=NULL, expira=excluded.expira, intentos=0, enviado=excluded.enviado";
    await db.run(`INSERT INTO verificaciones_celular (usuario_id,solicitado,proveedor,expira,intentos,enviado) VALUES (?,?,'sms',?,0,?) ${clause}`, req.user.id, now, expires, now);
    res.json(await verificationStatus(db, req.user));
  });
  app.post('/api/perfil/verificacion/sms/confirmar', auth.requireUser, limit, async (req, res) => {
    if (!phoneReady(config)) throw new ApiError(503, 'Verificación automática no disponible.');
    const row = await db.get('SELECT * FROM verificaciones_celular WHERE usuario_id = ?', req.user.id), code = String(req.body?.codigo || '');
    if (!row || row.proveedor !== 'sms' || row.expira <= new Date().toISOString() || row.intentos >= 5 || !/^\d{6}$/.test(code)) throw new ApiError(422, 'Código inválido o vencido. Pide uno nuevo.');
    await db.run('UPDATE verificaciones_celular SET intentos = intentos + 1 WHERE usuario_id = ?', req.user.id);
    const checked = await provider(config, 'VerificationCheck', { To: '+51' + req.user.celular, Code: code });
    if (checked.status !== 'approved') throw new ApiError(422, 'El código no es correcto.');
    await markVerified(db, req.user.id, 'sms');
    const user = await db.get('SELECT * FROM usuarios WHERE id = ?', req.user.id);
    res.json({ usuario: publicUser(user), verificacion: await verificationStatus(db, user) });
  });
}
