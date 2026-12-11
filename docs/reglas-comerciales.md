# Comprabox — reglas comerciales

Actualización: 2026-12-11. Las preguntas siguientes no se consideran aprobadas por existir un valor equivalente en el código histórico.

## Reglas aprobadas

| ID | Regla | Fuente |
| --- | --- | --- |
| COM-001 | Shopify es la base de carga y administración de productos del tema. | Usuario, 2026-12-04. |
| COM-002 | La gestión se implementa externamente dentro de comprabox-cotizaciones, tomando los prototipos como referencia. | Usuario, 2026-12-09; sustituye el aplazamiento anterior. |

## Definiciones que debe completar el propietario

Completar la columna Respuesta. Se puede responder por etapas; no hace falta resolver el futuro sistema para trabajar en el catálogo.

| ID | Tema | Pregunta concreta | Respuesta / estado |
| --- | --- | --- | --- |
| COM-010 | Público | ¿Mayoristas, minoristas o ambos? ¿Qué puede ver cada uno? | Comprabox.com.ar es una web que funciona en forma de catálogo y cotización, enfocada en público mayorista; Todos tienen disponibilidad de acceso crando un usuario, las reglas de compra son mayoristas. |
| COM-011 | Precios visibles | ¿Mostrar precio unitario, precio desde, escalones, subtotal o solo consulta? ¿En USD, ARS o ambos? | La moneda de la tienda en Shopify es USD; dentro de comprabox utilizamos una cotización paralela que proviene de https://bluelytics.com.ar/ reconocida como "Dólar blue hoy VENTA"; La web mostrará el resultado de la multiplicación del precio de venta del dólar blue en argentina al valor del momento por el precio con la moneda de la tienda, ejemplo: Precio de producto 12 USD x 1.670 valor de venta del dólar blue actual = $20.040 Precio de producto mostrado en comprabox.com.ar; algunas secciones como las que muestran los productos individualmente mostrarán el precio escalonado según la cantidad seleccionada por el usuario. |
| COM-012 | Precio base | ¿Qué campo es la fuente del precio por variante? ¿Qué hacer si el metacampo USD falta o contradice el precio nativo? | El precio cargado por producto es el precio nativo, siempre deberá tomarse el precio nativo como campo fuente del precio. |
| COM-013 | Escalones | ¿Qué límites exactos definen cada tramo? ¿Se agrupan variantes o productos? ¿Se aplica un tramo a todas las unidades o se separan cajas y sobrantes? | Comprabox maneja un total de 3 rangos de precio, que son determinados por la cantidad de unidades dentro de la caja de cada producto, ejemplo producto con 30 unidades por caja: 1- 30 unidades en adelante se utiliza el precio de produto, el dato de campo base; 2- la mitad de caja es 15 unidades, entonces, desde las 15 hasta las 29 unidades se utiliza el precio de produto + custom.cargo_1_2_bulto, 3- la compra mínima es de 3 unidades por producto, entonces, desde 3 hasta 14 unidades se utiliza el precio de produto + custom.cargo_1_4_bulto. |
| COM-014 | Cantidades | ¿Existe mínimo por variante, producto o selección? ¿Se exigen múltiplos? ¿Cómo se redondea media caja impar? | Primer rango de precio: Igual o mayor que 3 “>= 3” Hasta “((REDONDEAR.MAS(custom.unidades_por_caja/2)) -1)”, y se mostrará el precio resultante de la siguiente fórmula: “(Precio+custom.cargo_1_4_bulto)*Valor USD"; Segundo rango de precio: Igual o mayor que “>= ((REDONDEAR.MAS(custom.unidades_por_caja/2))” Hasta “custom.unidades_por_caja -1”, y se mostrará el precio resultante de la siguiente fórmula: “(Precio+custom.cargo_1_2_bulto)*Valor USD”; Tercer rango de precio: Igual o mayor que las unidades por caja “>= custom.unidades_por_caja” y se mostrará el precio resultante de la siguiente fórmula: “Precio*Valor USD”|
| COM-015 | Disponibilidad | ¿Cómo se muestra stock? ¿Se permite seleccionar agotados o cantidades superiores? ¿Qué mensaje evita prometer disponibilidad? | El stock dentro de shopify, puede tener o no tener existencias dentro del inventario, independientemente de que sea así, se podrán sumar unidades para cotizar, cada vez que en inventario figuren "0 en existencia" deberán mencionar este detalle antes de enviar la cotización en un formato pop-up, "Se solicitaron productos agotados en nuestro stock, su cotización puede ser modificada". |
| COM-016 | Tipo de cambio | ¿Fuente, momento de actualización y antigüedad máxima? ¿Qué se muestra si falla la consulta? | La fuente oficial es y será https://bluelytics.com.ar/, la actualización deberá tener la tasa de refrezco más alta dentro de las posibilidades, la tasa se considera reciente durante 1 hora; entre 1 y 2 horas sin actualización se usará la última tasa válida con aviso (respuesta del usuario del 2026-12-09). Si la consulta falla después de 2hs, se trabajará con un dolar base configurable dentro del administrador de la app "comprabox-cotizaciones". |
| COM-017 | Impuestos y cargos | ¿Los precios mostrados incluyen impuestos? ¿Envío y personalización se incluyen, se excluyen o se informan por separado? | Los precios no incluyen impuestos, el envío y la personalización se cotizan a parte en caso de ser requeridas. |
| COM-018 | Rentabilidad | ¿Qué costo se usa, cómo se define margen y qué descuentos puede autorizar cada responsable? | PENDIENTE: no publicar costos ni márgenes internos en el tema. |

## Estado de cuenta — decisiones del propietario del 11/12/2026

