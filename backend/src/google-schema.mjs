// Google no entrega un celular. NULL representa ese dato todavía no informado;
// los celulares existentes y su restricción de unicidad se conservan.
export function migrateGoogleSqlite(db) {
  const fields = db.prepare('PRAGMA table_info(usuarios)').all();
  if (!fields.some(c => ['celular', 'password_hash'].includes(c.name) && c.notnull)) return;
  const original = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='usuarios'").get().sql;
  const nullable = original.replace(/(\b(?:celular|password_hash)\s+TEXT)\s+NOT\s+NULL/gi, '$1');
  if (nullable === original) throw new Error('No se reconoce el esquema de usuarios para permitir el acceso con Google.');
  const creation = nullable.replace(/^(CREATE TABLE\s+)(?:IF NOT EXISTS\s+)?["`\[]?usuarios["`\]]?/i, '$1usuarios_google_migracion');
  const columns = db.prepare('PRAGMA table_info(usuarios)').all().map(c => '"' + c.name.replaceAll('"', '""') + '"').join(',');
  const objects = db.prepare("SELECT sql FROM sqlite_master WHERE tbl_name='usuarios' AND type IN ('index','trigger') AND sql IS NOT NULL").all();
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    db.exec(creation);
    db.exec(`INSERT INTO usuarios_google_migracion (${columns}) SELECT ${columns} FROM usuarios`);
    db.exec('DROP TABLE usuarios; ALTER TABLE usuarios_google_migracion RENAME TO usuarios');
    for (const object of objects) db.exec(object.sql);
    if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('La actualización de usuarios no conserva sus relaciones.');
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  finally { db.exec('PRAGMA foreign_keys = ON'); }
}

export async function migrateGoogleMysql(pool) {
  const [columns] = await pool.execute('SHOW COLUMNS FROM usuarios');
  if (columns.some(c => ['celular', 'password_hash'].includes(c.Field) && c.Null === 'NO')) await pool.execute('ALTER TABLE usuarios MODIFY celular CHAR(9) NULL, MODIFY password_hash VARCHAR(255) NULL');
}
