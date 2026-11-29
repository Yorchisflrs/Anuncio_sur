# Tablero local, cuentas y pagos

Trabajo local sobre AvisoSur, desde el commit `69dff05`, en la rama `feat/tablero-cuentas-pagos`. No se publicó en GitHub ni se desplegó esta versión. Los datos de producción permanecen en Railway.

## Qué se implementó

- Guía de primera publicación en Mi cuenta. Verificación de celular dentro de Publicar, para conservar fotos y texto. Elección de foto de portada, botones legibles y confirmación con mayor contraste.
- Galería sencilla como inicio en teléfono; las burbujas siguen disponibles. Animación limitada a 30 cuadros por segundo y descarga de páginas por separado.
- Recuperación por correo con enlace de 30 minutos, un solo uso, token almacenado como hash y revocación de sesiones. El token va en el fragmento de URL y se retira de la barra al abrir el formulario. La respuesta no confirma si una cuenta existe y no espera la latencia del proveedor de correo.
- Cambio de contraseña desde Mi cuenta. Segundo factor por correo para administradores, configurable después de habilitar el correo.
- Verificación automática de celular mediante Twilio Verify, opcional. Sin esa configuración se mantiene el envío manual por WhatsApp. Solicitud al número de la propia cuenta, espera entre envíos, límite de intentos y comprobación en el servidor.
- Checkout Pro de Mercado Pago por Preferences API, con orden e importe generados en el backend. Reutiliza el checkout pendiente. El retorno del navegador nunca confirma un pago: se consulta al proveedor, se valida firma del webhook, moneda, importe, entorno y cuenta receptora cuando está configurada.
- La confirmación del pago y la aprobación del contenido son acciones separadas. Un pago aprobado no publica el aviso. Repetir el webhook no duplica ingresos ni extiende vigencia. Devoluciones o contracargos dejan el aviso fuera del catálogo hasta su revisión. Un aviso pagado puede devolverse para corrección conservando su pago.
- Botón para consultar el pago directamente al proveedor cuando se vuelve del checkout. Si una creación quedó incierta por un fallo de red, se busca la preferencia anterior antes de permitir reintentar; no se crea otra inmediatamente.
- Guardar QR de Yape y copiar el número desde el mismo teléfono. El QR manual conserva el flujo de comprobante y revisión.
- Búsqueda por referencias dentro de dirección, referencia y descripción. Incluye UNA Puno, Mercado Central, Unión y Dignidad, Laikakota, estadio, Plaza de Armas y Parque Pino. Es búsqueda de menciones, no una medición de distancia.
- Afiche imprimible con un QR que abre la ficha pública. Compartir mediante la función del navegador o copiar el enlace. El QR solo se sirve para avisos públicos.
- Registro de decisiones administrativas y notificaciones por correo de cambios de estado cuando el proveedor esté configurado.

## Fotografías de tablones

En `/importar`, administración y las cuentas con permiso pueden subir una foto. Administración otorga o retira ese permiso desde la misma pantalla. La autorización se comprueba también en el backend.

Tesseract lee el español dentro del servidor, con el modelo de idioma incluido en las dependencias. La fotografía no se envía a un servicio de inteligencia artificial. Las reglas proponen categorías —incluidas Empleos y Servicios— y extraen título, texto, precio, teléfono y referencias cuando se leen. No se inventa sueldo, contacto ni ubicación faltantes.

El original y sus borradores son privados. Se proponen hasta 24 fragmentos por imagen. Para un tablero con muchas hojas conviene tomar varias fotos cercanas: una foto lejana de cien avisos puede no contener suficientes píxeles para leerlos. Se puede marcar una hoja con el dedo, ratón o campos de recorte con teclado y volver a leer esa parte.

Antes de enviar se corrigen los campos y se confirma que el recorte contiene un solo aviso. El borrador puede guardarse incompleto. Enviar crea una solicitud pendiente de pago y revisión; no publica automáticamente ni cobra a la persona cuyo teléfono figura en la hoja. Un envío repetido del mismo borrador devuelve el mismo aviso. Solo el recorte revisado pasa a las fotos públicas; el tablero completo permanece privado.

La ficha identifica el origen como **transcrito de un aviso físico**. No se presenta el celular verificado del importador como si fuera una verificación del propietario del anuncio. Los avisos referenciales anteriores conservan su identificación. Se necesita una foto real del equipo para validar la lectura con tableros del Mercado Central, luces, inclinaciones y tamaños de letra reales.

## Configuración posterior

El usuario confirmó que todavía no tiene cuentas de cobro ni de correo. Las variables nuevas están vacías en `.env.example`; no se incluyeron claves en el código. No se activó ningún servicio externo.

