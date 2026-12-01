import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Check, ChevronDown, Clock3, CreditCard, ImagePlus, MapPin, Megaphone, MessageCircle, Plus, ShieldCheck, Smartphone } from 'lucide-react';
import type { CatalogResult, Category, PublicacionConfig } from '../types';
import { ZONES } from '../types';
import { useResource } from '../hooks/useResource';
import { SearchBar } from '../components/SearchBar';
import { HeroShowcase } from '../components/HeroShowcase';
import { ProductCard } from '../components/ProductCard';
import { CategoryTiles } from '../components/CategoryTiles';
import { CardSkeletons, EmptyState, ErrorState } from '../components/States';
import { balancedListings } from '../components/balancedListings';
import { LOCAL_LANDMARKS } from '../components/LocalLandmarks';
import { PRICE_RANGES, QUICK_SEARCHES } from '../data/directory';
import { price } from '../services/api';
import '../publication-commerce.css';
import '../commerce-home.css';

const STEPS = [
  { icon: ImagePlus, title: 'Prepara tu anuncio', text: 'Crea tu cuenta y añade tus fotos, precio y ubicación. No tienes que esperar un código para enviar el anuncio.' },
  { icon: CreditCard, title: 'Elige tu plan y paga', text: 'Conoce el costo antes de pagar. Usa Mercado Pago cuando esté habilitado, o Yape con comprobante.' },
  { icon: ShieldCheck, title: 'Revisamos y publicamos', text: 'Confirmamos el pago y revisamos el contenido. Tus días empiezan cuando el anuncio se aprueba.' },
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
  const catalog = useResource<CatalogResult>('/anuncios?limit=48&' + query);
  const categories = useResource<Category[]>('/categorias');
  const publication = useResource<PublicacionConfig>('/publicacion');
  const hasFilters = Boolean(filters.categoriaId || filters.zona || filters.precio);
  const discovery = catalog.data ? (hasFilters || filters.sort !== 'recent' ? catalog.data.anuncios : balancedListings(catalog.data.anuncios)).slice(0, 8) : [];
  // La portada mantiene su selección estable mientras se filtra la sección inferior.
  const showcase = useResource<CatalogResult>('/anuncios?limit=48');
  const plans = publication.data?.planes.filter(plan => plan.activo) ?? [];
  const startingPrice = plans.length ? Math.min(...plans.map(plan => plan.precio)) : null;

  return <div className="home-page home-refresh">
    <section className="home-hero" aria-labelledby="home-title">
      <div className="home-hero-landscape" aria-hidden="true"/>
      <div className="container home-hero-grid">
        <div className="home-hero-copy">
          <span className="home-eyebrow"><span className="home-presence"/>HECHO EN EL SUR. PARA EL SUR.</span>
          <h1 id="home-title">El tablón de siempre.<br/><span>Ahora, en tu celular.</span></h1>
          <p className="home-hero-description">Ese cuarto, esa moto, esa oportunidad.<br/> Los anuncios de Puno y Juliaca, en un solo lugar.</p>
          <p className="home-hero-purpose">Ya no necesitas ir al mercado a pegar un papel.<br className="desktop-break"/> Publica desde donde estés y deja que te encuentren.</p>
          <div className="home-hero-actions"><Link className="button home-publish-button" to="/publicar"><Plus size={20}/>Publicar mi anuncio <ArrowUpRight size={19}/></Link><Link className="home-explore-link" to="/anuncios">Quiero buscar <ArrowRight size={19}/></Link></div>
          <div className="home-hero-reassurance"><span><ShieldCheck size={17}/>Cada anuncio se revisa</span><span><MessageCircle size={17}/>Trato directo por WhatsApp</span></div>
        </div>
        {showcase.data?.anuncios.length ? <HeroShowcase listings={showcase.data.anuncios} total={showcase.data.total}/> : <div className="home-first-notice"><span className="home-first-icon"><Megaphone size={40}/></span><span className="home-eyebrow">EL TABLÓN ESTÁ LISTO</span><h2>Tu anuncio puede<br/>ser el primero.</h2><p>Sube tus fotos y cuéntanos qué ofreces. Te acompañamos paso a paso.</p>{showcase.error ? <button className="button button-white" onClick={showcase.reload}>Volver a cargar anuncios</button> : <Link className="button button-white" to="/publicar">Crear mi anuncio <ArrowRight size={18}/></Link>}</div>}
      </div>
      <div className="container home-hero-bottom"><span><MapPin size={15}/>PUNO · JULIACA · SUR DEL PERÚ</span><a href="#descubrir">Descubre tu próxima oportunidad <ChevronDown size={16}/></a></div>
    </section>

    <section className="container home-search-section" aria-label="Encuentra un anuncio">
      <div className="home-search-caption"><strong>¿Qué necesitas hoy?</strong><span>{showcase.data ? <><b>{showcase.data.total}</b> anuncios en el catálogo</> : 'Explora los anuncios de tu comunidad'}</span></div>
      <SearchBar/>
      <div className="home-search-suggestions"><span>Busca más rápido</span>{QUICK_SEARCHES.slice(0, 3).map(item => <Link key={item.label} to={item.to}>{item.label}<ArrowUpRight size={13}/></Link>)}</div>
    </section>

    <section className="container home-category-section" id="descubrir">
      <div className="home-section-heading"><div><span className="home-kicker">ENCUENTRA LO QUE VA CONTIGO</span><h2>Tu próxima oportunidad<br/>puede estar aquí.</h2></div><Link className="text-link" to="/categorias">Todas las categorías <ArrowUpRight size={18}/></Link></div>
      <CategoryTiles categories={categories.data} loading={categories.loading}/>
      {categories.error && <p className="field-error" role="status">No se pudieron actualizar los totales. Puedes entrar a cada categoría para reintentar.</p>}
    </section>

    <section className="container home-discovery-section" aria-labelledby="discovery-title">
      <div className="home-section-heading"><div><span className="home-kicker">DALE UN VISTAZO AL TABLÓN</span><h2 id="discovery-title">Pequeños anuncios.<br/><span>Grandes posibilidades.</span></h2></div><Link className="text-link" to="/anuncios">Explorar todos <ArrowUpRight size={18}/></Link></div>
      <div className="home-catalog-controls"><div className="home-category-tabs" role="group" aria-label="Categoría de anuncios"><button aria-pressed={!filters.categoriaId} onClick={() => setFilters({ ...filters, categoriaId: '' })}>Todos los anuncios</button>{categories.data?.map(category => <button key={category.id} aria-pressed={filters.categoriaId === String(category.id)} onClick={() => setFilters({ ...filters, categoriaId: String(category.id) })}>{category.nombre}</button>)}</div><div className="home-catalog-selects"><label><span className="sr-only">Zona de los anuncios</span><MapPin size={15}/><select aria-label="Filtrar anuncios por zona" value={filters.zona} onChange={event => setFilters({ ...filters, zona: event.target.value })}><option value="">Todas las zonas</option>{ZONES.map(zone => <option key={zone} value={zone}>{zone.startsWith('Otras') ? 'Otras localidades' : zone}</option>)}</select></label><label><span className="sr-only">Presupuesto</span><select aria-label="Filtrar anuncios por precio" value={filters.precio} onChange={event => setFilters({ ...filters, precio: event.target.value })}>{PRICE_RANGES.map(range => <option key={range.value} value={range.value}>{range.label}</option>)}</select></label><label><span className="sr-only">Ordenar</span><select aria-label="Orden de anuncios en portada" value={filters.sort} onChange={event => setFilters({ ...filters, sort: event.target.value })}><option value="recent">Más recientes</option><option value="price_asc">Menor precio</option><option value="price_desc">Mayor precio</option></select></label></div></div>
      {catalog.loading && !catalog.data ? <CardSkeletons count={8}/> : catalog.error ? <ErrorState message={catalog.error} retry={catalog.reload}/> : discovery.length ? <div className={'product-grid' + (catalog.loading ? ' is-refreshing' : '')}>{discovery.map(listing => <ProductCard key={listing.id} listing={listing}/>)}</div> : <EmptyState title={hasFilters ? 'Probemos con otra búsqueda' : 'El próximo anuncio puede ser el tuyo'} action={hasFilters ? <button className="button button-primary" onClick={() => setFilters({ categoriaId: '', zona: '', precio: '', sort: 'recent' })}>Limpiar filtros</button> : <Link className="button button-primary" to="/publicar">Publicar mi anuncio</Link>}>{hasFilters ? 'Cambia de categoría, amplía el precio o elige otra ciudad.' : 'Aquí aparecerán los anuncios aprobados con pago confirmado y vigencia disponible.'}</EmptyState>}
      <div className="home-catalog-foot"><p><ShieldCheck size={16}/>Los anuncios marcados «Referencial» son ejemplos y no tienen contacto de venta.</p>{catalog.data && catalog.data.total > 0 && <Link className="text-link" to={'/anuncios?' + query}>Ver los {catalog.data.total} anuncios <ArrowRight size={17}/></Link>}</div>
    </section>

    <section className="home-story-section" id="como-funciona" aria-labelledby="story-title"><div className="container home-story-grid">
      <div className="home-story-visual" aria-hidden="true"><div className="story-paper"><span className="story-pin"/><small>EL AVISO DE SIEMPRE</small><strong>SE ALQUILA<br/>CUARTO</strong><p>Cerca de la universidad.<br/>Informes aquí.</p><div className="story-paper-tabs">{[1, 2, 3, 4, 5, 6].map(i => <span key={i}>CONTACTO</span>)}</div></div><span className="story-transfer"><ArrowUpRight size={28}/></span><div className="story-phone"><div className="story-phone-speaker"/><span className="story-phone-brand"><Megaphone size={17}/>AvisoSur</span><img src="/images/referencias/habitacion-referencial.webp" alt="" loading="lazy" width={300} height={240}/><small>ALQUILER · PUNO</small><strong>Tu cuarto, a un toque.</strong><span className="story-phone-line"/><span className="story-phone-action"><MessageCircle size={14}/>Ver contacto</span></div><span className="story-caption"><MapPin size={14}/>La misma comunidad. Más cerca.</span></div>
      <div className="home-story-copy"><span className="home-kicker">UNA IDEA DE AQUÍ</span><h2 id="story-title">Del tablón del mercado<br/>a la palma de tu mano.</h2><p>En Puno, un papel en la pared puede abrir una oportunidad. Pero para verlo hay que pasar por ese lugar.</p><p><strong>AvisoSur lleva ese encuentro a internet.</strong> Publicas desde tu celular, eliges cuántos días y recibes consultas directamente. Quien busca encuentra fotos, precio y ubicación sin recorrer la ciudad.</p><div className="home-story-features"><span><Smartphone size={20}/>Publica desde donde estés</span><span><Clock3 size={20}/>Vigencia clara, sin sorpresas</span><span><MessageCircle size={20}/>Habla con quien publica</span></div><a href="#planes" className="text-link">Conoce los planes de publicación <ArrowRight size={18}/></a></div>
    </div></section>

    <section className="container home-how-section" aria-labelledby="how-title"><div className="home-section-heading"><div><span className="home-kicker">PUBLICAR ES ASÍ DE SIMPLE</span><h2 id="how-title">Tú tienes el anuncio.<br/>Nosotros, el tablón.</h2></div><Link className="button button-outline" to="/publicar">Empezar mi anuncio <Plus size={18}/></Link></div><ol className="home-process-steps">{STEPS.map(({ icon: Icon, title, text }, i) => <li key={title}><div className="home-process-top"><span><Icon size={25}/></span><b>0{i + 1}</b></div><h3>{title}</h3><p>{text}</p></li>)}</ol></section>

    <section className="home-plans-section" id="planes" aria-labelledby="plans-title"><div className="container home-plans-grid"><div className="home-plans-copy"><span className="home-kicker">UN ESPACIO PARA TU ANUNCIO</span><h2 id="plans-title">Haz que te vean.<br/><span>Sin complicarte.</span></h2><p>Buscar anuncios es gratis. Para publicar, elige el tiempo que necesitas y conoce el precio desde el inicio.</p><ul><li><Check size={18}/>Hasta 7 fotos por anuncio</li><li><Check size={18}/>Contacto directo con interesados</li><li><Check size={18}/>Los días cuentan desde la aprobación</li></ul><Link className="text-link" to="/ayuda/soporte">¿Es tu primera vez? Te orientamos <ArrowUpRight size={17}/></Link></div><div className="home-plan-cards">{publication.loading ? <p role="status">Cargando planes de publicación…</p> : publication.error ? <ErrorState message={publication.error} retry={publication.reload}/> : plans.length ? [...plans].sort((a, b) => Number(b.destacado) - Number(a.destacado)).map(plan => <article className={'home-plan-card' + (plan.destacado ? ' home-plan-featured' : '')} key={plan.id}>{plan.destacado && <span className="home-plan-tag"><Megaphone size={13}/>INCLUYE DESTACADO</span>}<span className="home-plan-name">{plan.nombre}</span><div className="home-plan-price"><strong>{price(plan.precio)}</strong><span>/ {plan.dias === 1 ? '1 día' : plan.dias + ' días'}</span></div><p>{plan.destacado ? 'Más presencia para lo que ofreces.' : 'Ideal para una publicación corta.'}</p>{plan.bonoPrimerAnuncio > 0 ? <span className="home-plan-bonus"><Plus size={15}/>{plan.bonoPrimerAnuncio} días extra en tu primera publicación aprobada</span> : <span className="home-plan-detail"><Clock3 size={16}/>Vigencia desde la aprobación</span>}<Link to="/publicar" className={'button ' + (plan.destacado ? 'button-primary' : 'button-outline')}>Crear mi anuncio <ArrowRight size={17}/></Link></article>) : <p>Los planes se mostrarán aquí cuando administración los habilite.</p>}</div></div></section>

    <section className="container home-local-section"><div><span className="home-kicker">NO ES CUALQUIER LUGAR. ES TU ZONA.</span><h2>Cerca de los lugares<br/>que conoces.</h2><p>Busca anuncios que mencionan tu universidad, mercado o barrio.</p></div><div className="home-local-links">{LOCAL_LANDMARKS.map(place => <Link key={place} to={'/anuncios?cerca=' + encodeURIComponent(place)}><MapPin size={17}/>{place}<ArrowUpRight size={15}/></Link>)}</div></section>

    <section className="container home-final-cta"><span className="home-final-icon"><Megaphone size={36}/></span><div><span className="home-kicker">QUE TU PRÓXIMA OPORTUNIDAD EMPIECE AQUÍ</span><h2>Tu anuncio merece que lo vean.</h2><p>{startingPrice !== null ? `Publica desde ${price(startingPrice)}. ` : ''}Prepara tu aviso y sigue cada paso desde tu cuenta.</p></div><Link className="button home-publish-button" to="/publicar">Publicar mi anuncio <ArrowUpRight size={20}/></Link></section>
  </div>;
}
