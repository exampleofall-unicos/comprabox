# Comprabox — operación del tema

Actualización: 2026-12-09. Alcance principal: tema Dawn y documentación. La operación y el despliegue de comprabox-cotizaciones se documentan en [el README del Worker](../apps/quote-worker/README.md).

## Antes de modificar

1. Consultar `AGENTS.md`, [estado actual](estado-actual.md) y el documento especializado.
2. Revisar `git status --short` y conservar los cambios existentes ajenos a la tarea.
3. Identificar plantillas, secciones, snippets y assets que utilizan el comportamiento afectado.
4. Separar configuración local de estado remoto. No asumir el tema activo a partir de identificadores históricos.

## Verificación proporcional al cambio

| Cambio | Comprobación |
| --- | --- |
| Solo Markdown | Rutas y enlaces locales, coherencia entre documentos y ausencia de reglas duplicadas. No requiere ejecutar pruebas de la app. |
| Liquid, schema o plantillas | `shopify theme check` desde la raíz y revisión del editor cuando se disponga del tema remoto. |
| JavaScript del tema | `node --check <archivo>` y pruebas pertinentes ya existentes en `tests/`. Revisar en navegador los recorridos afectados. |
| Interfaz | Comprobar tamaños móviles y escritorio, teclado y estados vacíos o de error relacionados con el cambio. |
| Precios o cantidades | Ejemplos aprobados, límites de tramos y consistencia entre las pantallas afectadas. |

## Publicación y recuperación

- Una tarea documental no autoriza subidas ni cambios en Shopify.
- Antes de una publicación encargada, identificar tienda y tema por sus datos verificados, respaldar los archivos afectados y conservar ajustes del comerciante.
- Registrar archivos publicados, fecha, resultado y forma de restaurarlos. No subir configuraciones locales completas sin revisar diferencias remotas.
- No cambiar plan, checkout, inventario ni integraciones como parte incidental de una tarea del tema.
- Registrar el estado remoto comprobado en `estado-actual.md`, sin copiar secretos ni información personal.

## Corrección del hover de la cuenta — 09/12/2026

Se verificó en Shopify que `Copia de Respaldo` (`192174981432`) era el tema activo de `garsci-jy.myshopify.com`. Se publicó únicamente `assets/theme-button-icons.js` para excluir `.cbx-management` de la personalización global del tema. El script anterior imponía colores y tamaño mediante la clase `theme-button-managed`, anulando los estados de la app.

Respaldo previo comprobado: `.wrangler/hover-theme-backup/assets/theme-button-icons.js`. Para restaurar exclusivamente ese archivo, ejecutar desde la raíz `shopify theme push --store garsci-jy.myshopify.com --theme 192174981432 --path .wrangler/hover-theme-backup --only assets/theme-button-icons.js --allow-live --nodelete`, después de volver a verificar el tema activo.

Comprobaciones: sintaxis JavaScript, prueba de exclusión con carga inicial y actualizaciones del DOM, y reproducción en navegador con los recursos públicos del tema. La prueba de contraste conserva la personalización de un botón externo a la app. No se cambiaron ajustes del comerciante ni datos de negocio.

## Mantenimiento documental

- Actualizar el archivo responsable de cada regla; en los demás, usar enlaces.
- Registrar decisiones de alcance en `estado-actual.md` con fecha y motivo.
- Usar PENDIENTE para lo no decidido y OBSERVADA para un hecho del código que todavía no aprobó el negocio.
- Mantener los antecedentes fuera de la lectura habitual. El archivo histórico no es una lista de instrucciones ejecutables.
