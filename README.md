# Comprabox

Base documental revisada el 2026-12-09 (Argentina).

Shopify se utiliza para administrar productos, alojar Dawn e identificar clientes y personal. El propietario informa el plan Pause and Build. El usuario autorizó el 2026-12-09 integrar los prototipos administrativo y de cliente en `comprabox-cotizaciones`; las nuevas operaciones comerciales se guardan externamente en D1.

## Dónde editar cada tema

| Archivo | Responsabilidad |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Reglas de trabajo de la IA y del desarrollo. |
| [Estado actual](docs/estado-actual.md) | Alcance aprobado, observaciones del repositorio, decisiones y pendientes. |
| [Reglas comerciales](docs/reglas-comerciales.md) | Definiciones comerciales y preguntas que debe resolver el propietario. |
| [Diseño](docs/diseno.md) | Criterios de interfaz y decisiones visuales. |
| [Operación](docs/operacion.md) | Verificación, publicación y recuperación del tema. |
| [Gestión y paneles](apps/quote-worker/README.md) | Implementación, operación y estado de publicación de comprabox-cotizaciones. |
| [Historial documental](docs/historial-documentacion.md) | Antecedentes preservados; no establece el comportamiento futuro. |

## Cómo usar esta documentación

Leer las instrucciones y el estado actual; después, solo el documento relacionado con la tarea. Modificar una regla en su archivo responsable y enlazarla desde otros lugares. No copiar conversaciones enteras a los documentos de uso cotidiano.

Los prototipos permanecen como referencias visuales. Su almacenamiento local y sus datos ficticios no se utilizan en producción. El README del Worker distingue la implementación nueva de las versiones históricas.

## Cómo completar una definición

Indicar: identificador, estado (APROBADA / OBSERVADA / PENDIENTE), regla concreta, alcance, ejemplo y criterio de aceptación. Para reglas nuevas, añadir quién decidió y la fecha. Para observaciones, indicar archivo o comprobación y fecha.
