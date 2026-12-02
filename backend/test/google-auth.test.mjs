import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { OAuth2Client } from 'google-auth-library';
import { isolatedApp, jsonRequest, cookieFrom, TEST_PASSWORD } from './support.mjs';
import { migrateGoogleSqlite } from '../src/google-schema.mjs';
import { googleNext } from '../src/google-auth.mjs';

const clientId = 'avisosur-tests.apps.googleusercontent.com';
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const certificates = { local: keys.publicKey.export({ type: 'spki', format: 'pem' }) };
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
function signedToken(claims) {
  const body = encode({ alg: 'RS256', kid: 'local' }) + '.' + encode(claims);
  return body + '.' + sign('RSA-SHA256', Buffer.from(body), keys.privateKey).toString('base64url');
}
async function setup(t, overrides = {}) {
  let nonce = '', claims = {}, tampered = false, lastExchange;
  const client = new OAuth2Client({ clientId, clientSecret: 'isolated-secret', redirectUri: 'http://127.0.0.1:3001/api/auth/google/callback' });
  client.getFederatedSignonCertsAsync = async () => ({ certs: certificates, format: 'PEM' });
  client.getToken = async options => {
    lastExchange = options;
    const now = Math.floor(Date.now() / 1000);
    const id = signedToken({ iss: 'https://accounts.google.com', aud: clientId, sub: 'google-persona-1', email: 'persona.google@example.com', email_verified: true, name: 'Persona de Google', iat: now - 1, exp: now + 1800, nonce, ...claims });
    return { tokens: { id_token: tampered ? id.slice(0, -12) + 'firma_falsa' : id } };
  };
  const app = await isolatedApp(t, { googleClientId: clientId, googleClientSecret: 'isolated-secret', googleClientFactory: () => client, ...overrides });
  app.config.googleRedirectUri = app.base + '/api/auth/google/callback';
  client.redirectUri = app.config.googleRedirectUri;
  async function begin(next = '/publicar') {
    const response = await fetch(app.base + '/api/auth/google/iniciar?next=' + encodeURIComponent(next), { redirect: 'manual' });
    assert.equal(response.status, 303);
    const url = new URL(response.headers.get('location')); nonce = url.searchParams.get('nonce');
    assert.equal(url.origin, 'https://accounts.google.com');
    assert.equal(url.searchParams.get('scope'), 'openid email profile');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    return { state: url.searchParams.get('state'), cookie: response.headers.getSetCookie().find(c => c.startsWith('avisosur_google_navegador=')).split(';')[0], url };
  }
  const callback = (flow, query = 'code=isolated-code') => fetch(app.base + '/api/auth/google/callback?state=' + flow.state + '&' + query, { redirect: 'manual', headers: { Cookie: flow.cookie } });
  return { app, client, begin, callback, setClaims(value) { claims = value; }, tamper() { tampered = true; }, exchange: () => lastExchange };
}

test('Google: configuración ausente conserva el registro manual y no simula un acceso', async t => {
  const app = await isolatedApp(t);
  assert.equal((await app.request('/auth/google/opciones')).body.disponible, false);
  const response = await fetch(app.base + '/api/auth/google/iniciar', { redirect: 'manual' });
  assert.equal(response.status, 303); assert.match(response.headers.get('location'), /google=no_disponible/);
  assert((await app.register('registro-normal-google')).cookie);
});

test('Google: identidad firmada crea una cuenta sin inventar celular ni contraseña y vuelve a publicar', async t => {
  const s = await setup(t), flow = await s.begin();
  const response = await s.callback(flow);
  assert.equal(response.headers.get('location'), s.app.base + '/publicar');
  const cookie = cookieFrom(response); assert(cookie);
  const me = await s.app.request('/auth/me', { headers: { Cookie: cookie } });
  assert.equal(me.body.usuario.correo, 'persona.google@example.com'); assert.equal(me.body.usuario.rol, 'usuario');
  assert.equal(me.body.usuario.celular, ''); assert.equal(me.body.usuario.celularVerificado, false);
  const user = await s.app.db.get('SELECT * FROM usuarios WHERE id = ?', me.body.usuario.id);
  assert.equal(user.celular, null); assert.equal(user.password_hash, null);
  assert.equal(createHash('sha256').update(s.exchange().codeVerifier).digest('base64url'), flow.url.searchParams.get('code_challenge'));
  const denied = await s.app.listing(cookie, { contacto: '' }); assert.equal(denied.response.status, 422); assert(denied.body.fields.contacto);
  const listing = await s.app.listing(cookie, { contacto: '900000123' }); assert.equal(listing.response.status, 201); assert.equal(listing.body.moderacion, 'pendiente');
  assert.equal((await s.app.request('/anuncios')).body.total, 0);
});

