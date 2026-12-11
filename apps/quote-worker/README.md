# Comprabox — gestión externa y paneles

## Implementación del 09/12/2026

Estado de publicación al 11/12/2026:

- Shopify: **comprabox-gestion-12**, versión `1288090451969`, activa; [detalle de la versión](https://dev.shopify.com/dashboard/228764215/apps/451573645313/versions/1288090451969).
- Worker: `23399f5b-d7d7-4469-8dfc-c52bc5975be3`, desplegado en `https://comprabox-cotizaciones.facucomprabox.workers.dev`.
- Migraciones `0006_management.sql` y `0007_customer_accounts.sql` aplicadas; `MANAGEMENT_ENABLED=true`.
- Entrada de la app cambiada a `/admin`, con `embedded=true`; los scopes no se ampliaron.
- Verificación remota: `/health`, `/admin` y `/admin/client.js` devolvieron 200; API administrativa y de cliente sin autenticación devolvieron 401.
- La tipografía del cliente se verificó en la tienda real el 10/12/2026 con productos cargados. La entrada administrativa requiere iniciar sesión en el navegador de revisión. La comprobación tipográfica no acredita pruebas de nuevas escrituras de negocio.

- Primer uso: configurar WhatsApp y dólar de respaldo en Ajustes. El respaldo no se inicializó con un valor ficticio.

### Estado de cuenta, cobros y comprobantes — 11/12/2026

Reglas aprobadas: [COM-020 a COM-032](../../docs/reglas-comerciales.md#estado-de-cuenta--decisiones-del-propietario-del-11122026). La cuenta agrega todos los pedidos del propietario, incluso fuera de la página visible. Conserva los pagos anteriores y no importa movimientos externos. No se envían correos ni se ejecutan transferencias o reintegros.

- `management-ledger.mjs`: saldo de productos, conversión por cobro, reparto igualitario con redistribución de sobrantes, estados financieros y proyecciones del cliente.
- `management-ledger-service.mjs`: recibos únicos, aplicaciones por pedido, crédito sin aplicar, solicitudes de uso de crédito, aprobación/rechazo y reversión de registros. La cuenta mantiene una versión propia; cada operación conserva su versión y cada acción su clave de idempotencia.
- Migración aditiva `0007_customer_accounts.sql`: cuentas, recibos, auditoría de acciones, avisos y comprobantes. Un cobro, sus aplicaciones, la actualización de crédito y la aprobación se confirman juntos. Los controles de versión abortan el lote completo ante cambios concurrentes. Se utiliza [la atomicidad de batch de D1](https://developers.cloudflare.com/d1/worker-api/d1-database/), sin transacciones SQL manuales en el Worker.
- API protegida: GET `/account`, `/payment-reports` (personal), `/payment-file`; POST `/payment-report` (cliente), `/account-payment`, `/apply-credit`, `/reverse-payment`, `/reject-payment` (personal autorizado). Se preservan identidad App Proxy, CSRF y acceso online del personal. `/command` payment delega al mismo registro financiero, conservando su contrato.
- El aviso admite un adjunto PDF, PNG, JPEG o WebP, hasta 1 MiB. JSON limitado a 1.500.000 bytes exclusivamente en ese endpoint; otros mantienen 64 KiB. Se valida firma binaria, se guarda base64 en una tabla separada y se descarga por API autenticada; no hay URL pública. Este límite mantiene cada fila por debajo de [los 2 MB de D1](https://developers.cloudflare.com/d1/platform/limits/). Retención de comprobantes: PENDIENTE; no se elimina documentación automáticamente.
- Envío en ARS, personalización e impuestos quedan como cargos adicionales separados, con indicador abonado. Los descuentos explícitos reducen productos en USD. Los ajustes conservan motivo y actor; no se permite que un descuento produzca pagos excedentes sin conciliación. La entrega requiere autorización expresa si hay deuda y finaliza el pedido; posteriores pagos de cuenta no lo reabren.
- El saldo neto mostrado descuenta el crédito disponible; la vista de cuenta también muestra deuda bruta y crédito separado. Los pedidos no cambian a Pagado hasta recibir aplicaciones efectivas. Usar crédito no crea un nuevo cobro. Una reversión restaura sus aplicaciones y conserva el movimiento original; no representa una devolución bancaria.

Recuperación: conservar todas las tablas y movimientos. `ACCOUNT_WRITES_ENABLED=false` pausa nuevos registros financieros, avisos, ajustes de cargos y entregas, manteniendo las consultas. Corregir y publicar código compatible con el registro nuevo; no volver a una versión que ignore reversiones o crédito, ni restaurar D1 como reversión rutinaria. La migración es compatible con el Worker anterior mientras se realiza el despliegue.

Publicación comprobada el 11/12/2026: Worker `23399f5b-d7d7-4469-8dfc-c52bc5975be3`, bundle `5b5c0db7d048e8f2`; migración 0007 aplicada, sin migraciones pendientes. Punto de recuperación previo: `00000cb3-00000004-0000513e-44dc82c188e4dcdcb105a7c695805595`; Worker anterior `b6548ce9-01d0-467d-8620-6ad1fd448d19`, referencia histórica, no reversión automática segura después de usar la cuenta nueva.

Validación: 125 pruebas del Worker y una de aislamiento del tema aprobadas. Incluye D1/Workers nativo, reparto exacto, crédito, comprobantes privados, aprobación única, corrección, contingencia del dólar, CAS concurrente y reversión completa del lote ante cambios en pedidos. Dos recorridos de interfaz adicionales cubren informe de pago con adjunto, aprobación administrativa, tarjeta de saldo, cancelación de varios pedidos y casilla de envío abonado. Las 18 pruebas de interfaz se repitieron sobre el artefacto final tras fijar visualmente ARS para envío y USD para descuento. CSS sin advertencias; JavaScript/CSS públicos comparados exactamente y versión nueva referenciada por Shopify; API de cuenta sin autenticar rechazada en ambos roles. No se crearon pagos o pedidos de prueba en producción. La revisión visual autenticada continúa pendiente del acceso al navegador de Shopify; las pruebas de interfaz usan servicios y clientes simulados.

### Resumen lateral del cliente — 11/12/2026

Publicado el ajuste de [Tu selección](../../docs/diseno.md#resumen-de-cotización-rápida-del-cliente--11122026) según la captura del propietario. El resumen se recalcula al cambiar cantidades, conserva los escalones por producto y consulta mediante `/catalog?ids=…` las variantes seleccionadas que no estén en el catálogo visible al restaurar la sesión. La consulta conserva la validación de IDs y la restricción a productos activos y publicados. El servidor sigue verificando precio, tasa y disponibilidad al revisar la solicitud.

Refinamiento posterior de la misma fecha publicado: encabezado Subtotal, selector y botón de papelera alineados en una línea con hover rojo del icono, y SKU en lugar del nombre en el resumen. Se actualizaron las pruebas existentes de filas y selección; la consulta y los cálculos no cambian.

Validación: 109 pruebas del Worker compilado y una de aislamiento del tema aprobadas; CSS compilado sin advertencias. Se verificaron cantidades, escalones compartidos por variantes, filtros, selección restaurada, productos no disponibles y redondeo ARS idéntico al servidor. JavaScript y CSS públicos comparados exactamente con el artefacto probado; Shopify referencia `c8001d4d6a247e26`. No se crearon operaciones de prueba reales. La revisión visual autenticada de esta tarjeta queda PENDIENTE; el navegador de revisión sigue esperando el inicio de sesión solicitado anteriormente.

La recuperación de este refinamiento anterior queda sustituida por el procedimiento de Estado de cuenta de este README. Después de registrar cobros nuevos no volver a Workers que ignoren recibos, crédito o reversiones.

El administrador incluye Inicio, Operaciones, Clientes, Pagos y Ajustes. La sección independiente Catálogo se retiró por instrucción del usuario; la selección de productos continúa dentro de Nueva solicitud y Cotización rápida. El cliente incluye Dashboard, Mis pedidos, Cotización rápida y Mi perfil dentro de Dawn. Se utilizan productos y clientes reales de Shopify; nunca se cargan los ejemplos ni el acceso simulado del prototipo en producción.

### Refinamiento de interfaz — 09/12/2026

Logo e iconos de caja sustituidos por el diseño con cinta superior; eliminada la fila Inicio / Mi cuenta del cliente. Todos los buscadores y el filtro de estado de gestión se aplican automáticamente, sin botones Buscar. La decisión visual se mantiene en [Diseño](../../docs/diseno.md#refinamiento-de-interacción--09122026).

La cotización rápida del cliente consulta todas las colecciones publicadas mediante `/collections`, excluye Catálogo y combina el buscador con el filtro nativo de variantes por colección. Se mantienen los filtros al paginar y las cantidades al cambiar de colección. Tipografía normal fuera de los títulos y textos retirados según Diseño. Verificación visual local en escritorio y 375 px: textos de apoyo en peso 400 y títulos en 650, sin desborde horizontal. Recursos publicados comparados exactamente y nueva API sin autenticación rechazada con 401.

Último refinamiento de los filtros: tamaño según texto, letra de 12 px y estados hover/seleccionado según [Diseño](../../docs/diseno.md#refinamiento-de-interacción--09122026). La versión de los recursos incluye los estilos para renovar la caché también en cambios solo de CSS. Validación de este ajuste: 18 pruebas de gestión y cliente sobre el artefacto de Wrangler, revisión visual y comparación exacta del CSS publicado.

Corrección de compatibilidad posterior, 09/12/2026: la comprobación anterior de la app aislada no detectó que el tema añadía `theme-button-managed` y anulaba colores y tamaño. Se corrigió `assets/theme-button-icons.js` en el tema activo para excluir `.cbx-management`, sin nuevo despliegue del Worker. Verificado hover sin seleccionar y estado seleccionado con los recursos publicados del tema; prueba de regresión para carga inicial y DOM regenerado. [Respaldo y recuperación](../../docs/operacion.md#corrección-del-hover-de-la-cuenta--09122026).

### Tipografía de ambos paneles — 10/12/2026

Publicado el ajuste definido en [Diseño](../../docs/diseno.md#tipografía-compartida-de-los-paneles--10122026). La fuente compartida normaliza cuerpo, controles, celdas, estados y precios por producto. Validación de este ajuste: 18 pruebas de gestión y cliente sobre el artefacto de Wrangler y una prueba de compatibilidad del tema; revisión visual y de estilos computados en administrador y cliente, en escritorio y móvil. Se revisaron inicio, clientes, modal de edición, ajustes, perfil y cotización rápida con servicios simulados. En cliente se cargaron los recursos del tema. El CSS publicado se comparó exactamente con la fuente verificada y la página ya referencia su nueva versión.

Corrección posterior de la familia, 10/12/2026: **Roboto Regular 400** explícita, desde el archivo publicado de la tienda, con familia aislada Comprabox Roboto. El código anterior seguía pidiendo Inter; Dawn solo publicaba esa familia en peso 700. No bastaba con declarar peso 400. Ahora el cuerpo declara familia y peso con prioridad dentro de la app; los nombres de producto también quedan en 400. Se comprobó en ambos paneles simulados que la variante regular estaba cargada mediante FontFaceSet y que cuerpo, tablas, controles y formularios tenían peso 400. La prueba del cliente incluye las fuentes reales publicadas de Dawn y reglas tardías de negrita en un contenedor rte. Pasaron 18 pruebas del artefacto final; la prueba de aislamiento del tema también pasó. CSS publicado comparado exactamente.

**Verificación dentro de Shopify, 10/12/2026:** cliente comprobado en el navegador de revisión, en `comprabox.com.ar/apps/comprabox-quotes/account#/cotizar`: 10 filas de productos y 74 elementos de cuerpo con Roboto Regular cargada y peso 400; sin errores visibles ni personalización global del tema sobre los controles de la app. No se cambiaron cantidades ni se enviaron solicitudes. **Administrador PENDIENTE:** Shopify pide iniciar sesión en el navegador de revisión. Las ventanas existentes de Brave y Chrome no autorizaron el control; se deja la entrada administrativa preparada para intervención del propietario.

### Dashboard, vigencia y direcciones — 10/12/2026

Implementados los ocho ajustes solicitados por el propietario; criterios visuales en [Diseño](../../docs/diseno.md#panel-del-cliente-y-controles--10122026).

- Dashboard del cliente con contadores por estado sobre todas sus operaciones, grupos recientes y consulta de estados paginada en servidor. La API restringe tanto registros como contadores al propietario y aporta hora de referencia.
- Cuenta regresiva actualizada cada segundo desde `snapshot.due`; sin contador para solicitudes sin presupuesto ni plazo inventado para condiciones de entrega. No reinicia ni modifica la fecha guardada. Al vencer, actualiza la presentación y ofrece la recotización según las reglas existentes.
- Direcciones de entrega en `deliveryAddresses` dentro del metafield JSON de perfil existente `$app.quote_profile`, con validación en servidor, CSRF, identidad propietaria, bloqueo y control de versión. Agregar, editar, eliminar y marcar principal; editar otros datos desde formularios anteriores conserva las direcciones. Es el libro de direcciones de la app: no sustituye automáticamente el domicilio de pedidos ni el libro nativo de Shopify. No requiere migración ni scopes nuevos. Para revertir la interfaz, conservar la preservación de `deliveryAddresses` en `account-profile.mjs`.
- Filas del cliente con imagen, nombre, SKU, precio, menos/más, cantidad, quitar y total; conserva selección y escalones al cambiar cantidades o filtros. Se retira el texto unitario indicado. Botones sin pseudocontornos negros y refrescar naranja en ambos roles; Roboto vigente.

Validación: 106 pruebas del Worker y una de aislamiento del tema aprobadas; 25 pruebas de gestión y perfil repetidas sobre el artefacto final tras el último ajuste de CSS. Sintaxis CSS validada. JavaScript y CSS publicados comparados exactamente; Shopify referencia `fe95a6e50985a533`. Servicios y datos de prueba simulados, sin escribir direcciones u operaciones de prueba en producción. La revisión visual autenticada de esta actualización sigue pendiente del inicio de sesión solicitado en Shopify; no se afirma una validación visual de las pantallas nuevas dentro de esa sesión.

### Registro del negocio

- Nuevas solicitudes y presupuestos externos en `management_operations`; importes en centavos y moneda explícita, identificadores de variantes reales, contacto de la solicitud y vínculo de recotización.
- Publicar fija líneas, importes USD/ARS, tasa, fecha y vencimiento. La vigencia predeterminada es 24 horas corridas. Los términos de recepción se presentan como recepción del presupuesto; la condición de entrega vence al marcar Entregado.
- Revisar una publicación conserva sus versiones. No se revisan presupuestos ya confirmados o con pagos sin una nueva gestión.
- Confirmar comercialmente no cobra ni reinicia el vencimiento. El cliente confirma con su identidad y la versión actual.
- Pagos externos y crédito según [las reglas aprobadas de cuenta](../../docs/reglas-comerciales.md#estado-de-cuenta--decisiones-del-propietario-del-11122026). El registro distingue pago directo durante vigencia, cobro general al dólar vigente y comprobante pendiente de verificación. No ejecuta transferencias, checkout ni mutaciones financieras de Shopify.
- Preparación, entrega, notas y actores se guardan en servidor. La proyección del cliente excluye notas internas, referencias de pagos, actores administrativos y claves de deduplicación.
- Cada actualización exige la versión que se leyó y un identificador de acción. Los reintentos no duplican pagos ni solicitudes. Alias persistentes permiten recuperar también solicitudes idénticas enviadas con UUID distintos.
- La carga de solicitudes es paginada. Los contadores del inicio se consultan sobre todas las operaciones del propietario, no sobre la primera página.

### Catálogo y cambio

Las reglas comerciales están en `../../docs/reglas-comerciales.md`. Se usa el precio nativo de la variante en USD. Los recargos de cuarto y medio bulto se suman al precio según la cantidad y la caja del producto. Las cantidades de variantes de un mismo producto se agrupan para el mínimo de tres y el escalón; confirmar esta agrupación si se desea una política distinta por variante.

Bluelytics se consulta con caché D1 compartida de un minuto. Hasta una hora se muestra como tasa reciente; entre una y dos horas se utiliza la última tasa con aviso; después se usa el respaldo configurable de Ajustes. Sin tasa o respaldo disponible no se envía la solicitud y se conserva la selección. El respaldo arranca sin valor inventado. Los presupuestos publicados conservan su tasa.

### Acceso y compatibilidad

- App Home: `/admin`, App Bridge y token de sesión Shopify; cada API verifica firma, tienda, audiencia y vigencia y obtiene acceso online del personal. Se mantienen los scopes existentes. Modificar operaciones requiere permiso efectivo `write_draft_orders`; editar clientes requiere `write_customers`.
- Cuenta: `/apps/comprabox-quotes/account`, con App Proxy firmado y cliente autenticado. Mutaciones protegidas con prueba CSRF vinculada a tienda, cliente y vencimiento.
- Historial nativo: `/apps/comprabox-quotes/account/legacy`. Sus registros no se importan como operaciones nuevas. La compatibilidad de lectura no implica que las acciones nativas anteriores pasen a formar parte de la gestión externa.
- Carrito actual: `/proxy/drafts/prepare`, `/submit` y `/status` conservan su contrato. Las selecciones nuevas se registran externamente y aparecen en el nuevo panel. Las solicitudes nativas previas se consultan o reconcilian por su referencia; una preparación nativa antigua no se convierte silenciosamente.
- `MANAGEMENT_ENABLED=true` habilita la nueva cuenta y el adaptador del carrito. Desactivarlo restaura las rutas anteriores sin borrar operaciones externas. Para detener nuevas solicitudes de cualquier flujo, usar el interruptor general `QUOTE_ENABLED=false` y mantener consultas.

### Publicación y recuperación

Desde `apps/quote-worker`:

```powershell
npm run build:client
node --test test/*.test.mjs
shopify app build --config shopify.app.toml
npx wrangler deploy --dry-run --outdir .wrangler/build-management
npx wrangler d1 migrations apply comprabox-cotizaciones-db --remote
npx wrangler deploy --keep-vars
shopify app deploy --config shopify.app.toml --version comprabox-gestion-12 --allow-updates --no-input
```

La migración 0006 es aditiva y no modifica tablas nativas anteriores. Antes de publicarla se consultó el bookmark D1 `00000a40-00000000-0000513c-41c62594602ca3b3fe65350aac74b654` y la versión del Worker `0e977e79-5a21-4339-b406-27218e33a74b` para recuperación. No restaurar toda la base como reversión rutinaria: podría eliminar operaciones posteriores. Conservar tablas nuevas y revertir código/flag cuando sea necesario.

La tabla de preparaciones del carrito contiene datos transitorios y requiere retención operativa. No borrar operaciones ni pagos para corregir un incidente: preservar auditoría y definir la conciliación con el propietario. Las copias históricas y el prototipo permanecen sin modificación.

Validación de la incorporación de colecciones: 99 pruebas aprobadas contra el artefacto final de Wrangler, incluidas búsquedas automáticas, colecciones paginadas, conservación de cantidades y respuestas fuera de orden. Bundle publicado `fe95a6e50985a533`, comprobado por comparación exacta del recurso público. Revisión visual local de los dos paneles con Shopify simulado. Navegador con Shopify simulado: creación y revisión, publicación y vista del cliente. No se ejecutan cobros ni se envían correos de prueba. La aceptación real de sesiones y la respuesta del catálogo se comprueban por separado.

Referencias técnicas: [App Bridge y token exchange](https://shopify.dev/docs/apps/build/authentication-authorization/implement-token-exchange), [ID Token API](https://shopify.dev/docs/api/app-home/latest/apis/authentication-and-data/id-token-api), [productVariants y filtro collection](https://shopify.dev/docs/api/admin-graphql/latest/queries/productVariants), [colecciones y paginación](https://shopify.dev/docs/api/admin-graphql/latest/queries/collections).

## Historial anterior — no usar como especificación de la gestión externa

Las secciones siguientes conservan las versiones previas y sus verificaciones fechadas. Sus referencias a versión activa, pedidos, borradores o despliegues corresponden a esas etapas.

# Comprabox: pedidos de cotización y perfil de cliente

## Versión 11: confirmación comercial sin cobro

En Shopify: Borradores → abrir la solicitud → Más acciones → Enviar presupuesto
Comprabox → **Confirmar cotización sin cobrar**. Guarda el estado comercial en
`comprabox.commercial_status` y añade `CBX_CONFIRMADO` al borrador. Si ya hay un
pedido vinculado también sincroniza su etiqueta. Solo retira las otras etiquetas
de seguimiento administradas por la app; conserva todas las del comerciante.
Los estados alternativos usan `CBX_EN_REVISION`, `CBX_FINALIZADO` y
`CBX_CANCELADO`. Un fallo de etiquetas deja el estado guardado y muestra un aviso
para reintentar la sincronización.

El panel del cliente muestra “Confirmado comercialmente” y permite filtrar las
solicitudes cargadas por pendientes o confirmadas. El vencimiento del presupuesto
y el estado real de pago se mantienen separados. Confirmar no publica un importe
ni inicia las 24 horas: esa vigencia sigue empezando al publicar el presupuesto.
La confirmación tampoco completa el borrador, crea pedidos, registra pagos ni
envía facturas. Sigue en **Borradores**, donde se puede filtrar `CBX_CONFIRMADO`;
no aparece como nuevo pedido en la tabla nativa de Pedidos mientras Shopify
mantenga el bloqueo `dormant shop`. El flujo USD/ARS de versión 10 se conserva.

Dawn dirige el acceso del carrito al panel propio y la confirmación del envío
explica que el pago se coordina por WhatsApp. Se verificaron por descarga y hash
los tres archivos publicados en los temas activo y de desarrollo.

Prueba real del 30/11/2026 exclusivamente sobre **#D14**, marcado
`PRUEBA_TECNICA`: metacampo y etiqueta guardados, etiqueta técnica conservada,
estado confirmado recuperado por la API del panel, moneda USD y sin conversión
a pedido. La prueba ejecutó el servicio contra Shopify y D1; no simuló una sesión
interactiva del personal. La vista previa temporal fue detenida y retirada.

App activa: [comprabox-cotizaciones-11](https://dev.shopify.com/dashboard/228764215/apps/451573645313/versions/1273203294209).
Worker `0e977e79-5a21-4339-b406-27218e33a74b`. Pasaron 81 pruebas del servicio,
13 del tema y 13 del panel/API contra el artefacto de Wrangler. Theme Check:
0 errores y 14 advertencias existentes. Las versiones siguientes son históricas.

## Flujo vigente — versión 10: ambos registros al enviar

La última instrucción del usuario reemplaza el momento de creación de la versión
9. Una solicitud nueva crea el borrador USD y solicita inmediatamente el pedido
PENDING en ARS, con el mismo cliente, productos y cantidades. El panel conserva
una sola solicitud con ambas referencias. Publicar posteriormente verifica el
vínculo y no crea otro pedido. Siguen desactivados checkout, transacciones,
recibos e inventario. Flag adicional: `QUOTE_ARS_ON_SUBMIT=true`.

El tipo de cambio y la estimación se fijan en la revisión aceptada del envío.
Se comprueba la identidad firmada y que el borrador nativo coincida antes de
crear su pedido ARS. Una respuesta incierta se reconcilia sin repetir creación;
un rechazo definitivo no se reintenta al consultar estado. El personal puede
revisarlo y reintentar desde la gestión del presupuesto. Las solicitudes
históricas no se convierten automáticamente al leerlas. La publicación sigue
iniciando la vigencia comercial; crear el pedido no inicia por sí solo ese plazo.

Prueba real autorizada, etiquetada `PRUEBA_TECNICA`: se creó **#D14 en USD 8,00**
para una unidad. El pedido equivalente **ARS 13.440,00**, con dólar 1680, fue
rechazado por Shopify con `Can't create orders for a dormant shop.` No existe ID
de pedido ARS para esa prueba. Al consultar estado se recuperó #D14 sin duplicar
ni repetir el rechazo. Se conserva este borrador de prueba; no se cobró ni se
envió correo. La vista previa temporal fue detenida y su archivo retirado.

Publicación: [comprabox-cotizaciones-10](https://dev.shopify.com/dashboard/228764215/apps/451573645313/versions/1273083199489),
Worker `71d81abf-a222-45fe-9afd-f74d11377444`. Confirmación del tema activo y de
desarrollo actualizada en `assets/draft-submit.js`. Pasaron 77 pruebas del servicio,
7 del envío del tema y 12 del panel/API contra el artefacto de Wrangler.
La creación del segundo registro sigue limitada por el rechazo real de Shopify;
no se muestra como creada cuando solo se confirmó el borrador USD.

La sección de versión 9 y las siguientes describen el historial anterior.

## Flujo vigente — versión 9: borrador USD y pedido ARS tras revisión

El cliente envía su solicitud y crea únicamente un borrador nativo en USD.
Comprabox revisa precios y cantidades en ese borrador. Desde Más acciones →
Enviar presupuesto Comprabox → Publicar presupuesto, se congela el dólar blue
y se intenta crear un pedido nativo PENDING en ARS con los valores aprobados.
El borrador permanece en USD y ambos registros aparecen en una misma tarjeta
del panel. No se completa el borrador, no se abre checkout y no se cobran pagos.

Flags: `QUOTE_REQUEST_KIND=draft`, `QUOTE_ARS_ON_PUBLISH=true`. La migración
aditiva `0005_reviewed_orders.sql` guarda el vínculo y los estados de creación.
Los importes se toman de Shopify después de la revisión, sin sustituirlos por
precios nuevos del catálogo. El total ARS coincide con el presupuesto publicado;
los cargos o descuentos globales se representan como ajustes explícitos. Esta
representación conserva el total, no replica un desglose fiscal de impuestos.

Un rechazo de Shopify conserva el borrador y el presupuesto publicado, con aviso
al personal. Reintentar no reinicia el vencimiento ni crea otro borrador. Ante
una respuesta incierta se reconcilia el pedido por su referencia y cliente antes
de cualquier nueva creación. Si ya existe un pedido ARS y luego se modifica el
presupuesto, se advierte la diferencia para revisión manual: no se duplica el
pedido ni se sobrescriben sus precios automáticamente. Los envíos antiguos que
todavía no crearon pedido no pueden omitir esta revisión; los inciertos siguen
reconciliándose. Se mantienen permisos de personal antes de usar acceso offline
para `orderCreate`.

App activa: [comprabox-cotizaciones-9](https://dev.shopify.com/dashboard/228764215/apps/451573645313/versions/1273005211649).
Worker: `e9594b42-d363-40bc-8d9d-ac651d296763`. Pasaron 72 pruebas del servicio;
12 comprobaciones del panel/API también se ejecutaron contra el paquete de
Wrangler. Las cuatro extensiones compilaron y se publicaron. La comprobación con
datos reales devolvió cuenta HTTP 200, cinco solicitudes visibles, borrador USD
y preparación del pedido ARS/PENDING, sin crear pedidos ni publicar presupuestos
reales de prueba. El rechazo `dormant shop` observado antes sigue siendo una
limitación externa, que la nueva versión informa y no intenta eludir.

Las secciones siguientes conservan el historial de cambios y diagnósticos.

## Bloqueo de producción confirmado — 30/11/2026

Después de que el usuario pagara la factura, se probaron realmente el formato
anterior de pedidos (ARS) y el actual (USD), ambos con `test:true`, sin recibos
ni movimientos de inventario. Shopify rechazó ambos con `dormant shop`; no se
crearon pedidos. La API sigue informando plan **Pause and Build** y permiso
`write_orders`. No se cambió el plan. La comparación real y sus límites están
documentados en [pruebas después del pago](../../docs/draft-quotes.md).

Worker actual: `8645e486-ef6e-4531-a167-cf64b0cbb15d`. El rechazo se explica en
español con código `SHOP_DORMANT` en ambas rutas. Se conserva el carrito y se
mantienen las mejoras del panel. Pasaron 62 pruebas del servicio y las 11 del
panel/API contra el paquete final de Wrangler. El generador también evita el
ciclo de recompilación que ocurría al reescribir archivos idénticos.

La respuesta real de Shopify al enviar una cotización nueva es
`Can't create orders for a dormant shop.` La app está conectada y el permiso
efectivo fue verificado (`ordersReady:true`). El flujo anterior de la versión 3
y el actual usan `orderCreate` con PENDING; volver a publicar la versión de app
no restaura el código del Worker ni elimina el estado inactivo de la tienda.
La creación nativa sigue bloqueada por Shopify hasta resolver ese estado/plan.
No se cambió el plan ni se creó un pedido real de prueba. Detalle y evidencias
en [diagnóstico confirmado](../../docs/draft-quotes.md).

## Panel propio de cliente — versión 8

Cuenta pública: `/apps/comprabox-quotes/account`, servida por el App Proxy de
esta misma app. El Worker contiene página, estilos, JavaScript, edición
unificada del perfil y consulta de pedidos y borradores. No depende del editor de cuentas
nativas. El tema solo enlaza el panel y el carrito envía solicitudes en USD.

El panel permite ver presupuestos, comunicarse por WhatsApp y recotizar. El
perfil guarda nombres y datos comerciales en Shopify; el cambio de email sigue
requiriendo su verificación nativa. `0004_account_profile.sql` agrega únicamente
un bloqueo de guardados simultáneos; la información comercial permanece en
Shopify. Las mutaciones usan propietario autenticado, prueba CSRF y versión.

Con `QUOTE_REQUEST_KIND=order`, las nuevas solicitudes crean pedidos nativos en
USD con `financialStatus: PENDING` mediante `orderCreate`. Se conservan la revisión
de precios, el aviso de stock cero, la asociación al cliente y la idempotencia.
No se crean transacciones ni se envían recibos. El pago se coordina externamente.
`Recotizar` sigue creando un nuevo borrador, con cantidades y precios vigentes.
Las solicitudes que ya estaban preparadas conservan su tipo original.

Con `QUOTE_COMMERCIAL_ONLY=true`, la acción administrativa publica vigencias y
cotizaciones en metacampos, sin términos nativos de pago ni operaciones de cobro.
`delivery: panel` no envía facturas; `QUOTE_EMAILS_READY=false` mantiene el correo
desactivado. `ORDER_REQUESTS_ENABLED=true` habilita los pedidos pendientes.
El panel también consulta los pedidos del flujo anterior en `quote_orders` y
respeta su moneda original. Seguimiento comercial Finalizado/Cancelado
detiene la recotización sin registrar pagos. No se modificaron permisos ni plan.

App **comprabox-cotizaciones-8**, Worker
`8645e486-ef6e-4531-a167-cf64b0cbb15d`. Tema activo y desarrollo actualizados
únicamente en `assets/draft-submit.js`; hash remoto del tema activo verificado.
Pruebas actuales: 62 del Worker/panel y 44 del tema. Once del panel/API pasaron
también contra el artefacto exacto de Wrangler. Con sesión real se verificaron
el perfil, los borradores y los pedidos anteriores #1006/#1007 en ARS. Falta la
creación de un pedido real con esta versión; no se hicieron escrituras ni envíos
reales de prueba, y no se da por garantizada la admisión de pedidos por el plan.
Consultar [operación y estado](../../docs/draft-quotes.md).

Corrección del panel estático (30/11/2026): el navegador ahora recibe un bundle
autónomo generado por `npm run build:client`. No se serializan funciones después
de compilar el Worker: eso perdía el helper `__name` de Wrangler e interrumpía la
inicialización. Wrangler y `npm test` regeneran el bundle automáticamente; su
hash versiona la URL para reemplazar el JavaScript anterior en caché. No editar
`src/generated/account-client.mjs` manualmente. Actualizar reintenta perfil y
solicitudes. La navegación activa la vista directamente al pulsar cada enlace.
Once pruebas del panel/API también pasaron contra el archivo exacto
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

## Corrección de permisos del panel — 09/12/2026

El control de lectura de clientes acepta `read_customers` o `write_customers`, ya que Shopify incluye lectura en escritura. Se normalizan espacios al interpretar los scopes online. Se mantienen la sesión online del personal y las restricciones de escritura; no se ampliaron permisos ni se cambió la instalación.

Publicado Worker `ef8d6e6e-b930-4ac4-9fcf-03f0a3daea05`. Pasaron 45 pruebas relacionadas y 7 contra el artefacto de Wrangler. El usuario aportó una captura de sesión real; la comprobación posterior a la corrección queda pendiente de recargar el panel.

## Navegación simplificada — 09/12/2026

Se retiraron Catálogo de ambos paneles y Solicitudes anteriores de la navegación del cliente. La ruta independiente `#/catalogo` ya no abre una sección del panel. La consulta histórica de datos se conserva en servidor, fuera de la navegación. Actualizar se presenta como un botón con icono SVG de refrescar, título y etiqueta accesible en ambos paneles. La carga de productos sigue disponible para preparar solicitudes.

## Ajuste visual a los prototipos — 09/12/2026

Se adaptaron la barra lateral, el buscador, las métricas con iconos, las proporciones, colores y tamaños del administrador. En el cliente se incorporaron pestañas subrayadas, bienvenida mayorista, tarjetas en dos columnas, filtros agrupados y Cotización rápida en lista con resumen lateral. La barra inferior móvil es compacta. Se mantienen las funciones actuales y las secciones retiradas.

Verificación con datos simulados en navegador de escritorio y a 375 px, sin desbordamiento horizontal en Cotización rápida; nueve pruebas de gestión e interacción aprobadas. Los tokens visuales y la referencia aprobada se documentan en `../../docs/diseno.md`.

## Confirmación del carrito con varios productos — 09/12/2026

El carrito quedaba en «La solicitud está en proceso» porque su contrato de éxito exige artifactId y el adaptador externo solo devolvía reference. Se devuelve ahora artifactId con prefijo comprabox:operation, sin fingir un ID nativo Shopify, tanto al enviar como al recuperar estado o un alias deduplicado. También se transmite stockAccepted después de la aceptación explícita del aviso, evitando un ciclo de revisión para productos sin existencias.

Publicado Worker 86f78cbf-941e-4ef9-9ad7-fab5ebdb3a7f y únicamente assets/draft-submit.js en el tema activo 192174981432. Se conservó respaldo previo y se verificó la descarga posterior contra el archivo probado. Diez pruebas de gestión/panel compilado y siete del carrito aprobadas; se agregó envío de tres productos diferentes en una sola solicitud. Las pruebas no crearon operaciones reales. Un envío anterior se recupera con el mismo identificador, sin borrar la selección ni el almacenamiento del navegador.

## Rótulos y hover — 09/12/2026

Aplicado el refinamiento definido en [Diseño](../../docs/diseno.md#refinamiento-de-interacción--09122026). Publicado Worker `d472796b-bae9-4ca1-82c6-8a938b32c1f9`. Tres pruebas de interacción aprobadas sobre el artefacto de Wrangler; JavaScript y CSS publicados comprobados. No hubo cambios de datos ni configuración comercial.
