# 25 · Probar una versión del prompt sobre un día de llamadas y dejarlo evaluado al activar

- **Pedido (Johannes, textual, 2026-12-07):** «Una vez que quede el prompt nuevo, la planilla nueva, yo pueda, actualmente te deja probar y después te deja ponerlo como el prompt oficial. Pero lo que yo necesito ahora es que quizás esa prueba te permita hacerla sobre las últimas llamadas, o sea, las llamadas del último día, una cosa así. Para que yo diga, ok, voy a hacer la prueba y después lo dejo como ok, como el prompt oficial, pero esa prueba va a ser sobre la última corrida, para que así queden validados las llamadas con el último prompt, pero las llamadas de la última corrida.»
- **Caso que lo motiva:** el lote del 4-dic llegó con el medio de pago corrido y Qubyt rechazó ~80 llamadas de más. Johannes armó la v3.3 (criterio 15, medio de pago) y quiere probarla sobre ese lote y, si sirve, activarla dejando ese lote evaluado con v3.3.
- **Base:** pantalla de versión del prompt (`/admin/prompts/[version]`, `prompt-version.tsx`), diseñada en `docs/ux/call-audit/12-cambio-admin-qubico.md` (D-35 prueba con costo confirmado, D-36 activar con motivo) y `18-version-desde-seguimiento.md`; pestaña Prueba de esta carpeta (`00`, `04`, `05`). Rama en producción: `develop`.
- **Tipo:** cambio sobre un diseño aprobado que **altera un CUJ del admin** (probar → activar) y agrega una consecuencia nueva (activar cambia llamadas ya evaluadas). Por eso no basta la revisión rápida: Fase 0 (brief y decisiones) en este gate; flujo, pantallas y textos en el siguiente.
- **Legal:** omitido por instrucción de Johannes.
- **Estado:** Fase 0 aprobada el 2026-12-07 (AF1 B, AF2-AF5 A). Especificación en `26-prueba-sobre-un-dia-especificacion.md`.

## 1. Cómo funciona hoy (verificado en el código)

| Pieza | Comportamiento |
|---|---|
| Estados de una versión (`prompt_registry.py`) | `draft` → «Probar contra la referencia» → `testing` → `tested` → «Activar v{n}» (motivo obligatorio) → `active`; la anterior pasa a `retired`. Solo se activa una versión `tested` (o una retirada que fue probada). |
| Prueba (`prompt_evaluation.start`) | Corre sobre el **set de validación del golden set**: solo llamadas con `external_verdict` (planilla de la corredora) y con un `ModelRun` vigente que tenga `user_prompt`. Reusa ese mensaje de usuario y cambia solo el system prompt. Costo estimado = costo promedio de las últimas 200 corridas del modelo × n. |
| Resultado de la prueba | Se guarda en `PromptEvaluation.results`: veredicto, motivos que rechaza / dudosos, citas, `findings`, costo, latencia. **No guarda la respuesta cruda** (`raw_response`) ni `applied_rule` / `minor_only`, que sí tiene un `ModelRun`. |
| Activar (`prompt_registry.activate`) | Cambia el estado de las versiones y escribe el historial. **No toca ninguna llamada.** El diálogo lo dice: «Reemplaza a v{a} para los lotes que lleguen desde ahora. Las llamadas ya procesadas no cambian.» |
| Pipeline diario (`ingestion/pipeline.py`) | Lee el Excel del día por SFTP, transcribe y evalúa con la versión vigente y `pipeline_model`. Cada llamada queda con un `ModelRun` vigente (`is_current`), etiqueta `v{n} automático`. Luego `doubts.settle_pending` resuelve las dudosas **solo de las llamadas que nadie ha empezado a evaluar** («Lo que ya vio una persona no cambia»). |
| Varias corridas por llamada | Un `Case` puede tener varios `ModelRun`; uno es el vigente. Cambiar la evaluación de Qubyt = crear un `ModelRun` nuevo y marcarlo vigente; el anterior queda guardado. |
| Re-evaluación que ya existe | `pipeline --revalidate "lote.xlsx"` (línea de comandos): vuelve a evaluar con la **versión vigente** las llamadas de un Excel corregido, sin pagar el ASR. No hay comparación previa ni pantalla. |
| Unidad «día» en el resto de la app | Llamadas diarias y Reportes diarios agrupan por `Case.call_date` y por empresa. Un reporte ya generado muestra «Hay cambios desde la versión {n}» si cambian sus llamadas; nunca se envía solo. |
| Resultado final de una llamada | Si una persona la evaluó, manda su decisión; si no, vale lo que dijo Qubyt (Llamadas diarias, `07` §3). |

