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
- Paleta de marca naranja `#f36b21`; acciones con naranja más oscuro para conservar contraste con texto blanco. Tipografía Inter con alternativas del sistema.
- Se conservan las eliminaciones de Catálogo y Solicitudes anteriores y el icono accesible de refrescar.
- Las cifras y productos provienen del servidor. No copiar datos ficticios, accesos de ejemplo ni cifras del prototipo al entorno real.

### Refinamiento de interacción — 09/12/2026

Por instrucción del usuario, el administrador omite los rótulos Espacio de trabajo y Gestión de Comprabox. Las acciones no se subrayan al pasar el puntero: se usan transiciones suaves de color y fondo y, en tarjetas y botones secundarios, bordes y sombras discretas. Se conserva el indicador de foco para teclado y la pestaña activa del cliente.
