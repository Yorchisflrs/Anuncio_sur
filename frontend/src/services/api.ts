export class ApiError extends Error {
  status: number;
  fields: Record<string, string>;
  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message); this.status = status; this.fields = fields;
  }
}

export async function api<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api' + endpoint, { ...options, credentials: 'include', headers: { ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...options.headers } });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'No pudimos conectar con AvisoSur. Revisa tu conexión a internet e inténtalo de nuevo.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.message || 'No se pudo completar la solicitud.', data.fields);
  return data as T;
}

export const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Ocurrió un problema. Inténtalo de nuevo.';
export const price = (value: number | null | undefined) => value == null ? 'A consultar' : 'S/ ' + new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 }).format(value);
/** Precio de lo que se ofrece: en un alquiler se indica que es mensual («S/ 950 al mes»). */
export const listingPrice = (listing: { precio: number | null; precioTexto?: string; tipoOperacion?: string; categoria?: string }) => listing.precioTexto || (listing.precio == null ? (listing.categoria === 'Empleos' ? 'Pago a consultar' : 'Precio a consultar') : (listing.categoria === 'Empleos' ? 'Remuneración: ' : '') + price(listing.precio) + (listing.tipoOperacion === 'alquiler' ? ' al mes' : ''));
export const operationLabel = (listing: {categoria?: string; subcategoria?: string; tipoOperacion?: string}) => listing.categoria === 'Empleos' ? 'Oferta laboral' : listing.categoria === 'Servicios' ? 'Servicio' : listing.subcategoria === 'Anticresis' ? 'Anticresis' : listing.subcategoria === 'Traspasos' ? 'Traspaso' : listing.tipoOperacion === 'alquiler' ? 'Alquiler' : 'Venta';
export const date = (value: string) => new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Lima' }).format(new Date(value));
