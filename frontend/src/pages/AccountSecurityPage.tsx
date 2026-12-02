import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Mail, LockKeyhole, CheckCircle2 } from 'lucide-react';
import { api, errorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import '../publication-commerce.css';
export function AccountSecurityPage() {
  const { user } = useAuth();
  const location = useLocation(), reset = location.pathname === '/restablecer', change = location.pathname === '/seguridad';
  const [token] = useState(() => location.hash.slice(1));
  const [data, setData] = useState({ correo: '', actual: '', password: '', confirmacion: '' });
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [success, setSuccess] = useState('');
  useEffect(() => { if (reset && window.location.hash) window.history.replaceState(null, '', '/restablecer'); }, [reset]);
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy) return; setBusy(true); setError('');
    try { const result = await api<{ message: string }>(change ? '/perfil/password' : reset ? '/auth/restablecer' : '/auth/recuperar', { method: 'POST', body: JSON.stringify({ ...data, token }) }); setSuccess(result.message); setData({ correo: '', actual: '', password: '', confirmacion: '' }); }
    catch (failure) { setError(errorMessage(failure)); } finally { setBusy(false); }
  }
  if (change && user?.passwordLocal === false) return <div className="container page-section security-page"><section className="commerce-panel"><span className="section-kicker">TU CUENTA SEGURA</span><h1>Tu acceso está vinculado a Google</h1><p>Para ingresar a AvisoSur, elige «Continuar con Google». La contraseña de tu cuenta de Google se administra en Google.</p><a className="button button-outline" href="https://myaccount.google.com/security" target="_blank" rel="noopener noreferrer">Seguridad de mi cuenta de Google</a><Link className="text-link" to="/perfil">Volver a mi cuenta</Link></section></div>;
  return <div className="container page-section security-page"><section className="commerce-panel"><span className="section-kicker">TU CUENTA SEGURA</span><h1>{change ? 'Cambia tu contraseña' : reset ? 'Elige una nueva contraseña' : 'Recupera tu cuenta'}</h1><p>{change ? 'Al guardar, se cerrarán las sesiones abiertas en otros dispositivos.' : reset ? 'Este enlace sirve una sola vez y vence a los 30 minutos.' : 'Te enviaremos un enlace para que puedas volver a ingresar.'}</p>{error && <p className="error-banner" role="alert">{error}</p>}{success ? <div role="status" className="commerce-success"><CheckCircle2/><p>{success}</p><Link className="button button-primary" to={change ? '/perfil' : '/login'}>{change ? 'Volver a mi cuenta' : 'Iniciar sesión'}</Link></div> : <form onSubmit={submit}>{!change && !reset ? <label className="form-field"><Mail size={20}/>Correo de tu cuenta<input type="email" autoComplete="email" required value={data.correo} onChange={e => setData({ ...data, correo: e.target.value })}/></label> : <>{change && <label className="form-field">Contraseña actual<input required type="password" autoComplete="current-password" value={data.actual} onChange={e => setData({ ...data, actual: e.target.value })}/></label>}<label className="form-field"><LockKeyhole size={20}/>Nueva contraseña<input required minLength={change ? 10 : 8} type="password" autoComplete="new-password" value={data.password} onChange={e => setData({ ...data, password: e.target.value })}/><span className="field-hint">Usa una frase que recuerdes, con al menos {change ? 10 : 8} caracteres.</span></label><label className="form-field">Repite la contraseña<input required type="password" autoComplete="new-password" value={data.confirmacion} onChange={e => setData({ ...data, confirmacion: e.target.value })}/></label></>}<button className="button button-primary full-width" disabled={busy}>{busy ? 'Guardando…' : change || reset ? 'Guardar contraseña' : 'Enviar enlace de recuperación'}</button></form>}<Link className="text-link" to={change ? '/perfil' : '/login'}>Volver</Link></section></div>;
}
