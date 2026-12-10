# Comprabox — estado actual y alcance

Actualización: 2026-12-09. Responsable de validación comercial: propietario de Comprabox (nombre a completar).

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
| 2026-12-09 | Usar la última tasa con aviso entre una y dos horas sin actualización; luego, respaldo configurable. | Respuesta explícita del usuario a la ambigüedad de COM-016. |

## Verificación de esta implementación

- 90 pruebas locales aprobadas; 15 comprobaciones adicionales contra el artefacto exacto generado por Wrangler.
- Compilación de las cuatro extensiones Shopify y del Worker correctas.
- Navegador local: selección, aviso de stock cero, solicitud, publicación y consulta en ambos paneles, con Shopify simulado.
- No se registraron pagos ni operaciones de prueba reales durante esas verificaciones.
- Publicada `comprabox-gestion-12`; Worker `d472796b-bae9-4ca1-82c6-8a938b32c1f9` y migración 0006 aplicada. Las rutas públicas y el rechazo de accesos sin autenticar se verificaron en remoto.
- La entrada de Shopify solicita iniciar sesión en el navegador. La aceptación con personal/cliente y la carga del catálogo real siguen pendientes. Detalles y límites en el README de la app.
