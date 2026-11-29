// Recorridos de navegador con servicios externos simulados y base temporal.
// PLAYWRIGHT_MODULE admite una instalación existente de Playwright.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHmac } from 'node:crypto';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createIsolatedApp, TEST_PASSWORD } from '../backend/test/support.mjs';
const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const evidence = process.env.MOBILE_EVIDENCE_DIR || path.join(root, 'tmp', 'mobile-evidence');
await fs.mkdir(evidence, { recursive: true });
const origins = [], mails = [], payments = new Map();
let sequence = 8000;
const app = await createIsolatedApp({ frontendDist: path.join(root, 'frontend', 'dist'), appOrigin: 'https://avisosur-test.example', allowedOrigins: origins,
  twilioAccountSid: 'local-test', twilioAuthToken: 'local-test', twilioVerifySid: 'local-test', phoneRequest: async (endpoint, body) => ({ status: endpoint === 'VerificationCheck' && body.Code === '123456' ? 'approved' : 'pending' }),
  sendMail: async mail => mails.push(mail), mpAccessToken: 'local-test', mpWebhookSecret: 'test-signature', mpLive: false,
  paymentRequest: async (endpoint, options) => {
    if (endpoint === '/checkout/preferences') { const data = JSON.parse(options.body), payment = { id: ++sequence, status: 'approved', currency_id: 'PEN', transaction_amount: data.items[0].unit_price, live_mode: false, external_reference: data.external_reference }; payments.set(String(payment.id), payment); return { id: 'pref-' + payment.id, sandbox_init_point: 'https://sandbox.mercadopago.com.pe/local-test/' + payment.id }; }
    if (endpoint.startsWith('/v1/payments/search')) return { results: [...payments.values()].filter(p => p.external_reference === new URL('https://test' + endpoint).searchParams.get('external_reference')) };
    return payments.get(endpoint.split('/').pop());
  },
});
origins.push(app.base);
const results = [], browserErrors = [];
const photo = await sharp(Buffer.from('<svg width="1200" height="500"><rect width="100%" height="100%" fill="white"/><g font-family="Arial" font-size="54" fill="black"><text x="30" y="100">SE ALQUILA CUARTO EN PUNO</text><text x="30" y="200">Cerca de la UNA Puno</text><text x="30" y="300">S/ 350</text><text x="30" y="400">Celular: 900000003</text></g></svg>')).png().toBuffer();
const admin = await app.admin();
async function checkWidth(page, name) { const widths = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: window.innerWidth })); assert(widths.content <= widths.viewport + 1, name + ': ' + JSON.stringify(widths)); }
let chrome, safari;
let activePage;
try {
  chrome = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, headless: true } : { channel: 'chrome', headless: true });
  safari = await webkit.launch({ headless: true });
  for (const [index, persona] of [
    { name: 'android', width: 360, height: 800, browser: chrome },
    { name: 'webkit-ios', width: 390, height: 844, browser: safari },
    { name: 'huawei-chromium', width: 412, height: 915, browser: chrome },
  ].filter(p => !process.env.MOBILE_PERSONA || p.name === process.env.MOBILE_PERSONA).entries()) {
    console.log('Recorrido:', persona.name);
    const context = await persona.browser.newContext({ viewport: { width: persona.width, height: persona.height }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const page = await context.newPage(); page.on('pageerror', error => browserErrors.push({ persona: persona.name, message: error.message }));
    activePage = page;
    page.on('response', response => { if (response.url().includes('/api/') && response.status() >= 400) console.log('API:', response.status(), new URL(response.url()).pathname); });
    await context.route('https://**/*', async route => {
      const url = route.request().url(), match = /sandbox\.mercadopago\.com\.pe\/local-test\/(\d+)/.exec(url);
      if (!match) return route.abort();
      const payment = payments.get(match[1]);
      const row = await app.db.get('SELECT anuncio_id FROM ordenes_pago WHERE id = ?', payment.external_reference);
      const ts = String(Date.now()), requestId = 'browser-test', signature = createHmac('sha256', 'test-signature').update(`id:${payment.id};request-id:${requestId};ts:${ts};`).digest('hex');
      const hook = await fetch(app.base + '/api/pagos/webhook?data.id=' + payment.id, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-request-id': requestId, 'x-signature': `ts=${ts},v1=${signature}` }, body: JSON.stringify({ type: 'payment' }) }); assert.equal(hook.status, 200);
      const back = app.base + '/mis-anuncios/' + row.anuncio_id + '/pago?retorno=aprobado';
      await route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Pago simulado de prueba</title><p>No se mueve dinero real.</p><script>location.replace(' + JSON.stringify(back) + ')</script>' });
    });
    await page.goto(app.base + '/'); await page.getByRole('heading', { level: 1 }).waitFor(); await checkWidth(page, persona.name + ' inicio');
    await page.screenshot({ path: path.join(evidence, persona.name + '-inicio.png'), fullPage: false });
    await page.goto(app.base + '/registro');
    await page.locator('input[name="nombre"]').fill('Persona ' + persona.name);
    await page.locator('input[name="correo"]').fill('persona-' + index + '@avisosur-test.local');
    await page.locator('input[name="celular"]').fill('91000030' + index);
    await page.locator('input[name="password"]').fill(TEST_PASSWORD); await page.locator('input[name="confirmacion"]').fill(TEST_PASSWORD);
    await page.getByRole('button', { name: 'Crear mi cuenta', exact: true }).click();
    await page.waitForURL('**/perfil'); await checkWidth(page, persona.name + ' perfil');
    await page.locator('.verification-request').click(); await page.getByText('Código por SMS vigente.', { exact: false }).waitFor();
    await page.locator('.verification-form input').fill('123456'); await page.locator('.verification-form button').click();
    await page.getByText('Celular verificado', { exact: true }).first().waitFor();
    await page.goto(app.base + '/publicar');
    await page.locator('input[type="file"]').setInputFiles({ name: 'cuarto-prueba.png', mimeType: 'image/png', buffer: photo });
    await page.locator('.photo-previews img').waitFor();
    await page.locator('[name="titulo"]').fill('Cuarto de prueba ' + persona.name);
    await page.locator('[name="categoriaId"]').selectOption('2');
    await page.locator('[name="descripcion"]').fill('Aviso ficticio de la prueba automatizada. Habitación cerca de la UNA Puno.');
    await page.locator('[name="tipoOperacion"][value="alquiler"]').check();
    await page.locator('[name="precio"]').fill('350'); await page.locator('[name="zona"]').selectOption('Puno');
    await page.locator('[name="referencia"]').fill('UNA Puno');
    await checkWidth(page, persona.name + ' publicar');
    await page.getByRole('button', { name: 'Enviar para revisión', exact: true }).click();
    await page.getByText('Tu anuncio se envió para revisión.', { exact: true }).waitFor();
    await page.screenshot({ path: path.join(evidence, persona.name + '-enviado.png'), fullPage: false });
    await page.getByRole('link', { name: 'Continuar con el pago' }).click();
    await page.getByRole('button', { name: /Pagar S\/ 5 con Mercado Pago/ }).click();
    await page.getByRole('heading', { name: 'Pago confirmado', exact: true }).waitFor({ timeout: 20000 });
    await checkWidth(page, persona.name + ' pago');
    const adId = Number(/mis-anuncios\/(\d+)/.exec(page.url())[1]);
    assert.equal((await app.request('/anuncios?q=' + encodeURIComponent('Cuarto de prueba ' + persona.name))).body.total, 0);
    assert.equal((await app.approve(admin.cookie, adId, { referenciaPago: '' })).response.status, 200);
    await page.reload(); await page.getByRole('link', { name: 'Ver anuncio publicado', exact: true }).waitFor();
    await page.screenshot({ path: path.join(evidence, persona.name + '-publicado.png'), fullPage: false });
    await page.goto(app.base + '/anuncios?cerca=UNA%20Puno'); await page.locator('.listing-rows').waitFor(); await checkWidth(page, persona.name + ' filtro');
    await page.goto(app.base + '/afiche/' + adId); await page.locator('.poster-qr img').waitFor(); await checkWidth(page, persona.name + ' afiche');
    await page.goto(app.base + '/seguridad'); await page.getByRole('heading', { name: 'Cambia tu contraseña' }).waitFor(); await checkWidth(page, persona.name + ' seguridad');
    const cookie = await context.cookies();
    await app.request('/auth/logout', { method: 'POST', headers: { Cookie: cookie.map(c => c.name + '=' + c.value).join('; ') } });
    await page.goto(app.base + '/recuperar'); await page.locator('input[type="email"]').fill('persona-' + index + '@avisosur-test.local'); await page.getByRole('button', { name: 'Enviar enlace de recuperación' }).click();
    await page.getByText(/Si el correo está registrado/).waitFor();
    const mail = mails.filter(m => m.to === 'persona-' + index + '@avisosur-test.local' && m.subject.includes('Recupera')).pop(), token = mail.text.match(/#([a-f0-9]{64})/)[1];
    await page.goto(app.base + '/restablecer#' + token);
    const inputs = page.locator('input[type="password"]'); await inputs.nth(0).fill('NuevaFraseSegura2026!'); await inputs.nth(1).fill('NuevaFraseSegura2026!');
    await page.getByRole('button', { name: 'Guardar contraseña' }).click(); await page.getByText('Tu contraseña se cambió.', { exact: false }).waitFor();
    assert(!page.url().includes(token));
    results.push({ persona: persona.name, engine: persona.name === 'webkit-ios' ? 'WebKit' : 'Chromium', viewport: [persona.width, persona.height], registro: true, smsSimulado: true, publicacion: true, pagoSimulado: true, revision: true, referencia: true, afiche: true, recuperacionCorreoSimulada: true, desbordamiento: false });
    await context.close();
  }
  // Herramienta administrativa con OCR real sobre una imagen creada para la prueba.
  const context = await chrome.newContext({ viewport: { width: 1280, height: 800 } });
  const cookieValue = admin.cookie.split('=')[1]; await context.addCookies([{ name: 'avisosur_session', value: cookieValue, url: app.base }]);
  const page = await context.newPage(); page.on('pageerror', e => browserErrors.push({ persona: 'importador', message: e.message }));
  await page.goto(app.base + '/importar'); await page.locator('input[type="file"]').setInputFiles({ name: 'aviso-ficticio.png', mimeType: 'image/png', buffer: photo });
  await page.getByPlaceholder('Ej. Tablón del Mercado Central, 28 de noviembre').fill('Tablón ficticio: prueba de OCR');
  await page.getByRole('button', { name: 'Leer fotografía', exact: true }).click();
  await page.locator('.import-draft').first().waitFor({ timeout: 90000 }); await page.locator('.import-draft').first().click();
  await page.locator('.crop-stage img').waitFor(); await checkWidth(page, 'importacion escritorio');
  await page.screenshot({ path: path.join(evidence, 'ocr-escritorio.png'), fullPage: false });
  await page.setViewportSize({ width: 360, height: 800 }); await checkWidth(page, 'importacion movil');
  await page.screenshot({ path: path.join(evidence, 'ocr-movil.png'), fullPage: false });
  await context.close();
  assert.deepEqual(browserErrors, [], 'Errores de JavaScript en el navegador');
  await fs.writeFile(path.join(evidence, 'resultados.json'), JSON.stringify({ date: new Date().toISOString(), physicalDevices: false, externalServices: 'simulados; no se enviaron correos/SMS ni se cobró dinero', personas: results, ocrReal: true, browserErrors }, null, 2));
  console.log('Tres recorridos móviles, WebKit, OCR real y recuperación: correctos. Evidencias:', evidence);
} catch (error) {
  if (activePage && !activePage.isClosed()) {
    await activePage.screenshot({ path: path.join(evidence, 'fallo.png'), fullPage: false }).catch(() => {});
    console.log('Pantalla del fallo:', activePage.url());
    console.log('Aviso:', await activePage.locator('.error-banner').allTextContents().catch(() => []));
    console.log('Errores JS:', browserErrors);
  }
  throw error;
} finally { await chrome?.close(); await safari?.close(); await app.close(); }
