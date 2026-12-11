# Comprabox — estado actual y alcance

Actualización: 2026-12-11. Responsable de validación comercial: propietario de Comprabox (nombre a completar).

## Decisión de alcance aprobada

Fuente: instrucción del usuario del 2026-12-04.

- Shopify administra la carga de productos y aloja el tema Dawn presentado al público.
- El plan informado es Pause and Build. Este documento no acredita una comprobación remota del plan.
- Se utilizarán funciones nativas disponibles en ese plan; cada función adicional deberá comprobarse antes de prometerla.
- El usuario autorizó el 2026-12-09 integrar los prototipos administrativo y de cliente en `comprabox-cotizaciones`.
- El flujo nuevo registra solicitudes, versiones de presupuestos, confirmación comercial, pagos externos, notas y preparación en D1. No crea pedidos ni borradores nativos para esas operaciones.
- Shopify sigue aportando catálogo, precios nativos USD, identidad y perfiles. Los datos comerciales del cliente se guardan con los controles de permisos existentes.
- El recorrido del carrito existente se conecta al registro externo mediante el mismo contrato de revisión, envío y consulta de estado.
- Los registros nativos anteriores conservan su ruta de consulta; no se importan ni convierten automáticamente a operaciones externas.

## Observaciones del repositorio

Revisión local del 2026-12-04; no equivale a una auditoría de la tienda publicada.

| Área | Evidencia local | Interpretación |
| --- | --- | --- |
| Tema | `layout/`, `sections/`, `snippets/`, `templates/`, `assets/`, `config/` | Base Dawn con personalizaciones; conservar ajustes del comerciante. |
| Catálogo | `templates/collection.json`, `sections/main-collection-product-grid2.liquid` | Existe una grilla personalizada; verificar asignación y aspecto en remoto al trabajar sobre ella. |
| Producto | `sections/main-product-co.liquid` y plantillas de producto | Existen componentes Co; no asumir que todas las plantillas o productos usan el mismo recorrido. |
| Precios | `assets/quote-pricing.js`, `assets/order-calculator.js` | Conviven cálculos de distintas etapas. Deben inventariarse sus usos antes de unificarlos. |
| Solicitudes anteriores | `snippets/contact-quote-content.liquid`, `assets/draft-submit.js` | Continúan las referencias a un servicio externo. La nueva dirección comercial no las desactiva. |
| Gestión externa | `apps/quote-worker/src/management-*.mjs`, migración `0006_management.sql` | Paneles conectados a registros persistentes. Estado de publicación en el README del Worker. |
| Prototipos | `prototypes/` | Referencias visuales autorizadas, con datos ficticios y sin autenticación productiva. |

## Pendientes para cerrar la base

| ID | Definición | Estado |
| --- | --- | --- |
| BASE-01 | Dominio, identificador permanente de tienda y tema remoto de trabajo. | PENDIENTE: verificar en Shopify; el historial contiene identificadores de distintas etapas. |
| BASE-02 | Recorrido público actual que se debe conservar mientras se prepara la futura cotización. | PENDIENTE: enumerar páginas, botones y destino esperado. |
| BASE-03 | Funciones nativas adicionales que se quieren utilizar dentro del plan informado. | PENDIENTE: listar y comprobar disponibilidad. |
| BASE-04 | Quién valida reglas comerciales y quién autoriza publicaciones. | PENDIENTE. |

Las preguntas comerciales se mantienen exclusivamente en [reglas-comerciales.md](reglas-comerciales.md).

## Registro de decisiones

| Fecha | Decisión | Motivo / sustitución |
| --- | --- | --- |
| 2026-12-04 | Shopify como catálogo y alojamiento Dawn; control del negocio externo y cotización futura. | Sustituye el uso de los flujos históricos de la app como especificación para próximos desarrollos. No retira la implementación existente. |
| 2026-12-04 | Seis documentos activos y un archivo histórico. | Reducir lecturas, duplicaciones y confusión entre propuestas y hechos. |
| 2026-12-09 | Integrar los prototipos dentro de comprabox-cotizaciones. | Autoriza implementar ahora la gestión externa que antes estaba pospuesta. Las operaciones nuevas son externas; los datos nativos anteriores se conservan. |
| 2026-12-10 | Incorporar direcciones del perfil, Dashboard por estado, cuenta regresiva y filas de cotización según el carrito. | Instrucción explícita del propietario; conserva precios, mínimos y vencimientos vigentes. |
| 2026-12-11 | Implementar estado de cuenta y comprobantes según las respuestas del propietario. | Reparto igualitario confirmado; envío en ARS separado y casilla abonado. Reglas en COM-020 a COM-032. |
| 2026-12-11 | Adaptar Tu selección del cliente a la captura y refinar filas: SKU, subtotal, selector y papelera alineados. | Instrucción explícita del propietario; presentación estimada con revisión del servidor. Criterios en Diseño. |
| 2026-12-09 | Usar la última tasa con aviso entre una y dos horas sin actualización; luego, respaldo configurable. | Respuesta explícita del usuario a la ambigüedad de COM-016. |

