import {createHash} from 'node:crypto';
import {ApiError} from './validation.mjs';
import {listingSelect, isPublicRow} from './listings.mjs';
import {publicationValidity} from './publication-validity.mjs';
import {recordPublicationEvent} from './publication-history.mjs';
import {audit} from './account-security.mjs';

const numericId = raw => {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id < 1) throw new ApiError(404,'No encontramos ese anuncio.');
  return id;
};
const amountCents = value => {
  if (!['string','number'].includes(typeof value) || !/^\d+(?:\.\d{1,2})?$/.test(String(value)) || Number(value) <= 0 || Number(value) > 99999) throw new ApiError(422,'Indica un importe de prueba entre S/ 0.01 y S/ 99 999, con hasta dos decimales.');
  return Math.round(Number(value)*100);
};
const normalize = value => String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const eventView = (e,users) => ({id:e.id,evento:e.evento,tipo:e.tipo,monto:Number(e.monto_centimos)/100,referencia:e.referencia,metodo:e.metodo,fecha:e.fecha,
  inicio:e.fecha_aprobacion,vencimiento:e.fecha_vencimiento,dias:Number(e.dias),detalle:e.detalle,recuperado:Boolean(Number(e.recuperado)),administrador:users.get(Number(e.actor_id))||'Registro del sistema'});

export async function readPublicationControl(db,query={},now=Date.now()) {
  const [ads,history,people] = await Promise.all([
    db.all(listingSelect+' ORDER BY a.fecha_publicacion DESC,a.id DESC'),
    db.all('SELECT * FROM historial_publicaciones ORDER BY fecha DESC,creado DESC,id'),
    db.all('SELECT id,nombre FROM usuarios'),
  ]);
  const users = new Map(people.map(u=>[Number(u.id),u.nombre]));
  const byAd = new Map();
  for (const e of history) {const id=Number(e.anuncio_id);if(!byAd.has(id))byAd.set(id,[]);byAd.get(id).push(e);}
  const referenciales = query.referenciales==='1';
  const rows = ads.filter(a=>referenciales||!Number(a.es_demo)).map(ad=>{
    const events=byAd.get(Number(ad.id))||[];
    const payments=events.filter(e=>e.evento==='pago_confirmado');
    const real=payments.find(e=>e.tipo==='real'),previous=payments.find(e=>e.tipo==='registro_previo');
    const test=payments.find(e=>e.tipo==='simulado');
    const example=events.find(e=>e.evento==='pago_simulado'&&e.tipo==='simulado');
    const courtesy=Boolean(Number(ad.publicacion_cortesia));
    const paymentState=Number(ad.es_demo)?'referencial':courtesy?'cortesia':ad.estado_pago==='confirmado'&&test&&!real?'prueba_proveedor':ad.estado_pago;
    return {id:Number(ad.id),titulo:ad.titulo,imagen:ad.imagen,categoria:ad.categoria,fuente:ad.fuente||'propietario',referencial:Boolean(Number(ad.es_demo)),cortesia:courtesy,
      propietario:users.get(Number(ad.usuario_id))||'Cuenta del anunciante',estado:ad.estado,moderacion:ad.moderacion,publico:isPublicRow(ad),
      cobro:paymentState,tarifa:Number(ad.monto_publicacion_centimos)/100,comprobanteUrl:ad.comprobante_archivo?`/api/anuncios/${ad.id}/comprobante`:null,
      referenciaPago:ad.referencia_pago||'',fechaConfirmacion:ad.fecha_confirmacion||null,
      pago:real||previous?eventView(real||previous,users):null,simulacion:example?eventView(example,users):null,
      vigencia:publicationValidity(ad,now),solicitado:ad.fecha_publicacion};
  });
  const rowIds=new Set(rows.map(r=>r.id));
  const realEvents=history.filter(e=>rowIds.has(Number(e.anuncio_id))&&e.tipo==='real'&&['pago_confirmado','pago_revertido'].includes(e.evento));
  const simulations=history.filter(e=>rowIds.has(Number(e.anuncio_id))&&e.tipo==='simulado'&&e.evento==='pago_simulado');
  const previous=history.filter(e=>rowIds.has(Number(e.anuncio_id))&&e.tipo==='registro_previo'&&e.evento==='pago_confirmado');
  const summary={total:rows.length,publicadosHistoricos:rows.filter(r=>r.vigencia.inicio).length,visibles:rows.filter(r=>r.publico).length,
    vigentes:rows.filter(r=>['vigente','por_vencer'].includes(r.vigencia.estado)).length,porVencer:rows.filter(r=>r.vigencia.estado==='por_vencer').length,
    vencidos:rows.filter(r=>r.vigencia.estado==='vencido').length,sinIniciar:rows.filter(r=>r.vigencia.estado==='sin_iniciar').length,
    cortesias:rows.filter(r=>r.cortesia).length,pendientesPago:rows.filter(r=>!r.cortesia&&!r.referencial&&['pendiente','en_revision'].includes(r.cobro)).length,
    cobrosReales:realEvents.filter(e=>e.evento==='pago_confirmado').length,importeReal:realEvents.reduce((sum,e)=>sum+Number(e.monto_centimos),0)/100,
    simulaciones:simulations.length,importeSimulado:simulations.reduce((sum,e)=>sum+Number(e.monto_centimos),0)/100,
    confirmacionesPrevias:previous.length,importeConfirmadoPrevio:previous.reduce((sum,e)=>sum+Number(e.monto_centimos),0)/100};
  const term=normalize(String(query.q||'').slice(0,100));
  const validity=String(query.vigencia||'todos'),payment=String(query.cobro||'todos');
  if(!['todos','vigente','por_vencer','vencido','sin_iniciar','retirado','rechazado'].includes(validity)||!['todos','cortesia','confirmado','pendiente','en_revision','rechazado','referencial','prueba_proveedor','con_simulacion'].includes(payment))throw new ApiError(422,'Selecciona un filtro de vigencia o cobro válido.');
  const filtered=rows.filter(r=>(!term||normalize(`${r.id} ${r.titulo} ${r.propietario} ${r.categoria}`).includes(term))
    &&(validity==='todos'||(validity==='vigente'?['vigente','por_vencer'].includes(r.vigencia.estado):r.vigencia.estado===validity))
    &&(payment==='todos'||(payment==='con_simulacion'?Boolean(r.simulacion):r.cobro===payment)));
  return {rows:filtered,allRows:rows,summary,history,byAd,users,serverNow:new Date(now).toISOString()};
}

