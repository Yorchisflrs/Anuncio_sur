import { Link } from 'react-router-dom';
import { ChevronRight, ArrowUpRight, LayoutGrid, ArrowRight } from 'lucide-react';
import type { Category } from '../types';
import { useResource } from '../hooks/useResource';
import { ErrorState, Loading } from '../components/States';
import { CATEGORY_ICONS } from '../data/directory';

const DESCRIPTIONS: Record<number, string> = {
  1: 'Motos, autos y mototaxis en venta en Puno, Juliaca y el sur.',
  2: 'Habitaciones y departamentos en alquiler, casas, terrenos y locales comerciales.',
  3: 'Refrigeradoras, lavadoras, televisores, cocinas y otros equipos para el hogar.',
  4: 'Oportunidades de trabajo en cocina, conducción, ventas y otros oficios.',
  5: 'Reparaciones, clases y servicios de personas de tu comunidad.',
};

export function CategoriesPage() {
  const categories = useResource<Category[]>('/categorias');
  const total = categories.data?.reduce((sum, category) => sum + category.total, 0);
  return <div className="container page-section categories-page">
    <div className="breadcrumb"><Link to="/">Inicio</Link><ChevronRight size={12}/><span>Categorías</span></div>
    <div className="directory-hero"><div><span className="section-kicker">ELIGE POR DÓNDE EMPEZAR</span><h1>Un tablón.<br/><span>Muchas posibilidades.</span></h1><p>Vivienda, vehículos, hogar, empleos y servicios. Encuentra lo que necesitas por categoría.</p></div><div className="directory-summary"><LayoutGrid size={30}/><strong>{total ?? '—'}</strong><span>anuncios en el catálogo</span><Link to="/anuncios">Explorar todos <ArrowUpRight size={17}/></Link></div></div>
    {categories.loading ? <Loading page label="Cargando categorías…"/> : categories.error ? <ErrorState message={categories.error} retry={categories.reload}/> : <div className="category-directory">{categories.data?.map((category, index) => {
      const Icon = CATEGORY_ICONS[category.id] || LayoutGrid;
      return <article key={category.id} className="category-panel" data-category={category.id}>
        <Link to={'/anuncios?categoriaId=' + category.id} className="category-panel-cover"><span className="category-panel-number">0{index + 1}</span><Icon className="category-cover-icon" size={100}/><span className="category-cover-link"><ArrowUpRight size={24}/></span></Link>
        <div className="category-panel-content"><div className="category-panel-head"><div><span className="category-panel-count">{category.total} anuncios disponibles</span><h2>{category.nombre}</h2></div></div><p>{DESCRIPTIONS[category.id]}</p>
          <div className="subcategory-list">{category.subcategorias.map(sub => <Link key={sub} to={'/anuncios?categoriaId=' + category.id + '&subcategoria=' + encodeURIComponent(sub)}>{sub}<ChevronRight size={13}/></Link>)}</div>
          <Link className="text-link" to={'/anuncios?categoriaId=' + category.id}>Explorar {category.nombre.toLowerCase()} <ArrowRight size={17}/></Link>
        </div>
      </article>;
    })}</div>}
  </div>;
}
