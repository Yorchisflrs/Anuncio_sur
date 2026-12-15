import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {ApiError} from './validation.mjs';
import {getListing} from './listings.mjs';
import {audit} from './account-security.mjs';
import {posterFingerprint} from './tablon-classifier.mjs';
import {recordPublicationEvent} from './publication-history.mjs';
import {publicationValidity} from './publication-validity.mjs';

export const BOARD_DAYS=20;
const ignore=db=>db.kind==='mysql'?'INSERT IGNORE':'INSERT OR IGNORE';
const privateFolder=config=>path.join(config.privateUploadDir||path.join(config.uploadDir,'.privado'),'importaciones');
export function validateBoardData(input) {
  const data=Object.fromEntries(['titulo','descripcion','categoriaId','subcategoria','precio','precioTexto','zona','direccion','referencia','contacto','tipoOperacion'].map(k=>[k,String(input?.[k]??'').trim()]));
  if(data.titulo.length<5||data.titulo.length>100||!data.descripcion||data.descripcion.length>3000)throw new ApiError(422,'Revisa el título y la descripción del aviso.');
  if(!/^9\d{8}$/.test(data.contacto))throw new ApiError(422,'El celular debe leerse con claridad y tener nueve dígitos. No se publica un contacto supuesto.');
  if(!Number.isSafeInteger(Number(data.categoriaId))||Number(data.categoriaId)<1)throw new ApiError(422,'Selecciona una categoría.');
  if(data.precio&&(!/^\d+(\.\d{1,2})?$/.test(data.precio)||Number(data.precio)<=0||Number(data.precio)>99999999.99))throw new ApiError(422,'Revisa el importe; si no figura en el papel, déjalo vacío.');
  if(data.precioTexto.length>120||data.direccion.length>200||data.referencia.length>300||data.zona.length>100)throw new ApiError(422,'Uno de los datos excede el tamaño permitido.');
  if(!data.zona)data.zona='Ubicación por confirmar';
  if(!['venta','alquiler'].includes(data.tipoOperacion))data.tipoOperacion='venta';
  return data;
}

