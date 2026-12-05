// Additive, repeatable upgrades. Legacy advertisements are deliberately left pending.
const sqliteColumns = {
    fuente: "VARCHAR(30) NOT NULL DEFAULT 'propietario'", precio_indicado: 'INTEGER NOT NULL DEFAULT 1', precio_texto: "VARCHAR(120) NOT NULL DEFAULT ''", imagen_ilustrativa: 'INTEGER NOT NULL DEFAULT 0', publicacion_cortesia: 'INTEGER NOT NULL DEFAULT 0',
  moderacion: "TEXT NOT NULL DEFAULT 'pendiente' CHECK(moderacion IN ('pendiente','aprobado','rechazado'))",
  estado_pago: "TEXT NOT NULL DEFAULT 'pendiente' CHECK(estado_pago IN ('pendiente','en_revision','confirmado','rechazado'))",
  plan_id: 'INTEGER REFERENCES planes_publicacion(id)', dias_vigencia: 'INTEGER NOT NULL DEFAULT 7', dias_promocion: 'INTEGER NOT NULL DEFAULT 0',
  monto_publicacion_centimos: 'INTEGER NOT NULL DEFAULT 500', destacado: 'INTEGER NOT NULL DEFAULT 0',
  bono_primer_snapshot: 'INTEGER NOT NULL DEFAULT 0',
  fecha_aprobacion: 'TEXT', fecha_vencimiento: 'TEXT', motivo_revision: "TEXT NOT NULL DEFAULT ''",
  direccion: "TEXT NOT NULL DEFAULT ''", referencia: "TEXT NOT NULL DEFAULT ''", contacto: "TEXT NOT NULL DEFAULT ''",
  comprobante_archivo: 'TEXT', referencia_pago: "TEXT NOT NULL DEFAULT ''", fecha_comprobante: 'TEXT', fecha_confirmacion: 'TEXT',
  tipo_operacion: "TEXT NOT NULL DEFAULT 'venta' CHECK(tipo_operacion IN ('venta','alquiler'))",
  // Oculto por reportes de cuentas verificadas mientras administración lo revisa.
  revision_reportes: 'INTEGER NOT NULL DEFAULT 0 CHECK(revision_reportes IN (0, 1))', fecha_revision_reportes: 'TEXT',
};
const sqliteReportColumns = { detalle: "TEXT NOT NULL DEFAULT ''", fecha_revision: 'TEXT', revisado_por: 'INTEGER REFERENCES usuarios(id)', resolucion: "TEXT NOT NULL DEFAULT ''" };
const duplicateReportsSql = 'SELECT anuncio_id FROM reportes GROUP BY anuncio_id, usuario_id HAVING COUNT(*) > 1 LIMIT 1';
// Avisos DEMO del seed que son alquileres mensuales según su propia descripción.
// Solo se corrigen filas marcadas como DEMO, una vez; los avisos reales no se tocan.
const DEMO_RENTALS = ['Departamento luminoso de 2 habitaciones', 'Habitación cerca de la UNA Puno', 'Local comercial cerca del mercado'];
const demoRentalsSql = `UPDATE anuncios SET tipo_operacion = 'alquiler' WHERE es_demo = 1 AND tipo_operacion = 'venta' AND titulo IN (${DEMO_RENTALS.map(() => '?').join(',')})`;
export function migrateSqlite(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS planes_publicacion (
      id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, precio_centimos INTEGER,
      dias INTEGER NOT NULL CHECK(dias > 0), bono_primer_anuncio INTEGER NOT NULL DEFAULT 0,
      destacado INTEGER NOT NULL DEFAULT 0, activo INTEGER NOT NULL DEFAULT 0
    )`);
    db.exec(`INSERT OR IGNORE INTO planes_publicacion (id,nombre,precio_centimos,dias,bono_primer_anuncio,destacado,activo) VALUES
      (1,'Semanal',500,7,0,0,1),(2,'Diario',NULL,1,0,0,0),(3,'Mensual',NULL,30,0,0,0)`);
    const users = new Set(db.prepare('PRAGMA table_info(usuarios)').all().map(row => row.name));
    if (!users.has('rol')) db.exec("ALTER TABLE usuarios ADD COLUMN rol TEXT NOT NULL DEFAULT 'usuario' CHECK(rol IN ('usuario','admin'))");
    // Nombre público del vendedor; las cuentas anteriores quedan vacías y se muestran con un nombre genérico.
    if (!users.has('nombre')) db.exec("ALTER TABLE usuarios ADD COLUMN nombre TEXT NOT NULL DEFAULT ''");
    // Celular verificado: las cuentas existentes empiezan sin verificar.
    if (!users.has('celular_verificado')) db.exec('ALTER TABLE usuarios ADD COLUMN celular_verificado INTEGER NOT NULL DEFAULT 0 CHECK(celular_verificado IN (0, 1))');
    if (!users.has('fecha_verificacion')) db.exec('ALTER TABLE usuarios ADD COLUMN fecha_verificacion TEXT');
    if (!users.has('metodo_verificacion')) db.exec("ALTER TABLE usuarios ADD COLUMN metodo_verificacion TEXT NOT NULL DEFAULT ''");
    db.exec(`CREATE TABLE IF NOT EXISTS verificaciones_celular (
      usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id), solicitado TEXT NOT NULL,
      codigo_hash TEXT, expira TEXT, intentos INTEGER NOT NULL DEFAULT 0, enviado TEXT
    )`);
    const columns = new Set(db.prepare('PRAGMA table_info(anuncios)').all().map(row => row.name));
    for (const [name, type] of Object.entries(sqliteColumns)) if (!columns.has(name)) db.exec(`ALTER TABLE anuncios ADD COLUMN ${name} ${type}`);
    db.exec('UPDATE anuncios SET plan_id=1 WHERE plan_id IS NULL');
    const photoSchema = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='fotos'").get()?.sql || '';
    if (/orden\s*<\s*3|orden\s+BETWEEN\s+0\s+AND\s+2/i.test(photoSchema)) {
      db.exec(`CREATE TABLE fotos_migracion7 (
        id INTEGER PRIMARY KEY, anuncio_id INTEGER NOT NULL REFERENCES anuncios(id),
        archivo TEXT NOT NULL, orden INTEGER NOT NULL CHECK(orden >= 0 AND orden < 7),
        fecha_subida TEXT NOT NULL, UNIQUE(anuncio_id, orden)
      );
      INSERT INTO fotos_migracion7 (id,anuncio_id,archivo,orden,fecha_subida) SELECT id,anuncio_id,archivo,orden,fecha_subida FROM fotos;
      DROP TABLE fotos; ALTER TABLE fotos_migracion7 RENAME TO fotos;`);
    }
    db.exec(`INSERT OR IGNORE INTO planes_publicacion (id,nombre,precio_centimos,dias,bono_primer_anuncio,destacado,activo) VALUES
      (1,'Semanal',500,7,0,0,1),(2,'Diario',NULL,1,0,0,0),(3,'Mensual',NULL,30,0,0,0);
      CREATE INDEX IF NOT EXISTS idx_moderacion_vigencia ON anuncios(moderacion,estado_pago,fecha_vencimiento);
      INSERT OR IGNORE INTO metadata (clave,valor) VALUES ('moderacion_v1','1');`);
    const reportColumns = new Set(db.prepare('PRAGMA table_info(reportes)').all().map(row => row.name));
    for (const [name, type] of Object.entries(sqliteReportColumns)) if (!reportColumns.has(name)) db.exec(`ALTER TABLE reportes ADD COLUMN ${name} ${type}`);
    // Una persona reporta un aviso una sola vez. Si una base antigua ya tuviera duplicados, la API lo sigue impidiendo.
    if (!db.prepare(duplicateReportsSql).get()) db.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_reportes_anuncio_usuario ON reportes(anuncio_id, usuario_id)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_reportes_estado ON reportes(estado, anuncio_id)');
    // Quién pidió el contacto de cada aviso: una fila por persona (cuenta o IP con hash).
    db.exec(`CREATE TABLE IF NOT EXISTS contactos_anuncio (
      id INTEGER PRIMARY KEY, anuncio_id INTEGER NOT NULL REFERENCES anuncios(id),
      visitante TEXT NOT NULL, fecha TEXT NOT NULL, UNIQUE(anuncio_id, visitante)
    )`);
    if (!db.prepare("SELECT 1 FROM metadata WHERE clave = 'tipo_operacion_demo_v1'").get()) {
      db.prepare(demoRentalsSql).run(...DEMO_RENTALS);
      db.exec("INSERT INTO metadata (clave,valor) VALUES ('tipo_operacion_demo_v1','1')");
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

export async function migrateMysql(pool) {
  // MySQL DDL commits automatically. Each step checks schema metadata so an interrupted
  // upgrade can be safely resumed without changing pre-existing values or IDs.
  await pool.query(`CREATE TABLE IF NOT EXISTS planes_publicacion (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,nombre VARCHAR(80) NOT NULL,
    precio_centimos INT UNSIGNED NULL,dias INT UNSIGNED NOT NULL,bono_primer_anuncio INT UNSIGNED NOT NULL DEFAULT 0,
    destacado TINYINT(1) NOT NULL DEFAULT 0,activo TINYINT(1) NOT NULL DEFAULT 0
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  const [userColumns] = await pool.query('SHOW COLUMNS FROM usuarios');
  if (!userColumns.some(row => row.Field === 'rol')) await pool.query("ALTER TABLE usuarios ADD COLUMN rol VARCHAR(20) NOT NULL DEFAULT 'usuario'");
  if (!userColumns.some(row => row.Field === 'nombre')) await pool.query("ALTER TABLE usuarios ADD COLUMN nombre VARCHAR(60) NOT NULL DEFAULT ''");
  const userAdditions = { celular_verificado: 'TINYINT(1) NOT NULL DEFAULT 0', fecha_verificacion: 'DATETIME(3) NULL', metodo_verificacion: "VARCHAR(20) NOT NULL DEFAULT ''" };
  for (const [name, type] of Object.entries(userAdditions)) if (!userColumns.some(row => row.Field === name)) await pool.query(`ALTER TABLE usuarios ADD COLUMN ${name} ${type}`);
  await pool.query(`CREATE TABLE IF NOT EXISTS verificaciones_celular (
    usuario_id BIGINT UNSIGNED NOT NULL PRIMARY KEY, solicitado DATETIME(3) NOT NULL,
    codigo_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL, expira DATETIME(3) NULL,
    intentos INT UNSIGNED NOT NULL DEFAULT 0, enviado DATETIME(3) NULL,
    CONSTRAINT fk_verificaciones_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios (id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  const [adColumns] = await pool.query('SHOW COLUMNS FROM anuncios');
  const names = new Set(adColumns.map(row => row.Field));
  const mysqlColumns = {
    fuente: "VARCHAR(30) NOT NULL DEFAULT 'propietario'", precio_indicado: 'INTEGER NOT NULL DEFAULT 1', precio_texto: "VARCHAR(120) NOT NULL DEFAULT ''", imagen_ilustrativa: 'INTEGER NOT NULL DEFAULT 0', publicacion_cortesia: 'INTEGER NOT NULL DEFAULT 0',
    moderacion: "VARCHAR(20) NOT NULL DEFAULT 'pendiente'", estado_pago: "VARCHAR(20) NOT NULL DEFAULT 'pendiente'",
    plan_id: 'INT UNSIGNED NOT NULL DEFAULT 1', dias_vigencia: 'INT UNSIGNED NOT NULL DEFAULT 7',dias_promocion:'INT UNSIGNED NOT NULL DEFAULT 0',
    monto_publicacion_centimos:'INT UNSIGNED NOT NULL DEFAULT 500',destacado:'TINYINT(1) NOT NULL DEFAULT 0',
    bono_primer_snapshot:'INT UNSIGNED NOT NULL DEFAULT 0',
    fecha_aprobacion:'DATETIME(3) NULL',fecha_vencimiento:'DATETIME(3) NULL',motivo_revision:"VARCHAR(1000) NOT NULL DEFAULT ''",
    direccion:"VARCHAR(200) NOT NULL DEFAULT ''",referencia:"VARCHAR(300) NOT NULL DEFAULT ''",contacto:"VARCHAR(100) NOT NULL DEFAULT ''",
    comprobante_archivo:'VARCHAR(100) NULL',referencia_pago:"VARCHAR(160) NOT NULL DEFAULT ''",fecha_comprobante:'DATETIME(3) NULL',fecha_confirmacion:'DATETIME(3) NULL',
    tipo_operacion:"VARCHAR(10) NOT NULL DEFAULT 'venta'",
    revision_reportes:'TINYINT(1) NOT NULL DEFAULT 0',fecha_revision_reportes:'DATETIME(3) NULL',
  };
  for (const [name,type] of Object.entries(mysqlColumns)) if (!names.has(name)) await pool.query(`ALTER TABLE anuncios ADD COLUMN ${name} ${type}`);
  const [photoColumns] = await pool.query('SHOW COLUMNS FROM fotos');
  const photoPath = photoColumns.find(row => row.Field === 'archivo');
  const currentPathLength = Number(/varchar\((\d+)\)/i.exec(photoPath?.Type || '')?.[1] || 0);
  if (currentPathLength && currentPathLength < 2048) await pool.query('ALTER TABLE fotos MODIFY COLUMN archivo VARCHAR(2048) NOT NULL');
  const [constraints] = await pool.query("SELECT CONSTRAINT_NAME,CHECK_CLAUSE FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME='ck_fotos_orden'");
  let photoConstraintReady = false;
  for (const row of constraints) {
    if (row.CONSTRAINT_NAME === 'ck_fotos_orden') {
      if (/between\s+0\s+and\s+6|<\s*7/i.test(row.CHECK_CLAUSE)) { photoConstraintReady=true;continue; }
      // MariaDB/XAMPP and MySQL use different DROP syntax for CHECK constraints.
      try { await pool.query('ALTER TABLE fotos DROP CONSTRAINT ck_fotos_orden'); }
      catch (error) { if (error.code !== 'ER_PARSE_ERROR') throw error; await pool.query('ALTER TABLE fotos DROP CHECK ck_fotos_orden'); }
    }
  }
  if(!photoConstraintReady)await pool.query('ALTER TABLE fotos ADD CONSTRAINT ck_fotos_orden CHECK (orden BETWEEN 0 AND 6)');
  const [indexes] = await pool.query("SHOW INDEX FROM anuncios WHERE Key_name='idx_moderacion_vigencia'");
  if(!indexes.length)await pool.query('CREATE INDEX idx_moderacion_vigencia ON anuncios(moderacion,estado_pago,fecha_vencimiento)');
  await pool.query("INSERT IGNORE INTO planes_publicacion (id,nombre,precio_centimos,dias,bono_primer_anuncio,destacado,activo) VALUES (1,'Semanal',500,7,0,0,1),(2,'Diario',NULL,1,0,0,0),(3,'Mensual',NULL,30,0,0,0)");
  await pool.query("INSERT IGNORE INTO metadata (clave,valor) VALUES ('moderacion_v1','1')");
  const [reportColumns] = await pool.query('SHOW COLUMNS FROM reportes');
  const reportAdditions = { detalle: "VARCHAR(500) NOT NULL DEFAULT ''", fecha_revision: 'DATETIME(3) NULL', revisado_por: 'BIGINT UNSIGNED NULL', resolucion: "VARCHAR(20) NOT NULL DEFAULT ''" };
  for (const [name, type] of Object.entries(reportAdditions)) if (!reportColumns.some(row => row.Field === name)) await pool.query(`ALTER TABLE reportes ADD COLUMN ${name} ${type}`);
  const [uniqueReports] = await pool.query("SHOW INDEX FROM reportes WHERE Key_name='uq_reportes_anuncio_usuario'");
  const [duplicateReports] = await pool.query(duplicateReportsSql);
  if (!uniqueReports.length && !duplicateReports.length) await pool.query('ALTER TABLE reportes ADD UNIQUE KEY uq_reportes_anuncio_usuario (anuncio_id, usuario_id)');
  const [reportIndex] = await pool.query("SHOW INDEX FROM reportes WHERE Key_name='idx_reportes_estado'");
  if (!reportIndex.length) await pool.query('CREATE INDEX idx_reportes_estado ON reportes(estado, anuncio_id)');
  await pool.query(`CREATE TABLE IF NOT EXISTS contactos_anuncio (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, anuncio_id BIGINT UNSIGNED NOT NULL,
    visitante CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, fecha DATETIME(3) NOT NULL,
    UNIQUE KEY uq_contactos_anuncio_visitante (anuncio_id, visitante),
    CONSTRAINT fk_contactos_anuncio FOREIGN KEY (anuncio_id) REFERENCES anuncios (id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  const [rentalFix] = await pool.query("SELECT clave FROM metadata WHERE clave = 'tipo_operacion_demo_v1'");
  if (!rentalFix.length) {
    await pool.query(demoRentalsSql, DEMO_RENTALS);
    await pool.query("INSERT IGNORE INTO metadata (clave,valor) VALUES ('tipo_operacion_demo_v1','1')");
  }
}
