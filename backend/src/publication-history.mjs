import {createHash, randomUUID} from 'node:crypto';
const keyHash = value => createHash('sha256').update(value).digest('hex');
const ignore = db => db.kind === 'mysql' ? 'INSERT IGNORE' : 'INSERT OR IGNORE';

/** Se llama dentro de la transacción de negocio; nunca modifica el estado de pago del anuncio. */
export async function recordPublicationEvent(db, id, event, options = {}) {
  const ad = options.ad || await db.get('SELECT * FROM anuncios WHERE id=?', id);
  if (!ad) return false;
  const date = options.fecha || new Date().toISOString();
  const key = keyHash(options.clave || `${event}:${id}:${date}`);
  const type = db.adminDemoMode && options.tipo === 'real' ? 'simulado' : Number(ad.es_demo) && options.tipo === 'real' ? 'referencial' : options.tipo || 'sistema';
  const result = await db.run(`${ignore(db)} INTO historial_publicaciones
    (id,anuncio_id,actor_id,evento,tipo,monto_centimos,referencia,metodo,fecha,creado,fecha_aprobacion,fecha_vencimiento,dias,clave,detalle,recuperado)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    randomUUID(), Number(id), options.actorId ?? null, event, type,
    Number(options.montoCentimos || 0), String(options.referencia || '').slice(0,160), String(options.metodo || '').slice(0,40),
    date, new Date().toISOString(), ad.fecha_aprobacion || null, ad.fecha_vencimiento || null,
    Number(ad.dias_vigencia || 0) + Number(ad.dias_promocion || 0), key, String(options.detalle || '').slice(0,1000), Number(Boolean(options.recuperado)));
  return Number(result.changes) > 0;
}

export async function migratePublicationHistory(db) {
  const mysql = db.kind === 'mysql', id = mysql ? 'BIGINT UNSIGNED' : 'INTEGER', date = mysql ? 'DATETIME(3)' : 'VARCHAR(24)';
  await db.run(`CREATE TABLE IF NOT EXISTS historial_publicaciones (
    id VARCHAR(64) PRIMARY KEY, anuncio_id ${id} NOT NULL, actor_id ${id}, evento VARCHAR(40) NOT NULL,
    tipo VARCHAR(24) NOT NULL, monto_centimos INTEGER NOT NULL DEFAULT 0, referencia VARCHAR(160) NOT NULL DEFAULT '',
    metodo VARCHAR(40) NOT NULL DEFAULT '', fecha ${date} NOT NULL, creado ${date} NOT NULL,
    fecha_aprobacion ${date}, fecha_vencimiento ${date}, dias INTEGER NOT NULL DEFAULT 0,
    clave VARCHAR(64) NOT NULL UNIQUE, detalle VARCHAR(1000) NOT NULL DEFAULT '', recuperado INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(anuncio_id) REFERENCES anuncios(id), FOREIGN KEY(actor_id) REFERENCES usuarios(id)
  )${mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci' : ''}`);
  // Se recuperan únicamente fechas y estados que ya existen. No se inventan pagos para las cortesías.
  const ads = await db.all('SELECT * FROM anuncios');
  const recorded = await db.all('SELECT clave,anuncio_id,evento FROM historial_publicaciones');
  const keys = new Set(recorded.map(e => e.clave));
  const knownEvents = new Set(recorded.map(e => `${e.anuncio_id}:${e.evento}`));
  const candidates = [];
  for (const ad of ads) {
    const isDemo = Boolean(Number(ad.es_demo)), courtesy = Boolean(Number(ad.publicacion_cortesia));
    const add = (event, dateValue, extra = {}) => {
      if (!dateValue || !Number.isFinite(Date.parse(dateValue))) return;
      const key = `${event}:${ad.id}:${dateValue}`;
      if (!knownEvents.has(`${ad.id}:${event}`) && !keys.has(keyHash(key))) candidates.push({ad, event, options: {clave:key, fecha:dateValue, recuperado:true, ...extra}});
    };
    add('solicitud', ad.fecha_publicacion, {tipo:isDemo?'referencial':'sistema', detalle:'Solicitud recuperada del registro existente.'});
    add('comprobante_recibido', ad.fecha_comprobante, {referencia:ad.referencia_pago, detalle:'Consta la fecha de recepción del comprobante. Su recepción no confirma el abono.'});
    if (!courtesy && ad.estado_pago === 'confirmado' && Number(ad.monto_publicacion_centimos) > 0) {
      const mp = ad.referencia_pago?.startsWith('MP:');
      add('pago_confirmado', ad.fecha_confirmacion, {tipo:isDemo?'referencial':mp?'registro_previo':'real', montoCentimos:ad.monto_publicacion_centimos,
        referencia:ad.referencia_pago, metodo:mp?'Mercado Pago · registro anterior':'Confirmación manual anterior',
        detalle:mp?'Confirmación previa: el registro antiguo no conservó el modo real/prueba. No se suma a los cobros reales.':'Confirmación manual que ya constaba en el sistema; no es una nueva transferencia.'});
    }
    add('publicado', ad.fecha_aprobacion, {tipo:isDemo?'referencial':courtesy?'cortesia':'sistema',
      detalle:courtesy?'Publicación administrativa sin cobro. La vigencia proviene de sus fechas originales.':'Publicación recuperada con sus fechas originales de inicio y vencimiento.'});
  }
  if (candidates.length) await db.transaction(async tx => {
    for (const item of candidates) await recordPublicationEvent(tx,item.ad.id,item.event,{...item.options,ad:item.ad});
  });
}
