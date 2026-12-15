import test from 'node:test';
import assert from 'node:assert/strict';
import {isolatedApp,jsonRequest} from './support.mjs';
import {publicationValidity} from '../src/publication-validity.mjs';
import {migratePublicationHistory} from '../src/publication-history.mjs';
const DAY=86400000,ROOT='/admin/control-publicaciones';

test('Vigencia: calcula días con UTC, mantiene el último día y respeta bajas y solicitudes pendientes',()=>{
  const start=Date.parse('2026-12-05T02:00:00Z'),end=start+20*DAY;
  const ad={fecha_aprobacion:new Date(start).toISOString(),fecha_vencimiento:new Date(end).toISOString(),estado:'activo',moderacion:'aprobado',dias_vigencia:20};
  assert.equal(publicationValidity(ad,start+11*DAY).diasRestantes,9);
  assert.equal(publicationValidity(ad,end-60000).diasRestantes,1);
  assert.equal(publicationValidity(ad,end-60000).horasRestantes,1);
  assert.equal(publicationValidity(ad,end).estado,'vencido');
  assert.equal(publicationValidity(ad,end).diasRestantes,0);
  assert.equal(publicationValidity(ad,start+17*DAY).estado,'por_vencer');
  assert.equal(publicationValidity({...ad,estado:'dado_de_baja'},start+DAY).estado,'retirado');
  const pending=publicationValidity({dias_vigencia:7,moderacion:'pendiente'},start);assert.equal(pending.diasRestantes,null);assert.equal(pending.estado,'sin_iniciar');
  assert.equal(publicationValidity({...ad,fecha_vencimiento:ad.fecha_aprobacion},start).porcentaje,0);
});

async function setup(t){
  const app=await isolatedApp(t),admin=await app.admin(),user=await app.register('control-publicaciones');
  const paid=await app.publish(user.cookie,{titulo:'Anuncio pagado de prueba aislada'});
  const free=await app.listing(admin.cookie,{titulo:'=HYPERLINK("<script>alert(1)</script>")'});assert.equal(free.response.status,201);
  const now=Date.now(),start=new Date(now-10*DAY).toISOString(),end=new Date(now+10*DAY).toISOString();
  await app.db.run("UPDATE anuncios SET fuente='tablon_fisico',publicacion_cortesia=1,monto_publicacion_centimos=0,moderacion='aprobado',fecha_aprobacion=?,fecha_vencimiento=?,dias_vigencia=20 WHERE id=?",start,end,free.body.id);
  await migratePublicationHistory(app.db);
  const pending=await app.listing(user.cookie,{titulo:'Solicitud pendiente de revisión'});
  return {app,admin,user,paid,free:free.body,pending:pending.body};
}

test('El control exige administración y separa cobros reales, cortesías y publicaciones sin iniciar',async t=>{
  const {app,admin,user,free,pending}=await setup(t);
  for(const endpoint of [ROOT,ROOT+'/exportar',ROOT+'/'+free.id,ROOT+'/'+free.id+'/simulacion']){
    assert.equal((await app.request(endpoint)).response.status,401);
    assert.equal((await app.request(endpoint,{headers:{Cookie:user.cookie}})).response.status,403);
  }
  const result=await app.request(ROOT,{headers:{Cookie:admin.cookie}});assert.equal(result.response.status,200,JSON.stringify(result.body));
  assert.equal(result.body.resumen.cortesias,1);assert.equal(result.body.resumen.importeReal,5);assert.equal(result.body.resumen.simulaciones,0);
  assert.equal(result.body.anuncios.find(a=>a.id===free.id).cobro,'cortesia');
  assert.equal(result.body.anuncios.find(a=>a.id===free.id).vigencia.diasRestantes,10);
  assert.equal(result.body.anuncios.find(a=>a.id===pending.id).vigencia.estado,'sin_iniciar');
  assert.equal((await app.request(ROOT+'?vigencia=no-valido',{headers:{Cookie:admin.cookie}})).response.status,422);
  const filtered=await app.request(ROOT+'?cobro=cortesia',{headers:{Cookie:admin.cookie}});assert.equal(filtered.body.total,1);
});

