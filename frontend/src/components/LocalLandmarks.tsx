import { Link } from 'react-router-dom';
import { MapPin } from 'lucide-react';
export const LOCAL_LANDMARKS = ['UNA Puno', 'Mercado Central', 'Unión y Dignidad', 'Laikakota', 'Estadio Enrique Torres Belón', 'Plaza de Armas', 'Parque Pino'];
export function LocalLandmarks() { return <section className="container landmark-section"><span className="section-kicker">EL TABLERO DE TU BARRIO</span><h2>Busca por lugares que conoces.</h2><p>Encuentra avisos que mencionan estas referencias.</p><div className="landmark-links">{LOCAL_LANDMARKS.map(place => <Link key={place} to={'/anuncios?cerca=' + encodeURIComponent(place)}><MapPin size={18}/>{place}</Link>)}</div></section>; }
export function LandmarkOptions() { return <datalist id="local-landmarks">{LOCAL_LANDMARKS.map(place => <option key={place} value={place}/>)}</datalist>; }
