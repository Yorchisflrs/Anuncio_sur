# Corrección del flujo de Mercado Pago

Fecha: 1 de diciembre de 2026. Proyecto: `C:\xampp\htdocs\AnuncioSur`.

La operación reportada por el propietario fue consultada en la API del proveedor: S/ 5, entorno real, medio Yape, estado `rejected`, detalle `cc_rejected_high_risk`. Este código indica un rechazo de seguridad; no permite conocer el dato concreto que lo originó ni aprobarlo desde AvisoSur. El QR directo de Nelson es una opción distinta y conserva su configuración.

## Cambios

- Checkout Pro continúa usando `/checkout/preferences` e `init_point`, con importe calculado en el servidor.
- Se envían el correo de la cuenta autenticada, la categoría de servicio, una descripción de la publicación y el descriptor AVISOSUR. El teléfono de contacto del anuncio no se presupone como número de la billetera.
- El script oficial `https://www.mercadopago.com/v2/security.js` se carga en la pantalla de pago. Su identificador real se transmite en `X-meli-session-id`; no se genera un sustituto. La política CSP usa un nonce diferente por documento, sin habilitar scripts inline arbitrarios.
- Un intento rechazado conserva su orden y preferencia. Antes de reabrir el checkout se consulta el proveedor: un pago en proceso o confirmado impide iniciar otro cobro.
- Al volver, se informa el resultado verificado y el número de operación. Un parámetro de la URL nunca confirma el pago. La aprobación del contenido continúa siendo administrativa.

## Validación

- Suite general: 189 pruebas aprobadas, 0 fallidas y 1 omitida (integración MySQL opcional).
- Pruebas dirigidas del identificador de dispositivo: 2 aprobadas, incluido el formato con puntos que devuelve el proveedor.
- Tipos de TypeScript y compilación: correctos.
- Navegador Chrome, 360 × 800: se generó el identificador mediante los endpoints reales del script de Mercado Pago, con respuestas HTTP 200 y sin bloqueos CSP. Las solicitudes financieras se simularon en una base aislada: doble clic, rechazo, cambio de medio conservando la orden, pago en proceso y aprobación con moderación pendiente. No se efectuó ningún cargo real.
- Evidencia local: `tmp/pruebas-correccion-mercadopago.log`, `tmp/mp-correction-browser.json`, `tmp/mercadopago-rechazo-360.png`.

La aprobación de un cobro real sigue dependiendo de Mercado Pago/Yape. Estas correcciones mejoran la información y el control del flujo; no garantizan que se apruebe una operación rechazada por seguridad. Si el rechazo persiste, corresponde consultar al proveedor con el número de operación.

Referencia: [recomendaciones oficiales para Checkout Pro](https://www.mercadopago.com.pe/developers/es/docs/checkout-pro-preferences/how-tos/improve-payment-approval/recommendations).