test('Doble clic en pruebas genera una constancia por anuncio y conserva pagos, ingresos y fechas',async t=>{
  const {app,admin,user,free}=await setup(t);
  const before=await app.db.all('SELECT * FROM anuncios ORDER BY id');
  const body={importe:'5',confirmarSimulacion:true,todosPublicados:true,tipo:'real',estado_pago:'confirmado'};
  assert.equal((await app.request(ROOT+'/simulaciones',jsonRequest(body,user.cookie))).response.status,403);
  assert.equal((await app.request(ROOT+'/simulaciones',jsonRequest({...body,confirmarSimulacion:false},admin.cookie))).response.status,422);
  assert.equal((await app.request(ROOT+'/simulaciones',jsonRequest({...body,importe:'-5'},admin.cookie))).response.status,422);
  const results=await Promise.all([app.request(ROOT+'/simulaciones',jsonRequest(body,admin.cookie)),app.request(ROOT+'/simulaciones',jsonRequest(body,admin.cookie))]);
  assert(results.every(r=>r.response.status===200),JSON.stringify(results.map(r=>r.body)));assert.equal(results.reduce((s,r)=>s+r.body.creados,0),2);
  assert.deepEqual(await app.db.all('SELECT * FROM anuncios ORDER BY id'),before);
  const data=(await app.request(ROOT,{headers:{Cookie:admin.cookie}})).body;
  assert.equal(data.resumen.importeReal,5);assert.equal(data.resumen.simulaciones,2);assert.equal(data.resumen.importeSimulado,10);
  assert.equal(data.anuncios.find(a=>a.id===free.id).cobro,'cortesia');
  const detail=(await app.request(ROOT+'/'+free.id,{headers:{Cookie:admin.cookie}})).body;
  assert(detail.historial.some(e=>e.tipo==='simulado'&&e.evento==='pago_simulado'));
  assert.equal(detail.historial.filter(e=>e.tipo==='real').length,0);
});

