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
