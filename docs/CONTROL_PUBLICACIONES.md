# Control de vigencia, historial y cobros

Administración → **Vigencia y cobros**, o `/admin?seccion=historial`. Cada anuncio muestra días restantes, inicio y vencimiento con horario de Lima, estado del cobro, referencias, comprobante disponible e historial. El contador utiliza fechas UTC y el reloj del servidor, y se actualiza cada minuto. No reinicia el plazo al consultar, crear una prueba o volver a abrir una ficha.

Las publicaciones administrativas del tablón conservan su condición de **cortesía sin cobro**. Los anuncios vencidos dejan de aparecer por la condición de consulta que ya usa el catálogo; no se eliminan. Al renovar se crea una nueva solicitud: el anuncio anterior conserva su historial.

`historial_publicaciones` registra eventos dentro de las transacciones de publicación, confirmación manual, comprobantes, pagos de Mercado Pago, devoluciones, bajas y renovaciones. La migración recupera fechas y estados existentes sin inventar movimientos. Una confirmación antigua de Mercado Pago que no conservó su modo real/prueba se identifica como registro previo y queda fuera de los ingresos reales. Los nuevos pagos guardan ese modo al validarse con el proveedor.

Las **simulaciones** tienen referencia `SIM`, fecha real de creación, importe de ejemplo y administrador responsable. Se generan una sola vez por anuncio publicado. No cambian `estado_pago`, órdenes del proveedor, vigencias ni ingresos reales. Las constancias HTML imprimibles indican «SIMULACIÓN — SIN TRANSFERENCIA DE DINERO» y no representan comprobantes bancarios. El CSV identifica los importes simulados en columnas separadas y protege las celdas frente a fórmulas.

Para preparar los ejemplos solicitados en el servidor, con un administrador existente:

```sh
node scripts/simular-cobros.mjs --admin CORREO_ADMIN --importe 5 --confirmar-simulacion
```

El importe es ficticio para la demostración, no una deuda del titular del anuncio. La misma operación está disponible en el panel, dentro de «Pruebas de cobro para demostración».

Archivos: `backend/src/publication-validity.mjs`, `publication-history.mjs`, `publication-control.mjs`, y `frontend/src/components/AdminPublicationControl.tsx`. Todos los endpoints de control, exportación y constancias exigen rol administrador y respuestas sin caché. Se reutilizan SQLite/MySQL, autenticación, subida de comprobantes y la integración de Mercado Pago existentes; no se añaden dependencias.

Las pruebas aisladas de `backend/test/publication-control.test.mjs` cubren límites del contador, permisos, migración repetida, doble clic, exportación, constancias, fechas inalteradas, confirmación manual, pagos de prueba y reales del proveedor simulado, y devolución sin duplicar descuentos. No realizan cargos reales.
