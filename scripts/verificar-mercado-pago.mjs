import { defaultConfig } from '../backend/src/config.mjs';
import { paymentsReady } from '../backend/src/payments.mjs';

const config = defaultConfig;
if (!config.mpAccessToken) {
  console.error('Falta MP_ACCESS_TOKEN en .env. Cópialo desde las credenciales de tu aplicación, sin pegarlo en el chat.');
  process.exitCode = 1;
} else {
  try {
    const response = await fetch('https://api.mercadolibre.com/users/me', {
      signal: AbortSignal.timeout(12000),
      headers: { Authorization: 'Bearer ' + config.mpAccessToken },
    });
    if (!response.ok) throw new Error('El Access Token no fue aceptado (HTTP ' + response.status + ').');
    const account = await response.json();
    if (!account.id || account.site_id !== 'MPE') throw new Error('La cuenta no corresponde al sitio de Perú (MPE).');
    console.log('Mercado Pago respondió. Cuenta de Perú: ' + account.id + '.');
    if (!config.mpCollectorId) throw new Error('Añade MP_COLLECTOR_ID=' + account.id + ' en .env y vuelve a verificar.');
    if (String(account.id) !== String(config.mpCollectorId)) throw new Error('MP_COLLECTOR_ID no coincide con el titular del Access Token.');
    if ((Array.isArray(account.tags) && account.tags.includes('test_user')) === config.mpLive) throw new Error('MP_LIVE no coincide con el tipo de cuenta del Access Token. Usa MP_LIVE=false con la cuenta de prueba y true con la cuenta real.');
    if (!config.mpWebhookSecret || /^(APP_USR-|TEST-)/.test(config.mpWebhookSecret)) {
      console.warn('Firma del webhook pendiente o incorrecta: Checkout Pro puede funcionar y consultar pagos al regresar, pero las notificaciones automáticas no se aceptarán.');
    }
    if (!paymentsReady(config)) throw new Error('APP_ORIGIN debe ser una URL HTTPS pública o de un túnel temporal; localhost y 127.0.0.1 no sirven como retorno.');
    console.log('Titular y configuración local verificados.');
    console.log('Modo declarado por AvisoSur: ' + (config.mpLive ? 'PRODUCCIÓN' : 'PRUEBAS'));
    if (!config.mpLive) console.log('Confirma en el panel que el Access Token pertenece a Credenciales de prueba; MP_LIVE=false no convierte un token real en uno de prueba.');
    console.log('Webhook: ' + config.appOrigin + '/api/pagos/webhook');
    console.log('La firma del webhook y un pago completo deben probarse aparte. Esta comprobación no cobra dinero.');
  } catch (error) {
    console.error('No se pudo validar Mercado Pago: ' + error.message);
    process.exitCode = 1;
  }
}
