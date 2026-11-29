import { Link } from 'react-router-dom';
import { BadgeCheck, ImagePlus, CreditCard, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { Listing } from '../types';
export function FirstPublicationGuide({ listings }: { listings: Listing[] }) {
  const { user } = useAuth();
  const latest = listings[0], paid = latest?.estadoPago === 'confirmado', approved = latest?.moderacion === 'aprobado';
  if (approved) return null;
  const steps = [
    { title: 'Verifica tu celular', text: 'Administración te envía un código por WhatsApp.', done: user?.celularVerificado, to: '/perfil#verificacion', icon: BadgeCheck },
    { title: 'Prepara tu aviso', text: 'Fotos, datos, contacto y plan en una pantalla.', done: Boolean(latest), to: '/publicar', icon: ImagePlus },
    { title: 'Completa el pago', text: paid ? 'Ya recibimos el pago. Sigue la revisión.' : 'Paga y revisa el estado desde tu cuenta.', done: paid, to: latest ? '/mis-anuncios/' + latest.id + '/pago' : '/publicar', icon: CreditCard },
    { title: 'Recibe la aprobación', text: 'Los días empiezan a contar cuando se publica.', done: approved, to: latest ? '/mis-anuncios/' + latest.id + '/pago' : '/publicar', icon: CheckCircle2 },
  ];
  return <section className="publication-guide" aria-labelledby="first-publication"><h2 id="first-publication">Tu primera publicación, paso a paso</h2><ol>{steps.map((s, i) => <li key={s.title} className={s.done ? 'is-complete' : ''}><Link to={s.to}><s.icon size={24}/><span><strong>{i + 1}. {s.title}</strong><small>{s.text}</small></span>{s.done && <CheckCircle2 size={18} aria-label="Completado"/>}</Link></li>)}</ol></section>;
}