test('Google: vuelve a la cuenta por sub y admite varias cuentas sin celular', async t => {
  const s = await setup(t); await s.callback(await s.begin());
  s.setClaims({ email: 'correo-actualizado@example.com' });
  const second = await s.callback(await s.begin('/perfil')); assert.equal(second.headers.get('location'), s.app.base + '/perfil');
  assert.equal((await s.app.db.get('SELECT COUNT(*) AS n FROM google_identidades')).n, 1);
  s.setClaims({ sub: 'google-persona-2', email: 'otra-persona@example.com' });
  assert(cookieFrom(await s.callback(await s.begin())));
  assert.equal((await s.app.db.get('SELECT COUNT(*) AS n FROM usuarios WHERE celular IS NULL')).n, 2);
});

test('Google: state de otro navegador, vencido y reutilizado no crean sesión', async t => {
  const s = await setup(t), flow = await s.begin();
  const wrong = await s.callback({ ...flow, cookie: 'avisosur_google_navegador=' + 'a'.repeat(64) });
  assert.match(wrong.headers.get('location'), /intento_vencido/); assert.equal(cookieFrom(wrong), '');
  const okay = await s.callback(flow); assert(okay.headers.getSetCookie().some(c => c.startsWith('avisosur_session=')));
  const repeated = await s.callback(flow); assert(!repeated.headers.getSetCookie().some(c => c.startsWith('avisosur_session=')));
  const expired = await s.begin(); await s.app.db.run("UPDATE google_oauth_flujos SET expira = '2000-01-01T00:00:00.000Z'");
  assert.match((await s.callback(expired)).headers.get('location'), /intento_vencido/);
});

for (const [label, claims] of [['correo no verificado', { email_verified: false }], ['audiencia ajena', { aud: 'another.apps.googleusercontent.com' }], ['emisor ajeno', { iss: 'https://example.com' }], ['nonce ajeno', { nonce: 'a'.repeat(64) }], ['token vencido', { iat: 1, exp: 2 }]]) test('Google: rechaza ' + label, async t => {
  const s = await setup(t); s.setClaims(claims);
  const response = await s.callback(await s.begin()); assert.match(response.headers.get('location'), /no_validado/);
  assert(!response.headers.getSetCookie().some(c => c.startsWith('avisosur_session=')));
  assert.equal((await s.app.db.get('SELECT COUNT(*) AS n FROM google_identidades')).n, 0);
});

test('Google: firma inválida y cancelación no autentican al usuario', async t => {
  const s = await setup(t); s.tamper(); assert.match((await s.callback(await s.begin())).headers.get('location'), /no_validado/);
  const cancelled = await s.callback(await s.begin(), 'error=access_denied'); assert.match(cancelled.headers.get('location'), /cancelado/);
  assert(!cancelled.headers.getSetCookie().some(c => c.startsWith('avisosur_session=')));
});

test('Google: una cuenta manual existente se vincula solo después de su contraseña', async t => {
  const s = await setup(t), user = await s.app.register('cuenta-local-google'); s.setClaims({ email: user.correo });
  const response = await s.callback(await s.begin('/perfil')); assert.match(response.headers.get('location'), /google=vincular/);
  assert(!response.headers.getSetCookie().some(c => c.startsWith('avisosur_session=')));
  const pending = response.headers.getSetCookie().find(c => c.startsWith('avisosur_google_vincular=')).split(';')[0];
  assert.equal((await s.app.request('/auth/google/pendiente', { headers: { Cookie: pending } })).body.correo, user.correo);
  assert.equal((await s.app.request('/auth/login', jsonRequest({ identificador: user.correo, password: 'incorrecta' }, pending))).response.status, 401);
  assert.equal((await s.app.db.get('SELECT COUNT(*) AS n FROM google_identidades')).n, 0);
  const login = await s.app.request('/auth/login', jsonRequest({ identificador: user.correo, password: TEST_PASSWORD }, pending)); assert.equal(login.response.status, 200);
  const next = await s.callback(await s.begin('/perfil')); assert(next.headers.getSetCookie().some(c => c.startsWith('avisosur_session=')));
  assert.equal((await s.app.db.get('SELECT usuario_id FROM google_identidades')).usuario_id, user.id);
  assert.equal((await s.app.login(user.correo)).startsWith('avisosur_session='), true, 'El acceso manual sigue funcionando.');
});