/** Publicación administrativa explícita, sin crear pagos ni atribuir una venta al titular del teléfono. */
export async function publishBoardDraft(db,config,draftId,actor) {
  if(actor?.rol!=='admin')throw new ApiError(403,'Solo administración puede publicar avisos del tablón sin cobro.');
  const draft=await db.get('SELECT b.*,i.foto,i.origen FROM borradores_foto b JOIN importaciones i ON i.id=b.importacion_id WHERE b.id=?',draftId);
  if(!draft)throw new ApiError(404,'No encontramos este borrador.');
  if(draft.anuncio_id)return {id:Number(draft.anuncio_id),duplicado:true};
  if(draft.estado_revision!=='revisado')throw new ApiError(422,'Revisa y confirma el texto, contacto y recorte antes de publicar.');
  const data=validateBoardData(JSON.parse(draft.datos));
  const category=await db.get('SELECT id,subcategorias FROM categorias WHERE id=? AND activa=1',Number(data.categoriaId));
  if(!category)throw new ApiError(422,'La categoría no está activa.');
  const subs=typeof category.subcategorias==='string'?JSON.parse(category.subcategorias):category.subcategorias;
  if(data.subcategoria&&!subs.includes(data.subcategoria))throw new ApiError(422,'La subcategoría no corresponde a la categoría.');
  const photo=path.resolve(privateFolder(config),draft.foto);
  if(path.dirname(photo)!==path.resolve(privateFolder(config)))throw new ApiError(422,'Fotografía de origen no válida.');
  const rectangle=JSON.parse(draft.recorte);
  const name=randomUUID()+'.webp',output=path.join(config.uploadDir,name);
  await fs.mkdir(config.uploadDir,{recursive:true});
  await sharp(photo).extract(rectangle).resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).webp({quality:92}).toFile(output);
  const fingerprint=posterFingerprint(data);
  let result;
  try{
    result=await db.transaction(async tx=>{
      const now=new Date().toISOString();
      // Reservar la huella antes de insertar el anuncio impide duplicados entre administradores y dobles clics.
      await tx.run(`${ignore(tx)} INTO publicaciones_tablon(huella,borrador_id,creado) VALUES(?,?,?)`,fingerprint,draft.id,now);
      const reservation=await tx.get('SELECT anuncio_id FROM publicaciones_tablon WHERE huella=?'+(tx.kind==='mysql'?' FOR UPDATE':''),fingerprint);
      if(reservation.anuncio_id){await tx.run("UPDATE borradores_foto SET anuncio_id=?,estado_revision='duplicado' WHERE id=?",reservation.anuncio_id,draft.id);return {id:Number(reservation.anuncio_id),duplicado:true};}
      const priceCol=tx.kind==='mysql'?'precio':'precio_centimos';
      // La columna heredada exige un positivo. El céntimo técnico nunca se publica:
      // precio_indicado=0 se serializa como null y queda fuera de filtros de importe.
      const known=Boolean(data.precio),internalPrice=known?(tx.kind==='mysql'?Number(data.precio).toFixed(2):Math.round(Number(data.precio)*100)):(tx.kind==='mysql'?'0.01':1);
      const expires=new Date(Date.now()+BOARD_DAYS*86400000).toISOString();
      const created=await tx.run(`INSERT INTO anuncios(usuario_id,titulo,descripcion,${priceCol},categoria_id,subcategoria,zona,tipo_operacion,direccion,referencia,contacto,fecha_publicacion,estado,moderacion,estado_pago,plan_id,dias_vigencia,dias_promocion,monto_publicacion_centimos,bono_primer_snapshot,destacado,fecha_aprobacion,fecha_vencimiento,fuente,precio_indicado,precio_texto,imagen_ilustrativa,publicacion_cortesia) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'activo','aprobado','pendiente',1,20,0,0,0,0,?,?, 'tablon_fisico',?,?,0,1)`,actor.id,data.titulo,data.descripcion,internalPrice,Number(data.categoriaId),data.subcategoria,data.zona,data.tipoOperacion,data.direccion,data.referencia,data.contacto,now,now,expires,Number(known),data.precioTexto||(known?'S/ '+data.precio:'A consultar'));
      const id=Number(created.lastInsertRowid);
      const stored=JSON.parse(draft.datos);
      const illustration=typeof stored.imagenIlustrativa==='string'&&/^\/images\/(?:catalogo|tablones)\/[a-zA-Z0-9_.-]+\.webp$/.test(stored.imagenIlustrativa)?stored.imagenIlustrativa:'';
      if(illustration){await tx.run('INSERT INTO fotos(anuncio_id,archivo,orden,fecha_subida) VALUES(?,?,0,?)',id,illustration,now);await tx.run('UPDATE anuncios SET imagen_ilustrativa=1 WHERE id=?',id);}
      await tx.run('INSERT INTO fotos(anuncio_id,archivo,orden,fecha_subida) VALUES(?,?,?,?)',id,'/uploads/'+name,illustration?1:0,now);
      await tx.run('UPDATE publicaciones_tablon SET anuncio_id=? WHERE huella=?',id,fingerprint);
      await tx.run("UPDATE borradores_foto SET anuncio_id=?,estado_revision='publicado' WHERE id=?",id,draft.id);
      await tx.run('INSERT INTO historial_tablon(id,anuncio_id,usuario_id,evento,simulado,detalle,creado) VALUES(?,?,?,\'publicado\',0,?,?)',randomUUID(),id,actor.id,`Importado de ${draft.origen}. Publicación administrativa gratuita durante 20 días; no se registró ningún cobro.`,now);
      await audit(tx,actor.id,'tablon.publicar',id);
      await recordPublicationEvent(tx,id,'publicado',{actorId:actor.id,tipo:'cortesia',fecha:now,detalle:'Publicación administrativa de cortesía por 20 días. No se recibió ni se registró un cobro.'});
      return {id,duplicado:false};
    });
    if(result.duplicado)await fs.unlink(output).catch(()=>{});
  }catch(error){await fs.unlink(output).catch(()=>{});throw error;}
  return result;
}

