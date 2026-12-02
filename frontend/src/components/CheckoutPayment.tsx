import { useEffect, useRef, useState } from 'react';
import { CreditCard, RefreshCw, Download, Copy } from 'lucide-react';
import { useResource } from '../hooks/useResource';
import { api, ApiError, errorMessage, price } from '../services/api';
import { preparePaymentDevice } from '../services/paymentDevice';
type PaymentResult = { id: string; estado: string; detalle: string; medio: string; mensaje: string };
type PaymentSync = { resultado: PaymentResult | null };
export function CheckoutPayment({ id, amount, confirmed, reload }: { id: number; amount: number; confirmed: boolean; reload: () => void }) {
  const options = useResource<{ disponible: boolean; pruebas: boolean; mensaje?: string }>('/pagos/opciones');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [result, setResult] = useState<PaymentResult | null>(null);
  const checked = useRef<number | null>(null);
  const inFlight = useRef(false);
  useEffect(() => { if (!confirmed && options.data?.disponible) void preparePaymentDevice(); }, [confirmed, options.data?.disponible]);
  useEffect(() => {
    if (checked.current === id || confirmed || !options.data?.disponible) return;
    checked.current = id;
    setResult(null);
    // El retorno de Checkout Pro y las visitas posteriores consultan el pago real.
    // Así la confirmación también funciona si el webhook aún no está configurado.
    api<PaymentSync>('/anuncios/' + id + '/pagos/sincronizar', { method: 'POST', body: '{}' })
      .then(data => { if (checked.current === id) { setResult(data.resultado); reload(); } })
      .catch(error => setError(errorMessage(error)));
  }, [id, confirmed, options.data?.disponible, reload]);
  useEffect(() => {
    if (confirmed || !options.data?.disponible) return;
    let runs = 0; const timer = window.setInterval(() => { if (document.visibilityState === 'visible') { reload(); runs++; } if (runs >= 12) window.clearInterval(timer); }, 10000);
    return () => window.clearInterval(timer);
  }, [confirmed, options.data?.disponible, reload]);
  async function sync() { if (inFlight.current) return; inFlight.current = true; setBusy(true); setError(''); try { const data=await api<PaymentSync>('/anuncios/'+id+'/pagos/sincronizar', { method:'POST', body:'{}' }); setResult(data.resultado); reload(); } catch(e) { setError(errorMessage(e)); } finally { inFlight.current=false; setBusy(false); } }
  async function checkout() {
    if (inFlight.current) return; inFlight.current = true; setBusy(true); setError('');
    try {
      const deviceId = await preparePaymentDevice();
      if (!deviceId) throw new Error('No pudimos preparar la verificación de Mercado Pago. Recarga la página o prueba en un navegador sin bloqueadores para este sitio. Tu anuncio sigue guardado.');
      const checkout = await api<{ url: string }>('/anuncios/' + id + '/checkout', { method: 'POST', headers: { 'X-Meli-Session-Id': deviceId }, body: '{}' });
      window.location.assign(checkout.url);
    } catch (e) { if (e instanceof ApiError && e.status === 409) reload(); setError(errorMessage(e)); inFlight.current=false; setBusy(false); }
  }
  if (confirmed) return <section className="commerce-panel"><h2>Pago confirmado</h2><p>Tu pago ya está registrado. Administración revisará el contenido antes de publicarlo. No necesitas pagar de nuevo.</p><button className="button button-outline" onClick={reload}><RefreshCw size={18}/>Actualizar estado</button></section>;
  if (options.loading && !options.data) return <section className="commerce-panel" role="status"><h2>Preparando tus opciones de pago…</h2></section>;
  if (options.error) return <section className="commerce-panel"><h2>Opciones de pago</h2><p role="alert">{options.error}</p><button className="button button-outline" onClick={options.reload}>Volver a consultar</button></section>;
  if (!options.data?.disponible) return <section className="commerce-panel"><h2>Tu anuncio está guardado</h2><p>{options.data?.mensaje || 'Puedes pagar con el QR y enviar tu comprobante. Administración revisará el pago y el anuncio.'}</p><button className="text-link" onClick={options.reload}>Actualizar opciones de pago</button></section>;
  const processing = result && ['pending', 'in_process', 'authorized'].includes(result.estado);
  return <section className="commerce-panel automatic-payment"><CreditCard size={30}/><h2>Paga con Mercado Pago</h2><p>Total de tu publicación: <strong>{price(amount)}</strong></p><p>{options.data.pruebas ? 'Prueba de integración: continúa solo con una cuenta compradora de prueba de Mercado Pago.' : 'Elige Yape, tarjeta u otro medio disponible en Mercado Pago. El pago se procesa en su página segura.'}</p>{result && <div className="payment-provider-result" data-payment-state={result.estado} role={result.estado === 'rejected' ? 'alert' : 'status'}><strong>{result.estado === 'rejected' ? 'El último intento fue rechazado' : processing ? 'Tu pago está en proceso' : 'Resultado del pago'}</strong><p>{result.mensaje}</p><small>Operación {result.id}{result.medio === 'yape' ? ' · Yape' : ''}</small></div>}<button className="button button-primary full-width" data-mp-checkout-cta="checkout-pro" disabled={busy || Boolean(processing)} onClick={checkout}>{busy ? 'Preparando pago seguro…' : result?.estado === 'rejected' ? 'Elegir otro medio en Mercado Pago' : `Pagar ${price(amount)} con Mercado Pago`}</button><button className="text-link" disabled={busy} onClick={sync}>Consultar el estado de mi pago</button>{error && <p role="alert" className="field-error">{error}</p>}</section>;
}
export function SamePhonePayment({ qr, number }: { qr: string | null; number: string }) {
  const [message, setMessage] = useState('');
  async function copy() { try { await navigator.clipboard.writeText(number); setMessage('Número copiado.'); } catch { setMessage('Selecciona y copia el número: ' + number); } }
  return <div className="same-phone-payment"><strong>¿Estás pagando desde este mismo celular?</strong><p>Guarda el QR y ábrelo desde la galería de tu billetera, si esa función está disponible. También puedes copiar el número.</p><div>{qr && <a className="button button-outline" href={qr} download="QR-AvisoSur.webp"><Download size={18}/>Guardar QR</a>}{number && <button className="button button-outline" type="button" onClick={copy}><Copy size={18}/>Copiar número</button>}</div><p role="status">{message}</p></div>;
}
