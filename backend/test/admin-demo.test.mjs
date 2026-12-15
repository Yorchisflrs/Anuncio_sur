import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {isolatedApp,jsonRequest} from './support.mjs';
const PASSWORD='SandboxAislado2026!';
const settings={adminDemoEnabled:true,adminDemoPassword:PASSWORD};
const cookies=response=>response.headers.getSetCookie().filter(s=>/^(avisosur_session|avisosur_admin_demo)=/.test(s)).map(s=>s.split(';')[0]).join('; ');
const get=cookie=>({headers:{Cookie:cookie}});
async function login(app,password=PASSWORD,cookie=''){const r=await app.request('/auth/login',jsonRequest({identificador:'demo',password},cookie));return {...r,cookie:cookies(r.response)};}

test('Demo desactivada no crea un administrador ni acepta la contraseña compartida',async t=>{
 const app=await isolatedApp(t,{...settings,adminDemoEnabled:false});
 const r=await login(app);assert.equal(r.response.status,401);assert.equal(await app.db.get("SELECT id FROM usuarios WHERE correo='administracion@demo.invalid'"),undefined);
});

test('Demo autentica por contraseña y conserva las cuentas y anuncios de la base principal',async t=>{
 const app=await isolatedApp(t,settings);
 const normal=await app.admin();
 const before=await app.db.all('SELECT id,correo,password_hash,rol FROM usuarios');const ads=await app.db.all('SELECT * FROM anuncios ORDER BY id');
 const bad=await login(app,'Incorrecta');assert.equal(bad.response.status,401);assert.equal(bad.cookie,'');
 const result=await login(app,PASSWORD,normal.cookie);assert.equal(result.response.status,200,JSON.stringify(result.body));assert.equal(result.body.usuario.rol,'admin');assert.equal(result.body.usuario.demoAdmin,true);
 assert.match(result.cookie,/avisosur_admin_demo=[a-f0-9]{48}/);assert.match(result.response.headers.getSetCookie().join('\n'),/HttpOnly; SameSite=Strict/);
 const me=await app.request('/auth/me',get(result.cookie));assert.equal(me.body.usuario.demoAdmin,true);
 const summary=await app.request('/admin/control-publicaciones',get(result.cookie));assert.equal(summary.response.status,200);assert.equal(summary.body.total,12);assert.equal(summary.body.resumen.visibles,5);assert.equal(summary.body.resumen.importeReal,0);assert(summary.body.resumen.simulaciones>0);
 assert.deepEqual(await app.db.all('SELECT id,correo,password_hash,rol FROM usuarios'),before);assert.deepEqual(await app.db.all('SELECT * FROM anuncios ORDER BY id'),ads);
 // Quitar el selector no convierte el token demo en una sesión real del administrador.
 const sessionOnly=result.cookie.split('; ').find(s=>s.startsWith('avisosur_session='));assert.equal((await app.request('/admin/resumen',get(sessionOnly))).response.status,401);
});

test('Aprobar, cambiar tarifas y registrar simulaciones afecta solamente a un navegador demo',async t=>{
 let sent=0,charged=0;
 const app=await isolatedApp(t,{...settings,mailApiKey:'real-key-must-not-be-used',mailFrom:'Prueba <correo@demo.invalid>',sendMail:async()=>{sent++;},mpAccessToken:'real-key-must-not-be-used',mpCollectorId:'123',mpWebhookSecret:'secret-must-not-be-used',mpLive:true,paymentRequest:async()=>{charged++;throw new Error('No contactar');}});
 const before=await app.db.all('SELECT * FROM planes_publicacion ORDER BY id'),a=await login(app),b=await login(app);
 assert.equal(a.response.status,200,JSON.stringify(a.body));assert.equal(b.response.status,200,JSON.stringify(b.body));assert.notEqual(a.cookie,b.cookie);
 const pending=await app.request('/admin/control-publicaciones?cobro=en_revision',get(a.cookie));const id=pending.body.anuncios[0].id;
 const approved=await app.request('/admin/anuncios/'+id+'/aprobar',jsonRequest({confirmarPago:true,referenciaPago:'DEMO-SIN-TRANSFERENCIA'},a.cookie));assert.equal(approved.response.status,200,JSON.stringify(approved.body));
 const one=await app.request('/admin/control-publicaciones/'+id,get(a.cookie)),two=await app.request('/admin/control-publicaciones/'+id,get(b.cookie));
 assert.equal(one.body.anuncio.moderacion,'aprobado');assert.equal(two.body.anuncio.moderacion,'pendiente');assert(one.body.historial.some(e=>e.evento==='pago_confirmado'&&e.tipo==='simulado'));
 const changed=await app.request('/admin/planes/1',jsonRequest({precio:12.5},a.cookie,'PATCH'));assert.equal(changed.response.status,200,JSON.stringify(changed.body));
 assert.equal((await app.request('/admin/planes',get(a.cookie))).body.find(p=>p.id===1).precio,12.5);assert.equal((await app.request('/admin/planes',get(b.cookie))).body.find(p=>p.id===1).precio,5);
 const simulated=await app.request('/admin/control-publicaciones/simulaciones',jsonRequest({importe:5,confirmarSimulacion:true,todosPublicados:true},a.cookie));assert.equal(simulated.response.status,200);
 assert.equal((await app.request('/admin/control-publicaciones',get(a.cookie))).body.resumen.importeReal,0);
 assert.deepEqual(await app.db.all('SELECT * FROM planes_publicacion ORDER BY id'),before);assert.equal(sent,0);assert.equal(charged,0);
});

