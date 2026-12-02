import { useRef, useState } from 'react';
import { useResource } from '../hooks/useResource';

export function GoogleSignIn({ next, disabled = false }: { next: string; disabled?: boolean }) {
  const options = useResource<{ disponible: boolean }>('/auth/google/opciones');
  const [starting, setStarting] = useState(false);
  const inFlight = useRef(false);
  function start() {
    if (inFlight.current || !options.data?.disponible || disabled) return;
    inFlight.current = true; setStarting(true);
    window.location.assign('/api/auth/google/iniciar?next=' + encodeURIComponent(next));
  }
  return <div className="google-signin"><button className="google-signin-button" type="button" disabled={disabled || starting || !options.data?.disponible} onClick={start}><img src="/google-g.svg" width="20" height="20" alt="" aria-hidden="true"/><span>{starting ? 'Conectando con Google…' : 'Continuar con Google'}</span></button>{!options.loading && !options.data?.disponible && <p className="google-signin-unavailable">El acceso con Google está temporalmente en preparación. Puedes usar tu correo y contraseña.</p>}<div className="auth-divider"><span>o continúa con tu correo</span></div></div>;
}
