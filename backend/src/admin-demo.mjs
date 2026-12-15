import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import {rateLimit} from 'express-rate-limit';
import {ApiError} from './validation.mjs';
import {CATEGORIES} from './seed.mjs';
import {recordPublicationEvent} from './publication-history.mjs';
import {createPaymentSimulations} from './publication-control.mjs';

const COOKIE='avisosur_admin_demo',EMAIL='administracion@demo.invalid',PREFIX='avisosur-admin-demo-';
const IDLE_MS=30*60000,MAX_SESSIONS=20,MAX_UPLOAD_BYTES=20*1024*1024;
const cookieOptions=config=>({httpOnly:true,sameSite:'strict',secure:config.secureCookie,path:'/',maxAge:IDLE_MS});
const isDemoLogin=req=>req.method==='POST'&&req.path==='/api/auth/login'&&String(req.body?.identificador||'').trim().toLowerCase()==='demo';

async function seedDemo(db,hash,privateDir){
 const now=Date.now(),iso=days=>new Date(now+days*86400000).toISOString();
 await fs.mkdir(privateDir,{recursive:true});
 const proof=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="720" height="440"><rect width="100%" height="100%" fill="#eee8fa"/><g font-family="sans-serif" text-anchor="middle" fill="#4d317d"><text x="360" y="125" font-size="36">DEMOSTRACION</text><text x="360" y="210" font-size="28">COMPROBANTE FICTICIO</text><text x="360" y="280" font-size="24">SIN VALOR DE PAGO</text><text x="360" y="350" font-size="24">NO SE TRANSFIRIO DINERO</text></g></svg>')).webp().toBuffer();
 await fs.writeFile(path.join(privateDir,'comprobante-demo.webp'),proof);
 await db.transaction(async tx=>{
  for(const c of CATEGORIES)await tx.run('INSERT OR IGNORE INTO categorias(nombre,subcategorias) VALUES(?,?)',c.nombre,JSON.stringify(c.subcategorias));
  await tx.run("INSERT INTO usuarios(id,nombre,correo,celular,password_hash,rol,celular_verificado,fecha_registro,puede_importar) VALUES(1,'Administrador demo',?,'000000000',?,'admin',1,?,1)",EMAIL,hash,iso(-30));
  await tx.run("INSERT INTO usuarios(id,nombre,correo,celular,rol,fecha_registro) VALUES(2,'Anunciante ficticio','anunciante@demo.invalid','000000001','usuario',?)",iso(-20));
  await tx.run("UPDATE planes_publicacion SET precio_centimos=100,activo=1 WHERE id=2");
  const categories=new Map((await tx.all('SELECT id,nombre FROM categorias')).map(c=>[c.nombre,c.id]));
  const examples=[
   ['Habitación cerca de la universidad','Inmuebles','Habitaciones',350,'alquiler','cortesia','habitacion'],
   ['Moto para uso urbano','Vehículos','Motos',4800,'venta','pagado','moto-roja'],
   ['Ayudante de cocina','Empleos','Cocina y restaurantes',1500,'venta','revision','cocina'],
   ['Terreno de 120 m²','Inmuebles','Terrenos',45000,'venta','vencido','terreno'],
   ['Servicio de reparaciones del hogar','Servicios','Reparaciones',60,'venta','por_vencer','cocina'],
   ['Refrigeradora de dos puertas','Electrodomésticos','Refrigeradoras',800,'venta','pendiente','refrigeradora'],
   ['Local para negocio','Inmuebles','Locales comerciales',900,'alquiler','rechazado','departamento'],
   ['Personal de ventas','Empleos','Ventas',1300,'venta','revision','habitacion'],
   ['Departamento de dos habitaciones','Inmuebles','Departamentos',850,'alquiler','cortesia','departamento'],
   ['Lavadora automática','Electrodomésticos','Lavadoras',650,'venta','pagado','lavadora'],
   ['Cocinero para restaurante','Empleos','Cocina y restaurantes',1800,'venta','revision','cocina'],
   ['Clases particulares','Servicios','Clases',40,'venta','pendiente','habitacion'],
  ];
  for(const [i,[title,category,subcategory,price,operation,state,image]] of examples.entries()){
   const published=['cortesia','pagado','vencido','por_vencer'].includes(state),courtesy=['cortesia','por_vencer'].includes(state);
   const start=published?iso(state==='vencido'?-10:state==='por_vencer'?-5:-2):null,end=published?iso(state==='vencido'?-3:state==='por_vencer'?2:5):null;
   const pay=state==='revision'?'en_revision':['pagado','vencido'].includes(state)?'confirmado':state==='rechazado'?'rechazado':'pendiente';
   const owner=i%3===0?1:2,date=iso(-12+i/24),reference=pay==='confirmado'?'DEMO-SIN-DINERO-'+(i+1):pay==='en_revision'?'DEMO-REVISION-'+(i+1):'';
   const inserted=await tx.run(`INSERT INTO anuncios(usuario_id,titulo,descripcion,precio_centimos,zona,categoria_id,subcategoria,tipo_operacion,fecha_publicacion,plan_id,dias_vigencia,monto_publicacion_centimos,moderacion,estado_pago,fecha_aprobacion,fecha_vencimiento,publicacion_cortesia,referencia_pago,fecha_confirmacion,fecha_comprobante,comprobante_archivo,motivo_revision,contacto)
    VALUES(?,?,?,?,?,?,?,?,?,1,7,?,?,?,?,?,?,?,?,?,?,?,?)`,owner,'[Demo] '+title,'Caso ficticio para probar la administración de AvisoSur. No es una oferta real y sus contactos y pagos son de demostración.',price*100,i%2?'Juliaca':'Puno',categories.get(category),subcategory,operation,date,courtesy?0:500,published?'aprobado':state==='rechazado'?'rechazado':'pendiente',pay,start,end,Number(courtesy),reference,pay==='confirmado'?start:null,pay==='en_revision'?iso(-1):null,pay==='en_revision'?'comprobante-demo.webp':null,state==='rechazado'?'Ejemplo: faltan datos claros del producto.':'','000000001');
   const id=Number(inserted.lastInsertRowid);
   if(courtesy)await tx.run("UPDATE anuncios SET fuente='tablon_fisico' WHERE id=?",id);
   await tx.run('INSERT INTO fotos(anuncio_id,archivo,orden,fecha_subida) VALUES(?,?,0,?)',id,'/demo/'+image+'.svg',date);
   await recordPublicationEvent(tx,id,'solicitud',{fecha:date,tipo:'simulado',detalle:'Solicitud ficticia del entorno de demostración.'});
   if(pay==='confirmado')await recordPublicationEvent(tx,id,'pago_confirmado',{fecha:start,tipo:'simulado',montoCentimos:500,referencia:reference,metodo:'Demostración sin dinero',detalle:'Confirmación ficticia; no hubo transferencia.'});
   if(published)await recordPublicationEvent(tx,id,'publicado',{fecha:start,tipo:courtesy?'cortesia':'simulado',detalle:'Publicación ficticia para comprobar la vigencia.'});
  }
  await tx.run("INSERT INTO reportes(anuncio_id,usuario_id,motivo,fecha,detalle) VALUES(1,2,'otro',?,'Reporte ficticio para probar la revisión administrativa.')",iso(-1));
 });
 await createPaymentSimulations(db,{id:1,rol:'admin'},{importe:5,confirmarSimulacion:true,todosPublicados:true});
}

