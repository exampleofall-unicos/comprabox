# Comprabox: pedidos de cotización y perfil de cliente

## Panel propio de cliente — versión 8

Cuenta pública: `/apps/comprabox-quotes/account`, servida por el App Proxy de
esta misma app. El Worker contiene página, estilos, JavaScript, edición
unificada del perfil y consulta de borradores. No depende del editor de cuentas
nativas. El tema solo enlaza el panel y el carrito envía solicitudes en USD.

El panel permite ver presupuestos, comunicarse por WhatsApp y recotizar. El
perfil guarda nombres y datos comerciales en Shopify; el cambio de email sigue
requiriendo su verificación nativa. `0004_account_profile.sql` agrega únicamente
un bloqueo de guardados simultáneos; la información comercial permanece en
Shopify. Las mutaciones usan propietario autenticado, prueba CSRF y versión.

Con `QUOTE_COMMERCIAL_ONLY=true`, la acción administrativa publica vigencias y
cotizaciones en metacampos, sin términos nativos de pago ni conversión a venta.
`delivery: panel` no envía facturas; `QUOTE_EMAILS_READY=false` mantiene el correo
desactivado. `ORDER_REQUESTS_ENABLED=false` bloquea nuevas ventas directas y
conserva las consultas históricas. Seguimiento comercial Finalizado/Cancelado
detiene la recotización sin registrar pagos. No se modificaron permisos ni plan.

App **comprabox-cotizaciones-8**, Worker
`b34ee86f-b697-4498-968a-4428f5101fd2`. Tema activo y desarrollo conectados.
Pruebas actuales: 53 del Worker/panel; las 43 del tema se aprobaron en la
publicación anterior y el tema no cambió en esta corrección.
La validación con datos reales requiere superar la contraseña de la tienda e
iniciar sesión; no se hicieron escrituras ni envíos reales como prueba.
Consultar [operación y estado](../../docs/draft-quotes.md).

Corrección del panel estático (30/11/2026): el navegador ahora recibe un bundle
autónomo generado por `npm run build:client`. No se serializan funciones después
de compilar el Worker: eso perdía el helper `__name` de Wrangler e interrumpía la
inicialización. Wrangler y `npm test` regeneran el bundle automáticamente; su
hash versiona la URL para reemplazar el JavaScript anterior en caché. No editar
`src/generated/account-client.mjs` manualmente. Actualizar reintenta perfil y
solicitudes. Once pruebas del panel/API también pasaron contra el archivo exacto
de `wrangler deploy --dry-run`, con datos de Shopify simulados. Para repetirlas:

```powershell
npx wrangler deploy --dry-run --outdir .wrangler/panel-verified
$env:ACCOUNT_WORKER_BUNDLE = Join-Path (Get-Location) '.wrangler/panel-verified/worker.js'
node --test test/account-client.test.mjs test/account.test.mjs
Remove-Item Env:ACCOUNT_WORKER_BUNDLE
```

## Versión de borradores — 30/11/2026

El nuevo flujo crea **borradores nativos en USD** mediante `/proxy/drafts/prepare`,
`submit` y `status`. Usa las mismas reglas escalonadas del carrito y vuelve a
consultar productos, perfil y dólar blue vendedor antes de crear. Si cambia el
importe, exige una nueva aceptación. La preferencia de pago es un dato del
presupuesto; no crea transacciones ni abre checkout. El éxito vacía solamente la
selección enviada y redirige al inicio en 3 segundos. Un stock exactamente cero
requiere aceptar la advertencia; un stock positivo no limita las cantidades.

Las extensiones de cuenta y de administración usan tokens emitidos por Shopify;
las acciones del personal intercambian su ID token por acceso online para
respetar sus permisos. La base D1 conserva idempotencia y estado de entrega;
los productos, cantidades, precios, cliente, términos y pago se leen de Shopify.
El importe ARS emitido se guarda también en `comprabox.budget` del borrador y,
si existe, del pedido asociado.

La acción **Enviar presupuesto Comprabox** inicia las 24 horas corridas, o usa la
condición de pago seleccionada. Al vencer no actualiza importes: muestra
**Pago vencido** y permite **Recotizar**. La recotización lee las últimas
cantidades del borrador/pedido y los precios vigentes, vuelve a pedir aceptación y
crea otro borrador. Un pago completo, parcial o una cancelación bloquea esa
recotización automática. Los avisos se envían con notificaciones nativas de
Shopify, sin proveedor de correo adicional.

**Activación aún pendiente:** colocar el bloque **Pedidos de cotización** en las
cuentas, autorizar los permisos nuevos si Shopify lo solicita, configurar ambas
facturas nativas sin checkout y realizar la prueba real de aceptación. Por eso
`QUOTE_EMAILS_READY=false` y los archivos nuevos del tema están solo en
desarrollo. Las columnas USD/ARS de la tabla administrativa quedan pendientes
por decisión del usuario. Ver [guía de activación](../../docs/draft-quotes.md).

## Referencia del flujo anterior

