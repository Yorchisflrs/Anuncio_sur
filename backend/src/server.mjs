import { createApp } from './app.mjs';
import { paymentsReady } from './payments.mjs';

const { app, db, config, payments } = await createApp();
const port = Number(process.env.PORT) || 3001;
const host = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
let paymentTimer;
const server = app.listen(port, host, () => {
  console.log('AvisoSur API y aplicación: http://' + host + ':' + port);
  if (paymentsReady(config)) {
    const run = () => payments.reconcile().catch(error => console.error('[AvisoSur] Consulta de pagos: ' + error.message));
    paymentTimer = setInterval(run, 60_000);
    paymentTimer.unref();
    setTimeout(run, 5_000).unref();
  }
});
server.on('error', async error => { if (paymentTimer) clearInterval(paymentTimer); console.error('No se pudo iniciar el servidor:', error.message); await db.close(); process.exit(1); });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  if (paymentTimer) clearInterval(paymentTimer);
  server.close(async () => { await db.close(); process.exit(0); });
});
