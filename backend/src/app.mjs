import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { defaultConfig, projectRoot } from './config.mjs';
import { openDatabase } from './database.mjs';
import { authServices, publicUser } from './auth.mjs';
import { ApiError, validateRegistration, validateListing, validateDisplayName } from './validation.mjs';
import { getCatalog, getListing, getOwnListings, publicCondition } from './listings.mjs';
import { upload, preparePhotos, persistPhotos, MAX_IMAGE_MB } from './uploads.mjs';
import { publicationPlan, registerModerationRoutes } from './moderation.mjs';
import { registerRenewRoutes } from './renovacion.mjs';
import { registerContactRoutes } from './contact.mjs';
import { registerVerificationRoutes, requestVerification, requireAdvertiser } from './verification.mjs';
import { registerReportRoutes } from './reports.mjs';
import { compressedStatic, escapeAttribute, IMMUTABLE } from './static.mjs';

/**
 * En el detalle de un aviso público, la foto principal se anuncia desde el HTML para que el navegador la pida
 * en paralelo con el JavaScript (LCP). Un aviso que no es público no agrega nada: su foto no se revela.
 */
async function listingHead(db, urlPath) {
  const match = /^\/anuncios\/(\d{1,10})\/?$/.exec(urlPath);
  if (!match) return '';
  let listing;
  try {
    listing = await getListing(db, Number(match[1]), null);
  } catch (error) {
    if (error instanceof ApiError) return '';
    throw error;
  }
  const photo = listing.fotos?.[0]?.archivo || listing.imagen;
  return photo ? `<link rel="preload" as="image" href="${escapeAttribute(photo)}" fetchpriority="high" referrerpolicy="no-referrer">` : '';
}
import { registerEditRoutes } from './edicion.mjs';
import { migrateImprovements } from './improvements-schema.mjs';
import { registerAccountSecurity, adminChallenge } from './account-security.mjs';
import { registerPayments } from './payments.mjs';
import { registerPhotoImport } from './photo-import.mjs';
import { registerLocalBoard } from './local-board.mjs';
import { registerPhoneProvider } from './phone-provider.mjs';
import { registerGoogleAuth } from './google-auth.mjs';
import { registerBoardAdmin } from './tablon-admin.mjs';
import { registerPublicationControl } from './publication-control.mjs';
import { recordPublicationEvent } from './publication-history.mjs';
import { installAdminDemo } from './admin-demo.mjs';

