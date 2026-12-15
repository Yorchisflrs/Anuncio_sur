# Administrador de demostración

En `/login?demo=1&next=/admin` se puede entrar con el identificador `demo` y la contraseña configurada en `ADMIN_DEMO_PASSWORD`. Hace falta `ADMIN_DEMO_ENABLED=true`. Ambos valores se configuran localmente en `.env` y en Railway Variables; no se guarda una contraseña de administrador en el código ni se crea esa cuenta en el MySQL real.

Cada navegador recibe un selector aleatorio, HttpOnly, SameSite Strict y Secure en producción. Este selecciona una segunda instancia de la aplicación con SQLite **en memoria**, datos ficticios y archivos temporales propios. La autenticación y los permisos del administrador se ejecutan normalmente en esa instancia. Una cookie demo no concede acceso al MySQL, las sesiones, los archivos privados ni las configuraciones del sistema real.

Hay doce casos iniciales: publicaciones vigentes, próximas a vencer, vencidas, pendientes con comprobante ficticio, rechazadas y cortesías; también un reporte pendiente, planes modificables, historial y constancias simuladas. El banner identifica el entorno en todas las pantallas. Aprobar, rechazar, publicar y cambiar planes o QR modifica solamente la sesión de prueba. El diario marca las confirmaciones como simuladas, sin sumarlas a los cobros reales.

Las claves de Mercado Pago, Google, correo y SMS se deshabilitan en cada instancia demo. Los contactos son ficticios y no se abren comunicaciones a terceros; el registro público de cuentas se mantiene fuera de la demo. La recuperación por correo y los cobros externos no se ejecutan en este entorno. Los contactos de los anuncios reales no se copian.

La sesión termina después de treinta minutos sin actividad, al salir o al reiniciar el servidor. Al volver a entrar se preparan datos nuevos. Los cambios de una persona no afectan a las demás. Se admiten hasta veinte sesiones simultáneas y se limita la entrada por IP y el almacenamiento de imágenes de prueba. El cierre elimina únicamente directorios creados por esta función en el temporal del sistema, con comprobación de su ruta.

Pruebas: `node --test backend/test/admin-demo.test.mjs`. Incluyen autenticación, aislamiento entre navegadores y frente a producción, aprobación y precios sin efectos reales, bloqueo de proveedores, confidencialidad de archivos y cierre de sesión.
