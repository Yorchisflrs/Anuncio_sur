# Acceso con Google en AvisoSur

Implementación: 2 de diciembre de 2026. Rama: `feat/google-login`.

## Recorrido

«Continuar con Google» está en ingreso y registro. Google permite seleccionar la cuenta y confirmar el acceso. AvisoSur valida la identidad en el servidor, abre su propia sesión y vuelve al destino solicitado, por ejemplo `/publicar`.

Una cuenta nueva obtiene el nombre y el correo verificado. El teléfono se solicita en el anuncio, donde sigue siendo necesario para recibir contactos; no se inventa un celular ni una contraseña. Si el correo ya pertenece a una cuenta manual, se pide su contraseña de AvisoSur una sola vez para vincular Google. Los accesos siguientes pueden hacerse con Google. Los administradores conservan sus permisos y su segundo factor cuando está habilitado.

## Configuración de Google Cloud

El cliente web real de AvisoSur quedó configurado en el entorno local el 2 de diciembre de 2026. Se comprobó la navegación al proveedor real de Google y el propietario confirmó el regreso a `/publicar`; MySQL registra una identidad de Google y su sesión activa. Las credenciales están exclusivamente en `.env` y no se versionan.

La cuenta propietaria debe crear un cliente OAuth de tipo **Aplicación web** en [Google Auth Platform](https://console.cloud.google.com/auth/clients). Nombre sugerido del proyecto y la aplicación: AvisoSur. Público: externo. Los permisos de este acceso se limitan a `openid`, `email` y `profile`.

Si se utiliza una cuenta institucional como propietaria, elegir **Externo** en Público/Audience: **Interno** limitaría el ingreso a la organización. La institución debe permitir crear el proyecto y la aplicación externa. Si Google Cloud indica que falta un permiso de la organización, corresponde solicitarlo a su administrador. El código de AvisoSur no restringe el acceso a un correo o dominio concreto. Google contempla una excepción para el acceso que solo solicita `openid`, correo y perfil: no exige una lista de usuarios de prueba para esos permisos básicos. Las restricciones que tenga la propia cuenta institucional siguen aplicándose. Revisar el estado de publicación antes de habilitar el servicio para todos.

Registrar estas URI de redirección, exactamente:

```text
http://127.0.0.1:3001/api/auth/google/callback
https://avisosur-production.up.railway.app/api/auth/google/callback
https://avisur.digital/api/auth/google/callback
```

El dominio propio es `https://avisur.digital` y su política de privacidad está en `/ayuda/privacidad`. El propietario confirmó que añadió su URI de retorno al mismo cliente OAuth, conservando las anteriores. Railway sirve el dominio por HTTPS en el puerto interno 8080; gestiona los registros ANAME y TXT y la renovación del certificado. `APP_ORIGIN` debe usar `https://avisur.digital`. Las páginas de la dirección anterior de Railway redirigen al dominio propio conservando ruta y consulta; las API, los archivos y las notificaciones se atienden sin esa redirección.

En `C:\xampp\htdocs\AnuncioSur\.env`:

```dotenv
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://127.0.0.1:3001/api/auth/google/callback
```

Los valores reales se guardan exclusivamente en la configuración privada. No se incluyen en Git, documentos ni mensajes. Si se descarga el JSON del cliente, debe corresponder a AvisoSur y permanecer fuera del repositorio. Reiniciar el servidor después de guardar los valores.

En Railway se usan `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` como variables privadas. Dejar `GOOGLE_REDIRECT_URI` vacío para derivarlo de `APP_ORIGIN`; nunca copiar la URI de localhost a producción. La configuración incompleta mantiene disponible el ingreso manual y muestra Google como pendiente de activación.

## Seguridad y datos

- Biblioteca oficial `google-auth-library`, flujo de código de autorización, PKCE S256, `state` vinculado al navegador y `nonce`, con vencimiento y uso único.
- Validación de firma, emisor, destinatario, expiración y correo verificado. La identidad persistente se identifica con `sub` de Google; el correo por sí solo no vincula una cuenta manual.
- Cookies de sesión HttpOnly y SameSite=Strict. Las cookies temporales del retorno OAuth son HttpOnly y SameSite=Lax; en HTTPS se usa Secure.
- Las credenciales, códigos y tokens de Google no se registran ni llegan al frontend. Se solicita acceso en línea, sin conservar refresh tokens.
- No se asigna el rol administrador por un correo o dominio de Google.
- Tablas nuevas: `google_identidades`, `google_oauth_flujos` y `google_vinculaciones`. `usuarios.celular` y `usuarios.password_hash` admiten NULL para las cuentas que solo usan Google. La migración conserva los datos, índices y relaciones de los usuarios existentes; el registro manual sigue exigiendo teléfono y contraseña.
- Respaldo local previo: `backups/antes-google-2026-12-02`; SQL y archivos con integridad verificada. Los respaldos son privados y no se versionan. La migración local de MySQL conservó los 6 usuarios, 52 anuncios y 54 fotos; las dos columnas ahora admiten NULL y ningún usuario existente perdió datos.

## Validación realizada

- 206 pruebas aprobadas y 0 fallidas; una prueba opcional de MySQL omitida. Incluye la redirección de los enlaces anteriores, la conservación de los retornos de pago y la protección del origen de los formularios al usar el dominio propio.
- Se verifican firma falsa, emisor/audiencia incorrectos, vencimiento, nonce, state ajeno o repetido, vinculación con contraseña, segundo factor administrativo y conservación de usuarios antiguos. Las firmas de prueba se validan con la biblioteca oficial y certificados locales aislados.
- Compilación y comprobación de tipos correctas.
- Prueba de navegador a 1280 × 800 y 360 × 800: botón en ambos formularios, ingreso manual conservado, retorno a publicar, anuncio privado con su contacto y pantalla de seguridad apropiada para Google. Proveedor OAuth simulado; no corresponde a una autenticación con una cuenta real de Google.
- Comprobación adicional contra el proveedor real: botón habilitado a 1280 × 800 y 360 × 800, sin desbordamiento horizontal ni errores de JavaScript, y pantalla oficial de acceso de Google para AvisoSur. Retorno OAuth local confirmado por el propietario y por la identidad y sesión guardadas en MySQL. El total de usuarios pasó de 6 a 7; se conservan 52 anuncios y 54 fotos.
- Evidencias locales: `tmp/google-pruebas-final.log`, `tmp/google-browser-check.json`, `tmp/google-login-1280.png`, `tmp/google-login-360.png`.
- Evidencia del proveedor real: `tmp/google-live-check.json`, `tmp/google-provider-real.png`, `tmp/google-login-local-1280.png` y `tmp/google-login-local-360.png`. La comprobación automática del proveedor no introduce contraseñas ni completa la autenticación: el ingreso real fue realizado por el propietario.

La implementación se revisa en la rama `feat/google-login`. Para el despliegue, configurar las tres variables de Google exclusivamente en Railway y comprobar el retorno HTTPS con una cuenta real. El ingreso local confirmado no sustituye la comprobación posterior en producción. Conviene repetir además el ingreso con una segunda cuenta externa.

Referencias: [flujo de servidor web de Google](https://developers.google.com/identity/protocols/oauth2/web-server), [validación del ID token en el backend](https://developers.google.com/identity/sign-in/web/backend-auth), [público externo y cuentas institucionales](https://support.google.com/cloud/answer/15549945).