Flujo anterior, conservado en el tema activo hasta completar la activación:
`cart-preview-co` → **Cotizar pedido** → App Proxy firmado → Worker → `orderCreate`.
Los endpoints y tablas anteriores se mantienen para recuperar solicitudes ya
enviadas; no migran ni convierten automáticamente pedidos existentes.

## Correo nativo e inventario

La creación utiliza `sendReceipt: true`: Shopify solicita la notificación nativa de confirmación al email del cliente. No se envía el formulario de contacto después del pedido, no se envían facturas de borrador y no se usa otro proveedor de correo. El contenido y remitente son los configurados en las notificaciones de Shopify. Las notificaciones al personal dependen de los destinatarios configurados en la tienda.

`inventoryBehaviour: BYPASS` conserva el comportamiento de cotización sin reclamar inventario. Las cantidades positivas pueden superar el stock. Se conservan variantes reales, propiedades, datos de contacto y comerciales en los atributos del pedido. Los gastos de envío y demás ajustes comerciales se revisan antes de coordinar el pago.

## Perfil comercial

La extensión `extensions/quote-profile` agrega **Datos para cotizar** a la página **Perfil** de las nuevas cuentas de Shopify, con un botón **Editar** propio y modal. El botón nativo Editar de nombre/email no admite campos adicionales de Dawn; no se sustituye ese formulario.

Campos: Empresa / Negocio, CUIT opcional, Provincia y WhatsApp internacional. Se guardan en el metacampo JSON de cliente `$app.quote_profile`, definido en `shopify.app.toml` con acceso Customer Account de lectura/escritura. La extensión utiliza la API Customer Account autenticada; no recibe credenciales Admin. `compareDigest` impide sobrescribir silenciosamente una edición realizada en otra pestaña.

En esta app, el namespace resuelto para Liquid es `app--451573645313`. Si se migra la solución a otra app, actualizar ese namespace en el snippet del formulario. El Worker consulta `$app` directamente. La lectura heredada de `custom.comprabox_quote_profile` en el tema se conserva para compatibilidad.

En `cart-preview-co`, cada valor guardado se oculta individualmente: nombre, email, WhatsApp, empresa, CUIT y provincia. El teléfono, empresa y provincia de la dirección predeterminada también pueden completar faltantes. El Worker vuelve a obtener los datos de Shopify y da prioridad al perfil guardado; el navegador no elige el cliente asociado. El formulario de contacto general conserva sus campos y funcionamiento.

## Activación

1. La app está vinculada al Client ID público `0e531ff9459987ffcdba70dc68530b2e`. `shopify.app.upstream.toml` conserva la configuración anterior. La configuración nueva preserva App Proxy y permisos existentes; agrega `write_orders`, `write_customers`, `customer_read_customers` y `customer_write_customers`.
2. La versión **comprabox-cotizaciones-5** está publicada. Shopify administra la definición del metacampo desde la versión 4; la versión 5 usa el comando nativo de apertura del modal de cuenta. Actualizar/autorizar la instalación en la tienda si Shopify lo solicita. La extensión necesita acceso a los datos protegidos de cliente utilizados.
3. El bloque **Datos para cotizar** fue agregado y guardado en **Perfil** del editor de **Pago y cuentas de cliente** (perfil `8446673208`). Se verificó su persistencia tras recargar y la apertura de su modal con Empresa, CUIT, Provincia y WhatsApp. No se ingresaron ni guardaron datos de clientes durante esa prueba.
4. Aplicar la migración aditiva D1 y desplegar el Worker. El flag `ORDER_REQUESTS_ENABLED` controla los pedidos nuevos; activarlo después de verificar los permisos. `QUOTE_ENABLED` es el interruptor general existente.
5. Subir los archivos del carrito al tema elegido y conservar sus ajustes. El ID existente `draft_requests_enabled` se mantiene por compatibilidad; su etiqueta ahora es **Habilitar pedidos de cotización**. Debe estar activo en la plantilla de ese tema, además del interruptor del Worker. Desactivarlo muestra un aviso en el carrito y nunca envía un correo de contacto como alternativa. El contacto general conserva su formulario nativo.

```powershell
# Desde apps/quote-worker
npm ci
shopify app build --config shopify.app.toml
shopify app release --config shopify.app.toml --version comprabox-cotizaciones-5 --allow-updates
npx wrangler d1 migrations apply comprabox-cotizaciones-db --remote
npx wrangler deploy --keep-vars
```

No colocar secretos en el tema, los metacampos, Git ni el chat. Las credenciales existentes permanecen en Cloudflare. Verificar la tienda y la publicación Online Store configuradas antes de desplegar.

## Duplicados y recuperación

