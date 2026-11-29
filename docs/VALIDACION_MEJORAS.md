# Validación de las mejoras del tablero

Fecha de trabajo: 28 de noviembre de 2026. Rama local: `feat/tablero-cuentas-pagos`.

## Resultados ejecutados

| Comprobación | Resultado | Alcance |
| --- | --- | --- |
| TypeScript y compilación de producción | Correctos | `npm run check` y `npm run build`. |
| Pruebas de backend | 178 aprobadas, 0 fallidas, 0 omitidas | Incluyen las pruebas anteriores y las nuevas de recuperación, segundo factor, SMS, pagos, OCR, permisos, QR y respaldo. |
| Integración MySQL/MariaDB | Correcta | MariaDB 10.4.32 de XAMPP en un directorio y puerto independientes; nunca se usó `avisosur_db`. Se comprobaron migraciones, fechas, claves foráneas, moderación y reinicio. |
| Restauración | Correcta | Copia restaurada de SQLite; exportación e importación de MySQL/MariaDB en una base con prefijo temporal. Verificación de hashes de las imágenes y detección de un respaldo alterado. |
| Dependencias | 0 vulnerabilidades comunicadas por npm audit | Se actualizaron los paquetes afectados, incluido Sharp 0.35.6. El resultado corresponde a la consulta guardada, no certifica ausencia de todos los defectos posibles. |
| Recorridos en navegador | 3 completados | Chromium a 360 × 800, WebKit a 390 × 844 y Chromium a 412 × 915. |
| OCR | Lectura real en español | Imagen generada para la prueba con título, UNA Puno, S/ 350 y un celular ficticio. El OCR leyó esos datos; se comprobó la clasificación propuesta y el editor en escritorio y móvil. |

Cada recorrido de navegador creó una cuenta, solicitó y confirmó un código SMS simulado, subió una foto, completó el formulario, envió el anuncio, pasó por un checkout simulado, recibió confirmación en el backend y esperó la aprobación administrativa. Después buscó por referencia, abrió el afiche y restableció la contraseña con un correo simulado. Se comprobó que no había desbordamiento horizontal y que no se registraron errores de JavaScript.

**Son emulaciones y actores automatizados.** Los nombres Android, iOS y Huawei identifican escenarios de pantalla y motor. No se conectaron teléfonos físicos ni tres personas reales. WebKit en Windows no certifica por sí solo una versión concreta de Safari o iOS. Los servicios de correo, SMS y cobro fueron reemplazados por transportes de prueba; no se enviaron mensajes ni se movió dinero.

## Casos que protegen el negocio

- Dos restablecimientos simultáneos con el mismo enlace: uno se acepta y el otro se rechaza; las sesiones anteriores dejan de funcionar.
- Un acceso administrativo con segundo factor habilitado no recibe sesión antes del código. El código no puede reutilizarse.
- Un importe enviado desde el navegador no modifica el precio del plan en la orden.
- Una firma de pago falsa no confirma nada. Moneda, importe o entorno equivocados se rechazan.
- Repetir una notificación de pago no publica el aviso ni amplía su vigencia. Solo administración aprueba el contenido.
- Un pago devuelto oculta la publicación hasta su revisión. Corregir el contenido de un aviso pagado conserva el pago.
- Otra cuenta no puede ver el original privado de una importación. Sin permiso no puede usar la herramienta.
- Enviar dos veces un mismo borrador crea un solo anuncio, que continúa pendiente de revisión y pago.
- El clasificador deja vacíos los datos que faltan, reconoce formatos decimales y no asigna UNA Puno por el simple hecho de mencionar Puno.

## Evidencias

- [Salida de las pruebas](evidencias/mejoras/pruebas-backend.txt).
- [Compilación](evidencias/mejoras/build.txt).
- [Auditoría de dependencias](evidencias/mejoras/npm-audit.json).
- [Resultados de los recorridos](evidencias/mejoras/movil-resultados.json).
- [Registro de los recorridos](evidencias/mejoras/navegadores.txt).
- [Confirmación móvil después de enviar](evidencias/mejoras/android-enviado.png).
- [Estado publicado en WebKit](evidencias/mejoras/webkit-ios-publicado.png).
- [Importación OCR en escritorio](evidencias/mejoras/ocr-escritorio.png) y [en móvil](evidencias/mejoras/ocr-movil.png).

## Pendientes antes de usarlo comercialmente

1. Crear las cuentas de correo, Mercado Pago y, si se desea el envío automático, SMS. Configurar y probar las credenciales de prueba antes de habilitar producción.
2. Probar con números, correos y una transacción de las cuentas propias del equipo. Aún no se validó entrega real ni liquidación de dinero.
3. Probar el recorrido con personas reales en Android, iPhone y Huawei, incluidas fotos de sus cámaras. No se afirma una versión mínima de Android por haber compilado para un navegador.
4. Proporcionar fotografías reales y legibles de los tablones. El OCR de una imagen de prueba no demuestra que una foto lejana de cien hojas vaya a leerse correctamente.
5. Programar respaldos y alertas de operación en Railway, y comprobar su restauración. La prueba local de los scripts ya pasó; no se modificó la configuración de Railway.
6. Construir y comprobar la imagen Docker y repetir la prueba de humo pública al realizar el próximo despliegue. Esta sesión no desplegó ni probó esta versión en internet.

El JavaScript principal compilado pasó de unos 347 kB en la versión base a unos 289 kB, y las páginas restantes se descargan cuando se abren. El usuario móvil inicia con la galería sencilla y puede activar las burbujas. No se presenta esa reducción como una nueva puntuación Lighthouse pública: falta volver a medir en el servidor después del despliegue.
