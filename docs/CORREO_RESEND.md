# Correo transaccional de AvisoSur

La aplicación usa la API HTTPS de Resend desde el servidor. No hace falta instalar otro SDK. `sendMail` espera la respuesta y requiere el ID de aceptación; los errores de red o rechazo no se confunden con una entrega. Ese ID confirma aceptación del proveedor, no llegada a la bandeja de entrada.

Guardar la clave privada únicamente en `C:\xampp\htdocs\AnuncioSur\.env` y, al desplegar, en Railway Variables (`RESEND_API_KEY`). Una clave compartida en una captura debe revocarse y reemplazarse. No incluir claves en Git, variables `VITE_*`, capturas públicas o el chat.

Para una primera prueba dirigida únicamente al correo de la cuenta de Resend:

```sh
node scripts/probar-correo.mjs --to CORREO_DE_TU_CUENTA --prueba-resend --confirmar-envio
```

Esto usa `onboarding@resend.dev` solo en esa ejecución y no modifica `MAIL_FROM`. Resend restringe ese remitente al correo de su cuenta. No habilita la recuperación para otras personas.

Para el funcionamiento real: agregar `avisur.digital` en Resend → Domains, publicar exactamente los registros DNS de su panel y esperar estado **Verified**. Configurar después `MAIL_FROM=AvisoSur <seguridad@avisur.digital>` y `RESEND_API_KEY` en local y Railway. El dominio por sí solo no crea una bandeja de entrada; esta configuración es para enviar.

Comprobar con `node scripts/probar-correo.mjs --to CORREO_PROPIO --confirmar-envio`, revisar la recepción y el estado en Resend. Después probar «Olvidé mi contraseña» con una cuenta propia: enlace válido por treinta minutos, un único uso y cierre de sesiones anteriores. Los registros del servidor muestran un código de error, sin direcciones, claves, contenido del mensaje ni enlaces de recuperación.

La página de recuperación consulta la disponibilidad: cuando falta configurar el correo no ofrece un formulario que no puede enviar. En la demo explica que no se envían correos; las cuentas vinculadas a Google pueden ingresar con Google. La demo conserva sus claves y proveedores reales desactivados.

Referencias oficiales: https://resend.com/docs/send-with-nodejs y https://resend.com/docs/knowledge-base/403-error-resend-dev-domain .
