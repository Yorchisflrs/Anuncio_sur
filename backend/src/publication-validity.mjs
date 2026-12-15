const DAY = 86400000;

/** El reloj del servidor y las fechas UTC determinan la vigencia, también sin tareas programadas. */
export function publicationValidity(ad, now = Date.now()) {
  const start = Date.parse(ad.fecha_aprobacion || ''), end = Date.parse(ad.fecha_vencimiento || '');
  const started = Number.isFinite(start) && Number.isFinite(end) && end > start;
  const total = started ? Math.max(1, Math.round((end - start) / DAY)) : Number(ad.dias_vigencia || 0) + Number(ad.dias_promocion || 0);
  const remaining = started ? Math.max(0, end - now) : null;
  let status = !started ? 'sin_iniciar' : remaining === 0 ? 'vencido' : remaining <= 3 * DAY ? 'por_vencer' : 'vigente';
  if (ad.moderacion === 'rechazado') status = 'rechazado';
  if (ad.estado === 'dado_de_baja') status = 'retirado';
  return {
    estado: status, diasRestantes: remaining === null ? null : Math.ceil(remaining / DAY),
    horasRestantes: remaining === null ? null : Math.ceil(remaining / 3600000),
    diasTranscurridos: started ? Math.min(total, Math.max(0, Math.floor((now - start) / DAY))) : 0,
    totalDias: total, porcentaje: started ? Math.round(Math.max(0, Math.min(100, (end - now) / (end - start) * 100))) : 0,
    inicio: started ? new Date(start).toISOString() : null, vencimiento: started ? new Date(end).toISOString() : null,
    consultadoEn: new Date(now).toISOString(),
  };
}
