# Cobros de AvisoSur con Mercado Pago

AvisoSur usa Checkout Pro (Preferences API). El servidor crea una orden con el importe del plan, redirige al comprador a Mercado Pago y confirma el resultado consultando la API. El retorno del navegador **no** confirma un pago. Un pago aprobado queda pendiente de revisión del anuncio por administración.

Esta implementación existente usa `/checkout/preferences` y el enlace `init_point` tanto en pruebas como en producción. No hay una URL separada de checkout para pruebas. La [referencia actual de Mercado Pago](https://www.mercadopago.com.pe/developers/es/reference/online-payments/checkout-pro-orders/overview) mantiene Preferences para integraciones existentes, aunque recomienda Orders API para proyectos nuevos; migrar AvisoSur no es necesario para activar el cobro actual.

## Activar la aplicación

1. Entra con la cuenta receptora a [Tus integraciones de Mercado Pago](https://www.mercadopago.com.pe/developers/panel/app), crea la aplicación **AvisoSur** para Perú y selecciona **Checkout Pro**. Si se pregunta por la variante de API, el código actual usa **Preferencias**.
2. En **Credenciales → Prueba**, copia el **Access Token de prueba** a `MP_ACCESS_TOKEN` en el `.env` local. La Public Key no se usa en este flujo de redirección. No subas el `.env` ni pegues el token en un chat.
3. Para recibir notificaciones inmediatas, en **Webhooks → Configurar notificación** elige el evento **Pagos** y registra `https://TU-URL/api/pagos/webhook`. Copia la **firma secreta** a `MP_WEBHOOK_SECRET`. Es distinta del Access Token: nunca pongas un `APP_USR-...` en esa variable. El servidor consulta directamente a Mercado Pago cada minuto las órdenes pendientes y los pagos ya registrados, incluso si el propietario no regresa. El webhook solo acepta notificaciones cuando tiene una firma válida.
4. `npm run pagos:verificar` consulta la cuenta de Mercado Pago y muestra su ID de Perú. Pon ese ID de **usuario cobrador** en `MP_COLLECTOR_ID` y repite la comprobación; el ID de la aplicación es distinto. `MP_LIVE=false` no convierte un token real en uno de prueba: usa el Access Token de **Credenciales de prueba**. El script no crea un cobro ni muestra el token.

## Probar en la laptop antes de desplegar

En esta laptop el proyecto activo está en `C:\xampp\htdocs\AnuncioSur`. XAMPP aporta MySQL en el puerto 3306 y Apache en 80/443 para phpMyAdmin; la aplicación AvisoSur se inicia con Node en el puerto 3001 desde esa carpeta. No hay que ejecutar otra copia del proyecto para probar los pagos. El futuro despliegue de Railway toma el código del repositorio, no de Apache.

```powershell
cd C:\xampp\htdocs\AnuncioSur
npm.cmd run build
npm.cmd test
npm.cmd run dev:pagos
```

`npm test` utiliza SQLite temporal y no abre la base principal. La prueba MySQL requiere activación expresa y no forma parte del inicio rápido. Mercado Pago exige HTTPS público para el retorno: su API descarta las `back_urls` con `127.0.0.1`, aunque acepte crear una preferencia sin retorno automático. Por eso `npm run dev:pagos` inicia **la aplicación existente del puerto 3001** con MySQL y un túnel HTTPS. Abre la dirección que muestra ese comando para mantener el registro, la sesión, el anuncio y el retorno del pago en el mismo sitio.

El comando establece `APP_ORIGIN` y `TRUST_PROXY=1` solo para el proceso que inicia; no guarda la dirección temporal en `.env`. Usa `cloudflared` instalado en PATH, `tmp/cloudflared.exe` o la ruta indicada en `CLOUDFLARED_PATH`. Mantén el proceso abierto mientras pruebas. En Railway se utiliza el dominio estable y `npm start`, sin este túnel.

Con `MP_LIVE=false` utiliza un comprador de prueba distinto del vendedor. Con `MP_LIVE=true` utiliza una cuenta compradora real, distinta de la receptora. Crear una preferencia prepara el checkout; no demuestra que ya se recibió dinero. El pago aprobado debe quedar confirmado, pero el anuncio no aparece públicamente hasta que administración lo apruebe.

## Recorrido de una cuenta nueva

El registro inicia sesión automáticamente y abre `/publicar`. Una cuenta personal puede adjuntar fotos y pulsar **Guardar y continuar al pago** sin esperar un código por WhatsApp. La API guarda el anuncio como pendiente y privado y abre `/mis-anuncios/:id/pago`. La verificación del celular continúa como opción para agregar una insignia; no se marca como verificado a quien no completó el proceso.

Los planes activos se consultan al servidor; el propietario no puede modificar el importe enviado a Mercado Pago. Yape conserva su QR y la carga de comprobante. Si Mercado Pago no está disponible, se informa en la pantalla en lugar de ocultar el estado.

La pantalla consulta el estado directamente a Mercado Pago al abrirse y ofrece el botón **Ya regresé del pago: revisar estado** para repetir la consulta. El servidor también consulta las órdenes cada minuto. No vuelvas a pagar hasta conocer el resultado. Las URL `trycloudflare.com` son temporales: cuando se cierra el túnel, la simulación de Mercado Pago falla con 502. Para una configuración duradera usa el dominio HTTPS de Railway.
## Pasar a cobros reales, después de la prueba

En la misma aplicación, [activa las credenciales de producción](https://www.mercadopago.com.pe/developers/es/docs/checkout-pro-preferences/go-to-production). Es obligatorio indicar el sitio del negocio y usar HTTPS. Cambia en el servidor `MP_ACCESS_TOKEN` por el productivo, `MP_COLLECTOR_ID` por el ID real, `MP_WEBHOOK_SECRET` por la firma del webhook productivo, `MP_LIVE=true` y `APP_ORIGIN` por el dominio definitivo. En el panel configura el webhook de producción para **Pagos**. Reinicia, ejecuta `npm run pagos:verificar` y realiza un cobro pequeño propio antes de abrir al público. En el código, una credencial productiva sin ID de cuenta y sin HTTPS no habilita el botón.

En la implementación actual, Mercado Pago puede ofrecer solo los métodos habilitados para esa cuenta y país. El QR manual de Yape sigue como alternativa y su comprobante requiere verificación humana.
