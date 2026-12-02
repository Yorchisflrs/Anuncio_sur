import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Eye, EyeOff, ShieldCheck, Check, Mail, Phone, LockKeyhole, MapPin, UserRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError, errorMessage } from '../services/api';
import { validateRegistration } from '../services/validation';
import { FieldError } from '../components/States';
import { GoogleSignIn } from '../components/GoogleSignIn';

export function AuthPage({ mode }: { mode: 'register' | 'login' }) {
  const [desafio, setDesafio] = useState(''), [codigo, setCodigo] = useState('');
  const register = mode === 'register'; const auth = useAuth(); const navigate = useNavigate(); const toast = useToast(); const [params] = useSearchParams();
  const [data, setData] = useState({ nombre: '', correo: '', celular: '', identificador: '', password: '', confirmacion: '' });
  const [fields, setFields] = useState<Record<string, string>>({}); const [message, setMessage] = useState(''); const [visible, setVisible] = useState(false); const [busy, setBusy] = useState(false); const errorRef = useRef<HTMLDivElement>(null);
  const [googleNotice, setGoogleNotice] = useState('');
  const googleState = params.get('google') || '';
  useEffect(() => { setData({ nombre: '', correo: '', celular: '', identificador: '', password: '', confirmacion: '' }); setFields({}); setMessage(''); setVisible(false); }, [mode]);
  useEffect(() => { if (message) errorRef.current?.focus(); }, [message]);
  useEffect(() => {
    const notices: Record<string, string> = {
      vincular: 'Google confirmó tu correo. Escribe tu contraseña de AvisoSur una sola vez para vincular la cuenta; después podrás entrar con Google.',
      cancelado: 'Cancelaste el acceso con Google. Puedes intentarlo otra vez o entrar con tu correo.',
      intento_vencido: 'El intento de Google venció o ya se utilizó. Pulsa Continuar con Google para comenzar de nuevo.',
      no_validado: 'No pudimos confirmar el acceso con Google. Inténtalo nuevamente.',
      no_disponible: 'El acceso con Google no está disponible en este momento. Puedes entrar con tu correo y contraseña.',
    };
    setGoogleNotice(notices[googleState] || '');
    if (googleState !== 'vincular' && googleState !== 'segundo_factor') return;
    const controller = new AbortController();
    api<{ correo?: string; desafio?: string }>('/auth/google/pendiente', { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      if (result.correo) setData(previous => ({ ...previous, identificador: result.correo! }));
      if (result.desafio) setDesafio(result.desafio);
    }).catch(error => { if (!controller.signal.aborted) setMessage(errorMessage(error)); });
    return () => controller.abort();
  }, [googleState]);
  const destination = params.get('next') || '';
  const nextPath = ['/publicar', '/perfil', '/admin'].includes(destination) || /^\/mis-anuncios\/\d+\/pago$/.test(destination) || /^\/anuncios\/\d+$/.test(destination) ? destination : register ? '/publicar' : '/perfil';
  const nextQuery = nextPath !== '/perfil' ? '?next=' + encodeURIComponent(nextPath) : '';
  if (auth.user) return <Navigate to={nextPath} replace/>;
  function change(name: string, value: string) { setData(previous => ({ ...previous, [name]: value })); setFields(previous => ({ ...previous, [name]: '' })); }
  async function submit(event: FormEvent) {
    event.preventDefault(); setMessage('');
    const errors = register ? validateRegistration(data) : { ...(!data.identificador.trim() ? { identificador: 'Escribe tu correo o celular.' } : {}), ...(!data.password ? { password: 'Escribe tu contraseña.' } : {}) };
    if (Object.keys(errors).length) { setFields(errors); setMessage('Revisa los campos señalados para continuar.'); return; }
    setBusy(true); setFields({});
    try {
      if (register) { await auth.register(data); toast('¡Tu cuenta está lista! Bienvenido a AvisoSur.'); navigate(nextPath, { replace: true }); }
      else { const challenge = await auth.login(data.identificador, data.password); if (challenge) { setDesafio(challenge); return; } toast('Has iniciado sesión correctamente.'); navigate(nextPath, { replace: true }); }
    } catch (error) { setMessage(errorMessage(error)); if (error instanceof ApiError) setFields(error.fields); }
    finally { setBusy(false); }
  }
  if (desafio) return <div className="container page-section security-page"><section className="commerce-panel"><h1>Confirma tu acceso</h1><p>Enviamos un código de seis números al correo de tu cuenta administradora. Vence en diez minutos.</p><form onSubmit={async event => { event.preventDefault(); setBusy(true); setMessage(''); try { await auth.confirmSecondFactor(desafio, codigo); navigate(nextPath, { replace: true }); } catch (error) { setMessage(errorMessage(error)); } finally { setBusy(false); } }}><label className="form-field">Código del correo<input inputMode="numeric" autoComplete="one-time-code" value={codigo} maxLength={6} onChange={e => setCodigo(e.target.value.replace(/\D/g, ''))}/></label>{message && <p role="alert" className="error-banner">{message}</p>}<button className="button button-primary" disabled={busy || codigo.length !== 6}>Confirmar acceso</button><button type="button" className="text-link" onClick={() => { setDesafio(''); setCodigo(''); }}>Volver a iniciar sesión</button></form></section></div>;
  const inputProps = (name: string) => ({ 'aria-invalid': Boolean(fields[name]), 'aria-describedby': fields[name] ? name + '-error' : undefined });
  return <div className="container auth-section"><Link className="text-link auth-back" to="/"><ArrowLeft size={16}/>Volver al inicio</Link><div className="auth-layout"><aside className="auth-aside"><div className="eyebrow"><MapPin size={15}/>TU CUENTA EN AVISOSUR</div><h2>Publica y sigue <br/>tus avisos <br/><span>desde aquí.</span></h2><p>Con tu cuenta publicas avisos con fotos, eliges el plan y ves el estado de la revisión y de la vigencia.</p><div className="auth-brand-mark"><img src="/logo-avisosur.jpg" alt="Logo oficial AvisoSur"/><div><strong>AvisoSur</strong><span>Avisos de Puno, Juliaca y el sur.</span></div></div><div className="auth-places"><span><MapPin size={12}/>Puno</span><span><MapPin size={12}/>Juliaca</span><span>Sur del Perú</span></div><div className="auth-benefits"><span><Check size={16}/>Elige tu plan de publicación</span><span><Check size={16}/>Conversa por WhatsApp</span><span><Check size={16}/>Gestiona tus publicaciones</span></div></aside><div className="auth-form-panel"><nav className="auth-tabs" aria-label="Acceso a tu cuenta"><Link to={'/login'+nextQuery} aria-current={!register ? "page" : undefined}>Iniciar sesión</Link><Link to={'/registro'+nextQuery} aria-current={register ? "page" : undefined}>Crear cuenta</Link></nav><span className="section-kicker">{register ? 'CREA TU CUENTA' : 'INICIA SESIÓN'}</span><h1>{register ? 'Crea tu cuenta.' : 'Bienvenido de nuevo.'}</h1><p>{register ? 'Unos pocos datos y estarás listo para comprar y vender.' : 'Ingresa para publicar y gestionar tus anuncios.'}</p>{!register && params.get('next') === '/publicar' && <div className="notice">Inicia sesión para publicar tu anuncio.</div>}{googleNotice && <div className="google-auth-notice" role="status">{googleNotice}</div>}<GoogleSignIn next={nextPath} disabled={busy || auth.loading}/><form onSubmit={submit} noValidate>{message && <div ref={errorRef} className="error-banner" role="alert" tabIndex={-1}>{message}</div>}{register ? <><label className="form-field">Nombre para mostrar<div className="input-with-icon"><UserRound size={18}/><input name="nombre" placeholder="Ej. Rosa Quispe o Cuartos La Merced" autoComplete="name" maxLength={60} value={data.nombre} onChange={event => change('nombre', event.target.value)} {...inputProps('nombre')}/></div><FieldError id="nombre-error" message={fields.nombre}/><span className="field-hint">Así te verán en tus avisos. Puede ser tu nombre o el de tu negocio; tu correo no se muestra.</span></label><label className="form-field">Correo electrónico<div className="input-with-icon"><Mail size={18}/><input type="email" name="correo" placeholder="tu@email.com" autoComplete="email" maxLength={254} value={data.correo} onChange={event => change('correo', event.target.value)} {...inputProps('correo')}/></div><FieldError id="correo-error" message={fields.correo}/></label><label className="form-field">Celular peruano<div className="input-with-icon"><Phone size={18}/><span className="phone-prefix">+51</span><input type="tel" name="celular" placeholder="9XXXXXXXX" autoComplete="tel-national" maxLength={9} inputMode="numeric" value={data.celular} onChange={event => change('celular', event.target.value.replace(/\D/g, ''))} {...inputProps('celular')}/></div><FieldError id="celular-error" message={fields.celular}/><span className="field-hint">Se usará para que te contacten por WhatsApp.</span></label></> : <label className="form-field">Correo electrónico o celular<div className="input-with-icon"><Mail size={18}/><input name="identificador" placeholder="tu@email.com o tu celular" autoComplete="username" value={data.identificador} onChange={event => change('identificador', event.target.value)} {...inputProps('identificador')}/></div><FieldError id="identificador-error" message={fields.identificador}/></label>}<label className="form-field">Contraseña<div className="input-with-icon"><LockKeyhole size={18}/><input type={visible ? 'text' : 'password'} name="password" placeholder={register ? 'Al menos 8 caracteres' : 'Tu contraseña'} autoComplete={register ? 'new-password' : 'current-password'} value={data.password} onChange={event => change('password', event.target.value)} {...inputProps('password')}/><button type="button" className="password-toggle" aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'} onClick={() => setVisible(value => !value)}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button></div><FieldError id="password-error" message={fields.password}/></label>{register && <label className="form-field">Confirmar contraseña<div className="input-with-icon"><LockKeyhole size={18}/><input type={visible ? 'text' : 'password'} name="confirmacion" placeholder="Repite tu contraseña" autoComplete="new-password" value={data.confirmacion} onChange={event => change('confirmacion', event.target.value)} {...inputProps('confirmacion')}/></div><FieldError id="confirmacion-error" message={fields.confirmacion}/></label>}<button className="button button-primary full-width auth-submit" disabled={busy || auth.loading}>{busy ? (register ? 'Creando tu cuenta…' : 'Ingresando…') : (register ? 'Crear mi cuenta' : 'Iniciar sesión')}<ArrowRight size={17}/></button></form>{!register && <Link className="text-link recovery-link" to="/recuperar">Olvidé mi contraseña</Link>}<p className="auth-switch">{register ? '¿Ya tienes una cuenta?' : '¿Aún no tienes una cuenta?'} <Link to={(register ? '/login' : '/registro')+nextQuery}>{register ? 'Inicia sesión' : 'Regístrate gratis'}</Link></p>{register ? <p className="secure-note"><ShieldCheck size={16}/><span>Conoce cómo usamos tus datos en nuestra <Link to="/ayuda/privacidad">política de privacidad</Link>.</span></p> : null}</div></div></div>;
}
