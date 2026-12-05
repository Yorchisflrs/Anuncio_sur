import test from 'node:test';
import assert from 'node:assert/strict';
import {isolatedApp,jsonRequest,testPicture} from './support.mjs';
import {classifyPoster,posterPhones} from '../src/tablon-classifier.mjs';

async function fixture(t, text='Se necesita ayudante de cocina\nCelular 900000003') {
  const app=await isolatedApp(t,{recognizePhoto:async()=>[{text,confidence:90}]});
  const admin=await app.admin();
  async function draft(){
    const form=new FormData(); form.append('foto',new Blob([await testPicture()],{type:'image/png'}),'aviso.png'); form.append('origen','Tablón sintético para prueba aislada');
    const upload=await app.request('/importaciones',{method:'POST',headers:{Cookie:admin.cookie},body:form});assert.equal(upload.response.status,201,JSON.stringify(upload.body));
    const page=await app.request('/admin/tablones',{headers:{Cookie:admin.cookie}});
    return page.body.borradores.find(d=>d.importacionId===upload.body.id);
  }
  const d=await draft();
  const review=id=>app.request('/admin/tablones/borradores/'+id,jsonRequest({datos:d.datos,estado:'revisado',revisado:true,recorteRevisado:true},admin.cookie,'PUT'));
  const publish=ids=>app.request('/admin/tablones/publicar',jsonRequest({ids},admin.cookie));
  return {app,admin,d,draft,review,publish};
}
test('Clasifica por intención y conserva contactos sin adivinar dígitos',()=>{
  assert.equal(classifyPoster('Necesito ayudante de cocina',[]).categoriaSugerida,'Empleos');
  assert.equal(classifyPoster('Maestro albañil realiza encofrado y tarrajeo',[]).categoriaSugerida,'Servicios');
  assert.equal(classifyPoster('Alquilo cuarto para estudiante',[]).subcategoria,'Habitaciones');
  assert.equal(classifyPoster('Alquilo habitaciones para estudiantes en Jr. Los Incas, manzana B, lote 34',[]).subcategoria,'Habitaciones');
  assert.equal(classifyPoster('Alquiler de departamento de dos habitaciones',[]).subcategoria,'Departamentos');
  assert.equal(classifyPoster('Vendo lote con casa interior',[]).subcategoria,'Terrenos');
  assert.equal(classifyPoster('Se traspasa stand de alquiler de vestidos',[]).subcategoria,'Traspasos');
  assert.equal(classifyPoster('Restaurante en Puno, Jr. Arequipa 644',[]).zona,'Puno');
  assert.equal(classifyPoster('Alquilo cuarto en Jr. Lima 106',[]).zona,'');
  assert.equal(classifyPoster('Necesito niñera para ciudad de Arequipa',[]).zona,'Arequipa');
  assert.equal(classifyPoster('Necesito ayudante. Sueldo: S/ 1300. Cel. 900000003',[]).precioTexto,'S/ 1300');
  assert.deepEqual(posterPhones('Cel. +51 900 000 003 y 900000004; dato incompleto 9000000'),['900000003','900000004']);
});
test('Solo admin publica, exige revisión y conserva el precio desconocido sin fingir cobro',async t=>{
  const {app,admin,d,review,publish}=await fixture(t);
  const user=await app.register('lector-tablon');
  assert.equal((await app.request('/admin/tablones')).response.status,401);
  assert.equal((await app.request('/admin/tablones',{headers:{Cookie:user.cookie}})).response.status,403);
  assert.equal((await app.request('/admin/tablones/publicar',jsonRequest({ids:[d.id]},user.cookie))).response.status,403);
  assert((await publish([d.id])).body.resultados[0].error);
  assert.equal((await review(d.id)).response.status,200);
  const result=await publish([d.id]);assert.equal(result.response.status,200,JSON.stringify(result.body));
  const id=result.body.resultados[0].id;assert(id,JSON.stringify(result.body));
  const detail=await app.request('/anuncios/'+id);assert.equal(detail.response.status,200,JSON.stringify(detail.body));
  assert.equal(detail.body.precio,null);assert.equal(detail.body.publicacionCortesia,true);
  assert.equal(detail.body.estadoPago,'pendiente');assert.equal(detail.body.montoPublicacion,0);
  assert.equal(detail.body.vendedor.nombre,'Tablón del Mercado Central');
  assert.equal(Math.round((Date.parse(detail.body.fechaVencimiento)-Date.parse(detail.body.fechaPublicacion))/86400000),20);
  assert.equal((await app.request('/anuncios?min=1')).body.total,0);
  assert.equal((await app.request('/anuncios')).body.total,1);
  const paymentCount=await app.db.get('SELECT COUNT(*) n FROM ordenes_pago');assert.equal(Number(paymentCount.n),0);
  const row=await app.db.get('SELECT estado_pago,publicacion_cortesia FROM anuncios WHERE id=?',id);assert.equal(row.estado_pago,'pendiente');
  assert.equal((await app.request('/admin/tablones/borradores/'+d.id+'/recorte',{headers:{Cookie:admin.cookie}})).response.headers.get('content-type'),'image/webp');
});
test('Publicación concurrente y segunda foto idéntica no duplican anuncios',async t=>{
  const {app,d,draft,review,publish}=await fixture(t);await review(d.id);
  const results=await Promise.all([publish([d.id]),publish([d.id])]);
  assert(results.every(r=>r.body.resultados[0].id),JSON.stringify(results));
  assert.equal(results[0].body.resultados[0].id,results[1].body.resultados[0].id);
  const other=await draft();await review(other.id);
  const again=await publish([other.id]);assert.equal(again.body.resultados[0].duplicado,true);
  assert.equal((await app.request('/anuncios')).body.total,1);
});
test('Simulación no retira avisos ni registra resultados reales; cierre exige confirmación del titular',async t=>{
  const {app,admin,d,review,publish}=await fixture(t);await review(d.id);const id=(await publish([d.id])).body.resultados[0].id;
  const simulate=()=>app.request('/admin/tablones/simulaciones',jsonRequest({confirmarSimulacion:true},admin.cookie));
  assert.equal((await simulate()).body.simulaciones,1);assert.equal((await simulate()).body.simulaciones,1);
  assert.equal((await app.request('/anuncios/'+id)).response.status,200);
  let page=(await app.request('/admin/tablones',{headers:{Cookie:admin.cookie}})).body;
  assert.equal(page.resumen.resueltosReales,0);assert.equal(page.resumen.simulaciones,1);
  const endpoint='/admin/tablones/'+id+'/resolver';
  assert.equal((await app.request(endpoint,jsonRequest({detalle:'Resultado sintético de prueba'},admin.cookie))).response.status,422);
  assert.equal((await app.request(endpoint,jsonRequest({confirmadoPorTitular:true,detalle:'Titular ficticio de esta prueba confirma el resultado'},admin.cookie))).response.status,200);
  assert.equal((await app.request('/anuncios/'+id)).response.status,404);
  page=(await app.request('/admin/tablones',{headers:{Cookie:admin.cookie}})).body;assert.equal(page.resumen.resueltosReales,1);
});
test('Cliente normal no puede inyectar la cortesía administrativa',async t=>{
  const app=await isolatedApp(t),user=await app.register('sin-cortesia');
  const result=await app.listing(user.cookie,{publicacion_cortesia:'1',publicacionCortesia:'true',fuente:'tablon_fisico',estado_pago:'confirmado',moderacion:'aprobado'});
  assert.equal(result.response.status,201);
  const row=await app.db.get('SELECT fuente,publicacion_cortesia,moderacion,estado_pago FROM anuncios WHERE id=?',result.body.id);
  assert.equal(Number(row.publicacion_cortesia),0);assert.equal(row.moderacion,'pendiente');assert.equal(row.estado_pago,'pendiente');
  assert.equal((await app.request('/anuncios')).body.total,0);
});