test('La demo no carga QR reales, claves, comunicaciones ni cuentas personales',async t=>{
 const app=await isolatedApp(t,settings);await fs.mkdir(app.config.privateUploadDir,{recursive:true});await fs.writeFile(path.join(app.config.privateUploadDir,'qr-solo-principal.webp'),'solo-base-principal');
 await app.db.run("INSERT INTO metadata(clave,valor) VALUES('publicacion_pago_v1',?)",JSON.stringify({configurado:true,qrArchivo:'qr-solo-principal.webp',numero:'999000000',titular:'Titular real que no debe copiarse'}));
 const a=await login(app);assert.equal(a.response.status,200,JSON.stringify(a.body));
 const config=await app.request('/admin/configuracion',get(a.cookie));assert.equal(config.response.status,200);assert.equal(config.body.configurado,false);assert.equal(config.body.numero,'');
 assert.equal((await app.request('/publicacion/qr',get(a.cookie))).response.status,404);assert.equal((await app.request('/pagos/opciones',get(a.cookie))).body.disponible,false);
 assert.equal((await app.request('/anuncios/3/checkout',jsonRequest({},a.cookie))).response.status,503);
 assert.equal((await app.request('/anuncios/1/contacto',get(a.cookie))).response.status,409);assert.equal((await app.request('/auth/registro',jsonRequest({},a.cookie))).response.status,409);
 assert.equal((await app.request('/auth/opciones',get(a.cookie))).body.correoDisponible,false);
 assert.equal((await app.request('/publicacion/qr')).response.status,200);
 const forged=await app.request('/admin/resumen',get(a.cookie.replace(/avisosur_admin_demo=[a-f0-9]+/,'avisosur_admin_demo=000000000000000000000000000000000000000000000000')));assert.equal(forged.response.status,401);
});

test('Cerrar sesión invalida la demo y un nuevo acceso restaura los datos ficticios',async t=>{
 const app=await isolatedApp(t,settings),a=await login(app);assert.equal(a.response.status,200,JSON.stringify(a.body));
 await app.request('/admin/planes/1',jsonRequest({precio:19},a.cookie,'PATCH'));
 const logout=await app.request('/auth/logout',jsonRequest({},a.cookie));assert.equal(logout.response.status,200);assert.match(logout.response.headers.getSetCookie().join('\n'),/avisosur_admin_demo=;/);
 assert.equal((await app.request('/auth/me',get(a.cookie))).body.usuario,null);assert.equal((await app.request('/admin/resumen',get(a.cookie))).response.status,401);
 const b=await login(app);assert.equal(b.response.status,200,JSON.stringify(b.body));assert.equal((await app.request('/admin/planes',get(b.cookie))).body.find(p=>p.id===1).precio,5);
});

test('La entrada demo conserva protección de origen y cookie segura en producción',async t=>{
 const app=await isolatedApp(t,{...settings,secureCookie:true});
 const blocked=await app.request('/auth/login',{...jsonRequest({identificador:'demo',password:PASSWORD}),headers:{'Content-Type':'application/json',Origin:'https://otro-sitio.invalid'}});assert.equal(blocked.response.status,403);
 const a=await login(app);assert.equal(a.response.status,200,JSON.stringify(a.body));assert(a.response.headers.getSetCookie().filter(s=>s.startsWith('avisosur_admin_demo=')).every(s=>s.includes('Secure;')));
});