## Estado de cuenta aprobado el 11/12/2026

El propietario autorizó avanzar con cuenta en USD, pagos generales, reparto en partes iguales, crédito, comprobantes sujetos a aprobación y finalización por entrega. Las decisiones vigentes y pendientes se mantienen exclusivamente en [COM-020 a COM-032](reglas-comerciales.md#estado-de-cuenta--decisiones-del-propietario-del-11122026). La incorporación utiliza una migración aditiva y conserva pagos y solicitudes existentes; no importa saldos anteriores al lanzamiento.

## Verificación de esta implementación

- 11/12/2026, estado de cuenta: publicada migración aditiva 0007 y Worker `23399f5b-d7d7-4469-8dfc-c52bc5975be3`. 125 pruebas del Worker y una del tema aprobadas, incluyendo D1 nativo, cobros distribuidos, crédito, aprobación de comprobantes y concurrencia. Bundle `5b5c0db7d048e8f2` y CSS públicos comparados exactamente; Shopify sirve la versión nueva y las rutas de cuenta rechazan accesos sin autenticación. Sin operaciones financieras de prueba en producción. Revisión visual autenticada PENDIENTE. Uso, límites y recuperación en el README de la app.

- 11/12/2026: publicados el resumen lateral y el refinamiento de filas del cliente según [Diseño](diseno.md#resumen-de-cotización-rápida-del-cliente--11122026). 109 pruebas del Worker compilado y una del tema aprobadas; CSS sin advertencias. Recursos públicos comparados exactamente y versión `c8001d4d6a247e26` referenciada por Shopify. La revisión visual autenticada de la tarjeta queda PENDIENTE del inicio de sesión solicitado anteriormente. Detalles de publicación y recuperación en el README de la app.

- 10/12/2026, actualización posterior: publicados Dashboard del cliente por estado, cuenta regresiva, direcciones del perfil y filas de cotización según carrito. 106 pruebas del Worker y una del tema aprobadas; 25 pruebas específicas sobre el artefacto final. Recursos publicados comparados y versión nueva servida por Shopify. La revisión visual autenticada de esta actualización continúa pendiente del inicio de sesión solicitado. Alcance en [Diseño](diseno.md#panel-del-cliente-y-controles--10122026) e implementación en el README de la app.

- 10/12/2026, corrección posterior: cuerpo en Roboto Regular 400 explícita en ambos roles, sustituyendo Inter. Archivo regular comprobado y cargado en navegador local; protección del cuerpo probada con fuentes de Dawn y reglas tardías de negrita. 18 pruebas de paneles finales aprobadas. Cliente verificado dentro de Shopify: 10 filas de productos y 74 elementos de cuerpo en Roboto Regular 400. Administrador PENDIENTE: pide inicio de sesión en el navegador de revisión; acceso a las ventanas existentes de Brave/Chrome no autorizado por permisos.

- 10/12/2026: tipografía compartida de administrador y cliente ajustada al prototipo. 18 pruebas de paneles y una de compatibilidad del tema aprobadas; revisión visual de escritorio, móvil, tablas y formularios con servicios simulados y recursos del tema. CSS publicado comparado con la fuente. Criterios en [Diseño](diseno.md#tipografía-compartida-de-los-paneles--10122026).

- Incorporación de colecciones: 99 pruebas aprobadas contra el artefacto exacto de Wrangler. Refinamiento posterior de botones: 18 pruebas de gestión y cliente aprobadas y CSS publicado comparado con la compilación final. Búsquedas automáticas, colecciones del cliente, tipografía y nuevo símbolo de caja documentados en [Diseño](diseno.md#refinamiento-de-interacción--09122026).
- Compilación de las cuatro extensiones Shopify y del Worker correctas.
- Navegador local: selección, aviso de stock cero, solicitud, publicación y consulta en ambos paneles, con Shopify simulado.
- No se registraron pagos ni operaciones de prueba reales durante esas verificaciones.
- Publicada `comprabox-gestion-12`; Worker `23399f5b-d7d7-4469-8dfc-c52bc5975be3` y migraciones 0006/0007 aplicadas. Las rutas públicas y el rechazo de accesos sin autenticar se verificaron en remoto.
- 09/12/2026: verificado el tema activo `Copia de Respaldo` (`192174981432`) y publicado únicamente `assets/theme-button-icons.js` para dejar los controles de la app fuera de la personalización global. Conflicto reproducido y hover comprobado en navegador con el script publicado. Respaldo y recuperación en [Operación](operacion.md#corrección-del-hover-de-la-cuenta--09122026).
- La entrada administrativa de Shopify solicita iniciar sesión en el navegador de revisión. La tipografía del cliente y la carga de 10 filas del catálogo se observaron en la tienda real el 10/12/2026; la aceptación de nuevas escrituras de negocio sigue pendiente. Detalles y límites en el README de la app.
