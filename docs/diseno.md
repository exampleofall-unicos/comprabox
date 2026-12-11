# Comprabox — diseño del tema

Actualización: 2026-12-04.

## Base de implementación

- Mantener controles editables desde Shopify y preservar IDs y configuración existentes.
- Reutilizar estilos y componentes del tema cuando resuelvan la necesidad.
- Comprobar móvil y escritorio, navegación por teclado, etiquetas de controles y reducción de movimiento cuando haya animaciones.
- Los textos comerciales y precios se rigen por [reglas-comerciales.md](reglas-comerciales.md); no definirlos nuevamente aquí.

## Evidencia que requiere validación visual

La auditoría anterior describe Archivo 600 para títulos, Roboto 400 para cuerpo y un ajuste global de botones de 15 px. Son observaciones de una configuración anterior, no una nueva aprobación visual. El inventario completo se conserva en [el historial documental](historial-documentacion.md#antecedente-auditoria-tipografica).

## Definiciones pendientes

| ID | Definir | Respuesta |
| --- | --- | --- |
| UI-01 | Logo y paleta oficial, indicando función de cada color. | PENDIENTE |
| UI-02 | Tipografías y tamaños de títulos, cuerpo, precios y botones. | PENDIENTE: verificar configuración actual y aprobar. |
| UI-03 | Página o captura de referencia para catálogo, producto y contacto actual. | PENDIENTE |
| UI-04 | Tono de textos, nombres de botones y mensajes de disponibilidad. | PENDIENTE |

No trasladar automáticamente al tema el diseño o los recorridos de los prototipos de gestión.

## Paneles de Comprabox — referencia aprobada el 09/12/2026

El usuario pidió adaptar ambas interfaces a los prototipos. Esta autorización corresponde a los paneles de la app; Dawn mantiene su encabezado y pie.

- Administrador: barra lateral de 222 px en escritorio, buscador superior, métricas con iconos y tonos por estado, tarjetas blancas, bordes suaves y fondo gris claro.
- Cliente: navegación con pestañas subrayadas, bienvenida mayorista, tarjetas de pedidos en dos columnas y filtros Todos / Pendientes / Confirmados.
- Cotización rápida: lista de productos y resumen lateral; en móvil, una columna y resumen inferior compacto.
- Paleta de marca naranja `#f36b21`; acciones con naranja más oscuro para conservar contraste con texto blanco. La tipografía vigente se define en [Tipografía compartida](#tipografía-compartida-de-los-paneles--10122026).
- Se conservan las eliminaciones de Catálogo y Solicitudes anteriores y el icono accesible de refrescar.
- Las cifras y productos provienen del servidor. No copiar datos ficticios, accesos de ejemplo ni cifras del prototipo al entorno real.

### Refinamiento de interacción — 09/12/2026

Por instrucción del usuario, el administrador omite los rótulos Espacio de trabajo y Gestión de Comprabox. Las acciones no se subrayan al pasar el puntero: se usan transiciones suaves de color y fondo y, en tarjetas y botones secundarios, bordes y sombras discretas. Se conserva el indicador de foco para teclado y la pestaña activa del cliente.

Por la siguiente revisión del usuario en la misma fecha:

- Sustituir el símbolo de cubo por una caja de envío con cinta superior, según la segunda imagen adjunta. El mismo SVG se utiliza en el logo y en los iconos de caja de ambos paneles.
- Omitir la fila Inicio / Mi cuenta del cliente; las pestañas quedan como primera navegación del panel.
- Aplicar automáticamente los filtros en ambos paneles, sin botones Buscar: texto tras 250 ms sin escribir y estado al cambiar la opción. Conservar el foco, las cantidades seleccionadas y el orden de las respuestas; una búsqueda anterior no puede sobrescribir la actual.

Último ajuste aprobado del cliente, 09/12/2026:

- Cotización rápida presenta Todas y un botón por colección publicada en la tienda, excluyendo Catálogo. Los nombres y pertenencias provienen de Shopify; combinar colección y texto y mantener ambos al cargar más productos.
- Refinamiento posterior de los filtros de colección: ancho natural según texto, sin ancho mínimo de Dawn; letra de 12 px y peso normal. Hover naranja suave; seleccionado con fondo naranja y texto blanco, y hover más oscuro. Mantener foco visible y permitir que los botones pasen a la siguiente línea.
- Compatibilidad observada y corregida el 09/12/2026: `assets/theme-button-icons.js` excluye `.cbx-management`. La personalización global de botones del tema no debe añadir colores, tamaños ni iconos a los controles de esta app. La validación visual debe incluir el script y los estilos del tema, además de los recursos de la app.
- Reservar la negrita para los títulos. Textos de apoyo, precios, navegación, botones y controles usan peso normal, incluso dentro de Dawn.
- Retirar la descripción bajo Cotización rápida, el texto repetido Disponibilidad sujeta a revisión de los productos y el pie de la app Comprabox · Precios sin impuestos. Envío y personalización se cotizan aparte. Se conserva el aviso específico de stock cero. Estos cambios de presentación no modifican las reglas comerciales.

### Tipografía compartida de los paneles — 10/12/2026

Instrucción del usuario: extender a administrador y cliente el cuerpo limpio y sin negritas mostrado en el prototipo. Sustituye el alcance anterior limitado al cliente; los filtros y textos retirados conservan su decisión vigente.

- Decisión posterior del usuario, 10/12/2026: cuerpo en **Roboto Regular 400**, sustituyendo Inter. Cargar explícitamente el archivo regular de la tienda en ambos roles con la familia aislada Comprabox Roboto; no depender de las variantes que Dawn haya cargado. La variante 700 da jerarquía a títulos, marca y cifras principales expresamente definidas en este documento.
- Cuerpo de 14 px y peso 400, interlineado 1,65. Tablas, formularios, botones, navegación, estados y textos secundarios usan peso normal; el énfasis se obtiene mediante tamaño, posición y color.
- Metadatos y ayudas de 12–13 px; nombres y precios por producto de 14 px en escritorio y 13 px en móvil. Los botones de colección mantienen sus 12 px y los estados visuales aprobados.
- Títulos de sección en peso 650; logotipo y cifras principales del tablero conservan su jerarquía. Los nombres de producto en las filas de cotización se presentan en peso normal.
- Verificar estilos computados y aspecto de ambos roles en escritorio, móvil, tablas y formularios. En cliente, cargar también el script y los estilos globales de Dawn para detectar interferencias.
- Comprobar además que la fuente 400 esté cargada mediante FontFaceSet. El cuerpo lleva familia y peso explícitos con prioridad limitada a `.cbx-management[data-role]`, para prevalecer sobre estilos de texto de Dawn. Conservar nombres de producto de las filas en peso 400 y evitar síntesis de negrita.
- La revisión local anterior solo contrastó peso y tamaño, sin cargar todas las declaraciones de fuentes de Dawn. La tienda publicaba Inter únicamente en peso 700; pedir Inter 400 podía utilizar esa cara disponible. La revisión de Roboto incluye las declaraciones reales de fuentes y una regla tardía de negrita en el contenedor de texto de Dawn.

### Panel del cliente y controles — 10/12/2026

Por instrucción del propietario:

- Ambos roles conservan Roboto de la tienda y el cuerpo en peso regular. Botones sin borde ni pseudocontornos negros; el foco de teclado se mantiene visible en naranja. Refrescar usa fondo naranja e icono blanco, también en administrador.
- Inicio del cliente se llama Dashboard; se conserva la ruta `/inicio` para los enlaces existentes. Presenta contadores globales del propietario y solicitudes recientes agrupadas por estado. Sus enlaces de estado consultan el servidor y paginan, incluyendo pedidos que no están en la primera página.
- Mis pedidos y el Dashboard muestran la vigencia del presupuesto publicado como cuenta regresiva. Se utiliza el vencimiento guardado y una referencia de hora del servidor; no se inicia ni reinicia al seleccionar productos, enviar una solicitud o abrir una pantalla. Los presupuestos con condición de entrega conservan esa condición; consultar [reglas comerciales](reglas-comerciales.md) y la implementación vigente.
- Mi perfil permite agregar, editar y eliminar direcciones de entrega, y elegir una principal. Campos: referencia, destinatario, calle y número, complemento, localidad, provincia/estado, código postal, país, teléfono e indicaciones. Se guardan en el perfil de la app, sin modificar automáticamente direcciones de pedidos existentes.
- Cotización rápida del cliente usa filas con imagen, nombre, variante/SKU, precio, cantidad con botones menos/más, acción de quitar de la selección y subtotal por fila, siguiendo la captura del carrito. Quitar lleva la cantidad a cero; el producto sigue disponible para volver a seleccionarlo. El texto Por unidad ARS · sin impuestos se retira de estas filas.
- Los cambios de cantidad y de colección conservan la selección. Los importes son estimados y se vuelven a validar al revisar; estos cambios no sustituyen reglas de mínimos, escalones, stock ni vigencia.

### Resumen de cotización rápida del cliente — 11/12/2026

Por la referencia visual adjunta del propietario, la columna derecha presenta una tarjeta blanca con borde suave, cabecera Tu selección e icono de bolsa. Lista cantidades, SKU y subtotal USD de cada selección (si falta el código, mostrar Sin SKU); separa el total estimado USD destacado, su equivalente ARS aproximado y Blue de referencia. Si se utiliza respaldo, la etiqueta debe indicarlo. El botón Revisar solicitud ocupa el ancho disponible y conserva el naranja de las acciones; debajo aparece El presupuesto final lo revisa Comprabox. No se realiza ningún pago en la web.

Los detalles usan Roboto Regular; el total principal usa 25 px y peso 700 según la imagen. Los importes se calculan con el catálogo real y los escalones vigentes, agrupando variantes del mismo producto. La conversión estimada respeta el redondeo por unidad del servidor. La revisión del servidor sigue siendo necesaria antes del envío.

La selección se actualiza con las cantidades y se conserva al filtrar o recargar, incluyendo productos fuera de la página visible del catálogo. Un producto que ya no pueda verificarse se indica como A revisar, sin presentar una suma parcial como total completo. Sin selección, se muestra el estado vacío y se deshabilita la revisión. En móvil se conserva el resumen inferior compacto con total, equivalente y botón. Este ajuste corresponde al cliente; el resumen administrativo conserva su presentación.

Refinamiento posterior del propietario, 11/12/2026: el encabezado de la lista de productos pasa de Total a Subtotal. El selector queda centrado verticalmente en cada fila, con la papelera como botón de icono a su derecha, sin salto de línea; el icono cambia a rojo al pasar el puntero y conserva foco visible para teclado. La identificación visible del resumen lateral utiliza el SKU en lugar del nombre. Referencia: primera fila de la captura adjunta.

### Estado de cuenta del cliente — 11/12/2026

Reglas comerciales en [COM-020 a COM-032](reglas-comerciales.md#estado-de-cuenta--decisiones-del-propietario-del-11122026).

El Dashboard incorpora Saldo pendiente / Saldo a favor, Pedidos con saldo y Pagos registrados. Sus enlaces abren Estado de cuenta, con deuda por pedido, crédito disponible, selección explícita de pedidos, movimientos y avisos pendientes. El saldo principal es USD; el equivalente ARS indica que es aproximado. Si conviven deuda y crédito sin aplicar, mostrar ambos y advertir que el crédito requiere aplicación, sin marcar pedidos como pagados por el mero neteo visual.

Mi perfil y el detalle de una cotización permiten informar pagos. El formulario acepta un comprobante privado y explica que informar no acredita. Comprabox dispone de revisión, descarga, acreditación y rechazo en Pagos y desde la cuenta del cliente. Las correcciones requieren motivo. El registro de un cobro general muestra que se utiliza el dólar vigente al acreditarlo; el pago directo de una cotización conserva su tasa durante la vigencia.

Finalizado y Pagado son indicadores independientes. Los cargos adicionales se presentan separados de los productos; envío conserva ARS y la casilla Envío abonado. El resumen se adapta a una columna en móvil, con tablas desplazables, controles etiquetados, Roboto regular y foco visible.