- UUID persistido en `sessionStorage`, por tienda y cliente. Mientras una respuesta sea incierta, se consulta el mismo identificador; no se crea otro pedido.
- D1 `quote_orders` es independiente de los borradores históricos de `quotes`. Un cambio atómico de estado permite una única llamada de creación.
- Solicitudes idénticas de un cliente en los últimos diez minutos se vinculan al primer identificador, incluso entre pestañas o UUIDs distintos. Se permiten 20 solicitudes nuevas por cliente/hora.
- Una respuesta perdida se reconcilia consultando el pedido con la etiqueta `CBX-<UUID>` y su cliente. Nunca se repite a ciegas `orderCreate`, por lo que tampoco se vuelve a solicitar su correo.
- El navegador guarda el identificador y un hash del formulario, sin copiar los datos personales. Si la primera solicitud no llegó, el reintento conserva el UUID. Si cambió la selección pendiente, pide revisar antes de continuar.
- Solo se muestra éxito cuando el servidor confirma un ID de pedido. Al volver a cargar, la misma sesión recupera la confirmación. El enlace **Volver a la tienda** permite iniciar otra selección; la protección D1 sigue activa.
- Al confirmar, se elimina el input con datos personales de D1. Los casos `preparing`, `creating` o `uncertain` requieren revisión operativa si persisten. No borrar registros para forzar un reintento; establecer retención y respaldos.

## Compatibilidad y restauración

Los endpoints anteriores de preparar/enviar borradores se mantienen para reconciliar solicitudes antiguas. No se convierten automáticamente borradores existentes en pedidos. Un envío anterior pendiente en el navegador se bloquea para revisión antes de iniciar el flujo nuevo.

Para deshabilitar pedidos nuevos, usar `ORDER_REQUESTS_ENABLED=false` y mantener el servicio de consulta. No borrar la base ni los pedidos como mecanismo de reversión. Las rutas originales de otras plantillas conservan sus comportamientos; este flujo evita pagos en la cotización y no cambia los proveedores de pago de la tienda.

## Validación

```powershell
# Desde la raíz del tema
node --test tests/quote-submit.test.cjs tests/cart-request-profile.test.cjs tests/cart-request.test.cjs tests/product-request-co.test.cjs tests/cart-bag-indicator.test.cjs
shopify theme check
# Desde apps/quote-worker
npm test
shopify app build --config shopify.app.toml
npx wrangler deploy --dry-run
```

Las pruebas del servidor usan SQLite y workerd/Miniflare con Shopify y correos simulados. La aceptación real debe comprobar guardar/recargar el perfil, cotizar una selección, ver un único pedido pendiente en Shopify y en la cuenta del cliente, recibir el correo nativo, confirmar importes y verificar que no hubo transacciones ni cambios de inventario.

La corrección de `fetch` desplegada el 24/11/2026 fue verificada con solicitudes firmadas HTTP 200. La nueva creación de pedidos y la edición del perfil requieren su activación y aceptación específicas; las pruebas locales no demuestran entrega de un correo real.

Estado del despliegue del 24/11/2026: app **comprabox-cotizaciones-5** activa; Worker **c3e36777-1429-4ea0-a317-ad1ba27adae9** desplegado con `ORDER_REQUESTS_ENABLED=true`; migración **0002_quote_orders.sql** aplicada; seis archivos de interfaz subidos al tema **Development (5daa74-DESKTOP-VAC88B3)**, ID **193185218872**. No se publicó el tema principal ni se generaron pedidos/correos de prueba. El bloque de Perfil está colocado y guardado; la aceptación de un pedido y la entrega real del correo se verifican por separado.

La lectura posterior de esos seis archivos desde Shopify coincidió con el código probado. El chequeo autenticado respondió primero `ordersReady:false`; después de actualizar la instalación, se observó `ORDER_REQUESTS_READY` con HTTP 200 y cliente autenticado. La creación de pedidos quedó autorizada. La comprobación no creó pedidos. Resultado local: 60 pruebas aprobadas, ambas compilaciones correctas y Theme Check sin errores (14 advertencias existentes).

Referencias: [orderCreate](https://shopify.dev/docs/api/admin-graphql/latest/mutations/orderCreate), [opciones de creación](https://shopify.dev/docs/api/admin-graphql/latest/input-objects/OrderCreateOptionsInput), [metacampos en cuentas de cliente](https://shopify.dev/docs/apps/build/customer-accounts/metafields), [ubicación de extensiones del perfil](https://shopify.dev/docs/apps/build/customer-accounts/extension-placement).

### Corrección del tema activo — 25/11/2026

El tema activo **Copia de Respaldo** (`192174981432`) ya tenía los seis archivos
del cotizador, pero su plantilla `cart.preview-co.json` no incluía
`draft_requests_enabled`. Su valor predeterminado `false` enviaba el formulario
nativo de contacto, devolvía al carrito y nunca llamaba a `/orders`. La consulta
agregada a `quote_orders` no encontró solicitudes registradas.

Se activó ese único ajuste conservando el resto de la plantilla y se modificó
`contact-quote-content.liquid` para que un carrito deshabilitado muestre un aviso
en lugar de enviar contacto. Se subieron únicamente esos dos archivos al tema
activo; su lectura posterior coincidió con los archivos locales. No se cambió
de tema ni se modificó la app o el Worker. Las 34 pruebas de interfaz pasaron;
Theme Check terminó sin errores y con las 14 advertencias existentes. Falta
aceptación con un envío real del cliente para verificar el pedido y su correo;
esta corrección no creó pedidos ni envió notificaciones de prueba.
