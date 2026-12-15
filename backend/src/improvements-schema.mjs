import { migrateTablones } from './tablon-schema.mjs';
import { migratePublicationHistory } from './publication-history.mjs';
// Migraciones aditivas: las tarifas, cuentas y avisos existentes conservan sus valores.
export async function migrateImprovements(db) {
  const mysql = db.kind === 'mysql';
  const columns = async table => new Set((await db.all(mysql ? `SHOW COLUMNS FROM ${table}` : `PRAGMA table_info(${table})`)).map(r => r.Field || r.name));
  const users = await columns('usuarios');
  const verification = await columns('verificaciones_celular');
  if (!verification.has('proveedor')) await db.run("ALTER TABLE verificaciones_celular ADD COLUMN proveedor VARCHAR(20) NOT NULL DEFAULT 'manual'");
  if (!users.has('puede_importar')) await db.run('ALTER TABLE usuarios ADD COLUMN puede_importar INTEGER NOT NULL DEFAULT 0');
  const ads = await columns('anuncios');
  if (!ads.has('fuente')) await db.run("ALTER TABLE anuncios ADD COLUMN fuente VARCHAR(30) NOT NULL DEFAULT 'propietario'");
  const userId = mysql ? 'BIGINT UNSIGNED' : 'INTEGER';
  const adId = userId;
  const tail = mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci' : '';
  for (const sql of [
    `CREATE TABLE IF NOT EXISTS google_identidades (google_sub VARCHAR(255) PRIMARY KEY, usuario_id ${userId} NOT NULL UNIQUE REFERENCES usuarios(id), creado VARCHAR(24) NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS google_oauth_flujos (estado_hash VARCHAR(64) PRIMARY KEY, navegador_hash VARCHAR(64) NOT NULL, verificador VARCHAR(128) NOT NULL, nonce VARCHAR(64) NOT NULL, siguiente VARCHAR(300) NOT NULL, expira VARCHAR(24) NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS google_vinculaciones (token_hash VARCHAR(64) PRIMARY KEY, google_sub VARCHAR(255) NOT NULL, usuario_id ${userId} NOT NULL REFERENCES usuarios(id), expira VARCHAR(24) NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS cuenta_tokens (token_hash VARCHAR(64) PRIMARY KEY, usuario_id ${userId} NOT NULL REFERENCES usuarios(id), tipo VARCHAR(24) NOT NULL, codigo_hash VARCHAR(64), intentos INTEGER NOT NULL DEFAULT 0, expira VARCHAR(24) NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS ordenes_pago (id VARCHAR(64) PRIMARY KEY, anuncio_id ${adId} NOT NULL REFERENCES anuncios(id), monto_centimos INTEGER NOT NULL, estado VARCHAR(30) NOT NULL DEFAULT 'creando', preferencia VARCHAR(120), checkout_url VARCHAR(600), pago_id VARCHAR(120) UNIQUE, creado VARCHAR(24) NOT NULL, actualizado VARCHAR(24) NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS importaciones (id VARCHAR(64) PRIMARY KEY, usuario_id ${userId} NOT NULL REFERENCES usuarios(id), foto VARCHAR(100) NOT NULL, texto TEXT NOT NULL, origen VARCHAR(200) NOT NULL, creado VARCHAR(24) NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS borradores_foto (id VARCHAR(64) PRIMARY KEY, importacion_id VARCHAR(64) NOT NULL REFERENCES importaciones(id), datos TEXT NOT NULL, recorte TEXT NOT NULL, anuncio_id ${adId} REFERENCES anuncios(id), creado VARCHAR(24) NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS auditoria (id VARCHAR(64) PRIMARY KEY, usuario_id ${userId}, accion VARCHAR(60) NOT NULL, recurso VARCHAR(100) NOT NULL, creado VARCHAR(24) NOT NULL)`,
  ]) {
    let ddl = sql;
    if (mysql) {
      const foreign = [];
      ddl = ddl.replace(/(\w+) (BIGINT UNSIGNED|VARCHAR\(64\))( NOT NULL)? REFERENCES (\w+)\(id\)/g, (_all, name, type, required, table) => { foreign.push(`FOREIGN KEY (${name}) REFERENCES ${table}(id)`); return name + ' ' + type + (required || ''); });
      if (foreign.length) ddl = ddl.slice(0, -1) + ', ' + foreign.join(', ') + ')';
      ddl = ddl.replace(/(expira|creado|actualizado) VARCHAR\(24\)/g, '$1 DATETIME(3)');
    }
    await db.run(ddl + tail);
  }
  // Categorías nuevas para avisos del tablón; no se cambian IDs ni categorías anteriores.
  for (const [nombre, sub] of [['Empleos', ['Cocina y restaurantes', 'Conductores', 'Ventas', 'Otros empleos']], ['Servicios', ['Reparaciones', 'Clases', 'Otros servicios']]]) {
    if (!await db.get('SELECT id FROM categorias WHERE nombre = ?', nombre)) await db.run('INSERT INTO categorias (nombre, subcategorias, activa) VALUES (?, ?, 1)', nombre, JSON.stringify(sub));
  }
  await migrateTablones(db);
  await migratePublicationHistory(db);
  await db.run('DELETE FROM cuenta_tokens WHERE expira <= ?', new Date().toISOString());
}
