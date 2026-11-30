# Borradores y presupuestos de Comprabox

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

**Operación comercial:** las nuevas solicitudes crean borradores en USD y no
ventas finales. Desde Borradores → Más acciones → **Enviar presupuesto
Comprabox**, se abre la gestión del presupuesto. **Publicar presupuesto** lo
muestra en el panel y comienza su vigencia; por defecto son 24 horas corridas.
Las condiciones comerciales se guardan en `comprabox.budget`, sin escribir
condiciones nativas de pago ni convertir el borrador. El cliente se comunica
por WhatsApp desde su solicitud. La opción de correo está desactivada hasta
verificar las notificaciones nativas; publicar en el panel funciona sin ella.

La acción también permite seguimiento En gestión, Acordado, Finalizado o
Cancelado. Se guarda en `comprabox.commercial_status`; no equivale a registrar
un pago. Finalizado y Cancelado detienen la recotización y los avisos. Al vencer
un presupuesto publicado para el panel aparece el aviso en su tarjeta; no se
envía una factura de pago. Recotizar conserva las cantidades nativas más recientes,
usa los precios vigentes y requiere confirmar antes de crear otro borrador.
Solo se listan las solicitudes registradas por este flujo; los registros
históricos de otros flujos no se convierten ni se importan automáticamente.

App **comprabox-cotizaciones-8** publicada:
[versión](https://dev.shopify.com/dashboard/228764215/apps/451573645313/versions/1272804212737).
Worker `b34ee86f-b697-4498-968a-4428f5101fd2`; migración aditiva
`0004_account_profile.sql` aplicada. Flags: `ORDER_REQUESTS_ENABLED=false`,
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

Validación actual: 53 pruebas del Worker/panel aprobadas. Once pruebas del panel
y sus API se ejecutaron además contra el artefacto exacto de Wrangler. Incluyen
cliente y borrador nativos simulados, edición conjunta del perfil, actualización
de precios y cantidades, recuperación de errores y recotización; también prueban
la separación entre clientes y el rechazo de solicitudes no firmadas.

Las 43 pruebas del tema se aprobaron en la publicación anterior; el tema no cambió
en esta corrección. La revisión visual anterior, sobre código sin compilar y con
datos simulados, no había detectado el fallo de empaquetado. Esa revisión
headless con datos simulados cubrió 375, 768, 1024 y 1440 px sin desbordamiento
horizontal ni errores JavaScript. Las cuatro extensiones compilaron y Shopify
aceptó su publicación. Los once archivos del tema activo se descargaron después
de la subida y sus hashes coincidieron con los locales; no se subieron ajustes
del comerciante. Theme Check terminó sin errores y con 14 advertencias previas.
Las fechas usan la hora argentina y formato de
24 horas. La tienda sigue protegida por contraseña: el navegador llegó a
`/password`; el acceso HTTP automatizado encontró además la verificación de
conexión. Falta la prueba con sesión real del cliente para confirmar lectura y
guardado nativos y creación de un borrador en esta tienda. No se crearon
clientes, presupuestos de prueba, pagos ni correos reales durante esta revisión.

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
