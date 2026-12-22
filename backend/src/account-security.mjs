import { createHash, randomBytes, randomInt, timingSafeEqual, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { ApiError } from './validation.mjs';
import { publicUser } from './auth.mjs';
import { mailReady, sendMail, mailFailureCode } from './mail.mjs';
export const hashToken = value => createHash('sha256').update(value).digest('hex');
const generic = 'Si el correo está registrado, recibirás un enlace para cambiar tu contraseña. Revisa también la carpeta de spam.';
export async function audit(db, userId, action, resource) { await db.run('INSERT INTO auditoria (id, usuario_id, accion, recurso, creado) VALUES (?, ?, ?, ?, ?)', randomUUID(), userId, action, String(resource), new Date().toISOString()); }

export async function adminChallenge(db, config, user) {
  if (!config.adminEmail2fa || user.rol !== 'admin') return null;
  if (!(mailReady(config) || config.sendMail)) throw new ApiError(503, 'Administración necesita configurar el correo para el segundo factor.');
  const challenge = randomBytes(32).toString('hex'), code = String(randomInt(0, 1000000)).padStart(6, '0');
  await db.run('DELETE FROM cuenta_tokens WHERE usuario_id = ? AND tipo = ?', user.id, 'admin');
  await db.run('INSERT INTO cuenta_tokens (token_hash, usuario_id, tipo, codigo_hash, expira) VALUES (?, ?, ?, ?, ?)', hashToken(challenge), user.id, 'admin', hashToken(challenge + code), new Date(Date.now() + 10 * 60000).toISOString());
  try { await sendMail(config, { to: user.correo, subject: 'Código de acceso administrativo · AvisoSur', text: `Tu código de acceso es ${code}. Vence en 10 minutos. Si no intentaste ingresar, cambia tu contraseña.` }); }
  catch { await db.run('DELETE FROM cuenta_tokens WHERE token_hash = ?', hashToken(challenge)); throw new ApiError(503, 'No pudimos enviar el código. Inténtalo nuevamente.'); }
  return { segundoFactor: true, desafio: challenge };
}

export function registerAccountSecurity(app, db, auth, config, googleAuth) {
  const limit = rateLimit({ windowMs: 15 * 60000, limit: config.recoveryAttemptLimit ?? 8, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Espera unos minutos antes de volver a intentarlo.' } });
  app.get('/api/auth/opciones', (_req, res) => res.json({ correoDisponible: mailReady(config) || Boolean(config.sendMail), segundoFactorAdmin: Boolean(config.adminEmail2fa) }));
  app.post('/api/auth/recuperar', limit, async (req, res) => {
    const started = Date.now();
    if (!(mailReady(config) || config.sendMail)) throw new ApiError(503, 'La recuperación por correo todavía no está habilitada. Contacta a administración desde Ayuda.');
    const email = String(req.body?.correo || '').trim().toLowerCase().slice(0, 254);
    const user = await db.get('SELECT id, correo FROM usuarios WHERE correo = ?', email);
    if (user) {
      const token = randomBytes(32).toString('hex');
      await db.run('DELETE FROM cuenta_tokens WHERE usuario_id = ? AND tipo = ?', user.id, 'recuperacion');
      await db.run('INSERT INTO cuenta_tokens (token_hash, usuario_id, tipo, expira) VALUES (?, ?, ?, ?)', hashToken(token), user.id, 'recuperacion', new Date(Date.now() + 30 * 60000).toISOString());
      // La latencia del proveedor no revela si el correo existe. El token en claro solo viaja al correo.
      void sendMail(config, { to: user.correo, subject: 'Recupera tu cuenta de AvisoSur', text: `Abre este enlace de un solo uso antes de 30 minutos:\n${config.appOrigin}/restablecer#${token}\n\nSi no lo pediste, ignora este correo.` }).catch(async error => {
        await db.run('DELETE FROM cuenta_tokens WHERE token_hash = ?', hashToken(token)).catch(() => {});
        console.warn('[AvisoSur] No se pudo enviar un correo de recuperación: ' + mailFailureCode(error));
      });
    }
    await new Promise(resolve => setTimeout(resolve, Math.max(0, 250 - (Date.now() - started))));
    res.json({ message: generic });
  });
  app.post('/api/auth/restablecer', limit, async (req, res) => {
    const token = String(req.body?.token || ''), password = String(req.body?.password || '');
    if (password.length < 8 || Buffer.byteLength(password) > 72 || password !== req.body?.confirmacion) throw new ApiError(422, 'Usa una contraseña de al menos 8 caracteres y repítela correctamente.');
    if (!/^[a-f0-9]{64}$/.test(token)) throw new ApiError(422, 'El enlace no es válido o ya venció. Pide uno nuevo.');
    const hash = await bcrypt.hash(password, 12);
    await db.transaction(async tx => {
      const row = await tx.get('SELECT * FROM cuenta_tokens WHERE token_hash = ? AND tipo = ?' + (tx.kind === 'mysql' ? ' FOR UPDATE' : ''), hashToken(token), 'recuperacion');
      if (!row || row.expira <= new Date().toISOString()) throw new ApiError(422, 'El enlace no es válido o ya venció. Pide uno nuevo.');
      await tx.run('UPDATE usuarios SET password_hash = ? WHERE id = ?', hash, row.usuario_id);
      await tx.run('DELETE FROM sesiones WHERE usuario_id = ?', row.usuario_id);
      await tx.run('DELETE FROM cuenta_tokens WHERE usuario_id = ?', row.usuario_id);
      await audit(tx, row.usuario_id, 'cuenta.restablecer', row.usuario_id);
    });
    await auth.destroySession(req, res);
    res.json({ message: 'Tu contraseña se cambió. Inicia sesión con la nueva contraseña.' });
  });
  app.post('/api/auth/segundo-factor', limit, async (req, res) => {
    const challenge = String(req.body?.desafio || ''), code = String(req.body?.codigo || '');
    const userId = await db.transaction(async tx => {
      const row = await tx.get('SELECT * FROM cuenta_tokens WHERE token_hash = ? AND tipo = ?' + (tx.kind === 'mysql' ? ' FOR UPDATE' : ''), hashToken(challenge), 'admin');
      if (!row || row.expira <= new Date().toISOString() || row.intentos >= 5) return null;
      const actual = Buffer.from(hashToken(challenge + code)), expected = Buffer.from(row.codigo_hash);
      if (!/^\d{6}$/.test(code) || !timingSafeEqual(actual, expected)) { await tx.run('UPDATE cuenta_tokens SET intentos = intentos + 1 WHERE token_hash = ?', row.token_hash); return null; }
      await tx.run('DELETE FROM cuenta_tokens WHERE token_hash = ?', row.token_hash);
      return row.usuario_id;
    });
    if (!userId) throw new ApiError(401, 'Código incorrecto, vencido o sin intentos. Inicia sesión nuevamente.');
    const user = await db.get('SELECT * FROM usuarios WHERE id = ?', userId);
    if (user?.rol !== 'admin') throw new ApiError(403, 'La cuenta ya no tiene permiso administrativo.');
    await googleAuth?.attachPending(req, res, user);
    await auth.createSession(userId, res, req.cookies.avisosur_session);
    res.json({ usuario: publicUser(user) });
  });
  app.post('/api/perfil/password', auth.requireUser, limit, async (req, res) => {
    const old = String(req.body?.actual || ''), password = String(req.body?.password || '');
    if (Buffer.byteLength(old) > 72 || !await bcrypt.compare(old, req.user.password_hash)) throw new ApiError(422, 'La contraseña actual no es correcta.');
    if (password.length < 10 || Buffer.byteLength(password) > 72 || password !== req.body?.confirmacion) throw new ApiError(422, 'La nueva contraseña debe tener al menos 10 caracteres y coincidir con su confirmación.');
    const hash = await bcrypt.hash(password, 12);
    await db.transaction(async tx => { await tx.run('UPDATE usuarios SET password_hash = ? WHERE id = ?', hash, req.user.id); await tx.run('DELETE FROM sesiones WHERE usuario_id = ?', req.user.id); await tx.run('DELETE FROM cuenta_tokens WHERE usuario_id = ?', req.user.id); await audit(tx, req.user.id, 'cuenta.password', req.user.id); });
    await auth.createSession(req.user.id, res);
    res.json({ message: 'Contraseña actualizada. Las otras sesiones se cerraron.' });
  });
}
