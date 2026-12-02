type PaymentWindow = Window & { MP_DEVICE_SESSION_ID?: string };
let preparing: Promise<string | null> | null = null;
const currentId = () => {
  const id = (window as PaymentWindow).MP_DEVICE_SESSION_ID;
  return typeof id === 'string' && /^[a-zA-Z0-9._-]{8,1024}$/.test(id) ? id : null;
};

/** Solo se carga en la pantalla de pago; nunca se inventa un identificador. */
export function preparePaymentDevice(): Promise<string | null> {
  const existing = currentId();
  if (existing) return Promise.resolve(existing);
  if (preparing) return preparing;
  preparing = new Promise<string | null>(resolve => {
    const script = document.createElement('script');
    script.src = 'https://www.mercadopago.com/v2/security.js';
    script.async = true;
    script.setAttribute('view', 'checkout');
    script.dataset.paymentSecurity = 'mercadopago';
    const nonce = document.querySelector<HTMLMetaElement>('meta[name="csp-nonce"]')?.content;
    if (nonce) script.nonce = nonce;
    const finish = (id: string | null) => {
      window.clearInterval(poll); window.clearTimeout(timeout);
      if (!id) script.remove();
      resolve(id);
    };
    const poll = window.setInterval(() => { const id = currentId(); if (id) finish(id); }, 100);
    const timeout = window.setTimeout(() => finish(currentId()), 10000);
    script.onerror = () => finish(null);
    document.head.appendChild(script);
  }).finally(() => { preparing = null; });
  return preparing;
}
