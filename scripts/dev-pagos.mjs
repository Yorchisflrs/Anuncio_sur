import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { defaultConfig, projectRoot } from '../backend/src/config.mjs';

// Una sola instancia del proyecto, con MySQL y un retorno HTTPS válido para Checkout Pro.
const port = Number(process.env.PORT) || 3001;
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT no es válido.');
if (process.env.NODE_ENV === 'production') throw new Error('dev:pagos se usa solo en la laptop. En el servidor ejecuta npm start.');
if (!defaultConfig.mpAccessToken || !defaultConfig.mpCollectorId) throw new Error('Configura MP_ACCESS_TOKEN y MP_COLLECTOR_ID en .env.');
const executable = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
const candidates = [process.env.CLOUDFLARED_PATH, ...String(process.env.PATH || '').split(path.delimiter).map(dir => path.join(dir, executable)), path.join(projectRoot, 'tmp', executable)];
const binary = candidates.find(file => file && fs.existsSync(file));
if (!binary) throw new Error('No encontramos cloudflared. Instala la herramienta de Cloudflare o indica su ruta en CLOUDFLARED_PATH. No es una librería del proyecto.');
await new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once('error', () => reject(new Error(`El puerto ${port} está ocupado. Detén la otra ejecución de AvisoSur antes de usar npm run dev:pagos.`)));
  probe.listen(port, '127.0.0.1', () => probe.close(resolve));
});

let app;
let stopping = false;
const tunnel = spawn(binary, ['tunnel', '--url', 'http://127.0.0.1:' + port, '--no-autoupdate', '--protocol', 'http2'], { cwd: projectRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  app?.kill();
  tunnel.kill();
  process.exitCode = code;
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop());
try {
  const origin = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('No se pudo abrir el enlace HTTPS de Cloudflare. Revisa la conexión y vuelve a ejecutar el comando.')), 30000);
    const read = chunk => {
      const match = String(chunk).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (match) { clearTimeout(timeout); resolve(match[0]); }
    };
    tunnel.stdout.on('data', read);
    tunnel.stderr.on('data', read);
    tunnel.once('error', error => { clearTimeout(timeout); reject(error); });
    tunnel.once('exit', code => { clearTimeout(timeout); reject(new Error('El túnel HTTPS terminó antes de iniciar: ' + code)); });
  });
  // Las variables del subproceso prevalecen sobre .env. No se guardan URLs temporales ni claves nuevas.
  app = spawn(process.execPath, ['backend/src/server.mjs'], { cwd: projectRoot, windowsHide: true, env: { ...process.env, APP_ORIGIN: origin, TRUST_PROXY: '1', HOST: '127.0.0.1', PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  app.stdout.on('data', data => process.stdout.write(data));
  app.stderr.on('data', data => process.stderr.write(data));
  app.once('error', error => { console.error(error.message); stop(1); });
  app.once('exit', code => { if (!stopping) { console.error('AvisoSur terminó con código ' + code); stop(code || 1); } });
  tunnel.on('exit', () => { if (!stopping) { console.error('Se cerró el enlace HTTPS. Ejecuta otra vez npm run dev:pagos.'); stop(1); } });
  const stateFile = path.join(projectRoot, 'tmp', 'pagos-local-state.json');
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify({ origin, port, appPid: app.pid, tunnelPid: tunnel.pid, started: new Date().toISOString() }, null, 2));
  console.log('\nAbre AvisoSur aquí para registrarte, publicar y pagar: ' + origin);
  console.log('Carpeta del proyecto: ' + projectRoot);
  console.log('Mercado Pago: ' + (defaultConfig.mpLive ? 'COBROS REALES' : 'CUENTA DE PRUEBA'));
  console.log('Mantén este proceso abierto. La dirección HTTPS cambia al reiniciarlo.\n');
} catch (error) { console.error(error.message); stop(1); }
