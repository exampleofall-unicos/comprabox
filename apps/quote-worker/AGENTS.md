# Comprabox Cotizaciones

- Leer el README de esta carpeta para distinguir la gestión externa de los flujos nativos históricos.
- Las reglas comerciales pertenecen a `../../docs/reglas-comerciales.md`; no duplicarlas aquí.
- Nuevas solicitudes y seguimiento en `management-*`. Conservar registros e identificadores históricos y su consulta por propietario.
- Las API administrativas requieren ID token verificado y acceso online del personal; no sustituirlos por un token offline para autorizar al usuario.
- Las API del cliente usan identidad firmada del App Proxy y prueba CSRF. No aceptar propietario ni precios definitivos desde el navegador.
- Mantener notas, referencias de pago y auditoría administrativa fuera de las proyecciones del cliente.
- Conservar el compare-and-swap de versiones, las claves de idempotencia y los alias de solicitudes al cambiar persistencia.
- Editar fuentes en `src/`, no los bundles de `src/generated/`. Ejecutar `npm run build:client` antes de las pruebas.
- Validar con `node --test test/*.test.mjs`, `shopify app build --config shopify.app.toml` y `npx wrangler deploy --dry-run` según lo afectado.
- Probar los recorridos del navegador contra el artefacto de Wrangler cuando cambie el empaquetado.
- Las pruebas locales utilizan servicios simulados. No crear operaciones, pagos ni correos reales como prueba incidental.
- Las migraciones deben ser aditivas. No borrar tablas o registros históricos para resolver reintentos ni revertir código.