test('Las constancias de prueba son privadas, se identifican como simulación y escapan el texto del anuncio',async t=>{
  const {app,admin,free}=await setup(t);
  await app.request(ROOT+'/simulaciones',jsonRequest({importe:'5',confirmarSimulacion:true,todosPublicados:true},admin.cookie));
  const html=await app.request(ROOT+'/'+free.id+'/simulacion',{headers:{Cookie:admin.cookie}});
  assert.equal(html.response.status,200);assert.match(html.response.headers.get('cache-control'),/no-store/);
  assert.match(html.body,/SIMULACIÓN — SIN TRANSFERENCIA DE DINERO/);assert.match(html.body,/No es un comprobante bancario/);
  assert.doesNotMatch(html.body,/<script>alert/);assert.match(html.body,/&lt;script&gt;/);assert.match(html.body,/SIM-/);
  const csv=await app.request(ROOT+'/exportar',{headers:{Cookie:admin.cookie}});assert.equal(csv.response.status,200);
  assert.match(csv.body,/Referencia SIMULADA/);assert.match(csv.body,/"'=HYPERLINK/);
});

test('Historial sobrevive reinicios sin duplicar confirmaciones y el vencimiento se muestra automáticamente',async t=>{
  const {app,admin,paid}=await setup(t);
  const before=Number((await app.db.get("SELECT COUNT(*) n FROM historial_publicaciones WHERE anuncio_id=? AND evento='pago_confirmado'",paid.id)).n);
  await app.restart();await app.restart();
  assert.equal(Number((await app.db.get("SELECT COUNT(*) n FROM historial_publicaciones WHERE anuncio_id=? AND evento='pago_confirmado'",paid.id)).n),before);
  await app.db.run('UPDATE anuncios SET fecha_aprobacion=?,fecha_vencimiento=? WHERE id=?',new Date(Date.now()-8*DAY).toISOString(),new Date(Date.now()-DAY).toISOString(),paid.id);
  const detail=(await app.request(ROOT+'/'+paid.id,{headers:{Cookie:admin.cookie}})).body;
  assert.equal(detail.anuncio.vigencia.estado,'vencido');assert.equal(detail.anuncio.vigencia.diasRestantes,0);
  assert(detail.historial.some(e=>e.evento==='vencimiento'));assert.equal((await app.request('/anuncios/'+paid.id)).response.status,404);
});

test('Aprobar una cortesía ya publicada no inventa un pago ni modifica su vencimiento',async t=>{
  const {app,admin,free}=await setup(t);const before=await app.db.get('SELECT * FROM anuncios WHERE id=?',free.id);
  const response=await app.approve(admin.cookie,free.id);assert.equal(response.response.status,200);
  const after=await app.db.get('SELECT * FROM anuncios WHERE id=?',free.id);assert.equal(after.estado_pago,'pendiente');assert.equal(after.fecha_vencimiento,before.fecha_vencimiento);
  assert.equal(Number((await app.db.get("SELECT COUNT(*) n FROM historial_publicaciones WHERE anuncio_id=? AND evento='pago_confirmado'",free.id)).n),0);
});

test('La renovación enlaza las dos solicitudes y conserva las fechas del anuncio anterior',async t=>{
  const {app,admin,user,paid}=await setup(t),start=new Date(Date.now()-8*DAY).toISOString(),end=new Date(Date.now()-DAY).toISOString();
  await app.db.run('UPDATE anuncios SET fecha_aprobacion=?,fecha_vencimiento=? WHERE id=?',start,end,paid.id);
  const renewed=await app.request('/anuncios/'+paid.id+'/renovar',jsonRequest({planId:1},user.cookie));assert.equal(renewed.response.status,201,JSON.stringify(renewed.body));
  const previous=(await app.request(ROOT+'/'+paid.id,{headers:{Cookie:admin.cookie}})).body;
  const next=(await app.request(ROOT+'/'+renewed.body.id,{headers:{Cookie:admin.cookie}})).body;
  assert(previous.historial.some(e=>e.evento==='renovacion_solicitada'&&e.detalle.includes('#'+renewed.body.id)));
  assert(next.historial.some(e=>e.evento==='solicitud'&&e.detalle.includes('#'+paid.id)));
  assert.equal(previous.anuncio.vigencia.vencimiento,end);assert.equal(next.anuncio.vigencia.estado,'sin_iniciar');
  assert.equal(next.historial.find(e=>e.evento==='solicitud').dias,7);
});

for(const live of [false,true])test(`La confirmación de Mercado Pago conserva el modo ${live?'real':'prueba'} sin duplicar ingresos`,async t=>{
  let external='',state='approved';const id=live?'991':'992';
  const app=await isolatedApp(t,{appOrigin:'https://avisosur-test.example',mpAccessToken:'token-fixture',mpCollectorId:'123',mpLive:live,mpWebhookSecret:'',paymentRequest:async(url,options)=>{
    const payment={id,status:state,currency_id:'PEN',transaction_amount:5,live_mode:live,collector_id:123,external_reference:external};
    if(url==='/users/me')return {id:123,site_id:'MPE',tags:live?[]:['test_user']};
    if(url==='/checkout/preferences'){external=JSON.parse(options.body).external_reference;return {id:'preferencia-fixture',init_point:'https://www.mercadopago.com.pe/checkout/fixture'};}
    if(url.startsWith('/v1/payments/search'))return {results:[payment]};
    if(url.startsWith('/v1/payments/'))return payment;
    throw new Error('Petición inesperada: '+url);
  }});
  const user=await app.register('mp-control-'+live),admin=await app.admin(),ad=await app.listing(user.cookie);
  assert.equal((await app.request('/anuncios/'+ad.body.id+'/checkout',jsonRequest({},user.cookie))).response.status,200);
  for(let i=0;i<2;i++)assert.equal((await app.request('/anuncios/'+ad.body.id+'/pagos/sincronizar',jsonRequest({},user.cookie))).response.status,200);
  const data=(await app.request(ROOT,{headers:{Cookie:admin.cookie}})).body;
  assert.equal(data.resumen.importeReal,live?5:0);
  const events=await app.db.all("SELECT * FROM historial_publicaciones WHERE anuncio_id=? AND evento='pago_confirmado'",ad.body.id);
  assert.equal(events.length,1);assert.equal(events[0].tipo,live?'real':'simulado');
  await app.restart();const after=(await app.request(ROOT,{headers:{Cookie:admin.cookie}})).body;assert.equal(after.resumen.importeReal,live?5:0);
  state='refunded';
  for(let i=0;i<2;i++)assert.equal((await app.request('/anuncios/'+ad.body.id+'/pagos/sincronizar',jsonRequest({},user.cookie))).response.status,200);
  const reversed=(await app.request(ROOT,{headers:{Cookie:admin.cookie}})).body;assert.equal(reversed.resumen.importeReal,0);
  assert.equal(Number((await app.db.get("SELECT COUNT(*) n FROM historial_publicaciones WHERE anuncio_id=? AND evento='pago_revertido'",ad.body.id)).n),1);
});