## 2. Dolencias, requisitos y CUJ

**Dolencias**
- **P-AF1.** La prueba solo mide sobre el golden set. Un problema que aparece en un lote real (medio de pago corrido) no está en esas llamadas, así que la prueba no muestra si la versión nueva lo corrige.
- **P-AF2.** Las llamadas diarias no traen planilla de la corredora: hoy no pueden entrar a ninguna prueba.
- **P-AF3.** Activar no arregla el lote que motivó el cambio: queda evaluado con la versión anterior (en el caso real, ~80 rechazos de más visibles para supervisores y en el reporte del día).
- **P-AF4.** Para reevaluar ese lote hoy hay que activar a ciegas y correr `--revalidate` por consola: se paga otra vez y sin ver antes qué cambia.

**Requisitos**
- **R-AF1.** Al probar una versión, poder elegir un día de llamadas diarias (por defecto el más reciente) como conjunto de prueba.
- **R-AF2.** Sin planilla, la prueba compara contra la evaluación vigente de esas mismas llamadas: cuántas cambian de veredicto (en ambos sentidos), cómo cambian los rechazos por motivo y la lista de llamadas que cambian, abribles una a una.
- **R-AF3.** Si en ese día hay llamadas evaluadas por una persona, mostrar la coincidencia de cada versión con esas personas como referencia parcial (sin costo extra).
- **R-AF4.** Antes de correr, costo y tiempo estimados; corre solo si el admin confirma (D-35).
- **R-AF5.** Al activar, opción de dejar las llamadas probadas evaluadas con la versión nueva **reusando los resultados de la prueba**, sin pagar dos veces, con el impacto a la vista antes de confirmar.
- **R-AF6.** Nada se pierde: la evaluación anterior de cada llamada queda guardada y el historial de la versión registra qué llamadas cambiaron, quién y cuándo.

**CUJ · Corregir un lote con una versión nueva**
- **Disparador:** llega un lote con un problema (de datos o del prompt) que Qubyt evalúa mal.
- **Objetivo:** confirmar que la versión nueva corrige ese lote sin romper lo demás, activarla y que el lote quede bien evaluado.
- **Pasos:** crear la versión → probarla sobre el día → ver qué cambia → (probarla contra la referencia, según AF1) → activar con el día incluido.
- **Éxito:** el día queda evaluado con la versión nueva, se pagó una sola vez por llamada y el admin supo antes cuántas cambiaban.
- **Puntos de falla:** probar con un modelo distinto al del pipeline; que el día haya cambiado entre la prueba y la activación; pisar la lectura de Qubyt bajo una llamada que una persona ya evaluó; creer que activar arregló llamadas que no estaban en la prueba.
- **Métrica:** % de llamadas del día que quedan con la versión nueva sin segunda corrida; rechazos del día antes / después.

## 3. Brief

| Tema | Definición |
|---|---|
| Problema | P-AF1 a P-AF4. |
| Objetivo | Probar una versión sobre llamadas reales recientes y dejar ese día evaluado con ella al activarla, sin pagar dos veces. |
| Usuario | Johannes, `qubico_admin`. Uso esporádico, cuando un lote sale mal o antes de activar una versión. Escritorio. |
| KPIs | Costo por corrección de lote = 1× (hoy 2×: prueba + revalidate); tiempo de «lote malo» a «lote corregido» en la misma sesión; 0 llamadas cambiadas sin que el admin viera el resumen. |
| Alcance sí | Elegir el día al probar; resultados de la prueba en el día (comparación con la vigente); resumen de impacto y opción en el diálogo de activación; historial. |
| Alcance no | Probar sobre un rango de fechas o una selección a mano; reevaluar días automáticamente al activar sin prueba (salvo AF4 B); deshacer la reevaluación al volver a la versión anterior (la anterior queda guardada, pero no hay botón); enviar un reporte nuevo a la empresa (sigue manual con «Hay cambios»). |
| Restricciones | Reusar `PromptEvaluation` (nuevo `purpose`, p. ej. `day`) y el mismo worker; la promoción crea `ModelRun` nuevos (requiere guardar `raw_response` y lo necesario para `applied_rule` / `minor_only` en el resultado de este tipo de prueba). Sin migraciones grandes. |
| Plataforma | Web, escritorio. Componentes existentes: `Dialog`, `.summary-box`, `.tbl`, `Badge`, `MetricHelp`. |

