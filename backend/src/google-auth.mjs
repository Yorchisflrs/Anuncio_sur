import { OAuth2Client } from 'google-auth-library';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ApiError, displayName } from './validation.mjs';
import { adminChallenge } from './account-security.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('hex');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const validToken = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const googleNext = value => typeof value === 'string' && (['/publicar', '/perfil', '/admin'].includes(value) || /^\/(?:mis-anuncios\/\d+\/pago|anuncios\/\d+)$/.test(value)) ? value : '/publicar';

function redirectUri(config) {
  const value = config.googleRedirectUri || config.appOrigin + '/api/auth/google/callback';
  try {
    const u = new URL(value);
    if (u.pathname !== '/api/auth/google/callback' || u.search || u.hash || u.username || u.password) return null;
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) return null;
    if (config.production && u.origin !== config.appOrigin) return null;
    return u.href;
  } catch { return null; }
}
export const googleReady = config => Boolean(config.googleClientId?.endsWith('.apps.googleusercontent.com') && config.googleClientSecret && redirectUri(config));

export function registerGoogleAuth(app, db, auth, config, limit) {
  const googleOrigin = () => { const uri = redirectUri(config); return uri ? new URL(uri).origin : config.appOrigin; };
  const cookie = (req, path = '/api/auth/google') => ({ httpOnly: true, secure: config.secureCookie || req.secure, sameSite: 'lax', path });
  const client = () => config.googleClientFactory ? config.googleClientFactory() : new OAuth2Client({ clientId: config.googleClientId, clientSecret: config.googleClientSecret, redirectUri: redirectUri(config), transporterOptions: { timeout: 15000, retry: false } });
  const loginUrl = (reason, next) => googleOrigin() + '/login?google=' + encodeURIComponent(reason) + '&next=' + encodeURIComponent(googleNext(next));

  async function attachPending(req, res, user) {
    const pending = req.cookies.avisosur_google_vincular;
    if (validToken(pending)) await db.transaction(async tx => {
      const row = await tx.get('SELECT * FROM google_vinculaciones WHERE token_hash = ?' + (tx.kind === 'mysql' ? ' FOR UPDATE' : ''), hash(pending));
      if (!row || row.expira <= new Date().toISOString() || Number(row.usuario_id) !== Number(user.id)) return;
      const linked = await tx.get('SELECT usuario_id FROM google_identidades WHERE google_sub = ?', row.google_sub);
      if (linked && Number(linked.usuario_id) !== Number(user.id)) throw new ApiError(409, 'Esta cuenta de Google ya está vinculada a otra cuenta de AvisoSur.');
      if (!linked) await tx.run('INSERT INTO google_identidades (google_sub, usuario_id, creado) VALUES (?, ?, ?)', row.google_sub, user.id, new Date().toISOString());
      await tx.run('DELETE FROM google_vinculaciones WHERE token_hash = ?', row.token_hash);
    });
    if (pending) res.clearCookie('avisosur_google_vincular', cookie(req, '/api/auth'));
    if (req.cookies.avisosur_google_admin) res.clearCookie('avisosur_google_admin', cookie(req, '/api/auth'));
  }

  app.get('/api/auth/google/opciones', (_req, res) => res.json({ disponible: googleReady(config) }));
  app.get('/api/auth/google/iniciar', limit, async (req, res) => {
    if (!googleReady(config)) return res.redirect(303, loginUrl('no_disponible', req.query.next));
    const origin = googleOrigin();
    // La cookie que vincula el intento se establece en el mismo origen del retorno registrado.
    const effectiveOrigin = req.protocol + '://' + req.get('host');
    if (effectiveOrigin !== origin) return res.redirect(303, origin + '/api/auth/google/iniciar?next=' + encodeURIComponent(googleNext(req.query.next)));
    const oauth = client(), { codeVerifier, codeChallenge } = await oauth.generateCodeVerifierAsync();
    const state = token(), binding = token(), nonce = token(), now = new Date().toISOString();
    await db.run('DELETE FROM google_oauth_flujos WHERE expira <= ?', now);
    await db.run('DELETE FROM google_vinculaciones WHERE expira <= ?', now);
    await db.run('INSERT INTO google_oauth_flujos (estado_hash, navegador_hash, verificador, nonce, siguiente, expira) VALUES (?, ?, ?, ?, ?, ?)', hash(state), hash(binding), codeVerifier, nonce, googleNext(req.query.next), new Date(Date.now() + 10 * 60000).toISOString());
    res.cookie('avisosur_google_navegador', binding, { ...cookie(req), maxAge: 10 * 60000 });
    res.redirect(303, oauth.generateAuthUrl({ scope: ['openid', 'email', 'profile'], response_type: 'code', access_type: 'online', prompt: 'select_account', state, nonce, code_challenge: codeChallenge, code_challenge_method: 'S256' }));
  });

  app.get('/api/auth/google/callback', limit, async (req, res) => {
    if (!googleReady(config)) return res.redirect(303, loginUrl('no_disponible'));
    const uri = redirectUri(config), origin = googleOrigin();
    const state = req.query.state, binding = req.cookies.avisosur_google_navegador;
    if (!validToken(state) || !validToken(binding)) return res.redirect(303, loginUrl('intento_vencido'));
    const flow = await db.transaction(async tx => {
      const row = await tx.get('SELECT * FROM google_oauth_flujos WHERE estado_hash = ?' + (tx.kind === 'mysql' ? ' FOR UPDATE' : ''), hash(state));
      if (!row || row.expira <= new Date().toISOString() || !same(row.navegador_hash, hash(binding))) return null;
      await tx.run('DELETE FROM google_oauth_flujos WHERE estado_hash = ?', row.estado_hash);
      return row;
    });
    res.clearCookie('avisosur_google_navegador', cookie(req));
    if (!flow) return res.redirect(303, loginUrl('intento_vencido'));
    if (req.query.error) return res.redirect(303, loginUrl('cancelado', flow.siguiente));
    const code = req.query.code;
    if (typeof code !== 'string' || !code || code.length > 4096) return res.redirect(303, loginUrl('no_validado', flow.siguiente));
    try {
      const oauth = client(), { tokens } = await oauth.getToken({ code, codeVerifier: flow.verificador, redirect_uri: uri });
      if (!tokens.id_token) throw new Error('missing_id_token');
      const ticket = await oauth.verifyIdToken({ idToken: tokens.id_token, audience: config.googleClientId });
      const claims = ticket.getPayload();
      if (!claims || !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) || claims.aud !== config.googleClientId || !Number.isFinite(claims.exp) || claims.exp <= Date.now() / 1000 || !same(claims.nonce, flow.nonce) || claims.email_verified !== true || typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) throw new Error('invalid_identity');
      const email = String(claims.email || '').trim().toLowerCase();
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('invalid_email');
      const existing = await db.get('SELECT u.* FROM google_identidades g JOIN usuarios u ON u.id = g.usuario_id WHERE g.google_sub = ?', claims.sub);
      let user = existing;
      if (!user) {
        const manual = await db.get('SELECT * FROM usuarios WHERE correo = ?', email);
        if (manual) {
          // Un correo coincidente no basta para vincular una cuenta local sin verificar.
          const pending = token();
          await db.run('INSERT INTO google_vinculaciones (token_hash, google_sub, usuario_id, expira) VALUES (?, ?, ?, ?)', hash(pending), claims.sub, manual.id, new Date(Date.now() + 10 * 60000).toISOString());
          res.cookie('avisosur_google_vincular', pending, { ...cookie(req, '/api/auth'), maxAge: 10 * 60000 });
          return res.redirect(303, loginUrl('vincular', flow.siguiente));
        }
        user = await db.transaction(async tx => {
          const found = await tx.get('SELECT u.* FROM google_identidades g JOIN usuarios u ON u.id = g.usuario_id WHERE g.google_sub = ?', claims.sub);
          if (found) return found;
          const inserted = await tx.run('INSERT INTO usuarios (nombre, correo, celular, password_hash, fecha_registro) VALUES (?, ?, NULL, NULL, ?)', displayName(claims.name) || 'Usuario de AvisoSur', email, new Date().toISOString());
          await tx.run('INSERT INTO google_identidades (google_sub, usuario_id, creado) VALUES (?, ?, ?)', claims.sub, inserted.lastInsertRowid, new Date().toISOString());
          return tx.get('SELECT * FROM usuarios WHERE id = ?', inserted.lastInsertRowid);
        });
      }
      const challenge = await adminChallenge(db, config, user);
      if (challenge) {
        res.cookie('avisosur_google_admin', challenge.desafio, { ...cookie(req, '/api/auth'), maxAge: 10 * 60000 });
        return res.redirect(303, loginUrl('segundo_factor', flow.siguiente));
      }
      await auth.createSession(user.id, res, req.cookies.avisosur_session);
      return res.redirect(303, origin + flow.siguiente);
    } catch {
      // No registrar códigos, ID tokens, credenciales ni respuestas personales de Google.
      return res.redirect(303, loginUrl('no_validado', flow.siguiente));
    }
  });

  app.get('/api/auth/google/pendiente', async (req, res) => {
    const pending = req.cookies.avisosur_google_vincular, admin = req.cookies.avisosur_google_admin;
    if (validToken(pending)) {
      const row = await db.get('SELECT u.correo FROM google_vinculaciones g JOIN usuarios u ON u.id = g.usuario_id WHERE g.token_hash = ? AND g.expira > ?', hash(pending), new Date().toISOString());
      if (row) return res.json({ correo: row.correo });
    }
    if (validToken(admin) && await db.get("SELECT token_hash FROM cuenta_tokens WHERE token_hash = ? AND tipo = 'admin' AND expira > ?", hash(admin), new Date().toISOString())) return res.json({ desafio: admin });
    throw new ApiError(401, 'Este intento de acceso ya venció. Vuelve a continuar con Google.');
  });
  return { attachPending };
}
