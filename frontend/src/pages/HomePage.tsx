import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, MapPin, Plus, Search, MessageCircle, Check, Handshake, Lightbulb, Megaphone, MoveUpRight } from 'lucide-react';
import type { CatalogResult, Category, PublicacionConfig } from '../types';
import { ZONES } from '../types';
import { useResource } from '../hooks/useResource';
import { SearchBar } from '../components/SearchBar';
import { HeroShowcase } from '../components/HeroShowcase';
import { ProductCard } from '../components/ProductCard';
import { CategoryTiles } from '../components/CategoryTiles';
import { CardSkeletons, EmptyState, ErrorState } from '../components/States';
import { COVERAGE, PRICE_RANGES, QUICK_SEARCHES } from '../data/directory';
import '../publication-commerce.css';
import '../commerce-home.css';
import { LocalLandmarks } from '../components/LocalLandmarks';

const BENEFITS = [
  { icon: Megaphone, title: 'Publica con fotos y vigencia', text: 'Hasta siete fotos y un plan cuyos días empiezan a contar cuando se aprueba el aviso.', to: '/publicar' },
  { icon: Handshake, title: 'Contacto directo por WhatsApp', text: 'Escribes a quien publica con un mensaje ya preparado. Tú decides cuándo enviarlo.', to: '/ayuda/terminos' },
  { icon: Lightbulb, title: 'Revisa antes de pagar', text: 'Mira el producto o el cuarto en persona antes de entregar dinero.', to: '/ayuda/seguridad' }
];

