export const isResendTestSender = value => /@resend\.dev(?:>\s*)?$/i.test(String(value || '').trim());
const configured = config => Boolean(String(config.mailApiKey || '').trim() && String(config.mailFrom || '').trim());
// El remitente de onboarding no habilita la recuperación para todos los usuarios.
export const mailReady = config => configured(config) && !isResendTestSender(config.mailFrom);
export class MailProviderError extends Error {
  constructor(message, code, status = null) { super(message); this.name = 'MailProviderError'; this.code = code; this.status = status; }
}
export const mailFailureCode = error => error instanceof MailProviderError ? error.code : 'MAIL_SEND_FAILED';

export async function sendMail(config, { to, subject, text, html }) {
  if (config.sendMail) return config.sendMail({ to, subject, text, ...(html ? { html } : {}) }); // Transporte aislado de pruebas.
  if (!configured(config)) throw new MailProviderError('Configura RESEND_API_KEY y un remitente MAIL_FROM.', 'MAIL_NOT_CONFIGURED');
  if (isResendTestSender(config.mailFrom) && config.mailAllowTestSender !== true) throw new MailProviderError('El remitente resend.dev solo sirve para la prueba con el correo de tu cuenta. Para recuperar cuentas, configura un dominio verificado.', 'MAIL_TEST_SENDER');
  let response;
  try {
    response = await (config.mailRequest || fetch)('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(12000),
      headers: { Authorization: 'Bearer ' + String(config.mailApiKey).trim(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: String(config.mailFrom).trim(), to: Array.isArray(to) ? to : [to], subject, ...(text ? { text } : {}), ...(html ? { html } : {}) }),
    });
  } catch { throw new MailProviderError('No pudimos contactar con Resend. Comprueba la conexión y vuelve a intentarlo.', 'MAIL_NETWORK_ERROR'); }
  // No se reflejan respuestas del proveedor: podrían incluir correos u otros datos privados.
  if (!response.ok) {
    const status = Number(response.status);
    const message = status === 401 || status === 403 ? 'Resend rechazó el envío. Revisa la clave y el dominio remitente; resend.dev solo admite el correo de tu propia cuenta.'
      : status === 429 ? 'Resend alcanzó un límite de envíos. Espera y revisa la cuota de la cuenta.' : 'Resend no aceptó el correo. Revisa la configuración y vuelve a intentarlo.';
    throw new MailProviderError(message, 'RESEND_HTTP_' + status, status);
  }
  const result = await response.json().catch(() => null);
  if (!result || typeof result.id !== 'string' || !result.id.trim()) throw new MailProviderError('Resend no devolvió la confirmación del envío.', 'MAIL_INVALID_RESPONSE');
  return { id: result.id, estado: 'aceptado' };
}
export async function notifyListing(db, config, id, message) {
  const row = await db.get('SELECT u.correo, a.titulo FROM anuncios a JOIN usuarios u ON u.id = a.usuario_id WHERE a.id = ?', id);
  if (!row || !(mailReady(config) || config.sendMail)) return;
  try { await sendMail(config, { to: row.correo, subject: 'Tu aviso en AvisoSur', text: `${row.titulo}\n\n${message}\n\n${config.appOrigin}/mis-anuncios/${id}/pago` }); }
  catch (error) { console.warn('[AvisoSur] No se pudo entregar la notificación de un aviso: ' + mailFailureCode(error)); }
}