test('Google: nunca eleva permisos por el correo ni redirige a un origen ajeno', async t => {
  const s = await setup(t); const response = await s.callback(await s.begin('https://attacker.example/'));
  assert.equal(response.headers.get('location'), s.app.base + '/publicar');
  assert.equal(googleNext('//attacker.example'), '/publicar'); assert.equal(googleNext(['/perfil']), '/publicar');
  const cookie = response.headers.getSetCookie().find(c => c.startsWith('avisosur_session=')).split(';')[0];
  assert.equal((await s.app.request('/admin/resumen', { headers: { Cookie: cookie } })).response.status, 403);
});

test('Google: conserva el segundo factor de administración al vincular y al volver a ingresar', async t => {
  const mails = [], s = await setup(t, { adminEmail2fa: true, sendMail: async message => mails.push(message) });
  const admin = await s.app.administrator('google-admin'); s.setClaims({ email: admin.correo });
  const callback = await s.callback(await s.begin('/admin'));
  const pending = callback.headers.getSetCookie().find(c => c.startsWith('avisosur_google_vincular=')).split(';')[0];
  const login = await s.app.request('/auth/login', jsonRequest({ identificador: admin.correo, password: TEST_PASSWORD }, pending));
  assert.equal(login.response.status, 202); assert.equal((await s.app.db.get('SELECT COUNT(*) AS n FROM google_identidades')).n, 0);
  const code = mails.at(-1).text.match(/\b\d{6}\b/)[0];
  const confirmed = await s.app.request('/auth/segundo-factor', jsonRequest({ desafio: login.body.desafio, codigo: code }, pending));
  assert.equal(confirmed.response.status, 200); assert(cookieFrom(confirmed.response));
  const next = await s.callback(await s.begin('/admin')); assert.match(next.headers.get('location'), /segundo_factor/);
  assert(!next.headers.getSetCookie().some(c => c.startsWith('avisosur_session=')));
  const adminCookie = next.headers.getSetCookie().find(c => c.startsWith('avisosur_google_admin=')).split(';')[0];
  const challenge = await s.app.request('/auth/google/pendiente', { headers: { Cookie: adminCookie } });
  const nextCode = mails.at(-1).text.match(/\b\d{6}\b/)[0];
  const result = await s.app.request('/auth/segundo-factor', jsonRequest({ desafio: challenge.body.desafio, codigo: nextCode }, adminCookie));
  assert.equal(result.response.status, 200); assert.equal(result.body.usuario.rol, 'admin');
});

test('Google: una cuenta sin celular no entra en la cola de verificación ni envía SMS', async t => {
  let sms = 0;
  const s = await setup(t, { twilioAccountSid: 'test', twilioAuthToken: 'test', twilioVerifySid: 'test', phoneRequest: async () => { sms++; return { status: 'pending' }; } });
  const cookie = cookieFrom(await s.callback(await s.begin()));
  assert.equal((await s.app.request('/perfil/verificacion/sms', jsonRequest({}, cookie))).response.status, 422); assert.equal(sms, 0);
  const admin = await s.app.administrator('admin-cola-google');
  const list = await s.app.request('/admin/verificaciones', { headers: { Cookie: admin.cookie } });
  assert(list.body.every(row => /^9\d{8}$/.test(row.celular)));
});

test('Google: migración SQLite conserva usuarios, contraseñas, relaciones, índices y restricciones', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec("PRAGMA foreign_keys=ON; CREATE TABLE usuarios(id INTEGER PRIMARY KEY, correo TEXT NOT NULL UNIQUE, celular TEXT NOT NULL UNIQUE CHECK(length(celular)=9), password_hash TEXT NOT NULL, nombre TEXT DEFAULT ''); CREATE INDEX idx_google_nombre ON usuarios(nombre); CREATE TABLE avisos(id INTEGER PRIMARY KEY, usuario_id INTEGER REFERENCES usuarios(id)); INSERT INTO usuarios VALUES(1,'manual@example.com','900000001','hash-existente','Persona'); INSERT INTO avisos VALUES(1,1)");
    const before = db.prepare('SELECT * FROM usuarios').all(); migrateGoogleSqlite(db); migrateGoogleSqlite(db);
    assert.deepEqual(db.prepare('SELECT * FROM usuarios').all(), before); assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert(db.prepare("SELECT name FROM sqlite_master WHERE name='idx_google_nombre'").get());
    db.exec("INSERT INTO usuarios(id,correo,celular,password_hash) VALUES(2,'google@example.com',NULL,NULL),(3,'google2@example.com',NULL,NULL)");
    assert.throws(() => db.exec("INSERT INTO usuarios(id,correo,celular,password_hash) VALUES(4,'otro@example.com','900000001','hash')"));
    assert.throws(() => db.exec('DELETE FROM usuarios WHERE id=1'));
    assert.equal(db.prepare('SELECT usuario_id FROM avisos').get().usuario_id, 1);
  } finally { db.close(); }
});