export function HomePage() {
  const [filters, setFilters] = useState({ categoriaId: '', zona: '', precio: '', sort: 'recent' });
  const query = new URLSearchParams();
  if (filters.categoriaId) query.set('categoriaId', filters.categoriaId);
  if (filters.zona) query.set('zona', filters.zona);
  const [min, max] = filters.precio.split('-');
  if (min) query.set('min', min);
  if (max) query.set('max', max);
  if (filters.sort !== 'recent') query.set('sort', filters.sort);
  const catalog = useResource<CatalogResult>('/anuncios?limit=8&' + query);
  const showcase = useResource<CatalogResult>('/anuncios?limit=24');
  const categories = useResource<Category[]>('/categorias');
  const publication = useResource<PublicacionConfig>('/publicacion');
  const hasFilters = filters.categoriaId || filters.zona || filters.precio;

  return <div className="home-page">
    <section className="hero">
      <div className="container hero-inner">
      <div className="hero-content">
        <span className="eyebrow"><span className="live-dot"/>{showcase.data ? showcase.data.total + (showcase.data.total === 1 ? ' AVISO EN EL CATÁLOGO' : ' AVISOS EN EL CATÁLOGO') : 'AVISOS CLASIFICADOS'} · PUNO Y JULIACA</span>
        <h1 className="hero-title-informative">Motos, cuartos y electrodomésticos <span>en Puno y Juliaca</span><span className="heading-dot">.</span></h1>
        <p>Explora las fotos y compara categorías.<br/>Los avisos marcados «Referencial» son ejemplos sin contacto de venta.</p>
        <SearchBar/>
        <div className="quick-searches"><span>Prueba con</span>{QUICK_SEARCHES.slice(0, 3).map(item => <Link key={item.label} to={item.to}>{item.label}<ArrowUpRight size={12}/></Link>)}</div>
        <div className="hero-links"><Link className="button button-primary" to="/anuncios">Explorar anuncios <ArrowRight size={18}/></Link><Link className="hero-publish" to="/publicar"><Plus size={18}/>Quiero publicar</Link></div>
        <div className="hero-note"><span><Check size={15}/>Pago y aprobación antes de publicar</span><span><MessageCircle size={15}/>Contacto directo</span></div>
      </div>
      {showcase.data?.anuncios.length ? <HeroShowcase listings={showcase.data.anuncios} total={showcase.data.total}/> : <div className="hero-publication-invite"><span className="section-kicker">TODAVÍA NO HAY AVISOS PUBLICADOS</span><h2>Publica el primer<br/>aviso de tu zona.</h2><p>Cuartos, vehículos y productos para el hogar. Tú añades las fotos; revisamos el aviso y confirmamos el pago antes de publicarlo.</p><div className="hero-reference-photos"><figure><img src="/images/referencias/habitacion-referencial.webp" alt="Habitación de referencia"/><figcaption>Alquileres</figcaption></figure><figure><img src="/images/referencias/auto-referencial.webp" alt="Automóvil de referencia"/><figcaption>Vehículos</figcaption></figure><figure><img src="/images/referencias/refrigeradora-referencial.webp" alt="Refrigeradora de referencia"/><figcaption>Hogar</figcaption></figure></div><small>Imágenes referenciales de categorías, no ofertas disponibles.</small><details className="reference-credits"><summary>Créditos de las fotografías</summary><p>Habitación: Alanthebox; refrigeradora: Richard Chris 29. Ambas de Wikimedia Commons, CC0. Automóvil compacto: <a href="https://commons.wikimedia.org/wiki/File:Volkswagen_Golf_1%2C6.jpg" target="_blank" rel="noopener noreferrer">Bene Riobó / Wikimedia Commons</a>, <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>. Imágenes redimensionadas y convertidas a WebP; la del automóvil mantiene esa licencia.</p></details><Link className="button button-primary" to="/publicar">Crear mi anuncio <ArrowRight size={18}/></Link></div>}
    </div></section>
    <div className="demo-strip"><div className="container"><span className="demo-dot"/>Las publicaciones reales pasan por revisión y confirmación de pago. Las marcadas «Referencial» son ejemplos del catálogo.</div></div>

    <section className="container publication-pricing-section" id="planes"><div className="section-heading"><div><span className="section-kicker">PLANES PARA PUBLICAR</span><h2>Cuánto cuesta publicar un aviso.</h2><p>La vigencia empieza después de la aprobación. Los pagos se verifican manualmente.</p></div><Link className="text-link" to="/publicar">Preparar mi anuncio <ArrowUpRight size={18}/></Link></div><div className="public-pricing-grid">{publication.data?.planes.filter(plan=>plan.activo).map(plan=><article className="commerce-panel public-pricing-card" key={plan.id}><span>{plan.destacado?'Plan destacado':'Tu publicación en AvisoSur'}</span><h3>{plan.nombre}</h3><strong>{'S/ '+plan.precio.toFixed(2)}</strong><p>{plan.dias} días visibles después de aprobarse{plan.bonoPrimerAnuncio>0?` · +${plan.bonoPrimerAnuncio} días en tu primera publicación aprobada`:''}.</p><Link className="button button-primary" to="/publicar">Elegir este plan <ArrowRight size={18}/></Link></article>)}</div><div className="publication-process"><span><b>1</b>Crea tu anuncio</span><span><b>2</b>Paga y adjunta el comprobante</span><span><b>3</b>Administración revisa y publica</span></div></section>

    <section className="container categories-section"><div className="section-heading"><div><span className="section-kicker">CATEGORÍAS</span><h2>Vehículos, inmuebles y electrodomésticos.</h2></div><Link className="text-link" to="/categorias">Todas las categorías <ArrowUpRight size={18}/></Link></div><CategoryTiles categories={categories.data} loading={categories.loading}/></section>

    <section className="container recent-section">
      <div className="section-heading"><div><span className="section-kicker">ÚLTIMOS AVISOS</span><h2>Publicados recientemente.</h2><p>Precio, zona y fecha de cada aviso aprobado.</p></div><Link className="text-link" to="/anuncios">Ver todos los avisos <ArrowUpRight size={18}/></Link></div>
      <div className="recent-toolbar"><span className="toolbar-label">Filtrar</span><div className="quick-filters" role="group" aria-label="Filtrar anuncios recientes">
        <label><span>Categoría</span><select value={filters.categoriaId} onChange={event => setFilters({ ...filters, categoriaId: event.target.value })}><option value="">Todas las categorías</option>{categories.data?.map(category => <option key={category.id} value={category.id}>{category.nombre}</option>)}</select></label>
        <label><span>Zona</span><select value={filters.zona} onChange={event => setFilters({ ...filters, zona: event.target.value })}><option value="">Todas las zonas</option>{ZONES.map(zone => <option key={zone} value={zone}>{zone.startsWith('Otras') ? 'Otras localidades' : zone}</option>)}</select></label>
        <label><span>Precio</span><select value={filters.precio} onChange={event => setFilters({ ...filters, precio: event.target.value })}>{PRICE_RANGES.map(range => <option key={range.value} value={range.value}>{range.label}</option>)}</select></label>
        <label><span>Orden</span><select value={filters.sort} onChange={event => setFilters({ ...filters, sort: event.target.value })}><option value="recent">Más recientes</option><option value="price_asc">Menor precio</option><option value="price_desc">Mayor precio</option></select></label>
      </div></div>
      {catalog.loading && !catalog.data ? <CardSkeletons count={8}/> : catalog.error ? <ErrorState message={catalog.error} retry={catalog.reload}/> : catalog.data?.anuncios.length ? <div className={'product-grid' + (catalog.loading ? ' is-refreshing' : '')}>{catalog.data.anuncios.map(listing => <ProductCard key={listing.id} listing={listing}/>)}</div> : <EmptyState title={hasFilters?'No hay anuncios con esos filtros':'El próximo anuncio puede ser el tuyo'} action={hasFilters?<button className="button button-primary" onClick={() => setFilters({ categoriaId: '', zona: '', precio: '', sort: 'recent' })}>Limpiar filtros</button>:<Link className="button button-primary" to="/publicar">Enviar mi anuncio</Link>}>{hasFilters?'Prueba con otra categoría, zona o rango de precio.':'Aquí aparecerán las publicaciones aprobadas, con pago confirmado y vigencia disponible.'}</EmptyState>}
      {catalog.data && catalog.data.total > 0 && <div className="recent-footer"><span><strong>{catalog.data.anuncios.length}</strong> de <strong>{catalog.data.total}</strong> anuncios{hasFilters ? ' con estos filtros' : ' activos'}</span><Link className="text-link" to={'/anuncios?' + query}>Ver la lista completa <ArrowRight size={17}/></Link></div>}
    </section>

    <section className="benefits-section"><div className="container"><div className="section-heading"><div><span className="section-kicker">CÓMO FUNCIONA</span><h2>Avisos revisados.<br/>Contacto directo.</h2></div><p className="section-aside">Buscar es gratis. Publicar tiene un costo según el plan,<br/>y cada aviso se revisa antes de mostrarse.</p></div><div className="trust-grid">{BENEFITS.map(({ icon: Icon, title, text, to }, i) => <Link key={title} to={to} className="trust-card"><div className="benefit-top"><span><Icon size={24}/></span><small>0{i + 1}</small></div><h3>{title}</h3><p>{text}</p><ArrowUpRight className="benefit-arrow" size={19}/></Link>)}</div></div></section>

    <section className="container coverage-section"><div className="coverage-copy"><span className="section-kicker">ZONAS</span><h2>Avisos por<br/><span>ciudad.</span></h2><p>Puno, Juliaca y otras localidades del sur. Elige tu ciudad para ver cuántos avisos hay y revisarlos.</p><Link className="text-link" to="/anuncios">Ver todos los avisos <ArrowUpRight size={18}/></Link></div><div className="coverage-directory"><div className="coverage-directory-head"><span><MapPin size={17}/>DIRECTORIO REGIONAL</span><span>Perú / Puno</span></div><ul className="coverage-list">{COVERAGE.map((item, index) => <ZoneRow key={item.zona} zona={item.zona} label={item.label} index={index}/>)}</ul><p className="coverage-footnote">Elige una localidad para ver sus anuncios disponibles.</p></div></section>

    <LocalLandmarks/><section className="how-section"><div className="container"><div className="section-heading centered"><span className="section-kicker">CÓMO COMPRAR</span><h2>Busca, consulta y revisa antes de pagar.</h2></div><div className="steps-grid"><div><span className="step-icon"><Search size={25}/><small>01</small></span><h3>Busca</h3><p>Filtra por categoría, zona y precio para comparar.</p></div><div><span className="step-icon"><MessageCircle size={25}/><small>02</small></span><h3>Conversa</h3><p>Resuelve tus dudas directamente por WhatsApp.</p></div><div><span className="step-icon"><Handshake size={25}/><small>03</small></span><h3>Coordina</h3><p>Revisa el producto y acuerda la entrega con el vendedor.</p></div></div></div></section>

    <section className="container cta-section"><div><span className="cta-badge"><Plus size={14}/>PUBLICA TU AVISO</span><h2>¿Vendes o alquilas algo<br/>en Puno o Juliaca?</h2><p>Elige un plan, sube tus fotos y sigue la revisión desde tu cuenta.</p></div><Link className="button button-white" to="/publicar">Preparar mi publicación <MoveUpRight size={20}/></Link></section>
  </div>;
}

function ZoneRow({ zona, label, index }: { zona: string; label: string; index: number }) {
  const result = useResource<CatalogResult>('/anuncios?limit=1&zona=' + encodeURIComponent(zona));
  return <li><Link to={'/anuncios?zona=' + encodeURIComponent(zona)}><span className="zone-index">0{index + 1}</span><span className="zone-name"><strong>{zona.startsWith('Otras') ? 'Más al sur' : zona}</strong><small>{label}</small></span><span className="zone-total">{result.data ? result.data.total + (result.data.total === 1 ? ' anuncio' : ' anuncios') : '—'}<ArrowUpRight size={18}/></span></Link></li>;
}