| Función | Variables del backend | Paso para habilitarla |
| --- | --- | --- |
| Correo transaccional | `RESEND_API_KEY`, `MAIL_FROM` | Verificar un dominio remitente y comprobar la entrega en una cuenta propia. |
| Segundo factor administrativo | `ADMIN_EMAIL_2FA=true` | Activar solo después de comprobar el correo. Cada código vence en diez minutos y admite cinco intentos. |
| Mercado Pago | `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `MP_COLLECTOR_ID`, `APP_ORIGIN` | Crear cuenta y aplicación, usar primero credenciales de prueba y registrar el webhook HTTPS `/api/pagos/webhook` para el evento Payment. |
| Cobros productivos | `MP_LIVE=true` | Cambiar a credenciales productivas después de probar el flujo, condiciones de la cuenta y tarifas. No se promete ningún medio de pago que la cuenta no tenga habilitado. |
| SMS | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SID` | Crear el servicio Verify y habilitar Perú; comprobar entrega con un número propio antes de ofrecerlo al público. |

Sin configurar estos valores, el QR manual sigue funcionando, el pago automático no aparece y la recuperación informa que el correo no está habilitado. Al habilitar segundo factor sin un transporte de correo válido, el acceso administrativo falla explícitamente; no hay un acceso alternativo que omita el código.

No se cambiaron contraseñas de cuentas existentes ni se enviaron códigos, correos o dinero reales en las pruebas. Cada integrante debe elegir una contraseña propia desde `/seguridad`. Al hacerlo se cierran sus otras sesiones.

## Respaldos y restauración

`npm run backup -- <directorio>` genera una copia de la base, fotos públicas, comprobantes, QR y fotografías privadas. Incluye un manifiesto con hashes SHA-256. Nunca incluye `.env` y rechaza guardar el respaldo dentro de las carpetas que sirven archivos de usuarios.

Para SQLite:

```powershell
npm run backup -- backups/avisosur-copia
npm run backup:verify -- backups/avisosur-copia
```

La verificación restaura una copia en una carpeta temporal y comprueba integridad de SQLite y archivos. Para MySQL se necesitan las herramientas `mysqldump` y `mysql`; se pueden indicar `MYSQLDUMP_PATH` y `MYSQL_PATH`. Se usan las credenciales del entorno, sin escribir la contraseña en los argumentos ni en el manifiesto.

```powershell
npm run backup -- backups/avisosur-mysql
npm run backup:verify -- backups/avisosur-mysql --mysql-restore-test
```

El segundo comando crea una base con prefijo `avisosur_restore_check_`, importa allí, consulta los anuncios y la elimina. No restaura encima de la base de la aplicación. Sin `--mysql-restore-test` solo se verifican hashes y archivos: no debe interpretarse como una restauración de MySQL comprobada.

Antes del próximo despliegue se deben activar los respaldos programados de **ambos volúmenes** de Railway y comprobar una restauración del proveedor. Estos scripts no programan tareas en Railway. Para una copia coordinada de base y archivos, ejecutar sin publicaciones ni cambios de archivos en curso. Conservar los respaldos en almacenamiento restringido: contienen datos privados de las cuentas y comprobantes.

## Verificación

Resultados y límites: [VALIDACION_MEJORAS.md](VALIDACION_MEJORAS.md).

Comandos principales:

```powershell
npm ci
npm run check
npm run build
npm test
```

Los recorridos de navegador están en `scripts/test-mobile.mjs`. Requieren Playwright y sus navegadores Chrome/WebKit instalados; `PLAYWRIGHT_MODULE` permite usar una instalación existente. Se ejecutan con `node scripts/test-mobile.mjs` y generan capturas y `resultados.json` en `tmp/mobile-evidence`. Son tres personas automatizadas y tamaños de pantalla, no tres personas ni teléfonos físicos.

Se genera JavaScript para Chrome 79, Safari 13 y Firefox 78 como objetivo de compilación. Esto no certifica esas versiones ni un Android mínimo: la compatibilidad real depende del navegador, las API y el dispositivo. Las comprobaciones ejecutadas utilizan Chromium y WebKit actuales. Falta probar Android, iPhone y Huawei físicos, el formato de sus cámaras y la instalación de la PWA en esos equipos.

## Fuentes de las integraciones

- [Mercado Pago: Preferences API](https://www.mercadopago.com.pe/developers/en/reference/online-payments/checkout-pro-preferences/create-preference/post) y [notificaciones firmadas](https://www.mercadopago.com.pe/developers/es/docs/checkout-pro-preferences/payment-notifications).
- [Resend: envío de correo](https://resend.com/docs/api-reference/emails/send-email).
- [Twilio Verify](https://www.twilio.com/docs/verify/api/verification) y [comprobación del código](https://www.twilio.com/docs/verify/api/verification-check).
- [Tesseract.js: reconocimiento y regiones](https://github.com/naptha/tesseract.js/blob/master/docs/api.md).
- [Railway: respaldos de volúmenes](https://docs.railway.com/volumes/backups).
