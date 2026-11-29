import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { rateLimit } from 'express-rate-limit';
import { singleImage } from './uploads.mjs';
import { ApiError, validateListing } from './validation.mjs';
import { publicationPlan } from './moderation.mjs';
import { getListing } from './listings.mjs';
import { audit } from './account-security.mjs';
const require = createRequire(import.meta.url);
const normalize = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const LANDMARKS = ['UNA Puno', 'Mercado Central', 'Unión y Dignidad', 'Laikakota', 'Estadio Enrique Torres Belón', 'Plaza de Armas', 'Parque Pino'];
const rules = [
  ['Empleos', /se (necesita|busca|requiere)|ayudante|cocinero|cocinera|chofer|vacante|trabajo|contrata/],
  ['Inmuebles', /terreno|cuarto|habitacion|departamento|casa|local comercial|alquilo/],
  ['Vehículos', /moto|toyota|yaris|auto|vehiculo|camioneta/],
  ['Electrodomésticos', /refrigerador|lavadora|televisor|cocina|licuadora|microondas/],
  ['Servicios', /reparacion|clases|gasfiter|electricista|servicio/],
];
export function classifyText(text, categories) {
  const n = normalize(text), category = rules.find(([, re]) => re.test(n))?.[0];
  const phone = text.match(/(?:\+?51[ .-]*)?(9(?:[ .-]*\d){8})(?!\d)/)?.[1]?.replace(/\D/g, '') || '';
  const rawPrice = (text.match(/(?:S\s*\/\.?|sueldo\s*:|precio\s*:|remuneraci[oó]n\s*:)\s*(\d[\d., ]*)/i)?.[1] || text.match(/(\d[\d., ]*)\s+soles\b/i)?.[1] || '').trim().replace(/ /g, '');
  let price = rawPrice;
  if (/,\d{2}$/.test(price)) price = price.replace(/\./g, '').replace(',', '.');
  else { price = price.replace(/,/g, ''); if (/^\d{1,3}(?:\.\d{3})+$/.test(price)) price = price.replace(/\./g, ''); }
  if (!/^\d+(?:\.\d{1,2})?$/.test(price) || Number(price) <= 0 || Number(price) > 99999999.99) price = '';
  const aliases = { 'UNA Puno': ['una puno', 'universidad nacional del altiplano'], 'Unión y Dignidad': ['union y dignidad', 'union dignidad'], 'Laikakota': ['laikakota', 'laicacota'] };
  const landmark = LANDMARKS.find(p => (aliases[p] || [normalize(p)]).some(value => n.includes(value))) || '';
  return { titulo: text.split('\n').find(l => l.trim().length > 4)?.trim().slice(0, 100) || '', descripcion: text.trim().slice(0, 3000), categoriaId: String(categories.find(c => c.nombre === category)?.id || ''), subcategoria: '', precio: price, zona: /juliaca/i.test(text) ? 'Juliaca' : /\bpuno\b/i.test(text) ? 'Puno' : '', contacto: phone, direccion: '', referencia: landmark, tipoOperacion: /alquil/i.test(text) ? 'alquiler' : 'venta', planId: '1', categoriaSugerida: category || 'Sin clasificar' };
}
let ocrBusy = false;
export async function recognizePhoto(buffer, rectangles = []) {
  if (ocrBusy) throw new ApiError(429, 'Ya se está leyendo otra foto. Espera y vuelve a intentarlo.');
  ocrBusy = true;
  let worker;
  try {
    const { createWorker } = await import('tesseract.js');
    worker = await createWorker('spa', 1, { langPath: require('@tesseract.js-data/spa').langPath, cacheMethod: 'none', errorHandler: () => {} });
    await worker.setParameters({ tessedit_pageseg_mode: rectangles.length ? '6' : '3' });
    const jobs = rectangles.length ? rectangles : [null], results = [];
    const timeLimit = setTimeout(() => { worker?.terminate().catch(() => {}); }, 90000);
    try {
      for (const rect of jobs) {
        const { data } = await worker.recognize(buffer, rect ? { rectangle: rect } : {}, { text: true, blocks: true });
        if (rect) results.push({ text: data.text, confidence: data.confidence, rect });
        else {
          const blocks = (data.blocks || []).filter(b => b.text?.trim().length > 12);
          if (blocks.length > 1) for (const b of blocks.slice(0, 24)) results.push({ text: b.text, confidence: b.confidence, rect: { left: b.bbox.x0, top: b.bbox.y0, width: b.bbox.x1 - b.bbox.x0, height: b.bbox.y1 - b.bbox.y0 } });
          else results.push({ text: data.text, confidence: data.confidence, rect: null });
        }
      }
    } finally { clearTimeout(timeLimit); }
    return results;
  } finally { await worker?.terminate().catch(() => {}); ocrBusy = false; }
}
export function registerPhotoImport(app, db, auth, config) {
  const folder = path.join(config.privateUploadDir || path.join(config.uploadDir, '.privado'), 'importaciones');
  const permission = (req, _res, next) => { if (req.user?.rol !== 'admin' && !Number(req.user?.puede_importar)) return next(new ApiError(403, 'Necesitas permiso para importar avisos desde fotos.')); next(); };
  const limit = rateLimit({ windowMs: 10 * 60000, limit: 8, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Espera antes de analizar otra fotografía.' } });
  app.get('/api/importaciones', auth.requireUser, permission, async (req, res) => {
    const rows = await db.all(`SELECT b.*, i.origen FROM borradores_foto b JOIN importaciones i ON i.id = b.importacion_id ${req.user.rol === 'admin' ? '' : 'WHERE i.usuario_id = ?'} ORDER BY b.creado DESC LIMIT 100`, ...(req.user.rol === 'admin' ? [] : [req.user.id]));
    res.json(rows.map(r => ({ id: r.id, importacionId: r.importacion_id, datos: JSON.parse(r.datos), recorte: JSON.parse(r.recorte), anuncioId: r.anuncio_id, origen: r.origen })));
  });
  app.get('/api/admin/importadores', auth.requireAdmin, async (_req, res) => res.json(await db.all('SELECT id, nombre, puede_importar FROM usuarios WHERE es_demo = 0 ORDER BY id DESC LIMIT 200')));
  app.put('/api/admin/importadores/:id', auth.requireAdmin, async (req, res) => {
    if (typeof req.body?.permitido !== 'boolean') throw new ApiError(422, 'Indica si otorgas el permiso.');
    const user = await db.get('SELECT id FROM usuarios WHERE id = ?', Number(req.params.id) || 0);
    if (!user) throw new ApiError(404, 'La cuenta no existe.');
    await db.run('UPDATE usuarios SET puede_importar = ? WHERE id = ?', Number(req.body.permitido), user.id);
    await audit(db, req.user.id, 'importacion.permiso', user.id);
    res.json({ message: 'Permiso actualizado.' });
  });
  const owned = async (id, user) => {
    const row = await db.get('SELECT * FROM importaciones WHERE id = ?', id);
    if (!row || (user.rol !== 'admin' && row.usuario_id !== user.id)) throw new ApiError(404, 'No encontramos esa fotografía.');
    return row;
  };
  app.get('/api/importaciones/:id/foto', auth.requireUser, permission, async (req, res) => {
    const row = await owned(req.params.id, req.user);
    res.set('Cache-Control', 'no-store').sendFile(row.foto, { root: folder });
  });
  app.post('/api/importaciones', auth.requireUser, permission, limit, singleImage('foto'), async (req, res) => {
    if (!req.file) throw new ApiError(422, 'Selecciona una foto legible del aviso o tablero.');
    const origen = String(req.body?.origen || '').trim().slice(0, 200);
    if (!origen) throw new ApiError(422, 'Indica dónde se tomó la fotografía.');
    let image;
    try { image = await sharp(req.file.buffer, { limitInputPixels: 50000000 }).rotate().resize({ width: 3200, height: 3200, fit: 'inside', withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true }); }
    catch { throw new ApiError(422, 'No pudimos leer esa imagen. Prueba con una foto JPG o PNG.'); }
    const recognized = await (config.recognizePhoto || recognizePhoto)(image.data);
    const usable = recognized.filter(r => r.text?.trim().length >= 5).slice(0, 24);
    if (!usable.length) throw new ApiError(422, 'No se encontró texto legible. Acércate al aviso, evita reflejos o toma una foto por hoja.');
    const id = randomUUID(), foto = id + '.png', now = new Date().toISOString();
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, foto), image.data);
    const categories = await db.all('SELECT id, nombre FROM categorias WHERE activa = 1');
    try {
      await db.transaction(async tx => {
        await tx.run('INSERT INTO importaciones (id, usuario_id, foto, texto, origen, creado) VALUES (?, ?, ?, ?, ?, ?)', id, req.user.id, foto, usable.map(r => r.text).join('\n\n').slice(0, 50000), origen, now);
        for (const item of usable) {
          const datos = { ...classifyText(item.text, categories), confianza: Number(item.confidence) || 0 };
          const rect = item.rect || { left: 0, top: 0, width: image.info.width, height: image.info.height };
          await tx.run('INSERT INTO borradores_foto (id, importacion_id, datos, recorte, creado) VALUES (?, ?, ?, ?, ?)', randomUUID(), id, JSON.stringify(datos), JSON.stringify(rect), now);
        }
        await audit(tx, req.user.id, 'importacion.leer', id);
      });
    } catch (err) { await fs.unlink(path.join(folder, foto)).catch(() => {}); throw err; }
    res.status(201).json({ id, candidatos: usable.length, message: 'Revisa y corrige cada borrador. Ningún aviso se publicó.' });
  });
  app.post('/api/importaciones/:id/recortar', auth.requireUser, permission, limit, async (req, res) => {
    const source = await owned(req.params.id, req.user), meta = await sharp(path.join(folder, source.foto)).metadata();
    const rect = Object.fromEntries(['left', 'top', 'width', 'height'].map(k => [k, Number(req.body?.[k])]));
    if (Object.values(rect).some(v => !Number.isSafeInteger(v)) || rect.left < 0 || rect.top < 0 || rect.width < 30 || rect.height < 30 || rect.left + rect.width > meta.width || rect.top + rect.height > meta.height) throw new ApiError(422, 'Selecciona un recorte dentro de la foto.');
    const data = await sharp(path.join(folder, source.foto)).extract(rect).png().toBuffer();
    const result = await (config.recognizePhoto || recognizePhoto)(data), text = result.map(r => r.text).join('\n');
    if (text.trim().length < 5) throw new ApiError(422, 'No se encontró texto en el recorte.');
    const categories = await db.all('SELECT id, nombre FROM categorias WHERE activa = 1'), id = randomUUID();
    await db.run('INSERT INTO borradores_foto (id, importacion_id, datos, recorte, creado) VALUES (?, ?, ?, ?, ?)', id, source.id, JSON.stringify(classifyText(text, categories)), JSON.stringify(rect), new Date().toISOString());
    res.status(201).json({ id });
  });
  app.put('/api/importaciones/borradores/:id', auth.requireUser, permission, async (req, res) => {
    const row = await db.get('SELECT * FROM borradores_foto WHERE id = ?', req.params.id);
    if (!row) throw new ApiError(404, 'Borrador inexistente.');
    await owned(row.importacion_id, req.user);
    if (row.anuncio_id) throw new ApiError(409, 'Este borrador ya se envió a revisión.');
    const data = Object.fromEntries(['titulo', 'descripcion', 'categoriaId', 'subcategoria', 'precio', 'zona', 'direccion', 'referencia', 'contacto', 'tipoOperacion', 'planId'].map(k => [k, String(req.body?.[k] || '').slice(0, k === 'descripcion' ? 3000 : 300)]));
    await db.run('UPDATE borradores_foto SET datos = ? WHERE id = ?', JSON.stringify(data), row.id);
    res.json({ message: 'Borrador guardado.' });
  });
  app.post('/api/importaciones/borradores/:id/enviar', auth.requireUser, permission, async (req, res) => {
    if (req.body?.revisado !== true || req.body?.recorteRevisado !== true) throw new ApiError(422, 'Confirma que revisaste los datos y que la imagen corresponde a un solo aviso.');
    const draft = await db.get('SELECT * FROM borradores_foto WHERE id = ?', req.params.id);
    if (!draft) throw new ApiError(404, 'Borrador inexistente.');
    const source = await owned(draft.importacion_id, req.user);
    const data = await validateListing(JSON.parse(draft.datos), db, 1), plan = await publicationPlan(db, JSON.parse(draft.datos).planId);
    if (!/^9\d{8}$/.test(data.contacto)) throw new ApiError(422, 'Revisa el celular de contacto del aviso.');
    const name = randomUUID() + '.webp', file = path.join(config.uploadDir, name);
    await fs.mkdir(config.uploadDir, { recursive: true });
    await sharp(path.join(folder, source.foto)).extract(JSON.parse(draft.recorte)).resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 90 }).toFile(file);
    let id;
    try {
      id = await db.transaction(async tx => {
        const locked = await tx.get('SELECT anuncio_id FROM borradores_foto WHERE id = ?' + (tx.kind === 'mysql' ? ' FOR UPDATE' : ''), draft.id);
        if (locked.anuncio_id) return Number(locked.anuncio_id);
        const now = new Date().toISOString(), priceCol = tx.kind === 'mysql' ? 'precio' : 'precio_centimos';
        const created = await tx.run(`INSERT INTO anuncios (usuario_id,titulo,descripcion,${priceCol},categoria_id,subcategoria,zona,tipo_operacion,direccion,referencia,contacto,fecha_publicacion,plan_id,dias_vigencia,monto_publicacion_centimos,bono_primer_snapshot,destacado,fuente) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, source.usuario_id, data.titulo, data.descripcion, tx.kind === 'mysql' ? (data.precioCentimos / 100).toFixed(2) : data.precioCentimos, data.categoriaId, data.subcategoria, data.zona, data.tipoOperacion, data.direccion, data.referencia, data.contacto, now, plan.id, plan.dias, plan.precio_centimos, plan.bono_primer_anuncio, plan.destacado, 'tablon_fisico');
        await tx.run('INSERT INTO fotos (anuncio_id,archivo,orden,fecha_subida) VALUES (?,?,0,?)', created.lastInsertRowid, '/uploads/' + name, now);
        await tx.run('UPDATE borradores_foto SET anuncio_id = ? WHERE id = ?', created.lastInsertRowid, draft.id);
        await audit(tx, req.user.id, 'importacion.enviar', created.lastInsertRowid);
        return Number(created.lastInsertRowid);
      });
      const actual = await db.get('SELECT archivo FROM fotos WHERE anuncio_id = ? ORDER BY orden LIMIT 1', id);
      if (actual.archivo !== '/uploads/' + name) await fs.unlink(file).catch(() => {});
    } catch (err) { await fs.unlink(file).catch(() => {}); throw err; }
    res.status(201).json(await getListing(db, id, { id: source.usuario_id }));
  });
}
