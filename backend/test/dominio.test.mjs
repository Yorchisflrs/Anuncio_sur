import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { request as httpRequest } from 'node:http';
import { isolatedApp } from './support.mjs';

const origin = 'https://avisur.digital';
const legacyHost = 'avisosur-production.up.railway.app';
async function domainApp(t) {
  const app = await isolatedApp(t, { production: true, appOrigin: origin, allowedOrigins: [origin] });
  const dist = path.join(app.temporary, 'frontend');
  await fs.mkdir(path.join(dist, 'assets'), { recursive: true });
  await fs.writeFile(path.join(dist, 'index.html'), '<!doctype html><html><head><title>AvisoSur</title></head><body><div id="root"></div></body></html>');
  await fs.writeFile(path.join(dist, 'assets', 'prueba.js'), 'console.log("AvisoSur");');
  app.settings.frontendDist = dist;
  await app.restart();
  return app;
}
// fetch de Node normaliza Host al destino; HTTP permite probar los dos dominios
// contra el mismo servidor aislado sin consultar DNS ni la aplicación pública.
const request = (app, route, host = legacyHost, method = 'GET') => new Promise((resolve, reject) => {
  const req = httpRequest(app.base + route, { method, agent: false, headers: { Host: host } }, res => {
    const chunks = [];
    res.on('data', chunk => chunks.push(chunk));
    res.on('end', () => resolve(new Response(method === 'HEAD' ? null : Buffer.concat(chunks), { status: res.statusCode, headers: res.headers })));
    res.on('error', reject);
  });
  req.on('error', reject);
  req.end();
});

test('Dominio · Los enlaces anteriores conservan páginas y retornos de pago al cambiar a avisur.digital', async t => {
  const app = await domainApp(t);
  for (const route of ['/', '/index.html', '/login?next=%2Fpublicar', '/anuncios/23', '/mis-anuncios/23/pago?retorno=aprobado']) {
    const response = await request(app, route);
    assert.equal(response.status, 308, route);
    assert.equal(response.headers.get('location'), origin + route);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  const head = await request(app, '/login', legacyHost, 'HEAD');
  assert.equal(head.status, 308);
  assert.equal(await head.text(), '');
  const canonical = await request(app, '/login', 'avisur.digital');
  assert.equal(canonical.status, 200);
  assert.match(await canonical.text(), /id="root"/);
  const query = await request(app, '/login?next=https%3A%2F%2Fejemplo-ajeno.test');
  assert.equal(new URL(query.headers.get('location')).origin, origin);
  app.config.appOrigin = 'https://' + legacyHost;
  assert.equal((await request(app, '/login')).status, 200, 'Sin dominio propio no debe generarse un bucle.');
});

test('Dominio · La transición conserva salud, API, archivos y la protección de los formularios', async t => {
  const app = await domainApp(t);
  assert.equal((await request(app, '/salud')).status, 200);
  assert.equal((await request(app, '/api/auth/me')).status, 200);
  assert.equal((await request(app, '/api/no-existe')).status, 404);
  const asset = await request(app, '/assets/prueba.js');
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('content-type'), /javascript/);
  for (const [requestOrigin, expected] of [[origin, 200], ['https://sitio-ajeno.test', 403]]) {
    const response = await fetch(app.base + '/api/auth/logout', { method: 'POST', headers: { Host: 'avisur.digital', Origin: requestOrigin } });
    assert.equal(response.status, expected);
  }
  app.config.production = false;
  assert.equal((await request(app, '/login')).status, 200, 'En desarrollo se conserva el acceso local.');
});
