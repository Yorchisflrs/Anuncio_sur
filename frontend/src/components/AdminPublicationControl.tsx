import {useEffect,useRef,useState} from 'react';
import type {FormEvent} from 'react';
import {Link} from 'react-router-dom';
import {CalendarDays,CheckCircle2,Clock3,CreditCard,Download,FileText,FlaskConical,History,RefreshCw,Search,X} from 'lucide-react';
import {api,errorMessage,price} from '../services/api';
import {useResource} from '../hooks/useResource';
import {ErrorState,Loading} from './States';
import type {PublicationValidity} from '../types';
import '../publication-control.css';

type HistoryEvent={id:string;evento:string;tipo:string;monto:number;referencia:string;metodo:string;fecha:string;inicio:string|null;vencimiento:string|null;dias:number;detalle:string;recuperado:boolean;administrador:string};
type Row={id:number;titulo:string;imagen:string;categoria:string;propietario:string;fuente:string;referencial:boolean;cortesia:boolean;publico:boolean;estado:string;moderacion:string;cobro:string;tarifa:number;comprobanteUrl:string|null;referenciaPago:string;fechaConfirmacion:string|null;pago:HistoryEvent|null;simulacion:HistoryEvent|null;vigencia:PublicationValidity;solicitado:string};
type Summary={total:number;publicadosHistoricos:number;visibles:number;vigentes:number;porVencer:number;vencidos:number;sinIniciar:number;cortesias:number;pendientesPago:number;cobrosReales:number;importeReal:number;simulaciones:number;importeSimulado:number;confirmacionesPrevias:number;importeConfirmadoPrevio:number};
type Response={anuncios:Row[];total:number;page:number;totalPages:number;resumen:Summary;ahora:string};
type Detail={anuncio:Row;historial:HistoryEvent[];intentos:{id:string;estado:string;importe:number;pagoId:string|null;creado:string;actualizado:string}[];ahora:string};
const PAYMENT:Record<string,string>={cortesia:'Cortesía · Sin cobro',confirmado:'Pago confirmado',pendiente:'Pendiente de pago',en_revision:'Pago por revisar',rechazado:'Pago rechazado',referencial:'Anuncio referencial',prueba_proveedor:'Pago de prueba · Sin dinero real'};
const EVENTS:Record<string,string>={solicitud:'Solicitud recibida',comprobante_recibido:'Comprobante recibido',pago_confirmado:'Confirmación de pago',pago_revertido:'Pago devuelto o anulado',publicado:'Inicio de publicación',retirado:'Anuncio retirado',rechazado:'Solicitud rechazada',correccion_solicitada:'Corrección solicitada',renovacion_solicitada:'Nueva publicación solicitada',vencimiento:'Fin de la vigencia',pago_simulado:'Ejemplo de cobro'};
const timestamp=(value:string|null)=>value&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('es-PE',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Lima'}).format(new Date(value)):'Aún sin fecha';
export function validityLabel(v:PublicationValidity){return v.estado==='retirado'?'Anuncio retirado':v.estado==='rechazado'?'Solicitud rechazada':v.estado==='sin_iniciar'?'Aún sin iniciar':v.estado==='vencido'?'Vigencia finalizada':`Queda${v.diasRestantes===1?'':'n'} ${v.diasRestantes} día${v.diasRestantes===1?'':'s'}`;}

export function ValidityCard({value}:{value:PublicationValidity}){
  return <div className={'control-validity is-'+value.estado}><div><Clock3 size={20}/><strong>{validityLabel(value)}</strong></div>{value.inicio?<><meter min={0} max={100} value={value.porcentaje} aria-label="Porcentaje de vigencia restante"/><p>{value.diasTranscurridos} de {value.totalDias} días transcurridos</p><dl><div><dt>Inicio</dt><dd>{timestamp(value.inicio)}</dd></div><div><dt>Vence</dt><dd>{timestamp(value.vencimiento)}</dd></div></dl></>:<p>El contador empieza al aprobarse el anuncio.</p>}</div>;
}

export function AdminPublicationControl(){
  const initial=Number(new URLSearchParams(location.search).get('anuncio'))||null;
  const [selected,setSelected]=useState<number|null>(initial),[search,setSearch]=useState(''),[query,setQuery]=useState(''),[validity,setValidity]=useState('todos'),[payment,setPayment]=useState('todos'),[includeReferences,setIncludeReferences]=useState(false),[page,setPage]=useState(1);
  const [amount,setAmount]=useState('5'),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
  const inFlight=useRef(false);
  const params=new URLSearchParams({q:query,vigencia:validity,cobro:payment,referenciales:includeReferences?'1':'0',page:String(page)});
  const resource=useResource<Response>('/admin/control-publicaciones?'+params),summary=resource.data?.resumen;
  const reload=resource.reload;
  useEffect(()=>{const timer=setInterval(reload,60000);return()=>clearInterval(timer);},[reload]);
  function filter(kind:'validity'|'payment',value:string){if(kind==='validity')setValidity(value);else setPayment(value);setPage(1);}
  function submitSearch(event:FormEvent){event.preventDefault();setQuery(search.trim());setPage(1);}
  function choose(id:number){setSelected(id);setTimeout(()=>document.getElementById('publication-history')?.scrollIntoView({block:'start',behavior:'instant'}),0);}
  async function simulate(event:FormEvent){
    event.preventDefault();if(inFlight.current)return;inFlight.current=true;setBusy(true);setNotice('');setError('');
    try{const result=await api<{message:string}>('/admin/control-publicaciones/simulaciones',{method:'POST',body:JSON.stringify({importe:amount,confirmarSimulacion:confirmed,todosPublicados:true})});setNotice(result.message);resource.reload();}
    catch(e){setError(errorMessage(e));}finally{inFlight.current=false;setBusy(false);}
  }
  return <section className="publication-control" aria-label="Control de vigencia y cobros">
    <div className="admin-section-heading"><span className="admin-section-icon"><History size={26}/></span><div><h2>Vigencia, historial y cobros</h2><p>Consulta cada anuncio, sus días restantes y la evidencia disponible.</p></div><button className="button button-outline" onClick={reload} disabled={resource.loading}><RefreshCw size={17}/>Actualizar</button></div>
    <div className="control-metrics">
      <div><span><CalendarDays size={18}/>Vigentes</span><strong>{summary?.vigentes??'—'}</strong><small>{summary?.porVencer??0} vencen en los próximos 3 días</small></div>
      <div><span><Clock3 size={18}/>Vencidos</span><strong>{summary?.vencidos??'—'}</strong><small>El catálogo los excluye al vencer</small></div>
      <div><span><CreditCard size={18}/>Cobros reales registrados</span><strong>{summary?price(summary.importeReal):'—'}</strong><small>{summary?.cobrosReales??0} confirmaciones; devoluciones descontadas</small></div>
      <div><span><CheckCircle2 size={18}/>Publicaciones de cortesía</span><strong>{summary?.cortesias??'—'}</strong><small>Registradas sin cobro</small></div>
      <div className="is-simulation"><span><FlaskConical size={18}/>Importe SIMULADO</span><strong>{summary?price(summary.importeSimulado):'—'}</strong><small>{summary?.simulaciones??0} ejemplos · Sin dinero recibido</small></div>
    </div>
    {!!summary?.confirmacionesPrevias&&<p className="commerce-notice">Hay {summary.confirmacionesPrevias} confirmaciones anteriores de Mercado Pago cuyo registro no conserva el modo real o prueba. Su importe ({price(summary.importeConfirmadoPrevio)}) aparece en el historial, fuera de los cobros reales.</p>}
    {notice&&<p className="admin-notice" role="status">{notice}</p>}{error&&<p className="admin-inline-error" role="alert">{error}</p>}
    <div className="commerce-panel control-tools">
      <form className="admin-search" role="search" onSubmit={submitSearch}><label htmlFor="control-search"><Search size={18}/><span className="sr-only">Buscar por anuncio, categoría o cuenta</span></label><input id="control-search" value={search} onChange={e=>setSearch(e.target.value)} maxLength={100} placeholder="Título, categoría, cuenta o número"/><button className="button button-primary" type="submit">Buscar</button></form>
      <div className="control-filters"><label className="form-field">Vigencia<select value={validity} onChange={e=>filter('validity',e.target.value)}>{[['todos','Todas las vigencias'],['vigente','Vigentes'],['por_vencer','Vencen en 3 días'],['vencido','Vencidos'],['sin_iniciar','Aún sin iniciar'],['retirado','Retirados'],['rechazado','Rechazados']].map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label><label className="form-field">Cobro<select value={payment} onChange={e=>filter('payment',e.target.value)}>{[['todos','Todos los cobros'],['cortesia','Cortesías sin cobro'],['confirmado','Pagos confirmados'],['pendiente','Pendientes de pago'],['en_revision','Comprobante por revisar'],['rechazado','Pagos rechazados'],['con_simulacion','Con ejemplo SIMULADO'],['prueba_proveedor','Pruebas de Mercado Pago']].map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label><a className="button button-outline" href={'/api/admin/control-publicaciones/exportar?'+params}><Download size={17}/>Descargar control CSV</a></div>
      <label className="admin-check"><input type="checkbox" checked={includeReferences} onChange={e=>{setIncludeReferences(e.target.checked);setPage(1);}}/>Incluir anuncios referenciales del catálogo</label>
    </div>
    <p className="control-count">{resource.data?.total??0} anuncios encontrados · {summary?.pendientesPago??0} pagos pendientes o por revisar{resource.data&&<> · Actualizado: {timestamp(resource.data.ahora)}</>}</p>
    {resource.error?<ErrorState message={resource.error} retry={reload}/>:resource.loading&&!resource.data?<Loading label="Cargando historial y vigencias…"/>:<div className="control-list" aria-busy={resource.loading}>{resource.data?.anuncios.length?resource.data.anuncios.map(ad=><article className="control-row" key={ad.id}>
      <div className="control-row-title"><img src={ad.imagen} alt="" loading="lazy"/><div><small>#{ad.id} · {ad.categoria}</small><h3>{ad.titulo}</h3><span className={'control-badge payment-'+ad.cobro}>{PAYMENT[ad.cobro]||ad.cobro}</span>{ad.simulacion&&<span className="control-badge is-simulation">Ejemplo de cobro SIMULADO</span>}</div></div>
      <ValidityCard value={ad.vigencia}/><div className="control-row-actions"><span>{ad.publico?'Visible en el catálogo':'Fuera del catálogo público'}</span><button className="button button-outline" onClick={()=>choose(ad.id)} aria-controls="publication-history"><History size={17}/>Ver historial y cobro</button></div>
    </article>):<p className="admin-empty">No hay anuncios con esos filtros.</p>}</div>}
    {resource.data&&resource.data.totalPages>1&&<nav className="control-pagination" aria-label="Páginas del control"><button className="button button-outline" disabled={resource.data.page<=1||resource.loading} onClick={()=>setPage(resource.data!.page-1)}>Anterior</button><span>Página {resource.data.page} de {resource.data.totalPages}</span><button className="button button-outline" disabled={resource.data.page>=resource.data.totalPages||resource.loading} onClick={()=>setPage(resource.data!.page+1)}>Siguiente</button></nav>}
    {selected&&<PublicationHistory key={selected} id={selected} revision={resource.data?.ahora||''} onClose={()=>setSelected(null)}/>}
    <details className="commerce-panel control-simulation-tools"><summary><FlaskConical size={21}/>Pruebas de cobro para demostración</summary><p>Crea una constancia identificada como SIMULACIÓN para cada anuncio publicado. Las cortesías seguirán sin cobro y los ejemplos no cambiarán pagos, ingresos ni fechas.</p><form onSubmit={simulate}><label className="form-field">Importe de ejemplo por anuncio (S/)<input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} required maxLength={8}/></label><label className="admin-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} required/>Son pruebas sin transferencia de dinero; no representan pagos de los anunciantes.</label><button className="button button-outline" disabled={busy||!confirmed||!summary?.publicadosHistoricos}><FlaskConical size={18}/>{busy?'Creando ejemplos…':'Crear pruebas para los anuncios publicados'}</button><small>Repetir esta acción conserva las constancias existentes y evita duplicados.</small></form></details>
  </section>;
}

function PublicationHistory({id,revision,onClose}:{id:number;revision:string;onClose:()=>void}){
  const resource=useResource<Detail>('/admin/control-publicaciones/'+id+'?revision='+encodeURIComponent(revision)),data=resource.data;
  const heading=useRef<HTMLHeadingElement>(null);useEffect(()=>heading.current?.focus({preventScroll:true}),[]);
  return <section id="publication-history" className="commerce-panel control-detail"><div className="control-detail-heading"><h3 ref={heading} tabIndex={-1}>Historial del anuncio #{id}</h3><button type="button" className="button button-outline" aria-label="Cerrar historial" onClick={onClose}><X size={18}/></button></div>
    {resource.error?<ErrorState message={resource.error} retry={resource.reload}/>:!data?<Loading label="Cargando movimientos…"/>:<>
      <h4>{data.anuncio.titulo}</h4><ValidityCard value={data.anuncio.vigencia}/>
      <div className="control-payment-grid"><div><h4><CreditCard size={19}/>Cobro del anuncio</h4><strong>{PAYMENT[data.anuncio.cobro]||data.anuncio.cobro}</strong><p>Tarifa registrada: {price(data.anuncio.tarifa)}</p>{data.anuncio.referenciaPago&&<p className="control-reference">Referencia: {data.anuncio.referenciaPago}</p>}{data.anuncio.fechaConfirmacion&&<p>Confirmación registrada: {timestamp(data.anuncio.fechaConfirmacion)}</p>}{data.anuncio.comprobanteUrl&&<a className="text-link" href={data.anuncio.comprobanteUrl} target="_blank" rel="noopener noreferrer">Abrir comprobante adjunto</a>}{data.anuncio.cortesia&&<p>Esta publicación se cargó administrativamente sin cobro.</p>}</div>
      {data.anuncio.simulacion&&<div className="is-simulation"><h4><FlaskConical size={19}/>SIMULACIÓN · Sin dinero recibido</h4><strong>{price(data.anuncio.simulacion.monto)}</strong><p className="control-reference">{data.anuncio.simulacion.referencia}</p><p>Ejemplo creado: {timestamp(data.anuncio.simulacion.fecha)}</p><a className="button button-outline" href={'/api/admin/control-publicaciones/'+id+'/simulacion'} target="_blank" rel="noopener noreferrer"><FileText size={17}/>Ver constancia de prueba</a></div>}</div>
      <h4>Movimientos registrados</h4><ol className="control-timeline">{data.historial.map(e=><li key={e.id} className={'type-'+e.tipo}><span className={'control-badge '+(e.tipo==='simulado'?'is-simulation':'')}>{e.tipo==='simulado'?'SIMULACIÓN':e.tipo==='real'?'COBRO REAL REGISTRADO':e.tipo==='cortesia'?'CORTESÍA':e.tipo==='registro_previo'?'CONFIRMACIÓN ANTERIOR':e.tipo==='referencial'?'REFERENCIAL':'SISTEMA'}</span><strong>{EVENTS[e.evento]||e.evento}</strong><time dateTime={e.fecha}>{timestamp(e.fecha)}</time><p>{e.detalle}</p>{e.monto!==0&&<p>Importe: <b>{price(e.monto)}</b></p>}{e.referencia&&<p className="control-reference">Referencia: {e.referencia}</p>}{e.metodo&&<small>{e.metodo} · {e.administrador}</small>}{e.inicio&&e.evento==='publicado'&&<p>Vigencia: {timestamp(e.inicio)} a {timestamp(e.vencimiento)} · {e.dias} días</p>}{e.recuperado&&<small>Recuperado de datos existentes; se conservó su fecha original.</small>}</li>)}</ol>
      {!!data.intentos.length&&<><h4>Intentos registrados en Mercado Pago</h4><ul className="control-attempts">{data.intentos.map(o=><li key={o.id}><strong>{o.estado}</strong><span>{price(o.importe)} · {timestamp(o.actualizado)}</span><small className="control-reference">Orden {o.id}{o.pagoId&&' · Pago '+o.pagoId}</small></li>)}</ul></>}
      <Link className="text-link" to={'/anuncios/'+id}>Abrir ficha del anuncio</Link>
    </>}
  </section>;
}
