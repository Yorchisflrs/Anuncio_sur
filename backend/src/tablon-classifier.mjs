import {createHash} from 'node:crypto';

export const normalized = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const BOARD_CATEGORIES = {
  Empleos: ['Cocina y restaurantes','Ventas','Atención al cliente','Construcción y acabados','Conductores','Reparto','Salud y farmacia','Hogar y cuidados','Belleza y estética','Administración y contabilidad','Educación','Técnicos y mantenimiento','Agropecuarios','Otros empleos'],
  Inmuebles: ['Habitaciones','Departamentos','Casas','Terrenos','Locales comerciales','Anticresis','Traspasos'],
  Servicios: ['Reparaciones','Clases','Construcción y albañilería','Gasfitería','Soldadura','Otros servicios'],
  'Maquinaria y herramientas': ['Construcción','Cocina industrial','Otros equipos'],
  'Hogar y jardín': ['Plantas','Muebles','Otros artículos'],
  Comunidad: ['Avisos personales','Otros avisos'],
  Eventos: ['Conciertos','Otros eventos'],
};
const jobGroups = [
  ['Salud y farmacia', /farmacia|botica|enfermer/],
  ['Construcción y acabados', /albanil|construccion|encofrad|carpinter|fierr|pintor|empast|soldador|cerraj|peon|acabados|techo/],
  ['Hogar y cuidados', /ninera|bebe|cuidar|empleada de hogar|ayuda en casa|limpieza|hospedaje|hotel|habitaciones/],
  ['Cocina y restaurantes', /cocin|mozo|moza|meser|restaurant|poller|lavaplat|chifa|cevich|pizzeria|broster|panader|pastel|cafeter|helader|juguer|emoliente|parriller|barista|barman|barra|kan[kc]acho/],
  ['Belleza y estética', /cosmetolog|barber|unas|salon de belleza|estetica/],
  ['Administración y contabilidad', /contable|secretari|cobranza|administrativ|oficina/],
  ['Educación', /docente|profesor|matematica|academia|auxiliar de ninos/],
  ['Reparto', /reparto|gaseosa|encomienda|embal|trasladar|almacener/],
  ['Conductores', /conductor|chofer|taxi|instructor|ruta urbana/],
  ['Técnicos y mantenimiento', /tecnico|celular|taladro|carwash|car wash|autolavado|calzado|bordad|costur|confeccion|planchado/],
  ['Agropecuarios', /ganado|pastor|vacuno|ovino|seleccion de huevos/],
  ['Ventas', /venta|vender|vended|ropa|tienda|regalos|ferreter|bodega|cerveza|licorer|joya|internet|fotocopia|grifo|combustible|salon de juegos|pinateria|boleter/],
  ['Atención al cliente', /atencion|cliente|cajer|recepcion/],
];
export function posterPhones(text) {
  return [...new Set([...String(text).matchAll(/(?<!\d)(?:\+?51[ .-]*)?(9(?:[ .-]*\d){8})(?!\d)/g)].map(m=>m[1].replace(/\D/g,'')))];
}
function amount(text) {
  const match=String(text).match(/(?:S\s*\/\.?|sueldo\s*:|pago\s*:|precio\s*:|remuneraci[oó]n\s*:)\s*(\d[\d., ]*)/i) || String(text).match(/(\d[\d., ]*)\s+soles\b/i);
  if(!match || /d[oó]lares|\bUSD\b|US\$/i.test(text))return '';
  let value=match[1].trim().replace(/ /g,'').replace(/[.,]+$/,'');
  if(/,\d{2}$/.test(value))value=value.replace(/\./g,'').replace(',','.');
  else {value=value.replace(/,/g,'');if(/^\d{1,3}(?:\.\d{3})+$/.test(value))value=value.replace(/\./g,'');}
  return /^\d+(?:\.\d{1,2})?$/.test(value)&&Number(value)>0&&Number(value)<=99999999.99?value:'';
}
export function posterFingerprint(data) {
  return createHash('sha256').update(normalized([data.categoriaId,data.contacto,data.titulo,data.descripcion].join('|')).replace(/[^a-z0-9]/g,'')).digest('hex');
}
export function classifyPoster(text, categories=[]) {
  const original=String(text).trim(), n=normalized(text);
  let category='', subcategory='';
  const hiring=/se (?:necesita|busca|requiere)|necesit[oa]|necesitamos|buscamos|contrat|requier[eoa]|convocatoria|oferta laboral|oportunidad (?:de trabajo|laboral)|trabaja y estudia|personal para/.test(n);
  if(/busc(?:o|ando) (?:una )?companera|companera de vida/.test(n)) {category='Comunidad';subcategory='Avisos personales';}
  else if(/concierto|artistas|entrada libre|fans de puno|j[oó]venes artistas/.test(n)&&!hiring){category='Eventos';subcategory='Conciertos';}
  else if(hiring && jobGroups.some(([,re])=>re.test(n))) {category='Empleos';subcategory=jobGroups.find(([,re])=>re.test(n))?.[0]||'Otros empleos';}
  else if(/alquil|anticresis|terreno|departamento|habitacion|cuarto|lote|casa|local comercial|stand|traspas|cocher|canchon|predio|propiedad/.test(n)) {
    category='Inmuebles';
    const roomOffer=/\balquil[oa]\s+(?:un[ao]?\s+|dos\s+|0?2\s+)?(?:habitaci|cuarto|monoambiente)/.test(n);
    subcategory=/anticresis/.test(n)?'Anticresis':/traspas/.test(n)?'Traspasos':roomOffer?'Habitaciones':/departamento/.test(n)?'Departamentos':/terreno|lote|predio/.test(n)?'Terrenos':/habitacion|cuarto|monoambiente/.test(n)?'Habitaciones':/local|oficina|stand|canchon|cochera/.test(n)?'Locales comerciales':'Casas';
  } else if(hiring){category='Empleos';subcategory='Otros empleos';}
  else if(/batidora|andamio|maquinaria|herramienta/.test(n)){category='Maquinaria y herramientas';subcategory=/batidora|horno/.test(n)?'Cocina industrial':'Construcción';}
  else if(/realiza|ofrec|servicio|maestro|gasfiter|soldador|reparacion|clases|instalacion/.test(n)){
    category='Servicios';subcategory=/gasfiter|plomer|tuberia/.test(n)?'Gasfitería':/albanil|encofrad|tarraje|construccion/.test(n)?'Construcción y albañilería':/soldador|soldadura/.test(n)?'Soldadura':/clases|profesor/.test(n)?'Clases':'Reparaciones';
  } else if(/moto|toyota|yaris|vehiculo|camioneta|\bauto\b/.test(n))category='Vehículos';
  else if(/refrigerador|lavadora|televisor|licuadora|microondas/.test(n))category='Electrodomésticos';
  else if(/arbol|planta|tara|jardin|maceta/.test(n)){category='Hogar y jardín';subcategory='Plantas';}
  const phones=posterPhones(original),price=amount(original);
  const lines=original.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  let title=lines.find(s=>s.length>5&&!/^(?:se necesita|se busca|necesito|se requiere|urgente|alquilo|se alquila|se vende|vendo)\s*[:.!*]*$/i.test(s))||lines[0]||'';
  if(category==='Empleos'){
    const roles=[['Ayudante de cocina',/ayudante.{0,12}cocina/],['Cocinero/a',/cociner|\bchef\b/],['Mozo/a',/moz[oa]|meser/],['Atención en ventas',/venta|vender|vended/],['Personal de construcción',/construccion|albanil|encofrad/],['Personal de limpieza',/limpieza/],['Niñera y cuidados',/ninera|cuidado|cuidar/],['Técnico en farmacia o enfermería',/farmacia|enfermer/],['Conductor',/conductor|chofer|taxi/],['Ayudante de reparto',/reparto/],['Secretaría',/secretari/],['Gestión de cobranza',/cobranza/],['Asistente contable',/contable/]];
    const found=roles.filter(([,re])=>re.test(n)).map(([label])=>label);
    if(found.length)title='Se necesita: '+found.slice(0,3).join(', ');
  }
  // Un jirón llamado Arequipa, Lima o Moquegua no identifica la ciudad del anuncio.
  const cityText=n.replace(/\b(?:jr|jiron|av|avenida|calle|pasaje)\.?\s+(?:lima|arequipa|moquegua|juliaca|puno)\b/g,'');
  const city=/\blima\b/.test(cityText)?'Lima':/arequipa/.test(cityText)?'Arequipa':/moquegua/.test(cityText)?'Moquegua':/desaguadero/.test(cityText)?'Desaguadero':/juliaca/.test(cityText)?'Juliaca':/\bpuno\b/.test(cityText)?'Puno':'';
  const moneyLine=lines.find(s=>/S\s*\/.?\s*\d|sueldo|remuneraci[oó]n|precio\s*:|d[oó]lares|\bUSD\b|US\$|\d\s+soles/i.test(s));
  const priceText=moneyLine && moneyLine.length <= 100 && !posterPhones(moneyLine).length ? moneyLine : (price ? 'S/ '+price : '');
  const landmark=[['UNA Puno',/una puno|universidad nacional del altiplano/],['Mercado Central',/mercado central/],['Unión y Dignidad',/union y dignidad|union dignidad/],['Laikakota',/laikakota|laicacota|laykakota/],['Estadio Enrique Torres Belón',/torres belon/],['Plaza de Armas',/plaza de armas/],['Parque Pino',/parque pino/]].find(([,re])=>re.test(n))?.[0]||'';
  const cat=categories.find(c=>normalized(c.nombre)===normalized(category));
  const missing=[];if(!phones.length)missing.push('Contacto no legible o ausente');if(!category)missing.push('Categoría por revisar');
  const variant=1+(parseInt(createHash('sha256').update(original).digest('hex').slice(0,4),16)%3);
  const illustration=category==='Inmuebles'?'/images/catalogo/'+({Habitaciones:'15',Departamentos:'21',Casas:'26',Terrenos:'30','Locales comerciales':'32',Anticresis:'21',Traspasos:'32'}[subcategory]||'21')+'.webp':subcategory==='Cocina y restaurantes'?`/images/tablones/cocina-0${variant}.webp`:subcategory==='Construcción y acabados'||subcategory==='Construcción y albañilería'?'/images/tablones/construccion.webp':'';
  return {titulo:title.slice(0,100),descripcion:original.slice(0,3000),categoriaId:String(cat?.id||''),categoriaSugerida:category||'Sin clasificar',subcategoria:subcategory,precio:price,precioTexto:priceText,zona:city,contacto:phones[0]||'',telefonos:phones,direccion:'',referencia:landmark,tipoOperacion:/alquil|anticresis/.test(n)?'alquiler':'venta',planId:'1',observaciones:missing.join('. '),imagenIlustrativa:illustration};
}
