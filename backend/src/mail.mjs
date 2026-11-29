export const mailReady = config => Boolean(config.mailApiKey && config.mailFrom);
export async function sendMail(config, { to, subject, text }) {
  if (config.sendMail) return config.sendMail({ to, subject, text }); // Transporte aislado de pruebas.
  if (!mailReady(config)) throw new Error('Correo sin configurar');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(12000),
    headers: { Authorization: 'Bearer ' + config.mailApiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: config.mailFrom, to: [to], subject, text }),
  });
  if (!response.ok) throw new Error('No se pudo entregar el correo');
}
export async function notifyListing(db, config, id, message) {
  const row = await db.get('SELECT u.correo, a.titulo FROM anuncios a JOIN usuarios u ON u.id = a.usuario_id WHERE a.id = ?', id);
  if (!row || !(mailReady(config) || config.sendMail)) return;
  try { await sendMail(config, { to: row.correo, subject: 'Tu aviso en AvisoSur', text: `${row.titulo}\n\n${message}\n\n${config.appOrigin}/mis-anuncios/${id}/pago` }); }
  catch { console.warn('[AvisoSur] No se pudo entregar la notificación de un aviso.'); }
}