Fuente: respuestas a los 26 puntos y aclaraciones posteriores en este chat. Estas reglas sustituyen los ejemplos previos del código o del prototipo para esta funcionalidad.

| ID | Regla aprobada |
| --- | --- |
| COM-020 | Un pedido confirmado sin pagos ni entrega conserva su cotización vigente y cuenta regresiva. No integra la deuda de cuenta. La deuda se incorpora después de un pago parcial o de entregar mercadería sin pago. |
| COM-021 | La deuda de productos se conserva en USD. Los pagos acreditados conservan importe original, moneda, tasa y equivalencia histórica; no se revalúan. El Dashboard presenta saldo pendiente USD y equivalente ARS actualizado. |
| COM-022 | La vigencia por defecto es de 24 horas desde la publicación del presupuesto. Comprabox puede elegir un plazo mayor. Confirmar o pagar parcialmente no reinicia el plazo. Los pagos directos de un pedido en vigencia usan su dólar fijado. Fuera de plazo, el registro directo requiere marcar Pago realizado en vigencia de presupuesto, con fecha dentro de la vigencia y motivo verificable. |
| COM-023 | Los cobros de estado de cuenta se convierten una sola vez con la tasa vigente al acreditarlos. Se reparten en partes iguales entre los pedidos con saldo; si uno se salda, el sobrante se redistribuye entre los demás. El cliente puede indicar pedidos específicos. No se aplica el criterio de antigüedad propuesto inicialmente. |
| COM-024 | Cada cobro se registra una sola vez y conserva su distribución por pedido. Los reintentos no duplican cobros. Un pedido pasa a Pagado cuando sus aplicaciones netas cubren su saldo; pagar una parte de la cuenta no marca todos los pedidos como pagados. |
| COM-025 | Entregar requiere autorización expresa del administrador si hay saldo. La entrega completa pasa el pedido a Finalizados y conserva historial, deuda y pagos posteriores. Entregas parciales por cantidades: PENDIENTE para una etapa posterior. |
| COM-026 | Cotizaciones sin pagos ni entrega con plazo cumplido pasan a Vencidas y permiten solicitar recotización. El vencimiento de la cotización no elimina la deuda de pedidos con pagos o entregados. |
| COM-027 | El cliente puede informar pagos y adjuntar comprobantes desde su perfil o cuenta. Hasta que Comprabox los verifique no reducen saldos. Solo el personal autorizado acredita, rechaza o revierte registros, conservando trazabilidad. |
| COM-028 | Se admiten ARS, USD y USDT; USD y USDT acreditan a 1:1. ARS usa la fuente y contingencias de COM-016. Sin tasa válida se conserva el aviso, sin acreditar dinero. Un respaldo configurado queda identificado en el cobro. |
| COM-029 | El excedente de un cobro queda a favor en USD. La tarjeta muestra Saldo a favor y el signo + si el saldo neto es favorable. Su aplicación a pedidos requiere indicación expresa y aprobación administrativa. No se registra un segundo ingreso de dinero al utilizar ese crédito. |
| COM-030 | Los descuentos reducen productos en USD mediante ajustes identificados. Envío, personalización e impuestos se agregan por separado durante revisión de Comprabox y se pagan aparte del saldo de productos. Aclaración posterior: envío expresado en ARS y casilla Envío abonado. No se crean cargos automáticos. |
| COM-031 | No se aplican intereses, beneficios por diferencias, comisiones ni condonaciones automáticas. Las correcciones conservan el movimiento original y agregan su reversión. Cancelaciones y devoluciones con dinero: PENDIENTE, no habilitar reintegros automáticos. |
| COM-032 | La tarjeta Pagos registrados muestra equivalente USD acumulado, cantidad y acceso al historial. El estado de cuenta comienza con el lanzamiento de la web; no se importan saldos externos ni se reescriben pagos previos. |

La presentación se define en [Diseño](diseno.md); almacenamiento, límites de comprobantes, validación y recuperación en [el README del Worker](../apps/quote-worker/README.md).

## Datos técnicos existentes, sin ratificación comercial

Fuentes locales: `assets/quote-pricing.js`, `snippets/quote-pricing-data.liquid` y `assets/order-calculator.js`.

- Existen los campos, `custom.unidades_por_caja`, `custom.cargo_1_4_bulto` y `custom.cargo_1_2_bulto`.
- El cálculo compartido observado utiliza base más recargo pequeño antes de `ceil(caja / 2)`, base más recargo medio hasta caja menos uno y base desde caja completa. Ejemplo de límites: caja de 35, cambios en 18 y 35.
- El módulo histórico del tema conserva un respaldo de 1550. No es una tasa vigente aprobada. La nueva gestión aplica COM-014 y COM-016 y toma el precio nativo USD de cada variante; no utiliza custom.precio_usd.
- La calculadora anterior conserva otra lógica. No usar los nombres de los campos para inferir límites ni asumir que todas las pantallas calculan igual.

## Formato para aprobar una regla

```text
ID: COM-...
Estado: APROBADA
Decidió: ...
Fecha: AAAA-MM-DD
Regla: una instrucción concreta, con unidades y moneda explícitas.
Aplica a: páginas, productos y situaciones incluidas.
Ejemplo: entrada y resultado esperado, incluido un límite de tramo.
Si faltan datos: comportamiento esperado.
Aceptación: cómo comprobarla.
Reemplaza: ID o decisión anterior, si corresponde.
```

Los paneles y la gestión se implementan por autorización del 2026-12-09. Su comportamiento operativo se documenta en el README del Worker. Las reglas del propietario de esta tabla prevalecen sobre los ejemplos ficticios del prototipo y los flujos históricos.