export async function createApp(overrides = {}) {
  const config = { ...defaultConfig, ...overrides };
  const db = await openDatabase(config);
  await migrateImprovements(db);
  const app = express();
  const auth = authServices(db, config);
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use((_req, res, next) => { res.locals.cspNonce = randomBytes(18).toString('base64'); next(); });
  app.use(helmet({ contentSecurityPolicy: { directives: {
    upgradeInsecureRequests: null,
    scriptSrc: ["'self'", (_req, res) => "'nonce-" + res.locals.cspNonce + "'", 'https://www.mercadopago.com', 'https://http2.mlstatic.com'],
    connectSrc: ["'self'", 'https://api.mercadopago.com', 'https://api.mercadolibre.com', 'https://http2.mlstatic.com'],
    imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
    frameSrc: ["'self'", 'https://www.openstreetmap.org', 'https://www.mercadopago.com', 'https://www.mercadolibre.com', 'https://http2.mlstatic.com'],
  } } }));
  app.use(express.json({ limit: '16kb' }));
  app.use(cookieParser());
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use('/api', (req, _res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('origin') && !config.allowedOrigins.includes(req.get('origin'))) return next(new ApiError(403, 'La solicitud debe realizarse desde AvisoSur.'));
    next();
  });
  const adminDemo = installAdminDemo(app, config, createApp);
  app.use('/api', auth.loadUser);
  const privatePath = path.resolve(config.privateUploadDir || path.join(config.uploadDir, '.privado'));
  const privateRelative = path.relative(path.resolve(config.uploadDir), privatePath);
  if (!privateRelative) throw new Error('PRIVATE_UPLOAD_DIR no puede coincidir con UPLOAD_DIR.');
  if (privateRelative !== '..' && !privateRelative.startsWith('..' + path.sep) && !path.isAbsolute(privateRelative) && !privateRelative.split(path.sep)[0].startsWith('.')) throw new Error('Si PRIVATE_UPLOAD_DIR está dentro de UPLOAD_DIR, debe estar en una carpeta oculta que comience con punto.');
  if (!privateRelative.startsWith('..') && !path.isAbsolute(privateRelative)) app.use('/uploads/' + privateRelative.split(path.sep).join('/'), (_req,_res,next)=>next(new ApiError(404,'No encontramos este recurso.')));
  app.use('/uploads', express.static(config.uploadDir, {
    dotfiles: 'deny', index: false, cacheControl: false,
    setHeaders: res => res.set('Cache-Control', 'no-store'),
  }));
  app.use('/demo', compressedStatic(path.join(projectRoot, 'frontend', 'public', 'demo'), { cacheControl: () => 'public, max-age=604800' }));
  app.use('/demo', express.static(path.join(projectRoot, 'frontend', 'public', 'demo'), { maxAge: '7d' }));

  const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: config.authAttemptLimit ?? 30, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Has realizado varios intentos. Espera unos minutos y vuelve a intentarlo.' } });
  app.get(['/salud', '/api/health'], async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await db.get('SELECT 1 AS disponible');
      res.json({ status: 'ok', nombre: 'AvisoSur' });
    } catch {
      res.status(503).json({ status: 'error', nombre: 'AvisoSur' });
    }
  });
  app.get('/api/categorias', async (_req, res) => {
    const rows = await db.all(`SELECT c.*, (SELECT COUNT(*) FROM anuncios a WHERE a.categoria_id = c.id AND ${publicCondition()}) AS total FROM categorias c WHERE c.activa = 1 ORDER BY c.id`,new Date().toISOString());
    res.json(rows.map(row => ({ id: row.id, nombre: row.nombre, subcategorias: typeof row.subcategorias === 'string' ? JSON.parse(row.subcategorias) : row.subcategorias, total: row.total })));
  });
  app.get('/api/auth/me', (req, res) => res.json({ usuario: req.user ? publicUser(req.user) : null }));
  const googleAuth = registerGoogleAuth(app, db, auth, config, loginLimit);
  app.post('/api/auth/registro', loginLimit, async (req, res) => {
    const data = validateRegistration(req.body || {});
    const hash = await bcrypt.hash(data.password, 12);
    const fields = {};
    if (await db.get('SELECT id FROM usuarios WHERE correo = ?', data.correo)) fields.correo = 'Ya existe una cuenta con este correo.';
    if (await db.get('SELECT id FROM usuarios WHERE celular = ?', data.celular)) fields.celular = 'Ya existe una cuenta con este celular.';
    if (Object.keys(fields).length) throw new ApiError(409, 'Ya existe una cuenta con estos datos.', fields);
    let result;
    try {
      result = await db.run('INSERT INTO usuarios (nombre, correo, celular, password_hash, fecha_registro) VALUES (?, ?, ?, ?, ?)', data.nombre, data.correo, data.celular, hash, new Date().toISOString());
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY' || error.code === 'SQLITE_CONSTRAINT_UNIQUE') throw new ApiError(409, 'Ya existe una cuenta con estos datos.');
      throw error;
    }
    const user = await db.get('SELECT * FROM usuarios WHERE id = ?', result.lastInsertRowid);
    // La cuenta nueva queda en la lista de administración para recibir su código de verificación.
    await requestVerification(db, user.id);
    await auth.createSession(user.id, res, req.cookies.avisosur_session);
    res.status(201).json({ usuario: publicUser(user) });
  });
  app.post('/api/auth/login', loginLimit, async (req, res) => {
    const identificador = String(req.body?.identificador || '').trim().toLowerCase().slice(0, 254);
    const password = String(req.body?.password || '');
    const user = await db.get('SELECT * FROM usuarios WHERE correo = ? OR celular = ?', identificador, identificador);
    // Una comparación también cuando no existe la cuenta reduce diferencias de tiempo.
    const dummyHash = '$2b$12$C6UzMDM.H6dfI/f/IKcEe.OyfxCJHQVQcSIZfsCscshxRzpwPBT5q';
    const valid = Buffer.byteLength(password, 'utf8') <= 72 && await bcrypt.compare(password, user?.password_hash || dummyHash);
    if (!user || !valid) throw new ApiError(401, 'El correo, celular o contraseña no es correcto.');
    const challenge = await adminChallenge(db, config, user);
    if (challenge) return res.status(202).json(challenge);
    await googleAuth.attachPending(req, res, user);
    await auth.createSession(user.id, res, req.cookies.avisosur_session);
    res.json({ usuario: publicUser(user) });
  });
  app.post('/api/auth/logout', async (req, res) => { await auth.destroySession(req, res); res.json({ message: 'Sesión cerrada.' }); });
  registerAccountSecurity(app, db, auth, config, googleAuth);
  const payments = registerPayments(app, db, auth, config);
  registerPhotoImport(app, db, auth, config);
  registerBoardAdmin(app, db, auth, config);
  registerPublicationControl(app, db, auth);
  registerLocalBoard(app, db, config);
  registerPhoneProvider(app, db, auth, config);
  app.patch('/api/perfil', auth.requireUser, async (req, res) => {
    const nombre = validateDisplayName(req.body?.nombre);
    await db.run('UPDATE usuarios SET nombre = ? WHERE id = ?', nombre, req.user.id);
    res.json({ usuario: publicUser(await db.get('SELECT * FROM usuarios WHERE id = ?', req.user.id)) });
  });
  app.get('/api/anuncios', async (req, res) => res.json(await getCatalog(db, req.query)));
  app.get('/api/perfil/anuncios', auth.requireUser, async (req, res) => res.json(await getOwnListings(db, req.user.id)));
  app.get('/api/anuncios/:id', async (req, res) => res.json(await getListing(db, Number(req.params.id), req.user)));
  registerContactRoutes(app, db, config);
  registerVerificationRoutes(app, db, auth);
  registerReportRoutes(app, db, auth);
  registerEditRoutes(app, db, auth);
  // Una cuenta nueva puede enviar un anuncio privado sin esperar un código manual.
  app.post('/api/anuncios', auth.requireUser, requireAdvertiser, upload, async (req, res) => {
    const data = await validateListing(req.body || {}, db, req.files?.length || 0);
    if (!data.contacto && !req.user.celular) throw new ApiError(422, 'Añade tu WhatsApp para que puedan contactarte.', { contacto: 'Escribe un celular peruano de nueve dígitos.' });
    const plan = await publicationPlan(db, req.body?.planId);
    const photos = await preparePhotos(req.files);
    const saved = await persistPhotos(photos, config.uploadDir);
    let listingId;
    try {
      listingId = await db.transaction(async tx => {
        const date = new Date().toISOString();
        const priceColumn = tx.kind === 'mysql' ? 'precio' : 'precio_centimos';
        const price = tx.kind === 'mysql' ? (data.precioCentimos / 100).toFixed(2) : data.precioCentimos;
        const result = await tx.run(`INSERT INTO anuncios (usuario_id, titulo, descripcion, ${priceColumn}, zona, categoria_id, subcategoria, tipo_operacion, es_demo, fecha_publicacion, plan_id, dias_vigencia, monto_publicacion_centimos, bono_primer_snapshot, destacado, direccion, referencia, contacto) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, req.user.id, data.titulo, data.descripcion, price, data.zona, data.categoriaId, data.subcategoria, data.tipoOperacion, Number(req.user.es_demo), date, plan.id, plan.dias, plan.precio_centimos, plan.bono_primer_anuncio, plan.destacado, data.direccion, data.referencia, data.contacto || req.user.celular);
        const id = Number(result.lastInsertRowid);
        for (const [index, token] of data.photoOrder.entries()) {
          const [kind, rawPhotoIndex] = token.split(':');
          const photoIndex = Number(rawPhotoIndex);
          const filename = kind === 'f' ? '/uploads/' + photos[photoIndex].filename : data.photoUrls[photoIndex];
          await tx.run('INSERT INTO fotos (anuncio_id, archivo, orden, fecha_subida) VALUES (?, ?, ?, ?)', id, filename, index, date);
        }
        await recordPublicationEvent(tx,id,'solicitud',{actorId:req.user.id,fecha:date,detalle:'Anuncio enviado para revisión. Su vigencia comenzará cuando sea aprobado.'});
        return id;
      });
    } catch (error) {
      await Promise.allSettled(saved.map(file => fsp.unlink(file)));
      throw error;
    }
    res.status(201).json(await getListing(db, listingId, req.user));
  });
  app.patch('/api/anuncios/:id/baja', auth.requireUser, async (req, res) => {
    const id=Number(req.params.id);
    if(!Number.isSafeInteger(id)||id<1)throw new ApiError(404,'No encontramos este anuncio.');
    await db.transaction(async tx=>{
      const row=await tx.get('SELECT * FROM anuncios WHERE id=?'+(tx.kind==='mysql'?' FOR UPDATE':''),id);
      if(!row)throw new ApiError(404,'No encontramos este anuncio.');
      if(row.usuario_id!==req.user.id)throw new ApiError(403,'Solo puedes dar de baja tus propios anuncios.');
      if(row.estado==='dado_de_baja')return;
      await tx.run("UPDATE anuncios SET estado='dado_de_baja' WHERE id=?",id);
      await recordPublicationEvent(tx,id,'retirado',{actorId:req.user.id,clave:'retirado:'+id,detalle:'El propietario retiró el anuncio; se conserva su historial.'});
    });
    res.json({ message: 'Anuncio dado de baja. El registro se conserva.' });
  });
  registerModerationRoutes(app,db,auth,config);
  registerRenewRoutes(app, db, auth);
  app.use('/api', (_req, _res, next) => next(new ApiError(404, 'No encontramos este recurso.')));
  if (fs.existsSync(path.join(config.frontendDist, 'index.html'))) {
    // JS, CSS, HTML y SVG van comprimidos con Brotli o gzip; lo que tiene hash en /assets se guarda un año en el navegador.
    const frontend = compressedStatic(config.frontendDist, { cacheControl: urlPath => urlPath.startsWith('/assets/') ? IMMUTABLE : 'no-cache' });
    const sendFrontend = async (req, res) => {
      // Los enlaces anteriores conservan su ruta al pasar al dominio propio.
      // API, salud, archivos y notificaciones se atienden antes de este HTML.
      const hostname = String(req.hostname || '').toLowerCase();
      if (config.production && hostname.endsWith('.up.railway.app') && hostname !== new URL(config.appOrigin).hostname) {
        res.set('Cache-Control', 'no-store');
        return res.redirect(308, config.appOrigin + req.originalUrl);
      }
      const head = '<meta name="csp-nonce" content="' + res.locals.cspNonce + '">' + await listingHead(db, req.path);
      if (!frontend.sendFile(req, res, 'index.html', head)) res.sendFile('index.html', { root: config.frontendDist });
    };
    app.get('/index.html', sendFrontend);
    app.use(frontend);
    app.use(express.static(config.frontendDist, { index: false, setHeaders: (res, file) => { if (path.relative(config.frontendDist, file).startsWith('assets' + path.sep)) res.set('Cache-Control', IMMUTABLE); } }));
    // Con `root`, la ruta funciona aunque una carpeta superior empiece con punto (por ejemplo, ~/.local).
    app.get('/{*path}', sendFrontend);
  }
  app.use((error, _req, res, _next) => {
    if (error.name === 'MulterError') {
      const field = _req.path.endsWith('/comprobante') ? 'comprobante' : _req.path.endsWith('/qr') ? 'qr' : 'fotos';
      const message = error.code === 'LIMIT_FILE_SIZE' ? `Cada imagen debe pesar como máximo ${MAX_IMAGE_MB} MB.` : field === 'fotos' ? 'Puedes subir hasta siete fotografías.' : 'Selecciona una sola imagen.';
      return res.status(422).json({ message, fields: { [field]: message } });
    }
    if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'La solicitud no tiene un formato válido.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ message: 'La solicitud es demasiado grande.' });
    const status = error.status || 500;
    if (status >= 500) console.error('[AvisoSur] Error del servidor:', error.message);
    res.status(status).json({ message: status >= 500 && !(error instanceof ApiError) ? 'Ocurrió un problema. Inténtalo de nuevo.' : error.message, fields: error.fields || {} });
  });
  if(config.adminDemoEnabled){const closeDatabase=db.close.bind(db);db.close=async()=>{await adminDemo.close();return closeDatabase();};}
  return { app, db, config, payments };
}
