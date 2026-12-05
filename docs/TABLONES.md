# Avisos de tablones físicos

AvisoSur conserva el proceso habitual del Mercado Central: el contacto y la oferta pertenecen al anunciante. Esta carga administrativa no acredita disponibilidad, contratación ni pago del propietario del papel.

## Uso

Entrar como administrador a `/admin?seccion=tablones`. La lectura OCR propone categorías y datos; cada hoja necesita revisión del texto, celular y recorte antes de publicarse. Se pueden publicar varios borradores revisados a la vez. La vigencia empieza con la publicación y dura **20 días**.

El historial distingue publicaciones, resultados confirmados por el anunciante y **simulaciones académicas**. Registrar un resultado real requiere explicar cómo se confirmó y retira el anuncio sin borrar su historial. Las simulaciones no retiran anuncios ni incrementan ingresos. Los permisos anteriores de lectura OCR no conceden publicación administrativa sin cobro.

## Archivos principales

| Responsabilidad | Archivo |
| --- | --- |
| Clasificación por intención, categoría, teléfonos y referencias | `backend/src/tablon-classifier.mjs` |
| OCR y fotografías privadas | `backend/src/photo-import.mjs` |
| Publicación, duplicados, historial y permisos | `backend/src/tablon-admin.mjs` |
| Migración aditiva, sin reemplazar tablas ni IDs | `backend/src/tablon-schema.mjs` |
| Bandeja y revisión desde computadora o celular | `frontend/src/components/AdminBoard.tsx` |
| Carga reproducible desde un manifiesto privado | `backend/importar-tablones.mjs` |

Los originales y el manifiesto se guardan fuera de Git. No se copian bases locales al servidor. La carga usa el administrador existente y conserva cuentas, anuncios previos, pagos, QR y sesiones.

```sh
node backend/importar-tablones.mjs --archivo RUTA_PRIVADA/manifest-curado.json --admin CORREO_ADMIN
# El comando anterior solo muestra el inventario, sin escribir.
node backend/importar-tablones.mjs --archivo RUTA_PRIVADA/manifest-curado.json --admin CORREO_ADMIN --aplicar --publicar --simulaciones
```

Repetir la carga conserva los identificadores de fuentes y borradores. La reserva de huellas dentro de una transacción evita duplicar una publicación. Los carteles repetidos conservan su registro de procedencia. Compartir un teléfono no basta para considerar iguales dos ofertas distintas.

## Datos y comprobación del 4 de diciembre de 2026

Las nueve fotos aportadas se inventariaron en **429 registros**: **343 anuncios publicados**, **36 repeticiones**, **48 pendientes** de revisión y **dos avisos con fecha pasada**. De los publicados, **220** llevan imagen ilustrativa identificada y todos conservan su cartel original. Se crearon **10 ejemplos simulados**, separados de los resultados reales, que inicialmente son cero. La disponibilidad comercial de las ofertas debe confirmarse con sus anunciantes; no se realizaron llamadas para afirmarla.

Cuando el precio no figura, la API devuelve `precio: null` y la pantalla muestra «A consultar». La columna heredada exige un positivo y conserva internamente un céntimo técnico con `precio_indicado=0`; ese valor no se presenta ni participa en filtros de importes. La gratuidad de esta carga se registra como `publicacion_cortesia=1`, importe de publicación cero y pago pendiente, sin fabricar transferencias confirmadas.

Verificación: compilación y tipos correctos, suite completa con **211 pruebas aprobadas y una opcional omitida**. Se comprobaron catálogo, detalle y administración a **1280 × 800** y **360 × 800**, sin errores JavaScript ni desbordamiento horizontal. Las pruebas de tablones comprueban permisos, revisión previa, doble publicación, precios ausentes y separación de simulaciones. La migración y la carga se ejecutaron también sobre MySQL local, conservando los 52 anuncios anteriores.

Las fotografías ilustrativas nuevas tienen sus créditos y licencia en `frontend/public/images/tablones/CREDITOS.txt`. Las del catálogo conservan sus créditos existentes. Ninguna se presenta como foto tomada por el propietario del anuncio.
