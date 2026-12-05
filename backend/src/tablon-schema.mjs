import {BOARD_CATEGORIES} from './tablon-classifier.mjs';
export async function migrateTablones(db) {
  const mysql=db.kind==='mysql';
  const columns=async table=>new Set((await db.all(mysql?`SHOW COLUMNS FROM ${table}`:`PRAGMA table_info(${table})`)).map(c=>c.Field||c.name));
  const ads=await columns('anuncios');
  for(const [name,type] of Object.entries({precio_indicado:'INTEGER NOT NULL DEFAULT 1',precio_texto:"VARCHAR(120) NOT NULL DEFAULT ''",imagen_ilustrativa:'INTEGER NOT NULL DEFAULT 0',publicacion_cortesia:'INTEGER NOT NULL DEFAULT 0'}))if(!ads.has(name))await db.run(`ALTER TABLE anuncios ADD COLUMN ${name} ${type}`);
  const drafts=await columns('borradores_foto');
  for(const [name,type] of Object.entries({estado_revision:"VARCHAR(24) NOT NULL DEFAULT 'pendiente'",nota_revision:"VARCHAR(1000) NOT NULL DEFAULT ''"}))if(!drafts.has(name))await db.run(`ALTER TABLE borradores_foto ADD COLUMN ${name} ${type}`);
  const id=mysql?'BIGINT UNSIGNED':'INTEGER',date=mysql?'DATETIME(3)':'VARCHAR(24)',tail=mysql?' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci':'';
  await db.run(`CREATE TABLE IF NOT EXISTS publicaciones_tablon (huella VARCHAR(64) PRIMARY KEY,borrador_id VARCHAR(64) NOT NULL,anuncio_id ${id} UNIQUE,creado ${date} NOT NULL,FOREIGN KEY(borrador_id) REFERENCES borradores_foto(id),FOREIGN KEY(anuncio_id) REFERENCES anuncios(id))${tail}`);
  await db.run(`CREATE TABLE IF NOT EXISTS historial_tablon (id VARCHAR(64) PRIMARY KEY,anuncio_id ${id} NOT NULL,usuario_id ${id} NOT NULL,evento VARCHAR(30) NOT NULL,simulado INTEGER NOT NULL DEFAULT 0,detalle VARCHAR(1000) NOT NULL,creado ${date} NOT NULL,UNIQUE(anuncio_id,evento,simulado),FOREIGN KEY(anuncio_id) REFERENCES anuncios(id),FOREIGN KEY(usuario_id) REFERENCES usuarios(id))${tail}`);
  for(const [name,subs] of Object.entries(BOARD_CATEGORIES)){
    const existing=await db.get('SELECT id,subcategorias FROM categorias WHERE nombre=?',name);
    if(!existing)await db.run('INSERT INTO categorias(nombre,subcategorias,activa) VALUES(?,?,1)',name,JSON.stringify(subs));
    else {
      const current=typeof existing.subcategorias==='string'?JSON.parse(existing.subcategorias):existing.subcategorias;
      const merged=[...new Set([...current,...subs])];
      if(merged.length!==current.length)await db.run('UPDATE categorias SET subcategorias=? WHERE id=?',JSON.stringify(merged),existing.id);
    }
  }
}
