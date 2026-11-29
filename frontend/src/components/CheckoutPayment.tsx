import { useEffect, useState } from 'react';
import { CreditCard, RefreshCw, Download, Copy } from 'lucide-react';
import { useResource } from '../hooks/useResource';
import { api, errorMessage, price } from '../services/api';
export function CheckoutPayment({ id, amount, confirmed, reload }: { id: number; amount: number; confirmed: boolean; reload: () => void }) {
  const options = useResource<{ disponible: boolean; pruebas: boolean }>('/pagos/opciones');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    if (confirmed || !options.data?.disponible) return;
    let runs = 0; const timer = window.setInterval(() => { if (document.visibilityState === 'visible') { reload(); runs++; } if (runs >= 12) window.clearInterval(timer); }, 10000);
    return () => window.clearInterval(timer);
  }, [confirmed, options.data?.disponible, reload]);
  async function sync() { setBusy(true); setError(''); try { await api('/anuncios/'+id+'/pagos/sincronizar', { method:'POST', body:'{}' }); reload(); } catch(e) { setError(errorMessage(e)); } finally { setBusy(false); } }
  async function checkout() {
    if (busy) return; setBusy(true); setError('');
    try { const result = await api<{ url: string }>('/anuncios/' + id + '/checkout', { method: 'POST', body: '{}' }); window.location.assign(result.url); }
    catch (e) { setError(errorMessage(e)); setBusy(false); }
  }
  if (confirmed) return <section className="commerce-panel"><h2>Pago confirmado</h2><p>Tu pago ya está registrado. Administración revisará el contenido antes de publicarlo. No necesitas pagar de nuevo.</p><button className="button button-outline" onClick={reload}><RefreshCw size={18}/>Actualizar estado</button></section>;
  if (!options.data?.disponible) return null;
  return <section className="commerce-panel automatic-payment"><CreditCard size={30}/><h2>Paga desde este celular</h2><p>{options.data.pruebas ? 'Entorno de prueba: no se está cobrando dinero real.' : 'Continúa en Mercado Pago. AvisoSur confirmará el resultado en su servidor.'}</p><button className="button button-primary full-width" disabled={busy} onClick={checkout}>{busy ? 'Preparando pago…' : `Pagar ${price(amount)} con Mercado Pago`}</button><button className="text-link" disabled={busy} onClick={sync}>Ya regresé del pago: revisar estado</button>{error && <p role="alert" className="field-error">{error}</p>}</section>;
}
export function SamePhonePayment({ qr, number }: { qr: string | null; number: string }) {
  const [message, setMessage] = useState('');
  async function copy() { try { await navigator.clipboard.writeText(number); setMessage('Número copiado.'); } catch { setMessage('Selecciona y copia el número: ' + number); } }
  return <div className="same-phone-payment"><strong>¿Estás pagando desde este mismo celular?</strong><p>Guarda el QR y ábrelo desde la galería de tu billetera, si esa función está disponible. También puedes copiar el número.</p><div>{qr && <a className="button button-outline" href={qr} download="QR-AvisoSur.webp"><Download size={18}/>Guardar QR</a>}{number && <button className="button button-outline" type="button" onClick={copy}><Copy size={18}/>Copiar número</button>}</div><p role="status">{message}</p></div>;
}
