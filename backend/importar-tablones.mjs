/** Uso: node backend/importar-tablones.mjs --archivo /ruta/manifest-curado.json --admin correo --aplicar [--publicar] [--simulaciones] */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {defaultConfig} from './src/config.mjs';
import {openDatabase} from './src/database.mjs';
import {migrateImprovements} from './src/improvements-schema.mjs';
import {classifyPoster,posterFingerprint} from './src/tablon-classifier.mjs';
import {publishBoardDraft,validateBoardData} from './src/tablon-admin.mjs';
import sharp from 'sharp';

export async function importBoards(db,config,manifest,base,actor,{publish=false,simulations=false}={}) {
  if(actor?.rol!=='admin')throw new Error('La cuenta debe existir y tener rol admin. No se crean cuentas ni se elevan permisos.');
  if(manifest.version!==1||!Array.isArray(manifest.avisos)||!Array.isArray(manifest.fotos)||manifest.dias!==20)throw new Error('Manifiesto de tablones no válido.');
  const folder=path.join(config.privateUploadDir||path.join(config.uploadDir,'.privado'),'importaciones');
  await fs.mkdir(folder,{recursive:true});
  const categories=await db.all('SELECT id,nombre,subcategorias FROM categorias WHERE activa=1');
  const sourceIds=new Map();
  for(const photo of manifest.fotos){
    if(path.basename(photo.archivo)!==photo.archivo)throw new Error('La fotografía debe estar junto al manifiesto.');
    const image=await fs.readFile(path.join(base,photo.archivo)),hash=createHash('sha256').update(image).digest('hex');
    const id='tablon-'+hash.slice(0,40),name=id+'.png';sourceIds.set(photo.id,{id,meta:await sharp(image).metadata()});
    await fs.writeFile(path.join(folder,name),image,{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;});
    const exists=await db.get('SELECT id FROM importaciones WHERE id=?',id);
    if(!exists)await db.run('INSERT INTO importaciones(id,usuario_id,foto,texto,origen,creado) VALUES(?,?,?,?,?,?)',id,actor.id,name,manifest.avisos.filter(a=>a.photo===photo.id).map(a=>a.text).join('\n\n').slice(0,60000),'Mercado Central de Puno · fotografía '+photo.id+' · registro '+manifest.registrado,new Date().toISOString());
  }
  const totals={fotografias:manifest.fotos.length,inventariados:manifest.avisos.length,publicados:0,duplicados:0,pendientes:0,descartados:0,ilustrados:0,errores:[]};
  const usedKeys=new Set(),draftIds=new Map();
  for(const item of manifest.avisos){
    if(!item.key||usedKeys.has(item.key))throw new Error('Clave de hoja inexistente o repetida.');usedKeys.add(item.key);
    const source=sourceIds.get(item.photo),r=item.rect;
    if(!source||['left','top','width','height'].some(k=>!Number.isSafeInteger(r?.[k]))||r.left<0||r.top<0||r.width<20||r.height<20||r.left+r.width>source.meta.width||r.top+r.height>source.meta.height)throw new Error('Recorte fuera de la foto: '+item.key);
    const id='hoja-'+createHash('sha256').update(source.id+'|'+item.key).digest('hex').slice(0,40);
    draftIds.set(item.key,id);
    const data=classifyPoster(item.text,categories);
    if(Object.hasOwn(item,'price')){
      data.precio=item.price;
      if(!Object.hasOwn(item,'priceText'))data.precioTexto=item.price?'S/ '+item.price:'';
    }
    if(Object.hasOwn(item,'priceText'))data.precioTexto=item.priceText;
    if(item.categoria){const c=categories.find(c=>c.nombre===item.categoria);data.categoriaId=String(c?.id||'');data.categoriaSugerida=item.categoria;data.subcategoria=item.subcategoria||'';}
    if(item.contacto!==undefined)data.contacto=item.contacto;
    // La ciudad no se infiere solo del lugar de la fotografía: algunos avisos ofrecen trabajo en otras ciudades.
    if(item.zona)data.zona=item.zona;
    if(item.title)data.titulo=item.title;
    else if(data.categoriaSugerida!=='Empleos')data.titulo=item.text.split(/\.\s/)[0].slice(0,100);
    let state=item.state||'revisado',note=item.note||'Transcripción revisada con el cartel original. Disponibilidad por confirmar con su anunciante.';
    if(state==='revisado'){try{Object.assign(data,validateBoardData(data));}catch(e){state='pendiente';note=e.message;}}
    const old=await db.get('SELECT id,anuncio_id,estado_revision FROM borradores_foto WHERE id=?',id);
    if(!old)await db.run('INSERT INTO borradores_foto(id,importacion_id,datos,recorte,creado,estado_revision,nota_revision) VALUES(?,?,?,?,?,?,?)',id,source.id,JSON.stringify(data),JSON.stringify(r),new Date().toISOString(),state,note);
    else if(!old.anuncio_id)await db.run('UPDATE borradores_foto SET datos=?,recorte=?,estado_revision=?,nota_revision=? WHERE id=?',JSON.stringify(data),JSON.stringify(r),state,note,id);
    if(old?.anuncio_id){if(old.estado_revision==='duplicado')totals.duplicados++;else totals.publicados++;continue;}
    if(item.duplicateOf&&publish){
      const canonical=draftIds.get(item.duplicateOf);
      const previous=canonical?await db.get('SELECT anuncio_id FROM borradores_foto WHERE id=?',canonical):null;
      if(previous?.anuncio_id){await db.run("UPDATE borradores_foto SET anuncio_id=?,estado_revision='duplicado',nota_revision=? WHERE id=?",previous.anuncio_id,note,id);totals.duplicados++;continue;}
      state='pendiente';await db.run("UPDATE borradores_foto SET estado_revision='pendiente',nota_revision=? WHERE id=?",'Repetición de '+item.duplicateOf+'; revisar primero su evidencia principal.',id);
    }
    if(state==='revisado'&&publish){try{const result=await publishBoardDraft(db,config,id,actor);if(result.duplicado)totals.duplicados++;else {totals.publicados++;if(data.imagenIlustrativa)totals.ilustrados++;}}catch(e){totals.errores.push({hoja:item.key,mensaje:e.message});}}
    else if(state==='descartado')totals.descartados++;
    else totals.pendientes++;
  }
  if(simulations){
    const rows=await db.all("SELECT id FROM anuncios WHERE fuente='tablon_fisico' AND publicacion_cortesia=1 ORDER BY id LIMIT 10");
    for(const row of rows)await db.run(`${db.kind==='mysql'?'INSERT IGNORE':'INSERT OR IGNORE'} INTO historial_tablon(id,anuncio_id,usuario_id,evento,simulado,detalle,creado) VALUES(?,?,?,'resuelto',1,?,?)`,randomUUID(),row.id,actor.id,'SIMULACIÓN ACADÉMICA: ejemplo de aviso atendido. No acredita una llamada, contratación ni venta; no retira el aviso real.',new Date().toISOString());
  }
  return totals;
}

if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1'))){
  const args=process.argv.slice(2),value=name=>args[args.indexOf(name)+1];
  if(!args.includes('--archivo')||!args.includes('--admin'))throw new Error('Indica --archivo y --admin. Las claves se leen del entorno; nunca se pasan por argumentos.');
  const file=path.resolve(value('--archivo')),manifest=JSON.parse(await fs.readFile(file,'utf8'));
  if(!args.includes('--aplicar')){console.log(JSON.stringify({modo:'solo lectura',fotografias:manifest.fotos.length,hojas:manifest.avisos.length,dias:20}));}
  else{
    const db=await openDatabase(defaultConfig);
    try{
      await migrateImprovements(db);
      const actor=await db.get("SELECT id,rol FROM usuarios WHERE correo=? AND rol='admin'",value('--admin'));
      const result=await importBoards(db,defaultConfig,manifest,path.dirname(file),actor,{publish:args.includes('--publicar'),simulations:args.includes('--simulaciones')});
      console.log(JSON.stringify(result,null,2));if(result.errores.length)process.exitCode=1;
    }finally{await db.close();}
  }
}