export function registerBoardAdmin(app,db,auth,config) {
  app.get('/api/admin/tablones/borradores/:id/recorte',auth.requireAdmin,async(req,res)=>{
    const row=await db.get('SELECT b.recorte,i.foto FROM borradores_foto b JOIN importaciones i ON i.id=b.importacion_id WHERE b.id=?',req.params.id);
    if(!row)throw new ApiError(404,'No encontramos ese recorte.');
    const file=path.resolve(privateFolder(config),row.foto);
    if(path.dirname(file)!==path.resolve(privateFolder(config)))throw new ApiError(404,'Fotografía no válida.');
    const buffer=await sharp(file).extract(JSON.parse(row.recorte)).resize({width:1000,height:1200,fit:'inside',withoutEnlargement:true}).webp({quality:92}).toBuffer();
    res.type('image/webp').send(buffer);
  });
  app.get('/api/admin/tablones',auth.requireAdmin,async(_req,res)=>{
    const drafts=await db.all('SELECT b.*,i.origen,a.fecha_aprobacion,a.fecha_vencimiento,a.estado AS estado_anuncio,a.moderacion,a.dias_vigencia,a.dias_promocion FROM borradores_foto b JOIN importaciones i ON i.id=b.importacion_id LEFT JOIN anuncios a ON a.id=b.anuncio_id ORDER BY b.creado DESC,b.id');
    const history=await db.all('SELECT h.*,a.titulo,a.estado,a.fecha_vencimiento FROM historial_tablon h JOIN anuncios a ON a.id=h.anuncio_id ORDER BY h.creado DESC LIMIT 1000');
    const summary={detectados:drafts.length,pendientes:0,revisados:0,publicados:0,duplicados:0,descartados:0,resueltosReales:0,simulaciones:0};
    for(const d of drafts){const key=({pendiente:'pendientes',revisado:'revisados',publicado:'publicados',duplicado:'duplicados',descartado:'descartados'})[d.estado_revision]||'pendientes';summary[key]++;}
    summary.resueltosReales=history.filter(h=>h.evento==='resuelto'&&!Number(h.simulado)).length;
    summary.simulaciones=history.filter(h=>Number(h.simulado)).length;
    res.json({resumen:summary,borradores:drafts.map(d=>({id:d.id,importacionId:d.importacion_id,origen:d.origen,datos:JSON.parse(d.datos),recorte:JSON.parse(d.recorte),estado:d.estado_revision,nota:d.nota_revision,anuncioId:d.anuncio_id,vigencia:d.anuncio_id?publicationValidity({...d,estado:d.estado_anuncio}):null})),historial:history.map(h=>({id:h.id,anuncioId:h.anuncio_id,titulo:h.titulo,evento:h.evento,simulado:Boolean(Number(h.simulado)),detalle:h.detalle,creado:h.creado,estado:h.estado,vencimiento:h.fecha_vencimiento}))});
  });
  app.put('/api/admin/tablones/borradores/:id',auth.requireAdmin,async(req,res)=>{
    const row=await db.get('SELECT * FROM borradores_foto WHERE id=?',req.params.id);
    if(!row)throw new ApiError(404,'Borrador inexistente.');
    if(row.anuncio_id)throw new ApiError(409,'Este borrador ya tiene publicación.');
    const state=req.body?.estado||'pendiente';
    if(!['pendiente','revisado','descartado'].includes(state))throw new ApiError(422,'Estado de revisión no válido.');
    const data=state==='revisado'?validateBoardData(req.body?.datos):req.body?.datos;
    if(!data||typeof data!=='object'||JSON.stringify(data).length>18000)throw new ApiError(422,'Datos de borrador no válidos.');
    if(state==='revisado'&&(req.body?.revisado!==true||req.body?.recorteRevisado!==true))throw new ApiError(422,'Confirma que revisaste los datos y que el recorte contiene un solo aviso.');
    const old=JSON.parse(row.datos);
    if(typeof old.imagenIlustrativa==='string')data.imagenIlustrativa=old.imagenIlustrativa;
    await db.run('UPDATE borradores_foto SET datos=?,estado_revision=?,nota_revision=? WHERE id=?',JSON.stringify(data),state,String(req.body?.nota||'').slice(0,1000),row.id);
    res.json({message:'Revisión guardada.'});
  });
  app.post('/api/admin/tablones/publicar',auth.requireAdmin,async(req,res)=>{
    if(!Array.isArray(req.body?.ids))throw new ApiError(422,'Selecciona los borradores revisados.');
    const ids=[...new Set(req.body.ids)];
    if(!ids.length||ids.length>300||ids.some(id=>typeof id!=='string'||id.length>64))throw new ApiError(422,'Selecciona entre 1 y 300 borradores revisados.');
    const results=[];
    for(const id of ids){try{results.push({borradorId:id,...await publishBoardDraft(db,config,id,req.user)});}catch(e){if(!(e instanceof ApiError))throw e;results.push({borradorId:id,error:e.message});}}
    res.json({resultados:results,dias:BOARD_DAYS,message:'Cada resultado indica si se publicó, ya existía o necesita corrección.'});
  });
  app.post('/api/admin/tablones/:id/resolver',auth.requireAdmin,async(req,res)=>{
    const id=Number(req.params.id),detail=String(req.body?.detalle||'').trim();
    if(!Number.isSafeInteger(id)||id<1||detail.length<8||detail.length>1000||req.body?.confirmadoPorTitular!==true)throw new ApiError(422,'Confirma el resultado con el anunciante y registra cómo lo verificaste.');
    await db.transaction(async tx=>{
      const ad=await tx.get('SELECT id,fuente FROM anuncios WHERE id=?'+(tx.kind==='mysql'?' FOR UPDATE':''),id);
      if(!ad||ad.fuente!=='tablon_fisico')throw new ApiError(404,'No encontramos ese aviso del tablón.');
      await tx.run("UPDATE anuncios SET estado='dado_de_baja' WHERE id=?",id);
      await tx.run(`${ignore(tx)} INTO historial_tablon(id,anuncio_id,usuario_id,evento,simulado,detalle,creado) VALUES(?,?,?,'resuelto',0,?,?)`,randomUUID(),id,req.user.id,detail,new Date().toISOString());
      await audit(tx,req.user.id,'tablon.resuelto',id);
      await recordPublicationEvent(tx,id,'retirado',{actorId:req.user.id,clave:'retirado:'+id,detalle:'Resultado confirmado por el anunciante: '+detail});
    });
    res.json({message:'Resultado real registrado. El aviso dejó de mostrarse y conserva su historial.'});
  });
  app.post('/api/admin/tablones/simulaciones',auth.requireAdmin,async(req,res)=>{
    if(req.body?.confirmarSimulacion!==true)throw new ApiError(422,'Confirma que son ejemplos simulados y no resultados reales.');
    const existing=Number((await db.get('SELECT COUNT(*) AS n FROM historial_tablon WHERE simulado=1')).n);
    const rows=await db.all("SELECT id FROM anuncios WHERE fuente='tablon_fisico' AND publicacion_cortesia=1 AND id NOT IN(SELECT anuncio_id FROM historial_tablon WHERE simulado=1) ORDER BY id LIMIT "+Math.max(0,10-existing));
    for(const row of rows)await db.run(`${ignore(db)} INTO historial_tablon(id,anuncio_id,usuario_id,evento,simulado,detalle,creado) VALUES(?,?,?,'resuelto',1,?,?)`,randomUUID(),row.id,req.user.id,'SIMULACIÓN ACADÉMICA: ejemplo de aviso atendido. No acredita una llamada, contratación ni venta; no retira el aviso real.',new Date().toISOString());
    res.json({message:'Ejemplos simulados guardados por separado; no se modificaron anuncios ni resultados reales.',simulaciones:existing+rows.length});
  });
}