## 4. Reglas que propongo fijas (no requieren decisión)

1. **Mismo modelo que el pipeline.** Solo se puede reusar una prueba en el día si se corrió con `pipeline_model`. Si se corrió con otro, el diálogo de activación lo dice y no ofrece la opción («Esta prueba usó {modelo}; el pipeline usa {modelo}.»).
2. **Mismo estado que al probar.** Al activar se reusan solo las llamadas cuyo `ModelRun` vigente sigue siendo el que se comparó en la prueba. Las que cambiaron (otra corrida, `--revalidate`) se cuentan aparte y no se tocan.
3. **Mismo tratamiento que el pipeline.** El `ModelRun` nuevo lleva la etiqueta `v{n} automático` y pasa por `doubts.settle` igual que una llamada recién procesada; así las métricas y el reporte diario lo tratan como una corrida normal.
4. **La prueba en el día también congela la versión**, igual que la prueba contra la referencia (no se puede editar un borrador ya probado).
5. **Nada se borra:** la corrida anterior queda guardada (no vigente). El historial de la versión registra «Dejó {n} llamadas del {día} evaluadas con v{n} (prueba del {fecha})».
6. **Reporte diario:** si el día ya tenía reporte generado, quedará con «Hay cambios»; el resumen previo a activar lo avisa. No se envía nada solo.
7. **Comparación honesta:** si las llamadas del día estaban evaluadas con versiones distintas, la columna «vigente» dice «vigente (v3.2 en 190, v3.1 en 19)», no solo «v3.2».

## 5. Esbozo del flujo (se detalla en la Fase siguiente)

```mermaid
flowchart TD
  A[Versión v3.3 · borrador o probada] --> B[Probar…]
  B --> C{¿Sobre qué?}
  C -- Contra la referencia --> D[Golden set · igual que hoy]
  C -- Un día de llamadas --> E[Elegir día · por defecto el más reciente · n llamadas · costo]
  E -- Confirma --> F[Prueba en el día · k de n]
  F --> G[Resultado: v3.2 vigente vs v3.3 en las mismas llamadas]
  G --> H[Activar v3.3]
  D --> H
  H --> I[Resumen: n llamadas del 4-dic quedarán con v3.3 · X cambian de veredicto · omitidas y por qué]
  I -- Activa con la opción --> J[v3.3 vigente · el día queda evaluado con v3.3 · sin costo]
  I -- Activa sin la opción --> K[v3.3 vigente · el día queda como estaba]
```

**Resultado de la prueba en el día (contenido, no layout):**
- Titular: «Rechazadas: 121 con v3.2 → 43 con v3.3» y «78 llamadas cambian de veredicto (75 a Cumple, 3 a No cumple)».
- Tabla por motivo: rechazos con la vigente, con la nueva y diferencia, ordenada por diferencia (el criterio 15 arriba en el caso real).
- Si hay llamadas evaluadas por personas ese día: «Coincidencia con el evaluador en las {m} evaluadas: v3.2 {a} % → v3.3 {b} %».
- Lista de llamadas que cambian, con los motivos que cambian y enlace a la llamada (reusa la revisión caso a caso de la pestaña Prueba, con la vigente donde hoy va la planilla).
- Costo real, errores y llamadas omitidas.

**Resumen en el diálogo de activación (borrador de copy):**
> Prueba en el día 4 de diciembre (209 llamadas) · v3.2 → v3.3
> - 201 llamadas quedarán evaluadas con v3.3, sin costo. 78 cambian de veredicto.
> - 8 no cambian: una persona ya las evaluó (según AF3).
> - Ese día ya tiene reporte generado: quedará con «Hay cambios».
> [casilla] Dejar las 201 llamadas del 4 de diciembre evaluadas con v3.3

## 6. Supuestos y riesgos