export async function createPaymentSimulations(db,actor,{importe,confirmarSimulacion,todosPublicados,ids}={}) {
  if(actor?.rol!=='admin')throw new ApiError(403,'Solo administración puede preparar estas pruebas.');
  if(confirmarSimulacion!==true)throw new ApiError(422,'Confirma que son pruebas sin transferencia de dinero.');
  const cents=amountCents(importe);
  if(todosPublicados!==true&&(!Array.isArray(ids)||!ids.length||ids.length>500||ids.some(id=>!Number.isSafeInteger(id)||id<1)))throw new ApiError(422,'Selecciona anuncios o todos los publicados.');
  const selected=todosPublicados===true?null:new Set(ids);
  return db.transaction(async tx=>{
    const ads=(await tx.all('SELECT * FROM anuncios WHERE es_demo=0 AND fecha_aprobacion IS NOT NULL')).filter(a=>todosPublicados===true||selected.has(Number(a.id)));
    let created=0;
    for(const ad of ads){
      const reference='SIM-'+String(ad.id).padStart(6,'0')+'-'+createHash('sha256').update('aviso-'+ad.id).digest('hex').slice(0,8).toUpperCase();
      if(await recordPublicationEvent(tx,ad.id,'pago_simulado',{ad,actorId:actor.id,tipo:'simulado',montoCentimos:cents,metodo:'Prueba administrativa',referencia:reference,
        clave:'simulacion-pago:'+ad.id,detalle:'SIMULACIÓN DE COBRO. Importe de ejemplo; no acredita una transferencia, no confirma pagos reales y no cambia la vigencia ni el estado del anuncio.'}))created++;
    }
    if(created)await audit(tx,actor.id,'cobros.simulacion',String(created));
    return {creados:created,existentes:ads.length-created,total:ads.length,message:`${created} ejemplos creados y ${ads.length-created} ya existentes. Los ingresos y los pagos reales conservan su estado.`};
  });
}