async function directoryBytes(directory){
 let size=0;for(const item of await fs.readdir(directory,{withFileTypes:true}).catch(()=>[])){const file=path.join(directory,item.name);if(item.isDirectory())size+=await directoryBytes(file);else if(item.isFile())size+=(await fs.stat(file)).size;}return size;
}

/** Cada cookie demo selecciona una aplicación con SQLite en memoria y archivos temporales propios. */
export function installAdminDemo(app,config,createApp){
 if(!config.adminDemoEnabled)return {close:async()=>{}};
 const entries=new Map(),creating=new Set();let closed=false,passwordHash;
 const limit=rateLimit({windowMs:15*60000,limit:config.adminDemoAttemptLimit??30,standardHeaders:'draft-8',legacyHeaders:false,message:{message:'Espera unos minutos antes de volver a entrar a la demo.'}});
 const passwordReady=()=>{if(typeof config.adminDemoPassword!=='string'||Buffer.byteLength(config.adminDemoPassword)<8||Buffer.byteLength(config.adminDemoPassword)>72)throw new ApiError(503,'El acceso de demostración todavía no está configurado.');return passwordHash||=bcrypt.hash(config.adminDemoPassword,12);};
 async function dispose(entry){
  if(entry.disposed)return;entry.disposed=true;await entry.context.db.close();
  const resolved=path.resolve(entry.directory),prefix=path.resolve(os.tmpdir())+path.sep+PREFIX;
  if(!resolved.startsWith(prefix)||path.dirname(resolved)!==path.resolve(os.tmpdir()))throw new Error('Ruta temporal de demostración inesperada.');
  await fs.rm(resolved,{recursive:true,force:true});
 }
 async function createEntry(){
  if(closed||entries.size+creating.size>=MAX_SESSIONS)throw new ApiError(503,'Las sesiones de demostración están ocupadas. Inténtalo más tarde.');
  const id=randomBytes(24).toString('hex');creating.add(id);let directory,context;
  try{
   directory=await fs.mkdtemp(path.join(os.tmpdir(),PREFIX));
   context=await createApp({...config,adminDemoEnabled:false,adminDemoMode:true,databaseClient:'sqlite',databasePath:':memory:',seed:false,
    uploadDir:path.join(directory,'uploads'),privateUploadDir:path.join(directory,'private'),
    googleClientId:'',googleClientSecret:'',googleRedirectUri:'',mailApiKey:'',mailFrom:'',sendMail:undefined,adminEmail2fa:false,
    mpAccessToken:'',mpCollectorId:'',mpWebhookSecret:'',mpLive:false,paymentRequest:undefined,
    twilioAccountSid:'',twilioAuthToken:'',twilioVerifySid:'',phoneRequest:undefined});
   context.db.adminDemoMode=true;
   const transaction=context.db.transaction.bind(context.db);context.db.transaction=work=>transaction(tx=>{tx.adminDemoMode=true;return work(tx);});
   await seedDemo(context.db,await passwordReady(),context.config.privateUploadDir);
   await fs.mkdir(context.config.uploadDir,{recursive:true});
   const entry={id,directory,context,lastUsed:Date.now(),disposed:false};entries.set(id,entry);return entry;
  }catch(error){if(context&&directory)await dispose({context,directory});else if(directory)await dispose({context:{db:{close:async()=>{}}},directory});throw error;}finally{creating.delete(id);}
 }
 const timer=setInterval(()=>{for(const [id,entry]of entries)if(Date.now()-entry.lastUsed>IDLE_MS){entries.delete(id);void dispose(entry).catch(()=>console.error('[AvisoSur] No se pudo cerrar una sesión demo temporal.'));}},5*60000);timer.unref();
 app.use((req,res,next)=>{
  if(isDemoLogin(req))return limit(req,res,error=>error?next(error):dispatch(req,res,next,true));
  const marker=req.cookies?.[COOKIE];
  if(req.method==='POST'&&req.path==='/api/auth/login'){if(marker)res.clearCookie(COOKIE,cookieOptions(config));return next();}
  if(marker&&(req.path.startsWith('/api/')||req.path.startsWith('/uploads/')||/^\/anuncios\/\d+\/?$/.test(req.path)))return dispatch(req,res,next,false);
  next();
 });
 async function dispatch(req,res,next,login){
  try{
   let entry=entries.get(req.cookies?.[COOKIE]);
   if(entry&&Date.now()-entry.lastUsed>IDLE_MS){entries.delete(entry.id);await dispose(entry);entry=null;}
   if(login){
    const password=String(req.body?.password||'');
    if(Buffer.byteLength(password)>72||!await bcrypt.compare(password,await passwordReady()))throw new ApiError(401,'El usuario o la contraseña de demostración no es correcto.');
    entry||=await createEntry();req.body.identificador=EMAIL;
   }
   if(!entry){res.clearCookie(COOKIE,cookieOptions(config));if(req.path==='/api/auth/me')return res.json({usuario:null,demoFinalizada:true});throw new ApiError(401,'La sesión de demostración terminó. Entra otra vez con el usuario demo.');}
   entry.lastUsed=Date.now();
   res.set('Cache-Control','private, no-store').set('X-AvisoSur-Demo','true');
   // Ni siquiera con una sesión demo se contactan proveedores reales o terceros.
   if(/^\/api\/anuncios\/\d+\/contacto$/.test(req.path))throw new ApiError(409,'Los contactos de esta demostración son ficticios.');
   if(req.path==='/api/auth/registro')throw new ApiError(409,'Usa el usuario demo para estas pruebas. No hace falta registrar datos personales.');
   if(!['GET','HEAD','OPTIONS'].includes(req.method)&&await directoryBytes(entry.directory)>MAX_UPLOAD_BYTES)throw new ApiError(413,'Esta sesión alcanzó el espacio de archivos de prueba. Sal y vuelve a entrar para comenzar de nuevo.');
   const json=res.json;
   res.json=function(body){
    if(body?.usuario)body={...body,usuario:{...body.usuario,demoAdmin:true}};
    if(login&&res.statusCode===200&&body?.usuario)res.cookie(COOKIE,entry.id,cookieOptions(config));
    return json.call(this,body);
   };
   // Renovar el selector acompaña a la expiración por inactividad del servidor.
   if(!login)res.cookie(COOKIE,entry.id,cookieOptions(config));
   if(req.path==='/api/auth/logout'){
    res.clearCookie(COOKIE,cookieOptions(config));
    res.once('finish',()=>{entries.delete(entry.id);void dispose(entry).catch(()=>console.error('[AvisoSur] No se pudo cerrar la demo.'));});
   }
   entry.context.app(req,res,next);
  }catch(error){next(error);}
 }
 return {async close(){closed=true;clearInterval(timer);await Promise.allSettled([...entries.values()].map(dispose));entries.clear();}};
}
