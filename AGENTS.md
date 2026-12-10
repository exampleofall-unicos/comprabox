# Comprabox — instrucciones del proyecto

## Base de trabajo
- Leer `README.md` y `docs/estado-actual.md` al iniciar una tarea.
- Shopify mantiene el catálogo de productos y aloja el tema Dawn. El plan informado por el propietario es Pause and Build.
- La gestión externa y los paneles de cotización se implementan en `apps/quote-worker/`, según la autorización del usuario del 2026-12-09 y `docs/estado-actual.md`. No ampliar su alcance por anticipado.
- El código y las integraciones anteriores siguen presentes. Un cambio de documentación no los desactiva ni demuestra que funcionen en producción.

## Lectura según la tarea
- Precios, cantidades, stock y condiciones: `docs/reglas-comerciales.md`.
- Interfaz, textos y responsive: `docs/diseno.md`.
- Pruebas, publicación y recuperación: `docs/operacion.md`.
- `docs/historial-documentacion.md` es consulta histórica, no requisitos vigentes. Leerlo solo para investigar antecedentes concretos.
- No cargar documentación de `apps/` o `prototypes/` para tareas del tema. Consultarla únicamente si el encargo incluye esos componentes o exige revisar una dependencia existente.

## Reglas técnicas
- Seguir convenciones Online Store 2.0 y mantener compatibilidad con el editor del tema.
- Preservar IDs de ajustes, bloques y configuración del comerciante.
- Preferir snippets pequeños y reutilizables; evitar duplicar lógica.
- Inspeccionar los usos de cada archivo antes de modificarlo. El sufijo `-co` identifica componentes existentes y no exige duplicar todo cambio futuro.
- Conservar cambios locales ajenos al encargo. No modificar integraciones, eliminar código ni publicar como consecuencia de una limpieza documental.
- No introducir librerías, infraestructura ni modificaciones comerciales sin necesidad para el encargo.

## Precisión y mantenimiento
- Distinguir decisión aprobada, comportamiento observado en código y comprobación remota fechada.
- No convertir un valor del código en una política comercial aprobada.
- Marcar PENDIENTE lo no definido; no inventar porcentajes, mínimos, fuentes de datos ni promesas comerciales.
- No confundir selección, solicitud, presupuesto, confirmación comercial y pago.
- La instrucción actual del usuario puede sustituir decisiones anteriores; actualizar el documento responsable y registrar fecha y motivo.
- Mantener una sola fuente por regla; enlazarla desde otros documentos.
- Verificar lo afectado según `docs/operacion.md` y comunicar qué se comprobó y qué queda pendiente.
- No guardar secretos ni datos personales de clientes en documentación, código o resultados de herramientas.