const escape = s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = value=>new Intl.NumberFormat('es-PE',{style:'currency',currency:'PEN'}).format(value);
const csvCell = value=>{let s=String(value??'');if(/^[\s]*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};

export function registerPublicationControl(app,db,auth) {
  app.get('/api/admin/control-publicaciones',auth.requireAdmin,async(req,res)=>{
    const data=await readPublicationControl(db,req.query);
    const limit=Math.max(1,Math.min(50,Number.parseInt(req.query.limit,10)||20)),pages=Math.max(1,Math.ceil(data.rows.length/limit));
    const page=Math.min(pages,Math.max(1,Number.parseInt(req.query.page,10)||1));
    res.json({anuncios:data.rows.slice((page-1)*limit,page*limit),total:data.rows.length,page,totalPages:pages,resumen:data.summary,ahora:data.serverNow});
  });
  app.get('/api/admin/control-publicaciones/exportar',auth.requireAdmin,async(req,res)=>{
    const data=await readPublicationControl(db,req.query);
    const rows=[['Anuncio','Titulo','Vigencia','Dias restantes','Inicio UTC','Vencimiento UTC','Cobro actual','Tarifa de publicacion PEN','Referencia registrada','Ejemplo SIMULADO PEN','Referencia SIMULADA']];
    for(const r of data.rows)rows.push([r.id,r.titulo,r.vigencia.estado,r.vigencia.diasRestantes,r.vigencia.inicio,r.vigencia.vencimiento,r.cobro,r.tarifa,r.referenciaPago,r.simulacion?.monto,r.simulacion?.referencia]);
    res.set('Cache-Control','private, no-store').attachment('avisosur-control-publicaciones.csv').type('text/csv; charset=utf-8').send('\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n'));
  });
  app.post('/api/admin/control-publicaciones/simulaciones',auth.requireAdmin,async(req,res)=>res.json(await createPaymentSimulations(db,req.user,req.body||{})));
  app.get('/api/admin/control-publicaciones/:id/simulacion',auth.requireAdmin,async(req,res)=>{
    const id=numericId(req.params.id),ad=await db.get('SELECT titulo FROM anuncios WHERE id=?',id);
    const event=await db.get("SELECT * FROM historial_publicaciones WHERE anuncio_id=? AND evento='pago_simulado' AND tipo='simulado'",id);
    if(!ad||!event)throw new ApiError(404,'Este anuncio no tiene constancia de prueba.');
    const date=new Intl.DateTimeFormat('es-PE',{dateStyle:'long',timeStyle:'short',timeZone:'America/Lima'}).format(new Date(event.fecha));
    res.set('Cache-Control','private, no-store').type('html').send(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SIMULACIÓN · AvisoSur #${id}</title>
      <style nonce="${escape(res.locals.cspNonce)}">body{font:18px system-ui;color:#172745;background:#eff3fb;margin:0;padding:32px}main{max-width:650px;margin:auto;padding:40px;background:white;border:2px solid #7885a8;border-radius:20px}h1{font-size:32px}p{line-height:1.6}.badge{font-weight:800;color:#633a98;background:#f0e9ff;padding:16px}dl{display:grid;grid-template-columns:1fr 1fr;gap:16px}dt{font-weight:600}dd{margin:0;overflow-wrap:anywhere}footer{margin-top:32px;border-top:2px dashed #7885a8;padding-top:20px;font-weight:700}@media(max-width:500px){body{padding:12px}main{padding:20px}dl{grid-template-columns:1fr}}@media print{body{background:white;padding:0}main{border:2px solid #333}}</style>
      <main><p>AvisoSur · Control administrativo</p><p class="badge">SIMULACIÓN — SIN TRANSFERENCIA DE DINERO</p><h1>Constancia de prueba de cobro</h1><p>Anuncio #${id}: ${escape(ad.titulo)}</p><dl><dt>Importe de ejemplo</dt><dd>${money(Number(event.monto_centimos)/100)}</dd><dt>Referencia de prueba</dt><dd>${escape(event.referencia)}</dd><dt>Fecha de registro</dt><dd>${escape(date)}</dd><dt>Método</dt><dd>Prueba administrativa</dd><dt>Estado</dt><dd>Ejemplo registrado</dd></dl><footer>No es un comprobante bancario ni acredita un pago recibido. No tiene valor de pago. Los cobros reales se consultan por separado.</footer><p>Puedes imprimir esta constancia desde el menú de tu navegador.</p></main></html>`);
  });
  app.get('/api/admin/control-publicaciones/:id',auth.requireAdmin,async(req,res)=>{
    const id=numericId(req.params.id),data=await readPublicationControl(db,{referenciales:'1'});
    const ad=data.allRows.find(a=>a.id===id);if(!ad)throw new ApiError(404,'No encontramos ese anuncio.');
    const history=(data.byAd.get(id)||[]).map(e=>eventView(e,data.users));
    if(ad.vigencia.vencimiento&&Date.parse(ad.vigencia.vencimiento)<=Date.now())history.unshift({id:'vencimiento-'+id,evento:'vencimiento',tipo:'sistema',monto:0,referencia:'',metodo:'',fecha:ad.vigencia.vencimiento,inicio:ad.vigencia.inicio,vencimiento:ad.vigencia.vencimiento,dias:ad.vigencia.totalDias,detalle:'Vigencia finalizada según la fecha de vencimiento. El catálogo lo excluye automáticamente.',recuperado:false,administrador:'Reloj del sistema'});
    const orders=await db.all('SELECT id,estado,monto_centimos,pago_id,creado,actualizado FROM ordenes_pago WHERE anuncio_id=? ORDER BY creado DESC',id);
    res.json({anuncio:ad,historial:history,intentos:orders.map(o=>({id:o.id,estado:o.estado,importe:Number(o.monto_centimos)/100,pagoId:o.pago_id||null,creado:o.creado,actualizado:o.actualizado})),ahora:data.serverNow});
  });
}
