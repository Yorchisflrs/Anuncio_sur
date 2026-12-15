export interface User { id: number; nombre: string; correo: string; celular: string; passwordLocal?: boolean; fechaRegistro: string; demo: boolean; demoAdmin?: boolean; rol: 'usuario' | 'admin'; celularVerificado: boolean; puedeImportar?: boolean }
export interface VerificationStatus { canal?: string; verificado: boolean; fechaVerificacion: string | null; metodo: string; solicitado: string | null; codigoVigente: boolean; expira: string | null; intentosRestantes: number }
export interface AdminVerification { usuarioId: number; nombre: string; celular: string; fechaRegistro: string; solicitado: string | null; codigoEnviado: string | null; codigoVigente: boolean; expira: string | null }
export interface Category { id: number; nombre: string; subcategorias: string[]; total: number }
export interface PublicationValidity { estado: 'sin_iniciar'|'vigente'|'por_vencer'|'vencido'|'retirado'|'rechazado'; diasRestantes: number|null; horasRestantes: number|null; diasTranscurridos: number; totalDias: number; porcentaje: number; inicio: string|null; vencimiento: string|null; consultadoEn: string }
export interface Listing {
  vigencia?: PublicationValidity;
  fuente?: string; id: number; usuarioId: number; titulo: string; descripcion: string; precio: number | null; precioTexto?: string; imagenIlustrativa?: boolean; publicacionCortesia?: boolean; tieneContacto?: boolean; zona: string;
  categoriaId: number; categoria: string; subcategoria: string; tipoOperacion: 'venta' | 'alquiler'; estado: 'activo' | 'dado_de_baja';
  fechaPublicacion: string; imagen: string; demo: boolean;
  moderacion: 'pendiente' | 'aprobado' | 'rechazado';
  estadoPago: 'pendiente' | 'en_revision' | 'confirmado' | 'rechazado';
  fechaAprobacion: string | null; fechaVencimiento: string | null;
  diasVigencia: number; diasPromocion: number; montoPublicacion: number; planId: number | null;
  destacado: boolean; motivoRevision: string; direccion: string; referencia: string; vendedorVerificado: boolean; revisionReportes: boolean;
  /** Solo en vistas privadas (propietario y administración). */
  contacto?: string; contactos?: number;
}
export interface ListingDetail extends Listing {
  fotos: { id: number; archivo: string; orden: number }[];
  vendedor: { id: number; nombre: string; celular?: string; fechaRegistro: string; demo: boolean; verificado: boolean; avisosPublicados: number; avisosDadosDeBaja: number };
  pago?: { comprobanteUrl: string | null; referenciaPago: string; fechaComprobante: string | null; fechaConfirmacion: string | null };
}
export interface PlanPublicacion { id: number; nombre: string; precio: number | null; dias: number; bonoPrimerAnuncio: number; destacado: boolean; activo: boolean }
export interface ConfigPago { configurado: boolean; metodo: string; titular: string; numero: string; qrUrl: string | null; instrucciones: string }
export interface PublicacionConfig { planes: (PlanPublicacion & { precio: number })[]; pago: ConfigPago }
export interface AdminResumen { anuncios: number; usuarios: number; pendientes: number; aprobados: number; rechazados: number; activos: number; vencidos: number; pagosEnRevision: number; pagosConfirmados: number; ingresos: number; reportesPendientes: number; avisosReportados: number; ocultosPorReportes: number; celularesSinVerificar: number }
export interface ReportItem { id: number; motivo: string; motivoTexto: string; detalle: string; fecha: string; reportante: { id: number; nombre: string; verificado: boolean } }
export interface ReportGroup { anuncio: ListingDetail; reportes: ReportItem[]; reportantesVerificados: number }
export interface CatalogResult { anuncios: Listing[]; total: number; page: number; totalPages: number }
export const ZONES = ['Puno', 'Juliaca', 'Otras localidades del sur del Perú', 'Lima', 'Arequipa', 'Moquegua', 'Desaguadero', 'Ubicación por confirmar'];