| ID | Supuesto / riesgo | Cómo se valida |
|---|---|---|
| H-AF1 | «Última corrida» = un día de llamadas (`call_date`), igual que Llamadas diarias y Reportes diarios; un Excel diario trae llamadas de una sola fecha. | Ver si «Retenciones BECS 04-12» trae solo llamadas del 4-dic. Si trae varias fechas, el selector mostraría el día con más llamadas o habría que agrupar por archivo. |
| H-AF2 | Una sola empresa con llamadas diarias (BECS). Con más empresas, el selector sería empresa + día. | Johannes. |
| H-AF3 | El mensaje de usuario guardado de cada llamada del día es el que vio el pipeline (con el medio de pago corrido), así que la prueba reproduce el problema real. | Revisar el `user_prompt` de una llamada del 4-dic al implementar. |
| H-AF4 | El costo por llamada de un día real es parecido al promedio del modelo (las llamadas diarias pueden ser más largas que las del golden set). | Comparar costo estimado vs real en la primera prueba. |
| R-AF1 | **Corregir datos con el prompt.** Si el medio de pago llegó corrido por un problema del Excel, la v3.3 tapa un error de datos con una regla del prompt, que seguirá aplicándose a los lotes sanos. La alternativa de raíz es corregir el Excel o la ingesta y usar `--revalidate` con la versión vigente. No bloquea este diseño (sirve igual para cualquier cambio de prompt), pero conviene decidirlo para el caso del 4-dic. | Johannes. |
| R-AF2 | Sin referencia de la corredora, «cambia menos rechazos» no es lo mismo que «es mejor»: la prueba en el día muestra **diferencias**, no aciertos. Por eso se recomienda mantener la prueba contra la referencia para activar (AF1 A). | Texto de ayuda en el resultado. |
| R-AF3 | Si el admin activa días después, el día probado pudo cambiar (llamadas nuevas, evaluaciones). Se cubre con la regla 2 y AF4. | — |
| R-AF4 | Volver a v3.2 no devuelve el día a v3.2 (fuera de alcance). El dato anterior queda guardado. | Avisarlo en el diálogo de «Volver a v{n}» si la versión retirada había reevaluado un día. |

## 7. Decisiones para Johannes (AF1-AF5)

**AF1 · ¿La prueba sobre un día reemplaza a la prueba contra la referencia o se suma?**
- **A (recomendada):** se suma. Para activar sigue siendo necesaria la prueba contra la referencia (es la única que mide aciertos y detecta si la versión empeora otros criterios). La prueba en el día es opcional y es la que permite dejar el día evaluado.
- B: cualquiera de las dos basta para activar (más rápido en urgencias, pero se puede activar una versión sin saber si empeora contra la corredora).
- C: la prueba en el día reemplaza a la de la referencia.

**AF2 · ¿Qué es «la última corrida»?**
- **A (recomendada):** un día de llamadas, elegido en un selector que por defecto trae el más reciente (misma fecha que Llamadas diarias y Reportes diarios), mostrando cuántas llamadas tiene y el costo.
- B: siempre el último día, sin elegir.
- C: el último Excel recibido por SFTP, aunque traiga varias fechas.

**AF3 · Llamadas del día que una persona ya evaluó o está evaluando, al activar**
- **A (recomendada):** no se tocan; se informan en el resumen («8 no cambian: una persona ya las evaluó»). Es la misma regla que ya usa el sistema con las dudosas: lo que vio una persona no cambia. Igual cuentan en la prueba (para comparar con el evaluador).
- B: también se actualiza la lectura de Qubyt; la decisión de la persona sigue mandando en el resultado final, pero la llamada quedaría mostrando una lectura de Qubyt distinta a la que la persona vio al evaluar.

**AF4 · Llamadas que no entraron en la prueba** (llegaron al mismo día después de probar, o llegó un día nuevo evaluado con la versión anterior antes de activar)
- **A (recomendada):** el resumen de activación las cuenta y ofrece una casilla **desmarcada**: «Evaluar también las {n} llamadas del {día} que no estaban en la prueba · costo estimado {US$}». Si no se marca, quedan con la versión anterior.
- B: solo aviso; para evaluarlas con la versión nueva hay que hacer otra prueba en ese día antes de activar.
- C: nada; solo cambian las llamadas probadas.

**AF5 · La opción de dejar el día evaluado en el diálogo de activación**
- **A (recomendada):** casilla **marcada por defecto**, con el resumen del §5 a la vista (cuántas quedan con la versión nueva, cuántas cambian de veredicto, cuántas se omiten y por qué, aviso de reporte con «Hay cambios»). El botón dice «Activar v3.3 y evaluar el 4 de diciembre».
- B: casilla desmarcada por defecto (hay que pedirlo cada vez).
- C: sin casilla: activar siempre deja el día probado evaluado con la versión nueva.
