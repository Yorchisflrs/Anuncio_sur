import { Link } from 'react-router-dom';
import { MapPin, ArrowUpRight, BadgeCheck } from 'lucide-react';
import type { Listing } from '../types';
import { date, listingPrice } from '../services/api';

export function ListingCardContent({ listing, eager = false }: { listing: Listing; eager?: boolean }) {
  return <>
    <span className="product-image" data-category={listing.categoriaId}>
      <img src={listing.imagen} alt={listing.titulo} referrerPolicy="no-referrer" loading={eager ? 'eager' : 'lazy'} width="600" height="440" draggable={false}/>
      {(listing.demo || listing.imagenIlustrativa) && <span className="image-badge">{listing.imagenIlustrativa ? "Ilustrativa" : "Referencial"}</span>}
      {listing.destacado && <span className="featured-badge">Destacado</span>}
      {listing.estado === 'dado_de_baja' && <span className="inactive-badge">Dado de baja</span>}
      <span className="card-arrow"><ArrowUpRight size={18}/></span>
    </span>
    <span className="product-body">
      <span className="product-category">{listing.tipoOperacion === 'alquiler' ? 'Alquiler · ' : ''}{listing.categoria}{listing.subcategoria ? ' / ' + listing.subcategoria : ''}</span>
      <span className="product-title">{listing.titulo}</span>
      <span className="product-price">{listingPrice(listing)}</span>
      {listing.vendedorVerificado && <span className="verified-badge"><BadgeCheck size={14} aria-hidden="true"/>Celular verificado</span>}
      <span className="product-location"><span><MapPin size={13}/>{listing.zona.startsWith('Otras localidades') ? 'Sur del Perú' : listing.zona}</span><time dateTime={listing.fechaPublicacion}>{date(listing.fechaPublicacion)}</time></span>
    </span>
  </>;
}

export function ProductCard({ listing }: { listing: Listing }) {
  return <Link to={'/anuncios/' + listing.id} className={'product-card' + (listing.estado === 'dado_de_baja' ? ' inactive-card' : '')}><ListingCardContent listing={listing}/></Link>;
}

/** Fila compacta para comparar precios: foto, título, zona y precio a la vista. */
export function ListingRow({ listing }: { listing: Listing }) {
  return <Link to={'/anuncios/' + listing.id} className="listing-row" data-category={listing.categoriaId}>
    <span className="listing-row-image"><img src={listing.imagen} alt="" referrerPolicy="no-referrer" loading="lazy" width="160" height="120" draggable={false}/>{(listing.demo || listing.imagenIlustrativa) && <span className="image-badge">{listing.imagenIlustrativa ? "Ilustrativa" : "Referencial"}</span>}</span>
    <span className="listing-row-body">
      <span className="product-category">{listing.tipoOperacion === 'alquiler' ? 'Alquiler · ' : ''}{listing.categoria}{listing.subcategoria ? ' / ' + listing.subcategoria : ''}</span>
      <span className="listing-row-title">{listing.titulo}</span>
      <span className="listing-row-meta"><span><MapPin size={13}/>{listing.zona.startsWith('Otras localidades') ? 'Sur del Perú' : listing.zona}</span><time dateTime={listing.fechaPublicacion}>{date(listing.fechaPublicacion)}</time>{listing.vendedorVerificado && <span className="verified-badge"><BadgeCheck size={14} aria-hidden="true"/>Celular verificado</span>}</span>
    </span>
    <span className="listing-row-price">{listingPrice(listing)}{listing.destacado && <small>Destacado</small>}</span>
  </Link>;
}
