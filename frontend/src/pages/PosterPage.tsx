import { Link, useParams } from 'react-router-dom';
import { Printer, Share2 } from 'lucide-react';
import { useState } from 'react';
import type { ListingDetail } from '../types';
import { useResource } from '../hooks/useResource';
import { listingPrice } from '../services/api';
import { ErrorState, Loading } from '../components/States';
export function PosterPage() {
  const { id } = useParams(), result = useResource<ListingDetail>('/anuncios/' + id), [message, setMessage] = useState('');
  if (result.loading) return <Loading label="Preparando afiche…"/>;
  const ad = result.data;
  if (!ad || result.error || ad.estadoPago !== 'confirmado' || ad.moderacion !== 'aprobado') return <ErrorState message={result.error || 'El aviso debe estar publicado para compartir su afiche.'} retry={result.reload}/>;
  async function share() { const url = window.location.origin + '/anuncios/' + id; try { if (navigator.share) await navigator.share({ title: ad!.titulo, url }); else { await navigator.clipboard.writeText(url); setMessage('Enlace copiado.'); } } catch { setMessage('Puedes copiar el enlace del aviso desde la barra del navegador.'); } }
  return <div className="container page-section poster-page"><div className="poster-toolbar"><button className="button button-primary" onClick={() => window.print()}><Printer size={19}/>Imprimir o guardar PDF</button><button className="button button-outline" onClick={share}><Share2 size={19}/>Compartir aviso</button><Link to={'/anuncios/' + id}>Volver al aviso</Link><p role="status">{message}</p></div><article className="print-poster"><img className="poster-logo" src="/logo-avisosur.jpg" alt="AvisoSur"/><span>Avisos de Puno y Juliaca</span><h1>{ad.titulo}</h1><p className="poster-price">{listingPrice(ad)}</p><img className="poster-photo" src={ad.imagen} alt={ad.titulo}/><p>{ad.descripcion.slice(0, 650)}</p><p><strong>{ad.zona}</strong> · {ad.referencia || ad.direccion}</p><div className="poster-qr"><img src={'/api/anuncios/' + id + '/qr'} alt="QR para abrir el anuncio"/><div><h2>Escanea para ver fotos y contacto</h2><p>{window.location.origin}/anuncios/{id}</p><small>Consulta en la web si el aviso sigue disponible.</small></div></div></article></div>;
}
