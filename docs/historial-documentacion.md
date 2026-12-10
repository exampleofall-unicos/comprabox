# Comprabox — historial de documentación

ARCHIVO HISTÓRICO. Consolidado el 2026-12-04.

Estos documentos describen etapas anteriores. Sus órdenes, nombres de estado vigente, identificadores de tienda, configuraciones y propuestas NO son instrucciones actuales. La base vigente comienza en [README.md](../README.md) y [estado-actual.md](estado-actual.md).

Se conserva el contenido original íntegro para trazabilidad, incluidos los cambios locales existentes al consolidar. No interpretar esta conservación como aprobación de las arquitecturas o reglas anteriores. Algunos enlaces internos históricos pueden apuntar a rutas retiradas; los cinco textos originales se encuentran en las secciones siguientes.

No leer todo este archivo para tareas habituales. Buscar únicamente el antecedente necesario. Los detalles de aplicaciones quedan fuera de la planificación actual.

## Registro de consolidación

| Origen | Bytes originales | SHA-256 original | Sección |
| --- | ---: | --- | --- |
| `docs/cotizador.md` | 9094 | `bccea3bc26d19c8f1068e9c2276b1a6244e7aca62f3e8f691486df512b2d6e54` | [Ver](#antecedente-cotizador) |
| `docs/cotizador-co.md` | 15388 | `3c5031f74e094453a0334c4fc7344e78d18257d572c514b6c26558c453950f89` | [Ver](#antecedente-cotizador-co) |
| `docs/cart-preview.md` | 8007 | `4962d7b75cb8d45ca02054dd38ad9413c61590e9aabe11fc9e5d058f9fb651f1` | [Ver](#antecedente-cart-preview) |
| `docs/draft-quotes.md` | 33944 | `e05c78d3392cdee3506cf3518f8f8126d4debab8761a0c2fcfed0eb6be39bf92` | [Ver](#antecedente-draft-quotes) |
| `docs/auditoria-tipografica.md` | 20083 | `d8c2701b6ab3973106d1b1715ef7c2e2cc1b745c5ff5762291a178290fddc319` | [Ver](#antecedente-auditoria-tipografica) |


---

<a id="antecedente-cotizador"></a>

## Antecedente: cotizador.md

Contenido histórico; no aplicar como instrucción vigente.

# Comprabox: operación del cotizador

El tema tiene `quote_mode_enabled: true` en su configuración local. No se publicó en Shopify. `/cart` muestra la confirmación paralela de cotización. La plantilla opcional `page.cotizacion` permite crear otra página con el mismo flujo; no hace falta crearla para usar `/cart`.

## Qué cambia

La nueva sección `quote-product` se agrega a las dos plantillas de producto existentes. El contenido nativo se conserva detrás de condiciones Liquid. En modo cotizador se suprimen compra rápida, pago dinámico, drawer, notificación del carrito, compra como invitado y logos de pago. La calculadora anterior y el formulario de contacto conservan su código/configuración pero el flujo de solicitud usa la nueva selección de productos. No se modifican productos, inventario, pasarelas ni checkout.

El carrito independiente guarda IDs y cantidades en `localStorage`, por tienda. Tiene límites técnicos de 100 variantes y 1.000.000 unidades por variante, independientes del stock. Selecciona variantes mediante `option_values` y Section Rendering, sin cargar el array completo de variantes ni deshabilitar las agotadas. La cantidad enviada nunca usa el carrito nativo.

Los enlaces de compra conocidos del tema se suprimen en Liquid. Un guard adicional intercepta enlaces antiguos de checkout y formularios de compra en la página. **El tema no puede bloquear URLs de checkout escritas directamente, checkout en otro dominio ni compras iniciadas por aplicaciones externas.** Antes de publicar revisar menús, bloques de aplicaciones, canales de venta, enlaces externos y automatizaciones del Admin. No se altera el checkout de Shopify.

## Backend y despliegue

Servicio de una tienda, Node 24 o superior. Utiliza SQLite persistente y cifrado AES-256-GCM para los datos de contacto; no requiere dependencias de producción. Esta primera versión usa un único proceso con volumen persistente en lugar de PostgreSQL. No desplegar múltiples réplicas ni en filesystem efímero. Para escalar se necesita migrar almacenamiento/bloqueos a PostgreSQL y workers distribuidos.

1. Crear una aplicación en la organización de Comprabox e instalarla en la tienda. Configurar los scopes y App Proxy de `apps/quote-service/shopify.app.toml.example`. `write_app_proxy` permite configurar el proxy. Confirmar permisos de datos de cliente requeridos por Shopify para email/teléfono en Draft Orders.
2. Desplegar el Dockerfile con HTTPS delante, volumen persistente en `/app/data`, una réplica y límite de cuerpo de 64 KiB en el reverse proxy. Limitar conexiones y tráfico en el borde. El proceso no configura HTTPS por sí mismo.
3. Configurar las variables de `.env.example` en el gestor de secretos del hosting. Nunca pegarlas en Liquid, JavaScript, Git o settings del tema.
4. Para app/tienda de la misma organización, `SHOPIFY_CLIENT_ID` y `SHOPIFY_API_SECRET` habilitan client credentials con renovación automática del token. Alternativa: suministrar un token offline ya provisionado y gestionar su vigencia fuera del servicio. La app no incluye onboarding OAuth público ni panel integrado; la gestión comercial se realiza en Draft Orders del Admin.
5. Obtener el ID de la publicación Online Store y configurar `SHOPIFY_PUBLICATION_ID`; el servidor exige producto ACTIVE y publicado allí. No solicita inventario como condición de aceptación.
6. Crear Turnstile para el dominio público. Configurar secreto y hostname exacto en el servidor, y la clave **pública** en Ajustes del tema → Comprabox · Cotizador. El servidor verifica éxito, dominio y acción `quote`.
7. Configurar Resend, un dominio remitente verificado y el destinatario interno. Sin configuración, los emails quedan pendientes; las solicitudes igualmente se registran. El flujo de revisión manual usa email/WhatsApp guardados en el borrador. No se envían mensajes automáticos por WhatsApp.
8. Configurar ruta del proxy en el tema, por defecto `/apps/comprabox-quotes`, y `QUOTE_ENABLED=true` en el servidor.
9. Ejecutar las pruebas y completar la prueba real en un tema de desarrollo antes de publicar.

El endpoint `/health` verifica el proceso, no acredita la conexión con Shopify. Ninguna configuración de ejemplo contiene credenciales válidas. Sin clave pública, el formulario queda deshabilitado y explica que el envío no está habilitado. El editor de temas nunca permite enviar solicitudes.

## Contrato y garantías

`POST /apps/comprabox-quotes/requests`: `{requestId, lines:[{id,quantity}], contact:{name,email,whatsapp,company,province,notes,website}, challenge}`. `requestId` es UUID v4 generado por el navegador. `website` es un honeypot y debe estar vacío. WhatsApp exige prefijo internacional con `+`. No se aceptan precios del navegador. Se usan precios de catálogo como base interna del borrador, sujetos a revisión comercial.

`POST /apps/comprabox-quotes/status`: `{requestId}`. Devuelve solamente `status`, referencia al confirmar y mensaje saneado al fallar. No devuelve contacto, IDs administrativos ni `invoiceUrl`. La referencia pública es distinta del UUID privado de consulta.

Cada operación pasa por la firma de App Proxy, tienda y timestamp, validación, límites persistentes y Turnstile. La firma del proxy no reemplaza la verificación del visitante. La clave de idempotencia se persiste antes de llamar a servicios externos. Una segunda solicitud con idéntico contenido normalizado dentro de 10 minutos se vincula a la primera, incluso desde otra pestaña. Mismo UUID con contenido diferente devuelve conflicto.

Estados internos: `verifying → pending → creating → confirmed`, `failed` o `uncertain`. Los borradores llevan una etiqueta única de solicitud para conciliación. Si se pierde una respuesta de Shopify o se reinicia el servicio durante una mutación, no se repite la creación: el worker busca el borrador por la referencia. Si no puede determinar el resultado, permanece pendiente y requiere revisión operativa. Nunca se convierte silenciosamente una respuesta ambigua en una nueva creación.

El servidor omite `reserveInventoryUntil`. No llama a `draftOrderComplete`, `draftOrderInvoiceSend` ni operaciones de inventario/pago. Revisar automatizaciones de otras aplicaciones: podrían reaccionar a los borradores fuera de este servicio.

Las notificaciones se reintentan con espera creciente y claves de idempotencia en Resend. Su garantía de deduplicación tiene la duración que ofrece el proveedor; un resultado de entrega ambiguo fuera de esa ventana requiere revisar el proveedor. Los fallos de email no recrean Draft Orders.

## Operación y recuperación

Conservar backups consistentes de SQLite (incluido el WAL o usando la API de backup) y de la clave de cifrado por separado. Restringir acceso al volumen. No registrar cuerpos, tokens ni datos personales en logs. Definir retención de datos con el responsable de Comprabox; esta versión no borra automáticamente solicitudes históricas.

Revisar solicitudes `uncertain`, notificaciones pendientes y errores del proceso. Una solicitud ambigua no debe liberarse para recreación sin comprobar en Shopify la referencia, el catálogo y los logs de infraestructura. No borrar la base para reintentar.

Para suspender nuevos envíos: `QUOTE_ENABLED=false` y reiniciar el servicio. Las consultas de estado y trabajos ya aceptados continúan. Para restaurar compra nativa: desactivar **Activar modo cotizador** en el tema. Las configuraciones originales y los borradores permanecen. Si se retira también el backend, hacerlo después de resolver los trabajos pendientes. Antes del primer push, duplicar el tema remoto y descargar su configuración actual para evitar sobrescribir cambios hechos en Admin desde esta copia local.

## Verificación

Desde `apps/quote-service`: `npm ci` y `npm test`. Desde la raíz: `shopify theme check`. JavaScript del tema y del servicio también se verifica con `node --check`.

Prueba real obligatoria antes de publicar: variantes con stock 0 y política deny, cantidad superior al disponible, múltiples productos, variantes eliminadas/no publicadas, recuperación después de timeout, reload/segunda pestaña, ausencia de reserva/pago en Shopify, email, móvil/teclado y ambas plantillas de producto. Verificar selector de más de 250 variantes y secciones del editor en la tienda. Comparar inventario antes/después. Desactivar el modo y comprobar compra rápida/carrito/checkout nativos en un tema de prueba.

Referencias: [Draft Orders](https://shopify.dev/docs/api/admin-graphql/latest/mutations/draftOrderCreate), [App Proxy](https://shopify.dev/docs/apps/build/online-store/app-proxies/authenticate-app-proxies), [client credentials](https://shopify.dev/docs/apps/build/authentication-authorization/client-credentials-grant), [variantes](https://shopify.dev/docs/storefronts/themes/product-merchandising/variants/support-high-variant-products), [Turnstile](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), [Resend](https://resend.com/docs/api-reference/emails/send-email).


---

<a id="antecedente-cotizador-co"></a>

## Antecedente: cotizador-co.md

Contenido histórico; no aplicar como instrucción vigente.

# Comprabox Co — implementación y operación

Estado al 29/10/2026. Rama: `codex/cotizador-co`. Base auditada: Dawn 15.5.0, commit `1941a8e80a143c28c2f4562bd6a9691c5efcd249`.

## Alcance entregado

Experiencia paralela de catálogo, producto, carrito y formulario, cargada exclusivamente en **Copia de Respaldo 29/10/2026 antes del cotizador**, tema no publicado `192174883128`, tienda `comprabox-2.myshopify.com`.

El tema publicado `192170852664` no se modifica. Los 413 archivos preexistentes están protegidos por SHA-256 en `protected-files-co.json`, incluidos cambios locales que ya existían. Ese archivo registra cada copia exacta antes de editarla. No se sustituyeron las plantillas originales ni se cambiaron asignaciones de productos en Admin.

El backend está implementado y probado con respuestas simuladas; **no está desplegado ni conectado a credenciales reales**. No se creó ningún Draft Order real durante estas pruebas. El envío queda deshabilitado por defecto.

## Vista previa y editor

- [Carrito Co](https://comprabox.com.ar/cart?view=cotizador-co&preview_theme_id=192174883128).
- [Catálogo Co](https://comprabox.com.ar/collections/all?view=catalogo-co&preview_theme_id=192174883128).
- [Inicio Co](https://comprabox.com.ar/?view=inicio-co&preview_theme_id=192174883128).
- [Editor de la copia](https://comprabox-2.myshopify.com/admin/themes/192174883128/editor).

Shopify puede solicitar la contraseña de la tienda y retirar `preview_theme_id` de la URL después de establecer su sesión de vista previa. Comprobar que la barra inferior siga mostrando el nombre de la copia y `Draft`.

Las plantillas alternativas se seleccionan mediante el selector de plantillas del editor, o mediante `view` en la vista previa. Carrito Co es una plantilla alternativa del carrito; no reemplaza automáticamente el carrito predeterminado. `page.cotizador-co.json` permite una página independiente cuando se cree y se asigne desde Admin. Esa página no se ha creado.

En las plantillas Co aparecen los nombres **Producto Co**, **Carrito Co**, **Resumen Co**, **Formulario Co** y **Configuración Co**. Se conservaron los IDs de ajustes y bloques existentes. Los nombres se ajustaron al límite de Shopify. La configuración compartida entre vistas Co vive en el nuevo grupo `sections/quote-config-group-co.json`; no requiere editar `config/settings_data.json`.

**Habilitar solicitudes Co** controla únicamente el envío del formulario. No convierte todas las rutas de la tienda en Co. En el editor el envío se mantiene bloqueado aun con esa casilla activa. Los subtotales de referencia se habilitan desde Resumen Co y permanecen desactivados por defecto.

## Carrito y navegación

`quote-store-co.js` guarda la selección por tienda en localStorage, sin datos personales. Conserva ID real de variante y producto, título, SKU, imagen, cantidad, moneda y precio de referencia. Variantes repetidas se acumulan. Límites: 100 variantes distintas y 1.000.000 de unidades por variante; enteros positivos, sin comparar con inventario. Las estimaciones se calculan por moneda y no fijan el presupuesto final.

No se usa `/cart/add.js`, el carrito Shopify ni un checkout para guardar o enviar la cotización. El botón de producto funciona también cuando la variante existente está agotada. Los selectores obtienen las combinaciones válidas de Shopify mediante renderizado de secciones. La calculadora comercial es informativa; su enlace lleva a revisar el Carrito Co.

`quote-navigation-co.js` conserva las vistas Co en enlaces de productos, colecciones, inicio, búsqueda y carrito; desvía enlaces de pago encontrados dentro de esas vistas al Carrito Co. Las recomendaciones conservan sus parámetros y fragmentos.

**Límite de esta entrega:** las rutas sin `view`, páginas comerciales, políticas, cuentas de cliente y otras superficies que conservan el layout original todavía pueden llevar a la experiencia nativa. Con JavaScript deshabilitado tampoco existe una protección global de navegación. Ocultar enlaces no bloquea el acceso directo al checkout gestionado por Shopify. Esta vista previa no debe publicarse como una tienda exclusivamente de cotización hasta completar la activación global autorizada y su auditoría.

## Backend propio y Draft Orders

Flujo: formulario → App Proxy propio `/apps/comprabox-quotes/requests` → backend HTTPS `/proxy/requests` → validación → `draftOrderCreate` → referencia pública `CBX-…`.

Archivos ejecutables: `apps/quote-service/server-co.mjs`, `core-co.mjs`, `shopify-co.mjs`. El proceso usa Node 24 y SQLite persistente, con un único proceso por base de datos. Los archivos anteriores sin sufijo permanecen protegidos y no son el punto de entrada Co.

El servidor verifica firma HMAC del proxy, tienda, antigüedad, formato y tamaño del cuerpo, cantidades, variantes activas y publicación en Online Store. No confía en precios del navegador. Cloudflare Turnstile, campo trampa y límites de frecuencia protegen el envío. Nombre, email, WhatsApp internacional, provincia, localidad y consentimiento son obligatorios; empresa, CUIT y observaciones son opcionales.

El Draft contiene variantes reales, cantidades y datos comerciales en atributos, más etiquetas `COTIZACION_WEB` y referencia. Se omiten reserva de inventario, términos de pago, mutación de completar pedido y envío de factura. No se modifica inventario ni la política de seguir vendiendo sin stock. Facundo puede revisar el borrador y preparar el presupuesto manualmente.

Consultar las referencias de Shopify: [DraftOrderInput](https://shopify.dev/docs/api/admin-graphql/latest/input-objects/DraftOrderInput) y [autenticación de App Proxies](https://shopify.dev/docs/apps/build/online-store/app-proxies/authenticate-app-proxies). La prueba real de sobrestock y ausencia de reserva es obligatoria antes de habilitar solicitudes.

## Duplicados, errores y notificaciones

- UUID por intento, registro durable y hash normalizado; la misma solicitud no vuelve a crear un borrador. Contenidos idénticos durante diez minutos se vinculan al primer registro.
- Datos comerciales cifrados con AES-256-GCM en SQLite. La clave se guarda en el entorno del servidor y se respalda por separado.
- Si Shopify pudo haber creado el borrador pero se pierde la respuesta, queda `uncertain`. Se busca por referencia; no se repite la mutación a ciegas. Los casos no reconciliados requieren revisión operativa.
- El navegador conserva selección e identificador pendiente y ofrece consultar estado. Solo vacía las líneas enviadas al recibir una confirmación real. No muestra éxito por haber pulsado el botón.
- La confirmación presenta la referencia y, si se configuraron, enlaces de WhatsApp/email. No se envían mensajes de WhatsApp automáticamente.
- Correos transaccionales opcionales mediante Resend, con cola/reintento. No se contrató ni configuró ese proveedor. Sin sus variables no se envían correos y las notificaciones quedan pendientes. No depende de una app de terceros de Shopify.

## Conexión pendiente

1. Disponer de hosting HTTPS propio con Node 24 y volumen persistente para SQLite; definir respaldos, retención de datos y monitoreo de solicitudes inciertas. No usar almacenamiento efímero ni varias réplicas con esta configuración.
2. Registrar/instalar la integración de Comprabox en la organización propietaria. Usar `shopify.app-co.toml.example` como referencia: `read_products`, `read_publications`, `write_draft_orders`, `write_app_proxy`. La concesión de permisos requiere una acción autorizada del propietario.
3. Configurar los secretos del servidor a partir de `.env-co.example`, sin subirlos al tema ni al repositorio. Definir la publicación de Online Store, clave de cifrado, autenticación Shopify y secretos Turnstile. El flujo client credentials presupone una integración de la misma organización; alternativamente admite un token administrativo ya provisionado.
4. Configurar el App Proxy hacia el hosting. Configurar Turnstile para el dominio público real, `comprabox.com.ar`, y su clave pública en Configuración Co. El hostname validado por el servidor debe coincidir.
5. Definir email/WhatsApp comercial y política de privacidad. Configurar correo transaccional solo si se desea habilitarlo.
6. Probar un envío real acordado: inventario antes/después, un único Draft abierto, ausencia de reserva/pago/factura y confirmación con referencia. Recién entonces habilitar solicitudes fuera del editor.

El contenedor se construye desde `apps/quote-service` con `Dockerfile-co`. El punto de entrada es `node server-co.mjs`; variables únicamente del entorno seguro del hosting. No hay panel embebido adicional: la revisión comercial usa los Draft Orders del Admin.

## Activación global y restauración

La activación pública completa sigue pendiente de autorización específica porque las rutas estándar requieren un punto de entrada compartido. La alternativa preferida es preparar una copia adicional de despliegue y cambiar allí las plantillas estándar `index.json`, `product*.json`, `collection*.json`, `search.json`, `cart.json`, las páginas necesarias y sus referencias de layout, preservando ajustes. Políticas, cuentas y enlaces de aplicaciones requieren revisión separada; algunas superficies no admiten simplemente una plantilla alternativa. Un cambio en `layout/theme.liquid` sería otra excepción compartida, no aplicada aquí.

Antes de esa etapa se debe presentar la lista exacta de archivos y el diff, respaldar las configuraciones remotas, resolver las salidas a superficies nativas y probar móvil/escritorio, búsqueda, filtros, galerías y variantes. No basta con publicar esta copia o marcar Habilitar solicitudes Co.

Para desactivar envíos: casilla Co desactivada y `QUOTE_ENABLED=false` en el backend. Conservar la base y el servicio de consulta para resolver solicitudes pendientes. Para volver a la experiencia nativa en esta etapa: usar las rutas originales sin `view`; no hay archivos originales que restaurar. Tras una futura activación global, restaurar las asignaciones/plantillas respaldadas o republicar el respaldo nativo previamente verificado. No borrar Draft Orders, selección local ni base de datos como mecanismo de reversión.

## Validación

Ejecutar desde la raíz del repositorio:

```powershell
node --test apps/quote-service/test/core.test-co.mjs apps/quote-service/test/theme.test-co.mjs apps/quote-service/test/validation.test-co.mjs
shopify theme check --output json
```

Resultado local: 24 pruebas aprobadas. Incluyen integridad de originales, publicación de variantes, sobrestock, conservación de cantidad al cambiar variante, edición sin perder foco, datos malformados, consentimiento, XSS, parámetros de recomendaciones, firmas, idempotencia y respuesta perdida. Los tests de Liquid/DOM y GraphQL usan simulaciones y no sustituyen la prueba de integración real. Theme Check: cero errores; quedan advertencias heredadas del tema y sus copias. La suite histórica sin sufijo apunta a una interfaz anterior ausente y no representa la implementación Co.

Prueba en Shopify: catálogo Co → producto agotado Termo System 1000ML Colores Surtidos → agregar 100 unidades → Carrito Co conserva la selección → editar a 150 actualiza el resumen inmediatamente. El carrito nativo se consultó por separado: vacío, cero artículos. Formulario presente y envío bloqueado. Sin creación de pedidos ni interacción con pagos. Evidencia: `carrito-preview-co.jpg`; se dejó la selección de prueba de 150 unidades en el navegador de vista previa. Variantes múltiples reales, galerías, búsqueda/filtros completos y validación móvil quedan como aceptación adicional antes de producción.

## Tabla completa de duplicación

Generada del manifiesto de procedencia. Los archivos nuevos de runtime, formulario, configuración, utilidades y pruebas adicionales no tienen original del que derivar.

| Archivo original | Copia Co |
| --- | --- |
| apps/quote-service/.env.example | apps/quote-service/.env-co.example |
| apps/quote-service/core.mjs | apps/quote-service/core-co.mjs |
| apps/quote-service/Dockerfile | apps/quote-service/Dockerfile-co |
| apps/quote-service/server.mjs | apps/quote-service/server-co.mjs |
| apps/quote-service/shopify.mjs | apps/quote-service/shopify-co.mjs |
| apps/quote-service/shopify.app.toml.example | apps/quote-service/shopify.app-co.toml.example |
| apps/quote-service/test/core.test.mjs | apps/quote-service/test/core.test-co.mjs |
| assets/component-cart.css | assets/component-cart-co.css |
| assets/facets.js | assets/facets-co.js |
| assets/order-calculator.css | assets/order-calculator-co.css |
| assets/order-calculator.js | assets/order-calculator-co.js |
| assets/predictive-search.js | assets/predictive-search-co.js |
| assets/product-info.js | assets/product-info-co.js |
| layout/theme.liquid | layout/theme-co.liquid |
| sections/featured-collection.liquid | sections/featured-collection-co.liquid |
| sections/featured-product.liquid | sections/featured-product-co.liquid |
| sections/footer.liquid | sections/footer-co.liquid |
| sections/footer-group.json | sections/footer-group-co.json |
| sections/header.liquid | sections/header-co.liquid |
| sections/header-group.json | sections/header-group-co.json |
| sections/main-cart-footer.liquid | sections/main-cart-footer-co.liquid |
| sections/main-cart-items.liquid | sections/main-cart-items-co.liquid |
| sections/main-collection-product-grid.liquid | sections/main-collection-product-grid-co.liquid |
| sections/main-collection-product-grid2.liquid | sections/main-collection-product-grid2-co.liquid |
| sections/main-product.liquid | sections/main-product-co.liquid |
| sections/main-search.liquid | sections/main-search-co.liquid |
| sections/order-calculator.liquid | sections/order-calculator-co.liquid |
| sections/predictive-search.liquid | sections/predictive-search-co.liquid |
| sections/related-products.liquid | sections/related-products-co.liquid |
| snippets/buy-buttons.liquid | snippets/buy-buttons-co.liquid |
| snippets/card-product.liquid | snippets/card-product-co.liquid |
| snippets/collection-grid2-card.liquid | snippets/collection-grid2-card-co.liquid |
| snippets/collection-grid2-filter.liquid | snippets/collection-grid2-filter-co.liquid |
| snippets/facets.liquid | snippets/facets-co.liquid |
| snippets/header-drawer.liquid | snippets/header-drawer-co.liquid |
| snippets/header-dropdown-menu.liquid | snippets/header-dropdown-menu-co.liquid |
| snippets/header-mega-menu.liquid | snippets/header-mega-menu-co.liquid |
| snippets/header-search.liquid | snippets/header-search-co.liquid |
| snippets/pagination.liquid | snippets/pagination-co.liquid |
| snippets/product-variant-options.liquid | snippets/product-variant-options-co.liquid |
| snippets/product-variant-picker.liquid | snippets/product-variant-picker-co.liquid |
| templates/cart.json | templates/cart.cotizador-co.json |
| templates/collection.json | templates/collection.catalogo-co.json |
| templates/index.json | templates/index.inicio-co.json |
| templates/product.json | templates/product.producto-co.json |
| templates/product.ter-mm-1000-ngr.json | templates/product.ter-mm-1000-ngr-co.json |
| templates/search.json | templates/search.busqueda-co.json |


---

<a id="antecedente-cart-preview"></a>

## Antecedente: cart-preview.md

Contenido histórico; no aplicar como instrucción vigente.

# Carrito con cantidades solicitadas

La modificación del 30/11/2026 reemplaza la creación directa de pedidos por
borradores nativos en USD. Los archivos están en el tema de desarrollo; la
activación y límites actuales se describen en [Borradores y presupuestos](draft-quotes.md).
Las indicaciones siguientes sobre `orderCreate`, `sendReceipt` y conservar el
carrito corresponden al flujo anterior que todavía usa el tema activo.

La revisión admite crear pedidos pendientes de pago mediante `apps/quote-worker`
(Cloudflare Workers + D1). El botón **Cotizar pedido** crea el pedido en un solo
clic, sin checkout ni transacción, y solicita la confirmación nativa de Shopify.
Requiere sesión de cliente, app proxy configurado y activar **Habilitar pedidos
de cotización**. El ID existente del ajuste se conserva y la plantilla del carrito
lo activa. Con ese ajuste apagado, el carrito informa que no está disponible y
no envía el formulario de contacto. Los invitados deben iniciar sesión para crear
un pedido asociado a su cuenta. El formulario de contacto general se conserva.
Ver `apps/quote-worker/README.md` para despliegue y prueba de aceptación.

El carrito principal conserva las líneas de Shopify y permite indicar cantidades
enteras positivas sin consultar el stock. Las cantidades solicitadas se guardan
en `localStorage`, por tienda y clave de línea. No cambian las reservas ni el
inventario de Shopify. Al quitar artículos, se descartan sus cantidades guardadas.

`main-cart-footer.liquid` abre `/cart?view=preview-co`. La plantilla
`cart.preview-co.json` carga `cart-preview-co.liquid`; no requiere crear una página
en el administrador. El enlace conserva los parámetros de vista previa del tema.

La nueva sección y `contact-form.liquid` reutilizan
`snippets/contact-quote-content.liquid`. Se mantienen todos los IDs de ajustes del
formulario original. La plantilla nueva parte de los ajustes de contacto actuales
y se puede personalizar desde el editor del tema de manera independiente.
La revisión muestra el formulario centrado en una sola columna al ancho configurado
en el tema, sin la barra lateral de contacto. Solo los nombres de los productos aparecen en negrita dentro del
formulario. Los artículos se organizan en columnas de producto, SKU, cantidad y
total, con un lápiz para editar y una papelera para quitar. Los iconos tienen
etiquetas accesibles y la tabla se adapta a pantallas móviles. La página de
contacto conserva su configuración de columnas.

El icono de la bolsa del encabezado muestra un círculo rojo mientras haya
productos en el carrito, incluidas las selecciones locales sin stock. El círculo
se sitúa arriba a la derecha de la bolsa y emite un anillo de pulso cada tres
segundos, manteniendo el punto central circular y visible. Desaparece al vaciar el carrito. Si el
dispositivo solicita reducir movimiento, la notificación permanece estática.

En la revisión, producto y cantidad se completan desde el carrito. El detalle visible
incluye variantes, SKU, propiedades, planes de venta, cantidades y notas.
El envío pasa por el app proxy: el servidor valida la identidad y los productos,
recalcula los importes y crea un pedido real con estado de pago pendiente.
La confirmación reemplaza el contenido por una pantalla blanca, check verde y
el mensaje **Tu pedido ha sido creado con éxito. En breve recibirás la confirmación.**
La notificación de pedido se solicita con `sendReceipt: true`; el flujo no envía
otro formulario de contacto. El servicio conserva el mismo identificador ante
reintentos y reconcilia respuestas perdidas para no duplicar pedidos ni correos.
No cobra ni reserva inventario. La página de contacto general conserva sus campos
y su funcionamiento. Los precios finales se confirman al negociar.

En `cart-preview-co`, nombre, email, WhatsApp, empresa, CUIT y provincia se ocultan
individualmente cuando están guardados en la cuenta o en **Datos para cotizar**.
La extensión de cuentas agrega ese bloque editable a **Perfil**. No sustituye el
Editar nativo de nombre/email. El teléfono, empresa y provincia de la dirección
predeterminada también se aprovechan. Los faltantes siguen visibles; CUIT es
opcional. El Worker consulta el perfil autenticado y usa esos valores para el
pedido. Requiere los permisos de cliente y `write_orders`. El formulario de
contacto general conserva sus campos.

Mientras se completa el envío, `sessionStorage` conserva el identificador y un
hash del formulario, sin copiar datos personales. Tras confirmar guarda únicamente
la referencia del pedido. No se vacía automáticamente el carrito. El botón
anterior de comprobar conexión y su controlador fueron retirados del formulario.

## Producto con cantidades independientes del stock

`sections/main-product-co.liquid` copia la sección original y mantiene sus IDs de
ajustes y bloques. La plantilla alternativa `templates/product.co.json` conserva
la configuración de `product.json`, cambiando únicamente la sección principal.
Se puede asignar la plantilla **co** a un producto o probar su URL con `?view=co`.

El selector acepta enteros positivos aunque la variante esté agotada. **Agregar
al carrito** guarda la selección en el navegador y abre `/cart`, donde
`main-cart-items.liquid` muestra los artículos, permite cambiar sus cantidades o
quitarlos y actualiza los totales de referencia. **Revisar pedido** guarda la
selección y abre `/cart?view=preview-co`. Las selecciones de producto se guardan
aparte de las líneas de Shopify, por lo que no necesitan agregarse al carrito de
inventario. Agregar nuevamente la misma variante reemplaza su cantidad solicitada.
El carrito principal y la revisión combinan estas selecciones con las líneas
existentes. Las cantidades cambiadas en el carrito se conservan al recargar y
al continuar al formulario, incluso cuando no hay líneas de inventario en Shopify.

`assets/product-request-co.js` extiende las interacciones originales de Dawn para
mantener galería, variantes y actualización de información. Cambiar de variante
conserva la cantidad ingresada y los enlaces conservan la vista **co** y el
parámetro `preview_theme_id`. `main-product.liquid` y su plantilla original no se
modifican; los selectores compartidos solo permiten opciones sin stock cuando la
nueva sección solicita expresamente ese comportamiento.

## Verificación

Desde la raíz del tema, con las dependencias locales de `apps/quote-service`
instaladas:

```powershell
node --test tests/cart-request.test.cjs tests/cart-request-profile.test.cjs tests/quote-submit.test.cjs tests/product-request-co.test.cjs tests/cart-bag-indicator.test.cjs
shopify theme check
```

Para comprobarlo en una vista previa real del tema:

1. Agregar un producto al carrito y abrir `/cart`.
2. Introducir una cantidad superior al stock, usar los botones +/− y recargar.
3. Presionar **Revisar pedido** inmediatamente después de editar la cantidad.
4. Comprobar cantidades, variantes e importes en la revisión.
5. Volver al carrito, quitar una línea y revisar nuevamente.
6. Iniciar sesión y pulsar **Cotizar pedido**; comprobar un único pedido en Shopify,
   asociado al cliente, con cantidades y moneda correctas, pendiente de pago.
7. Verificar nombre/email/teléfono completos y faltantes en el perfil; comprobar
   que solo se pidan los faltantes. Verificar la recepción del correo con la
   datos comerciales editables en Perfil y la notificación nativa del pedido.
8. Simular una respuesta perdida: consultar/reintentar debe conservar el pedido
   original. Probar invitados y el ajuste desactivado, sin crear pedidos duplicados.

El navegador debe permitir JavaScript y almacenamiento local. La ficha original
de producto y el carrito lateral conservan las reglas de inventario de Shopify;
las cantidades independientes del stock funcionan en la ficha **co**, el carrito
principal y su revisión. No se ha publicado el tema ni enviado formularios reales
desde estas pruebas locales.


---

<a id="antecedente-draft-quotes"></a>

## Antecedente: draft-quotes.md

Contenido histórico; no aplicar como instrucción vigente.

# Borradores y presupuestos de Comprabox

## Versión 11 — confirmar comercialmente, sin registrar un pago

La app añade **Confirmar cotización sin cobrar** dentro de la acción
**Enviar presupuesto Comprabox** de un borrador. Guarda el estado `agreed` en
el metacampo `comprabox.commercial_status` y sincroniza la etiqueta nativa
`CBX_CONFIRMADO`. Puede usarse el filtro por etiqueta de Borradores para ver
estas solicitudes. En el panel propio del cliente aparecen la insignia
“Confirmado comercialmente” y filtros para las solicitudes cargadas. Las
cotizaciones vencidas mantienen su aviso de vencimiento y la opción Recotizar.

La confirmación comercial y la publicación son acciones distintas: publicar
registra la cotización y comienza su vigencia; confirmar no reinicia ese plazo.
Ninguna confirmación comercial acredita un pago o completa el borrador.
No se ejecutan `draftOrderComplete`, `orderCreate`, envío de factura ni una
mutación financiera desde esta acción. El borrador permanece en USD y en la
sección nativa **Borradores**. La creación en **Pedidos** sigue sujeta al rechazo
de Shopify por tienda inactiva; no se presenta esta alternativa como una
conversión nativa. Se conserva el flujo USD/ARS de la versión 10.

Solo se sustituyen etiquetas de seguimiento propias de la app:
`CBX_EN_REVISION`, `CBX_CONFIRMADO`, `CBX_FINALIZADO`, `CBX_CANCELADO`.
Si falla su sincronización, el estado ya guardado continúa visible en el panel
y la app informa que hay que volver a guardar para reintentar las etiquetas.
Dawn enlaza el acceso del carrito con el panel propio y aclara el pago por
WhatsApp en la confirmación. Los tres archivos coinciden con las descargas del
tema activo y de desarrollo; no se sustituyeron configuraciones del comerciante.

Prueba real del 30/11/2026: **#D14** quedó confirmado comercialmente, con
`CBX_CONFIRMADO` y `PRUEBA_TECNICA`, metacampo persistido y estado recuperado por
la API del cliente. Se comprobó que sigue en USD y no tiene pedido convertido.
No hubo cobro ni envío de correo. Se probó la lógica del servicio con Shopify/D1
reales, sin simular la autenticación interactiva del personal. La vista previa
temporal fue detenida y su archivo retirado.

Publicación: [comprabox-cotizaciones-11](https://dev.shopify.com/dashboard/228764215/apps/451573645313/versions/1273203294209),
Worker `0e977e79-5a21-4339-b406-27218e33a74b`. Validación: 81 pruebas del
servicio, 13 de Dawn y 13 del panel/API sobre el paquete de Wrangler; Theme Check
sin errores, con 14 advertencias existentes. Las secciones siguientes conservan
el historial de decisiones anteriores.

## Instrucción vigente — versión 10: USD y ARS en el mismo envío

El usuario pidió crear el pedido ARS al crear el borrador, sustituyendo la decisión
previa de esperar a la publicación. Una solicitud nueva crea el borrador USD y
solicita inmediatamente su pedido PENDING en ARS, con cliente y cantidades
verificados en servidor. Los dos registros quedan vinculados en `reviewed_orders`
y aparecen en una sola tarjeta. Publicar después no duplica un pedido existente.

`QUOTE_ARS_ON_SUBMIT=true` marca únicamente las nuevas solicitudes preparadas
para este flujo. La marca se conserva en la estimación para recuperar la etapa
del pedido sin crear otro borrador. Las solicitudes históricas no reciben pedidos
nuevos por consultar su estado. Ante rechazo del pedido ARS se confirma solo el
borrador USD y se informa el resultado parcial en la pantalla y el panel. Las
consultas posteriores no reintentan rechazos definitivos. Las respuestas ambiguas
se reconcilian por referencia y cliente. El personal conserva la posibilidad de
revisar y reintentar desde la gestión del presupuesto.

La autorización de la creación inicial usa el cliente autenticado del App Proxy
y los precios del servidor. No acepta otro propietario desde el cuerpo enviado.
La creación por el personal conserva el control online de sus permisos. Las
vigencias comerciales siguen comenzando al publicar el presupuesto revisado.

Prueba real autorizada del 30/11/2026, marcada `PRUEBA_TECNICA`:

| Registro | Moneda e importe | Resultado |
| --- | --- | --- |
| Borrador #D14 | USD 8,00 | Creado y conservado |
| Pedido vinculado solicitado | ARS 13.440,00, dólar 1680 | Rechazado por Shopify: `dormant shop` |

La solicitud técnica `e001ed1d-6428-426f-a699-cba15e61d963` quedó confirmada para
el borrador `gid://shopify/DraftOrder/1333889696056`; el vínculo ARS quedó
`rejected/SHOP_DORMANT`, sin ID de pedido. Consultar de nuevo recuperó el mismo
borrador y no repitió la mutación. No se cobraron pagos ni se enviaron recibos.
La vista previa remota ejecutó el código de la app contra Shopify y D1 reales;
fue detenida y eliminada tras la verificación. No se da por creado el pedido ARS.

App activa: [comprabox-cotizaciones-10](https://dev.shopify.com/dashboard/228764215/apps/451573645313/versions/1273083199489).
Worker `71d81abf-a222-45fe-9afd-f74d11377444`. Pruebas: 77 del servicio, 7 del
envío del tema y 12 del panel/API contra el paquete de Wrangler. Se actualizó solo
`assets/draft-submit.js` en los temas activo y de desarrollo para mostrar ambas
referencias o el resultado parcial. Las secciones siguientes son históricas.

## Funcionamiento vigente — USD al solicitar, ARS después de revisar

Definición confirmada por el usuario: el pedido en ARS se crea **después de que
Comprabox revise y publique el presupuesto**, conservando el borrador en USD.
La versión 9 implementa esta separación:

1. Cotizar pedido crea un borrador USD asociado al cliente. Se conserva la
   aceptación de precios, stock cero, idempotencia, limpieza del carrito enviado
   y redirección de tres segundos. Todavía no se solicita crear un pedido ARS.
2. Comprabox modifica precios y cantidades directamente en el borrador USD.
3. Enviar presupuesto Comprabox → Publicar presupuesto guarda total USD, dólar
   blue vendedor, equivalente ARS y vencimiento. Luego intenta `orderCreate` en
   ARS/PENDING, sin transacciones, recibos, checkout ni cambios de inventario.
4. El borrador USD y el pedido ARS se vinculan en `reviewed_orders`, con referencia
   única, cliente, importes, tipo de cambio y estado. El pedido nativo contiene
   la referencia del borrador y el presupuesto en sus datos adicionales. El panel
   muestra una sola solicitud en USD con el pedido vinculado y su total ARS.

La creación usa los precios y cantidades nativos aprobados, incluidos artículos
personalizados. Se verifica que no cambien durante la publicación. Los cargos,
descuentos globales y diferencias de redondeo se representan mediante un ajuste
explícito o descuento fijo para igualar exactamente el total ARS publicado. No
se replica por separado el desglose fiscal de impuestos en ese pedido.

Un fallo del pedido ARS no borra ni convierte el borrador USD. El presupuesto
permanece publicado y la acción administrativa muestra una advertencia y permite
reintentar. El reintento de la misma publicación mantiene su vencimiento. Las
respuestas ambiguas se reconcilian por referencia y cliente; no se repite la
mutación a ciegas. Un pedido existente no se duplica al republicar: si cambia el
importe se avisa para revisión manual en Shopify. Sus pagos/cancelación se leen
para detener vencimientos y recotizaciones. Recotizar mantiene un nuevo borrador
USD, que deberá revisarse de nuevo antes de crear su propio pedido ARS.

La sesión del personal se verifica online y debe incluir `write_orders` en
`associated_user_scope` antes de crear el pedido con el acceso offline requerido
por Shopify. No se agregaron permisos, credenciales ni proveedores de pago.

Publicado: app [comprabox-cotizaciones-9](https://dev.shopify.com/dashboard/228764215/apps/451573645313/versions/1273005211649),
Worker `e9594b42-d363-40bc-8d9d-ac651d296763`. Migración aditiva
`0005_reviewed_orders.sql` aplicada. Flags: `QUOTE_REQUEST_KIND=draft`,
`QUOTE_ARS_ON_PUBLISH=true`, `ORDER_REQUESTS_ENABLED=true`,
`QUOTE_COMMERCIAL_ONLY=true`, `QUOTE_EMAILS_READY=false`. No hubo cambios al tema.

Validación: 72 pruebas del servicio y cuatro extensiones compiladas. Doce
comprobaciones del panel/API pasaron también contra el artefacto de Wrangler.
Con datos reales se verificó HTTP 200 para la cuenta, cinco solicitudes visibles,
borrador USD y construcción de un pedido ARS/PENDING. Esa comprobación no creó
pedidos ni publicó presupuestos. No se afirma una creación ARS real exitosa:
el bloqueo `dormant shop` documentado más abajo sigue dependiendo de Shopify.

Las secciones siguientes conservan los diagnósticos y flujos anteriores.

## Pruebas reales después del pago — 30/11/2026

El usuario confirmó el pago de la factura 631978293 y autorizó las pruebas.
Se ejecutó una vista previa remota temporal, usando las credenciales existentes
sin leerlas ni mostrarlas y sin sustituir el Worker de producción. La consulta
real de Shopify devolvió `currencyCode: USD`, `plan.displayName: Pause and Build`
y permiso efectivo `write_orders`.

Se compararon dos solicitudes reales contra la Admin API, con el mismo cliente
y variante de un pedido previo y cantidad 1:

| Formato probado | Preparación | Moneda enviada | Resultado real |
| --- | --- | --- | --- |
| Anterior de pedidos | `prepareOrder`, como en el flujo conservado de las versiones 3/5 | ARS | `Can't create orders for a dormant shop.` |
| Actual de pedidos | `prepare(..., {usd:true})` + `pendingOrderInput` | USD | `Can't create orders for a dormant shop.` |

Ambas solicitudes incluyeron `test:true`, estado PENDING, inventario BYPASS,
recibos desactivados y etiqueta de prueba. Se había previsto cancelar los pedidos
si Shopify los aceptaba; ambos fueron rechazados, por lo que no hubo pedidos,
cobros, correos ni cancelaciones. La vista previa se detuvo al finalizar.
El resultado demuestra que el formato anterior también recibe el bloqueo actual,
incluso tras el pago; no prueba cuándo se activó ni cuánto tarda en actualizarse
el estado de facturación. No se modificó el plan ni se intentó eludir su bloqueo.

Se mantiene la ruta de creación y el panel de la nueva versión. El rechazo
`dormant shop` ahora devuelve `code: SHOP_DORMANT` con un mensaje en español
que explica la inactividad y conserva la selección, tanto en la ruta anterior
como en la actual. No se presenta éxito ni se cambia automáticamente a borrador.
También se corrigió un ciclo de recompilación observado en la prueba remota:
el generador del cliente no reescribe el archivo cuando su contenido no cambió.

Validación: 62 pruebas del servicio aprobadas, más las 11 comprobaciones del panel
y API contra el artefacto exacto de Wrangler. Worker publicado:
`8645e486-ef6e-4531-a167-cf64b0cbb15d`. El tema no necesitó cambios en esta revisión.
La habilitación de pedidos permanece pendiente de resolver con Shopify el estado
inactivo/las condiciones del plan. No se promete que volver a lanzar v3 o v5 lo
elimine, ya que ambas apuntan al mismo Worker externo.

## Diagnóstico confirmado: tienda inactiva — 30/11/2026

El cliente informó el rechazo real de una cotización nueva:
`Shopify no pudo crear el pedido: Can't create orders for a dormant shop.`
Esta respuesta proviene de `orderCreate.userErrors`; indica que Shopify rechazó
la creación por el estado de la tienda. No es un error de checkout, del tema ni
la falta del permiso de creación. La consulta autenticada al endpoint de conexión
de producción devolvió `database:true`, `shopify:true`, `enabled:true` y
`ordersReady:true`, sin crear pedidos ni modificar datos.

La versión Shopify `comprabox-cotizaciones-3` (ID `1265058643969`, creada el
24/11/2026 a las 17:19 de Argentina) está inactiva; la versión 8 sigue activa.
La configuración de la versión 3 proporcionada y la actual comparten app, URL
del Worker, App Proxy, API 2026-10 y permiso `write_orders`. El código histórico
conservado en Git usa `orderCreate` con estado PENDING, igual que la ruta actual.
Las versiones de Shopify no restauran el código del Worker externo: su URL es
la misma. No se lanzó la versión 3 ni se reemplazó el servicio por código viejo.

La base registra #1006 y #1007 confirmados el 29/11/2026 a las 11:23 y 11:29 de
Argentina. El 30/11 aparecen tres intentos fallidos desde el carrito a las 19:49.
Esto acredita éxito anterior y fracaso actual; no acredita cuándo cambió el
estado del plan. No se conservaron las respuestas originales de esos intentos;
la causa específica se confirma mediante el mensaje reportado por el cliente.
El borrador #D11 de la captura no figura entre las solicitudes de la app: no se
le atribuye un origen ni una fecha de creación a partir de esa imagen.

Shopify documenta que Pause and Build desactiva ventas y la finalización de
borradores por checkout o administrador:
[restricciones del plan](https://help.shopify.com/en/manual/your-account/manage-orgs-and-stores/manage-pricing-plan/pause-store).
El `orderCreate` rechazado confirma el bloqueo actual también para esta app.
Cambiar Liquid, omitir pasarelas o volver a lanzar la versión 3 no elimina el
estado inactivo. Para continuar con pedidos nativos hace falta resolver ese
estado/plan en Shopify; conservar un plan en pausa permite el circuito de
cotizaciones en borradores, sin prometer su conversión a pedidos. No se cambió el
plan, no se crearon pedidos de prueba ni se activó una alternativa automática.

## Panel propio publicado — versión 8

La cuenta del cliente se sirve desde la misma app en
`https://comprabox.com.ar/apps/comprabox-quotes/account`. La página, JavaScript,
estilos, API de perfil y API de solicitudes pertenecen al Worker de
**comprabox-cotizaciones**. El App Proxy devuelve Liquid dentro de Dawn; no
requiere agregar bloques en el editor de cuentas bloqueado por el plan.

El encabezado y el menú móvil del tema activo y del tema de desarrollo ahora
dirigen a este panel. Un visitante inicia sesión con el código de email de
Shopify y vuelve a la web mediante `return_to`. El carrito vuelve a su revisión
después del login. Los enlaces de confirmación llevan al panel propio.

El editor reúne nombre, apellido, correo visible, Empresa/Negocio opcional,
CUIT opcional, Provincia y WhatsApp. Nombres y datos comerciales se guardan en
una sola mutación `customerUpdate` sobre el cliente autenticado y su metacampo
`$app.quote_profile`. La API no permite cambiar el propietario, email de acceso,
permisos o consentimientos desde ese formulario. El cambio de correo conserva
el proceso nativo de verificación. Versiones de perfil, prueba CSRF por cliente y
un bloqueo D1 evitan guardados simultáneos dentro del panel; se detectan cambios
previos al guardar. Shopify no ofrece una comparación atómica de la versión
completa del cliente frente a ediciones externas hechas exactamente a la vez.

**Operación actual:** las nuevas solicitudes crean pedidos nativos en USD mediante
`orderCreate`, con `financialStatus: PENDING`, sin transacciones, checkout ni
recibos de pedido o preparación. Esta es la vía que antes identificaba el canal
como `comprabox-cotizaciones`; el canal identifica el origen y no prueba un pago.
El flujo se había deshabilitado con `ORDER_REQUESTS_ENABLED=false` al adoptar los
borradores. Ahora se restaura mediante `QUOTE_REQUEST_KIND=order` y
`ORDER_REQUESTS_ENABLED=true`. No se intenta completar borradores ni registrar un
pago como alternativa ante un rechazo de Shopify; se conserva la selección y el
mensaje del rechazo. El plan y los permisos instalados siguen sin cambios.

Se conservan la preparación autenticada, los escalones del carrito, la revisión
de precios/dólar, la aceptación de cambios, la advertencia solo por stock cero y
la protección contra duplicados. Un pedido confirmado vacía solo la selección
enviada y redirige al inicio en tres segundos. Los endpoints `/proxy/drafts/*`
y los nombres de las tablas se mantienen por compatibilidad. `draft_id` admite
el GID del pedido o borrador; `input_json.kind` fija el tipo mientras la solicitud
está pendiente y evita cambiarlo al reanudarla. No requiere otra migración.

Desde Pedidos o Borradores → Más acciones → **Enviar presupuesto Comprabox**, se
abre la gestión del presupuesto. **Publicar presupuesto** lo
muestra en el panel y comienza su vigencia; por defecto son 24 horas corridas.
Las condiciones comerciales se guardan en `comprabox.budget`, sin escribir
condiciones nativas de pago ni registrar cobros. El cliente se comunica
por WhatsApp desde su solicitud. La opción de correo está desactivada hasta
verificar las notificaciones nativas; publicar en el panel funciona sin ella.

La acción también permite seguimiento En gestión, Acordado, Finalizado o
Cancelado. Se guarda en `comprabox.commercial_status`; no equivale a registrar
un pago. Finalizado y Cancelado detienen la recotización y los avisos. Al vencer
un presupuesto publicado para el panel aparece el aviso en su tarjeta; no se
envía una factura de pago. Recotizar conserva las cantidades nativas más recientes,
usa los precios vigentes y requiere confirmar antes de crear otro borrador.
Se listan las solicitudes de `draft_requests` y los pedidos anteriores de la app
en `quote_orders`, con verificación del cliente nativo. Los pedidos históricos en
ARS conservan su moneda; no se convierten ni se etiquetan como USD. Para publicar
un presupuesto nuevo en USD desde un pedido histórico en otra moneda hace falta
una nueva solicitud. No se importan automáticamente pedidos ajenos a estos dos
registros. Recotizar sigue creando un borrador, incluso cuando el origen sea un
pedido pendiente, y consulta las cantidades nativas más recientes.

App **comprabox-cotizaciones-8** publicada:
[versión](https://dev.shopify.com/dashboard/228764215/apps/451573645313/versions/1272804212737).
Worker `8645e486-ef6e-4531-a167-cf64b0cbb15d`; migración aditiva
`0004_account_profile.sql` aplicada. Flags: `ORDER_REQUESTS_ENABLED=true`,
`QUOTE_REQUEST_KIND=order`,
`DRAFT_REQUESTS_ENABLED=true`, `QUOTE_COMMERCIAL_ONLY=true`,
`QUOTE_EMAILS_READY=false`. Se mantienen consultas de solicitudes anteriores.
No se amplió el conjunto de permisos de la app ni se cambió el plan.

Corrección del panel estático (30/11/2026): Wrangler añadía referencias a
`__name` dentro de la función del cliente. Al servirla mediante `toString()`,
se perdía ese helper y el navegador se detenía antes de enlazar botones o cargar
datos. El cliente se compila ahora como un bundle autónomo y se incorpora al
Worker como texto; el hash de contenido cambia la URL del script para evitar la
caché de la versión defectuosa. La generación es automática antes de probar y
publicar. El botón Actualizar reintenta tanto perfil como solicitudes.

Validación actual: 62 pruebas del Worker/panel y 44 del tema aprobadas. Once pruebas del panel
y sus API se ejecutaron además contra el artefacto exacto de Wrangler. Incluyen
cliente y borrador nativos simulados, edición conjunta del perfil, actualización
de precios y cantidades, recuperación de errores y recotización; también prueban
la separación entre clientes y el rechazo de solicitudes no firmadas.

Solo se actualizó `assets/draft-submit.js` en los temas activo y de desarrollo;
el archivo del tema activo se descargó y su hash coincide con el probado. La
revisión visual anterior, sobre código sin compilar y con
datos simulados, no había detectado el fallo de empaquetado. Esa revisión
headless con datos simulados cubrió 375, 768, 1024 y 1440 px sin desbordamiento
horizontal ni errores JavaScript. Las cuatro extensiones compilaron y Shopify
aceptó su publicación. Los once archivos del tema activo se descargaron después
de la subida y sus hashes coincidieron con los locales; no se subieron ajustes
del comerciante. Theme Check terminó sin errores y con 14 advertencias previas.
Las fechas usan la hora argentina y formato de 24 horas. En esta revisión se
accedió con una sesión real del cliente y se verificó la lectura del perfil, los
borradores y los pedidos #1006/#1007, con sus importes originales en ARS. La
creación del nuevo pedido se probó con Shopify simulado y en el runtime de Workers;
falta comprobar su aceptación real por Shopify y el plan actual. No se crearon
clientes, pedidos de prueba, pagos ni correos reales durante esta revisión.

Las secciones siguientes conservan el historial de decisiones y las alternativas
nativas previas. Su colocación de bloques no es un requisito del panel propio.

## Correcciones de activación manual

Las capturas del usuario mostraron que la ruta indicada como “Pago” llevó a
**Pagos**, el panel de proveedores. **Personalizaciones de las formas de pago**
no configura las extensiones de cuenta y no debe usarse para esta integración.
En el menú capturado no se ve Checkout. Acceder mediante **Cuentas de cliente**
al editor de personalización, si esa opción está disponible, o abrir la
configuración de editor ya utilizada:
`https://admin.shopify.com/store/comprabox-2/settings/checkout/editor/profiles/8446673208`.
Seleccionar Perfil o Pedidos en el selector de páginas. Si no están disponibles,
comunicar la restricción observada; no se considera activado un bloque por el
solo hecho de que la app esté publicada.

La validación de la factura rechazó la plantilla con el mensaje “Body is missing
the {{ custom_message }} drop” aunque contenía una expresión con filtros.
Se corrigió el archivo preparado para emitir literalmente `{{ custom_message }}`,
con `white-space:pre-line` para conservar sus saltos de línea. La corrección debe
volver a pegarse y guardarse en las notificaciones de Shopify; la validación
local no demuestra que el comercio haya aceptado y guardado el cambio.

El modal nativo Editar perfil de la captura solo contiene nombre, apellido y
correo. Los datos comerciales pertenecen al bloque **Datos para cotizar**, fuera
de ese modal, y no aparecerán dentro de él al activar el bloque.

## Revisión posterior: plan pausado y eliminación de pagos

El usuario confirmó el 30/11/2026 que la tienda usa **Pause and Build**. El aviso
de cambio de plan al guardar/completar un preliminar no se debe interpretar como
una exigencia de cobrar online. Shopify documenta que en este plan las ventas
están pausadas y no se pueden completar los borradores desde checkout o Admin.
El código anterior de creación directa de pedidos impagos continúa disponible;
las pruebas simuladas no demuestran que esa operación sea admitida por la tienda
pausada. No se cambió la suscripción ni se crearon pedidos para probarla.

Se eliminaron del tema los botones acelerados de producto, los envíos a checkout
del carrito lateral y su notificación, los mensajes de financiación y los logos
de proveedores de pago. El carrito lateral y la notificación ahora enlazan al
carrito para revisar el pedido. Se mantuvieron los IDs de configuración existentes.
Los siete archivos se respaldaron y subieron al tema activo `192174981432` y al
de desarrollo `193185218872`; se descargó la copia activa y coincidió con los
archivos locales. Pasaron las 43 pruebas de interfaz y Theme Check sin errores,
con 14 advertencias existentes.

La captura de Perfil corresponde a las cuentas nuevas alojadas por Shopify,
fuera del DOM y Liquid de Dawn. El SDK 2026-10 no proporciona un punto de
extensión dentro del modal nativo **Editar perfil**, ni permite sustituir ese
botón. El bloque comercial ya creado conserva su editor propio.

Quedan pendientes las respuestas sobre mantener solicitudes/borradores con el
plan pausado o preparar pedidos impagos para un plan comercial, y sobre usar
una pantalla de cuenta propia con editor unificado o conservar editor nativo y
bloque comercial. No se aplicó un cambio de arquitectura sin esa definición.

## Funcionamiento implementado

El catálogo y el carrito conservan su lógica escalonada. **Revisar pedido** abre
la misma plantilla del carrito, y el lápiz abre la ficha del producto. El enlace
**Volver al carrito y editar cantidades** sigue disponible.

**Cotizar pedido** exige una cuenta autenticada y la preferencia de pago:
Efectivo en pesos, Efectivo en dólar, Transferencia en pesos o Transferencia en
USDT. Empresa / Negocio es opcional. Personalización y mensaje adicional quedan
en los atributos del borrador. El servidor consulta el cliente desde la sesión
firmada; el navegador no puede elegir otro cliente.

El servidor obtiene variantes publicadas, sus precios y cargos escalonados y el
dólar blue vendedor de Bluelytics. Conserva los subtotales que observó el cliente
como referencia, pero no los usa para fijar el precio. Una modificación de precio,
tipo de cambio o cantidades exige aceptar el cálculo actualizado. El stock solo
genera advertencia cuando es exactamente cero. Las cantidades no reservan stock.

La creación de `draftOrderCreate` se realiza una sola vez por solicitud. El
borrador se asocia al cliente y utiliza `presentmentCurrencyCode: USD` con precios
unitarios explícitos. Al confirmarse su ID, la página limpia la selección enviada
y vuelve al inicio después de 3 segundos. Si una línea se modificó durante el
envío, se conserva. Si falla la limpieza, se muestra la referencia confirmada y
no se repite la creación ni se anuncia una redirección inexistente.

## Revisión, emisión y vencimiento

Comprabox modifica precios y cantidades desde Borradores. La acción nativa
**Enviar presupuesto Comprabox** toma el total revisado en USD y el dólar blue
vendedor vigente. Guarda fecha, importe ARS y términos en el metacampo JSON
`comprabox.budget`, junto con la preferencia de pago.

Las condiciones disponibles son 24 horas desde el envío (predeterminada),
recepción, envío, 7 días, 15 días, 30 días y fecha fija. Las 24 horas son corridas;
Shopify las representa como una fecha fija igual a emisión + 24 horas. Recepción
usa el término nativo RECEIPT, que se refiere a la recepción de la factura. Envío
usa FULFILLMENT y depende del evento de preparación/envío que registre Shopify.
Si “recepción” debe significar recepción física de la mercadería, falta definir
un evento de entrega: no equivale al término nativo RECEIPT.

Las modificaciones posteriores de los términos nativos se leen al consultar el
presupuesto. Si cambia el total revisado después de emitirse, la cuenta muestra
**En revisión** y conserva identificada la última cotización emitida. No presenta
el importe ARS anterior como presupuesto nuevo.

Al vencer un presupuesto emitido y pendiente de pago aparece **Pago vencido**.
No se modifica automáticamente el precio ni el tipo de cambio emitido. El
proceso programado comprueba presupuestos cada 5 minutos, en lotes de 10,
priorizando los vencimientos. Lee primero el estado nativo para evitar avisos
de pedidos pagados o cancelados. Un pago parcial requiere revisión por el asesor
y también impide crear una solicitud nueva por el total completo.

**Recotizar** consulta los productos y cantidades de la última versión nativa,
incluidas las ediciones de un pedido convertido, y aplica los precios vigentes.
Se muestra el nuevo cálculo antes de confirmar. Crea un borrador independiente,
conservando el historial anterior. Las variantes eliminadas y los artículos
personalizados sin variante requieren intervención de Comprabox.

Efectivo: pesos o equivalente en USD. Transferencia USDT: 1 USDT por cada USD.
La selección no ejecuta pagos, no agrega transacciones y no abre una pasarela.

## Cuentas y comunicaciones nativas

El bloque **Pedidos de cotización** usa la sesión de las nuevas cuentas Shopify.
Muestra únicamente borradores de ese cliente, USD, última cotización ARS emitida,
vencimiento, preferencia y enlace de WhatsApp con referencia y total. Actualiza
estados al abrir, al solicitarlo y periódicamente mientras está visible.

Los borradores usan `visibleToCustomer: false` para que la representación se haga
en este bloque sin el botón de pago de la tarjeta nativa. No se intenta modificar
el DOM de las cuentas con Liquid o CSS del tema. El bloque debe colocarse y
guardarse en el editor de cuentas antes de activar el flujo en el tema público.

Shopify documenta que las facturas incluyen checkout de forma predeterminada.
La plantilla preparada en
`apps/quote-worker/notifications/quote-invoice.liquid` contiene solo acceso a
Pedidos y WhatsApp. Antes de habilitar envíos:

1. Respaldar el contenido actual de **Factura de pedido preliminar/borrador** y
   **Factura de pedido** en Configuración → Notificaciones → Notificaciones del cliente.
2. Aplicar la plantilla preparada en ambos correos, conservando copia del original.
3. Previsualizar los dos y comprobar que `custom_message` muestra el total, tipo
   de cambio, vencimiento y preferencia enviados por la app. Comprobar también
   el mensaje de vencimiento. No debe aparecer un botón ni enlace de checkout.
4. Solo después establecer `QUOTE_EMAILS_READY=true` y desplegar el Worker.

El cambio de notificaciones tiene alcance en toda la tienda. Las facturas enviadas
manualmente también usarán la plantilla elegida. No se modificaron estas
plantillas ni se enviaron correos reales durante la implementación.

Un pedido convertido y todavía impago puede mostrar **Pagar ahora** en la cuenta
nativa de Shopify. Las extensiones de cuentas no permiten ocultar o reemplazar
elementos nativos. Por tanto, el flujo sin checkout debe mantener la cotización
como borrador hasta registrar el pago, o resolver expresamente cómo manejar esos
pedidos nativos antes de activar la conversión anticipada. Esta limitación no se
resuelve agregando el bloque ni alterando Dawn.

## Seguridad, recuperación y compatibilidad

Las API de cliente verifican firma HS256, tienda, audiencia, vencimiento y tipo
de identidad. Las acciones de personal verifican ID token y obtienen acceso
online: un empleado no hereda los permisos generales del servicio. No se
guardan tokens ni claves en el tema o en metacampos.

Las tablas nuevas son `draft_requests` y `quote_publications`. Conservan estados
atómicos y una referencia `CBX-<UUID>`. Una respuesta perdida de creación se
reconcilia por esa referencia y cliente; nunca se repite la mutación a ciegas.
Los datos de entrada se eliminan al confirmar. Los resúmenes comerciales quedan
para auditoría. Solicitudes idénticas durante 10 minutos se vinculan al mismo
registro, y se limitan a 20 solicitudes nuevas por cliente/hora.

Las respuestas ambiguas de correos se conservan como inciertas para no enviar
duplicados. Un borrador se puede reconciliar mediante `invoiceSentAt`. Los
envíos inciertos de pedidos y las ejecuciones interrumpidas requieren revisión
operativa; no borrar filas para forzar un reintento. No existe garantía de entrega
de email por parte de estas pruebas locales.

Se conservaron los endpoints, tablas y sesiones del flujo anterior. Un carrito
con una creación anterior pendiente consulta ese pedido antes de iniciar el
flujo nuevo. Desactivar escrituras no impide consultar una solicitud nueva ya
registrada. Para revertir la interfaz, restaurar los archivos respaldados del
tema de desarrollo; no eliminar la base ni los pedidos.

## Estado de despliegue y aceptación

Migración `0003_draft_requests.sql` aplicada a D1 el 30/11/2026. Worker desplegado
con `DRAFT_REQUESTS_ENABLED=true` y `QUOTE_EMAILS_READY=false`; versión final
`607c92e2-0629-4257-8041-87f2611080a9`. App **comprabox-cotizaciones-7** publicada:
[versión en Shopify](https://dev.shopify.com/dashboard/228764215/apps/451573645313/versions/1272707022849).
Incluye las acciones de Borradores y Pedidos y el bloque de cuenta, conservando
la extensión Perfil.

Ocho archivos del tema fueron subidos únicamente a **Development
(5daa74-DESKTOP-VAC88B3)**, ID `193185218872`. No se subió la configuración del
comerciante ni se cambió el tema activo. Las columnas administrativas USD/ARS
quedaron pendientes por decisión del usuario.

Se descargaron los ocho archivos desde Shopify y sus hashes coincidieron con
los locales. Las 43 pruebas de interfaz y las 41 del Worker pasaron, incluidas
3 pruebas de ejecución workerd con D1 y APIs simuladas. Las cuatro extensiones
compilaron y Shopify aceptó su despliegue. Theme Check terminó sin errores y
con las 14 advertencias previas. El servicio desplegado respondió HTTP 200 en
`/health` y HTTP 401 en las API de cliente y personal sin token. La lectura de
conteos de D1 devolvió cero solicitudes nuevas y cero presupuestos emitidos.

La herramienta de navegador detuvo el acceso porque no pudo verificar la URL
de Chrome. La consulta CLI de Admin API tampoco encontró la tienda dentro de
la organización de desarrollo; el acceso a temas sí funcionó. Por ello no se
dio por verificada la colocación del bloque, la autorización de los permisos
nuevos, las plantillas nativas ni el flujo real con un cliente.

Para aceptar antes del cambio público: autorizar los permisos que Shopify
solicite, guardar el bloque de Pedidos, comprobar los dos correos sin checkout y
usar un cliente de prueba identificado para crear una solicitud, revisar USD,
modificar cantidades/precio, emitirla, verificar su email, vencerla y recotizar.
Repetir con pago registrado y confirmar que no aparece Recotizar ni un aviso
de vencimiento. Verificar ausencia de transacciones y duplicados. No se crearon
pedidos de prueba ni se enviaron comunicaciones reales.

Referencias: [borradores nativos](https://shopify.dev/docs/api/admin-graphql/latest/input-objects/DraftOrderInput),
[envío de factura](https://shopify.dev/docs/api/admin-graphql/latest/mutations/draftOrderInvoiceSend),
[identidad de personal](https://shopify.dev/docs/apps/build/authentication-authorization/id-tokens),
[acceso online](https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens).


---

<a id="antecedente-auditoria-tipografica"></a>

## Antecedente: auditoria-tipografica.md

Contenido histórico; no aplicar como instrucción vigente.

# Auditoría tipográfica de Comprabox

Inventario previo a la unificación. Cubre las 24 plantillas JSON, la plantilla Liquid de tarjeta de regalo y los grupos compartidos de encabezado y pie del repositorio. Los ejemplos representan roles de texto. Los nombres de productos, colecciones, enlaces de menú, valores de metacampos y contenidos editoriales pueden cambiar desde Shopify.

La implementación toma como referencia los tamaños aprobados de `image-banner.liquid`, `image-categories.liquid`, `main-product-co.liquid`, `beneficiosicon.liquid` y `contact-form.liquid`. Por eso, los botones de caja del catálogo siguen la medida de la ficha (16 / 15 px), las tarjetas estándar toman como referencia los 14 px del catálogo, y los encabezados comerciales de segundo nivel usan 30 / 26 px como los bloques de pasos. Los tamaños de las columnas «Hoy» y «Propuesta» documentan la revisión anterior a esos ajustes.

Los tamaños son **escritorio / móvil**, en px con las escalas actuales del tema al 100 %. Un solo valor aplica a ambos. Los valores actuales se deducen de las reglas CSS y la configuración local. Queda pendiente comprobar el renderizado y los datos de Shopify en una vista previa, especialmente los textos administrados fuera del repositorio y las superficies de apps.

- **Títulos (T)** corresponde a la fuente de encabezados elegida en Shopify, hoy **Archivo 600**.
- **Cuerpo (C)** corresponde a la fuente de cuerpo elegida en Shopify, hoy **Roboto 400**. Cuando el inventario indica negrita o seminegrita, se refiere al peso solicitado por CSS o por el marcado. El peso que se dibuja depende de las variantes disponibles de la fuente.
- **Botones (B)** corresponde a la fuente de cuerpo con el ajuste global **Botones → Tamaño del texto**, hoy **15 px** por defecto. Dawn también define **1 px de espaciado entre letras** para sus botones estándar.

Fuentes de la configuración: [config/settings_data.json](../config/settings_data.json), [config/settings_schema.json](../config/settings_schema.json), [layout/theme.liquid](../layout/theme.liquid), [assets/base.css](../assets/base.css) y [assets/theme-button-icons.css](../assets/theme-button-icons.css).

## Catálogo, ficha de producto y cotización

| Dónde aparece | Texto de ejemplo | Hoy | Propuesta para revisar |
| --- | --- | --- | --- |
| Catálogo, cabecera de la grilla | Catálogo Comprabox | T 24, ajuste de sección en px | T 24 / 22 |
| Catálogo, contador junto al título | (10 productos) | T 13, heredado del encabezado | C 13 |
| Catálogo, tarjeta | Termo Media Manija 1000ML Negro | T 14, ajuste de sección en px | T 16 / 15 |
| Catálogo, datos de tarjeta | SKU: TER-MM-1000-NGR · 1000 ML · Agotado | C 12 para SKU y estado, C 13 para capacidad | C 12 para SKU y estado, C 13 para capacidad |
| Catálogo, importe principal de tarjeta | $ 9.765,00 | C 26 regular | C 26 regular |
| Catálogo, precio de venta opcional | Precio de venta: … | C 13 | C 13 |
| Catálogo, botón debajo de cada producto | Agregar al carrito | C 12, espaciado heredado de 0,6 px, interlineado 1,25 | B 15, espaciado e interlineado de Dawn |
| Catálogo, botón de caja | X 35 | C 12 | C 14, mismo estilo de texto que los selectores de bulto de la ficha |
| Catálogo, encabezado de la columna | Filtros · Limpiar filtros | T 18 / C 12, respectivamente | T 18 y C 14, respectivamente |
| Catálogo, grupos de filtros | Disponibilidad · Categoría · Capacidad · Precio | C 16 / 15, peso 600 | C 15 seminegrita |
| Catálogo, controles y filtros activos | En existencia (9) · 1000 ML · De (USD) · Más relevantes | C 12–13 según el control | C 14 para opciones y etiquetas, C 16 para valores en campos editables, C 12 para contadores |
| Catálogo, botones de filtros y orden | Aplicar filtros · Ordenar | B 15 | B 15 |
| Catálogo, sin resultados | No encontramos productos con estos filtros. | T 18 / 17 | T 18 / 17 |
| Catálogo, ventana de cantidad | Elegir cantidad | T 16 | T 18 |
| Catálogo, ventana de cantidad, precio | Desde $ 9.765,00 | C 19 seminegrita | C 18 regular, como en la ficha |
| Catálogo, ventana de cantidad, controles | Cantidad solicitada · 35 · Ver carrito | C 13 para etiqueta y enlace, C 16 para cantidad | C 14 para etiqueta y enlace, C 16 para cantidad |
| Ficha de producto, encabezado | Termo Media Manija 1000ML Negro | T 40 / 30 | T 40 / 30 |
| Ficha alternativa, marca y acción de compartir | COMPRABOX · Share | C 10 para marca en mayúsculas, C 14 para compartir | C 12 para marca, C 14 para compartir |
| Ficha, botones superiores | X 3 · X 18 · X 35 | C 16 / 15, por herencia | C 14, igual al botón de caja del catálogo |
| Ficha, bloque de precio | Desde $ 11.760,00 · $ 35.280,00 | C 18 y C 26, ambos regulares | C 18 y C 26, ambos regulares |
| Ficha, variantes y cantidad | Color · Negro · Cantidad solicitada · 3 | C 13 para etiquetas, C 14 para opciones tipo botón, C 12 en selector desplegable, C 16 para cantidad | C 14 para etiquetas y opciones tipo botón, C 16 para cantidad y valores en campos |
| Ficha, notas de precio y cantidad | Impuestos incluidos. · ¡Sumando 32 unidades accedés al precio por caja! | C 12 / 10, clase de nota de Dawn | C 12 |
| Ficha, botones de compra | Agregar al carrito · Revisar pedido | B 15, espaciado de 1 px, interlineado 1,2 al 100 % | B 15 |
| Ficha, descripción, avisos y recomendados | Descripción del termo · Divulgaciones · You may also like | C 16 / 15 en descripción, T 24 / 20 en títulos configurados como `.h2` | C 16 / 15 y T 24 / 20 |
| Ficha estándar, calculadora | Calculadora de pedidos · Especificaciones técnicas · Ahorrá más por cantidad | T 20–27, peso 700 para títulos, C 14,5 para subtítulo y especificaciones | T 24 / 22, C 15 para subtítulo y C 14 para datos |
| Ficha estándar, tabla y resumen de la calculadora | Cantidad · Precio unitario USD · Dólar blue · Total | C 10,5–17 según el dato, con pesos locales | C 12 para encabezados, C 14 para celdas y C 18 para importes destacados |
| Carrito, encabezado y estado vacío | Tu carrito · Tu carrito está vacío · Seguir comprando | T 40 / 30 para títulos, B 15 cuando la acción se muestra como botón | T 40 / 30 y B 15 |
| Carrito, tabla de artículos | Producto · Cantidad · Total · Termo Media Manija | C 10 para encabezados en mayúsculas, T 15 para nombre, C 14 para SKU y precio unitario, C 16 para subtotal y cantidad | C 12 para encabezados, T 16 para nombre, C 14 para datos y C 16 para importe y cantidad |
| Carrito, resumen y acción | Total de referencia · Disponibilidad, precios y envío a confirmar al cotizar. · Revisar pedido | T 16 para etiqueta del total, C 18 para importe, C 13 para nota, B 15 para botón | T 16, C 18, C 13 y B 15, respectivamente |
| Notificación de carrito, si se activa | Ver carrito · Seguir comprando · Nombre del producto | B 15, C 15 para el enlace con estilo de botón, T 15 para nombre del producto | B 15, C 14 y T 16, respectivamente |
| Vista previa del carrito | Revisá tu pedido y completá tus datos · Artículos solicitados | T 52 / 40 y T 24 / 20, respectivamente | T 40 / 30 y T 24 / 20, respectivamente |
| Vista previa, tabla | Producto · SKU · Cantidad · Total | C 12 para encabezado de escritorio, C 11 para etiquetas móviles, C 16 / 15 para datos y C 13 para variante | C 12 para encabezados y etiquetas, C 16 / 15 para datos y C 13 para variante |

La diferencia de «Agregar al carrito» nace en el código. El catálogo usa `.cg2-card-button`, que fija **12 px**. La ficha usa `.button`, que entra en el estilo global de **15 px** y tiene su propio espaciado. En ambas vistas la familia viene del cuerpo del tema. Para igualar su apariencia tipográfica, la decisión es compartir **familia, peso, tamaño, espaciado e interlineado**. La altura, el borde y el relleno son decisiones de diseño distintas. En la tarjeta móvil hay que revisar cómo entra el texto junto a «X 35» con la grilla de dos columnas.

Referencias: [tarjeta de catálogo](../snippets/collection-grid2-card.liquid), [CSS del catálogo](../assets/section-collection-grid2.css), [botones de ficha](../snippets/product-request-buttons.liquid), [CSS de ficha](../assets/section-quote-product.css), [calculadora](../assets/order-calculator.css), [carrito](../assets/component-cart-items.css) y [vista previa](../assets/section-contact-form.css).

## Inicio, banners, mayoristas, personalización y contacto

| Dónde aparece | Texto de ejemplo | Hoy | Propuesta para revisar |
| --- | --- | --- | --- |
| Inicio, catálogo, mayoristas, personalización y contacto, antetítulo del banner | CATÁLOGO MAYORISTA | C 12 / 10, px configurados por bloque | C 12 |
| Mismos banners, encabezado principal | Termo, botellas y más para tu negocio · Hablemos de tu próximo pedido | T 52 / 40, clase `.h0` | T 52 / 40 |
| Mismos banners, texto introductorio | Descripción bajo el encabezado | C 20 / 16, px configurados por bloque | C 20 / 16 |
| Mismos banners, botones | Ver productos · Soy mayorista · Solicitar cotización · Ver catálogo | B 15 | B 15 |
| Inicio y catálogo, navegación con íconos | Termos · Mates · Botellas Deportivas · Sets y Combos | **Archivo Medium 500** 12 / 11, fuente local activa en ambas plantillas | C 13, rol de navegación |
| Navegación con íconos, leyenda opcional | Texto secundario bajo una categoría, si está configurado | Familia local de la sección, 10 px | C 12 |
| Inicio, colección destacada | Colección destacada | T 40 / 30 | T 32 / 26 |
| Inicio, destacados, búsqueda y recomendaciones, tarjeta Dawn | Nombre de producto · Precio · Agotado | T 13 / 12 en la tarjeta estándar con `.h5`, C 16 en precio y C 12 en distintivos | T 16 / 15 para título, C 16 para precio y C 12 para distintivos |
| Inicio, bloque mayorista | PARA MAYORISTAS · Abastecé tu negocio con los mejores productos | C 13 / 12 y T 52 / 40, respectivamente, tamaños del bloque | C 12 y T 40 / 30, respectivamente |
| Inicio, descripción, beneficios y botón mayorista | Texto de presentación · Beneficio comercial · Quiero ser mayorista | C 16 para descripción, C 15 para beneficio y B 15 efectivo en el botón | C 16 / 15, C 15 y B 15, respectivamente |
| Inicio, bloque de grabado | Convertí un producto en algo único · Quiero personalizar | T 36 / 30, C 12 / 11 para antetítulo, C 16 para descripción, C 15 para beneficio, B 15 efectivo para botón | T 32 / 26, C 12, C 16 / 15, C 15 y B 15, respectivamente |
| Personalización, sección de productos | PRODUCTOS PERSONALIZABLES · Una amplia variedad de productos | C 12 negrita para antetítulo, T 40 / 30 para título, C 14 para descripción | C 12, T 32 / 26 y C 16 / 15, respectivamente |
| Personalización, tarjetas y botón del catálogo | Termos · Botellas · Ver catálogo completo | C 12 negrita para categorías, B 15 para el botón | C 13 para categorías y B 15 para el botón |
| Mayoristas y personalización, pasos | ¿Cómo comprar? · ¿Cómo funciona? · Elegí tus productos · Consultanos | T 30 / 26 para título de sección, T 16 para títulos de pasos, C 16 para subtítulo, C 14 para descripción y numeración | T 32 / 26, T 16, C 16 / 15 y C 14, respectivamente |
| Beneficios y suscripción, varias páginas | Más que un proveedor, somos tu aliado · ¿Por qué contactarnos? | T 28 / 24 en Inicio, T 40 / 30 en Contacto | T 32 / 26 |
| Beneficios y suscripción, tarjetas | Stock permanente · Precios por volumen · Envíos a todo el país | C 14 negrita para título y C 13 para descripción | C 14 seminegrita y C 13 |
| Beneficios y suscripción, formulario | Suscribite y recibí novedades · Tu correo electrónico · Suscribirme | T 18, C 14 en el campo, B 15 en el botón, C 13 para descripción | T 18, C 16 en el campo, B 15 y C 13, respectivamente |
| Contacto y vista previa, antetítulo del formulario | SOLICITÁ TU COTIZACIÓN | C 12 negrita | C 12 seminegrita |
| Contacto, título del formulario | Completá el formulario | T 52 / 40 | T 40 / 30 |
| Contacto y vista previa, campos | Nombre · Correo electrónico · Provincia · Mensaje | C 13 seminegrita para etiquetas, C 14 / 16 para valores y marcadores | C 14 seminegrita para etiquetas, C 16 para valores y marcadores |
| Contacto y vista previa, texto auxiliar y botón | Campos obligatorios · Aviso de privacidad · Enviar solicitud de cotización | C 12 para notas, C 14 para descripción y B 15 para botón | C 12 para notas, C 15 para descripción y B 15 para botón |
| Contacto, panel lateral | Hablá directamente por WhatsApp · Otros medios de contacto · Horarios de atención | T 18 / 17 para WhatsApp, T 24 / 20 para contacto, T 14 para cada detalle, C 15 seminegrita para el valor | T 18 / 17, T 24 / 20, T 14 y C 15, respectivamente |
| Contacto, preguntas frecuentes | Preguntas frecuentes · ¿Cuál es la compra mínima? | T 40 / 30 para la sección, T 15 para la pregunta, C 16 / 15 para la respuesta | T 32 / 26 para la sección, T 16 para la pregunta y C 16 / 15 para la respuesta |

El título de los banners usa `.h0` porque su ajuste de tamaño personalizado está desactivado. Los valores de 48 / 32 px guardados en esos bloques quedan inactivos. Los antetítulos y subtítulos sí tienen tamaño personalizado activo. En los bloques de beneficios, suscripción, promoción mayorista y personalización, las fuentes locales guardadas están desactivadas en las instancias revisadas.

Referencias: [banner](../sections/image-banner.liquid), [categorías](../sections/image-categories.liquid), [Inicio](../templates/index.json), [Mayoristas](../templates/page.mayoristas.json), [Personalización](../templates/page.customlaser.json), [Contacto](../templates/page.contact.json) y [suscripción](../sections/newsletter.liquid).

## Navegación, búsqueda y pantallas adicionales

| Dónde aparece | Texto de ejemplo | Hoy | Propuesta para revisar |
| --- | --- | --- | --- |
| Franja superior | Te damos la bienvenida a nuestra tienda | T 13 / 12, clase `.h5` | C 13 |
| Encabezado, menú principal y desplegable | Nombres del menú `main-menu` de Shopify | C 14 en el menú de escritorio, C 18 en el menú móvil | C 14 / 16 |
| Encabezado y pie, idioma y país | Español · Argentina | C 13–14 según el control y la superficie | C 14 |
| Pie, bloque de enlaces si se añade desde el editor | Título de columna · Nombre de enlace | T 18 / 16 para títulos, C 14 en enlaces de escritorio | T 18 / 16 y C 14 |
| Pie, línea legal | © Comprabox · Política de privacidad | C 11 | C 12 |
| Buscador de encabezado y página de búsqueda | Buscar · Búsqueda | C 16 para entrada, C 16 para etiqueta inicial de campo y C 10 cuando flota | C 16 para entrada, C 16 para etiqueta inicial y C 12 cuando flota |
| Búsqueda predictiva | Productos · Nombre del producto · Buscar «termo» | C 10 en encabezados de grupos, T 13 / 12 en títulos de sugerencias con `.h5`, C 12 en precio cuando se muestra | C 12 para grupos, T 15 para nombres y C 14 para precio |
| Búsqueda, página de resultados | Resultados de búsqueda · Ordenar por · Disponibilidad | T 24 / 20 en título, C 13–14 en filtros y orden | T 24 / 22, C 14 en filtros y orden |
| Búsqueda, catálogo y blog, paginación | 1 · 2 · 3 | C 14 para enlaces con clase `.link`, C 16 / 15 para el número activo si solo hereda | C 14 |
| Índice de colecciones | Collections · Nombre de colección | T 40 / 30 para el título de página y T 18 / 17 en títulos estándar de tarjeta | T 40 / 30 y T 16 / 15, respectivamente |
| Blog y artículo | Nombre del blog · Título de artículo · Fecha · Autor | T 40 / 30 en títulos principales, T 24 / 20 en tarjeta con extracto, C 10 en fecha y autor de artículo | T 40 / 30, T 24 / 20 y C 12, respectivamente |
| Artículo, contenido y comentarios cuando están activos | Texto del artículo · Nombre · Correo electrónico · Publicar comentario | C 16 / 15 en texto general, C 16 en campos, B 15 para envío | C 16 / 15, C 16 y B 15, respectivamente |
| Cuenta, acceso y registro | Inicio de sesión · Crear cuenta · Activar cuenta · Restablecer tu contraseña | T 40 / 30 en encabezados principales, C 13 en varios campos de cuenta, B 15 en botones | T 40 / 30, C 16 en entradas, B 15 en botones |
| Cuenta, direcciones e historial | Cuenta · Direcciones · Historial de pedidos · Pedido … | T 40 / 30 en título de página, C 12 en encabezados de tabla y C 16 en datos de escritorio | T 40 / 30, C 12 para encabezados y C 16 para datos |
| Página 404 | 404 · Página no encontrada · Seguir comprando | C 16 / 15 para código, T 40 / 30 para título, B 15 para el botón | C 14, T 40 / 30 y B 15 |
| Página de tienda protegida | Próximamente · Entrar con contraseña | T 40 / 30 para `Próximamente`, C 14–18 para mensajes y enlaces según el componente | T 40 / 30, C 14 para enlaces y C 16 para mensajes |
| Tarjeta de regalo, plantilla independiente | Saldo · Código · Copiar código | T 40 / 30 para título principal, C 18 en código, C 15 en botones de la plantilla | T 40 / 30, C 18 y C 15, respectivamente |
| Páginas de políticas y contenido del administrador | Política de privacidad · Términos del servicio | El texto y el marcado pueden venir del administrador. El cuerpo del tema parte de C 16 / 15 | Revisar en Shopify y asignar T a encabezados y C al contenido |

El pie local tiene desactivado su formulario nativo de suscripción. La suscripción visible en las plantillas auditadas viene de las secciones de newsletter. El carrito está configurado como notificación para el flujo nativo. El carrito lateral y otras variantes de sección están disponibles en código y pueden activarse en el editor.

Referencias: [grupo del encabezado](../sections/header-group.json), [grupo del pie](../sections/footer-group.json), [búsqueda](../sections/main-search.liquid), [cuentas](../assets/customer.css), [contraseña](../layout/password.liquid) y [tarjeta de regalo](../templates/gift_card.liquid).

## Decisiones para aprobar antes de cambiar el tema

| Decisión | Propuesta inicial | Alternativa para revisar |
| --- | --- | --- |
| Familia de texto | Encabezados con la fuente de títulos del tema. Cuerpo, precios, navegación, campos y botones con la fuente de cuerpo. Cambiar cualquiera de las dos en Shopify debe actualizar esos roles. | Usar también la fuente de títulos en los nombres de categorías con íconos, siempre desde el ajuste global de títulos. |
| Botones de acción | Mantener **15 px** como valor global inicial y hacer que catálogo y ficha tomen el mismo ajuste. | Elegir otro tamaño global desde el tema. |
| Botones de cantidad | Usar **14 px** para `X 3`, `X 18` y `X 35` en ambas superficies. | Usar **15 px** si se prefiere la misma medida que en botones de acción. |
| Precios de cotización | **26 px** para el importe principal, **18 px** para «Desde» y **16–18 px** en líneas y totales de carrito según su función. | Mantener 26 px en ficha y revisar un tamaño móvil menor para la tarjeta si los importes largos se parten. |
| Jerarquía de títulos | Usar **52 / 40** en banners principales, **40 / 30** en páginas y fichas, **32 / 26** en secciones comerciales y **16 / 15** en tarjetas de producto. | Mantener tamaños por sección cuando exista una razón editorial aprobada. |
| Escalas y ajustes locales | Usar las escalas globales de cuerpo y títulos para sus roles. Conservar el ajuste global de tamaño de botones. Revisar los valores locales en px que hoy quedan fuera de esas escalas y la aplicación doble de la escala de cuerpo en algunos textos del formulario y de productos personalizables. | Conservar excepciones de tamaño por sección donde el editor necesite ajustar la composición. |

Al validar la implementación, conviene cambiar temporalmente las fuentes y las escalas en una vista previa del editor. Eso permite comprobar tanto que los roles responden a la configuración como que «Agregar al carrito» coincide entre ficha y catálogo en escritorio y móvil.
