# Elegir corrida y cantidad de llamadas al analizar discrepancias · Brief del cambio

- **Fecha:** 2026-11-18
- **Pedido (Johannes, literal):** «si apreto analizar de nuevo corre sobre la versión 2.10. Yo debería poder elegir sobre qué corrida y sobre cuántas llamadas.»
- **Tipo:** cambio sobre diseño aprobado (call-audit `16` D-63 / P3, `06-ajustes-feedback.md` F3-F4, `14`). Un gate (K1-K5), sin repetir fases.
- **Legal:** omitido por instrucción de Johannes.
- **Estado:** K1-K5 aprobadas (todas A, 2026-11-18; K3 sub-pregunta A: «Todas» = entrenamiento + validación, sin test). Detalle en §6-§12, esperando K6-K7. Sin código de UI.

## 1. Diagnóstico (confirmado en código)

| Qué | Dónde | Efecto |
|---|---|---|
| «Analizar de nuevo» abre `AnalyzeDialog`, que solo deja elegir motivos y modelo | `components/admin/discrepancy-summary.tsx:103`, `discrepancy-parts.tsx:499` | No se puede elegir corrida ni cantidad |
| `POST /api/admin/discrepancies/analyses` y `/estimate` no reciben `source` | `api/routes_discrepancies.py` (`AnalysisIn`: criteria, model, confirm) | Siempre corre sobre la «corrida vigente» |
| Vigente = serie más común en `ModelRun.is_current` (hoy **v2.10** en producción), solo split `train` | `discrepancy_runs.current_series` / `table()` | Aunque estés mirando un análisis de v3.0, «Analizar de nuevo» analiza v2.10 |
| El backend ya sabe analizar una `PromptEvaluation` (`start(source=, purpose=)`) | `discrepancy_runs.start`, `prompt_loop.start_analysis` | Lo nuevo es sobre todo exponerlo y agregar «set» y «muestra» |
| Cada motivo manda **todos** sus desacuerdos (en tandas de 150k tokens) | `discrepancy_analysis.build_requests` | El costo crece con los desacuerdos; no hay tope de llamadas |
| Splits: `train` 60 %, `val` 20 %, `test` 20 % («se mira rara vez»). La corrida completa tiene `split=None` | `golden_split.py`, `prompt_evaluation.py` | «Todas las llamadas» de una corrida completa incluye validación **y** test |

Lo que más sorprende: el botón dice «de nuevo», así que se lee como «repetir este análisis», pero en realidad lanza uno sobre otra corrida (la vigente).

## 2. Brief

- **Problema (P-22):** el admin no controla sobre qué resultados de la IA se gasta un análisis pagado ni cuánto gasta; «Analizar de nuevo» corre sobre una corrida vieja (v2.10) distinta de la que está mirando.
- **Oportunidad (O-22):** que el diálogo diga y deje elegir **corrida**, **set de llamadas** y **cantidad**, con el costo recalculado antes de confirmar.
- **Actor:** admin Qubico (`qubico_admin`). El verificador no lanza análisis.
- **Métrica de éxito:** 0 análisis lanzados sobre una corrida distinta de la que el admin quería (se ve en Historial); el costo confirmado coincide con el estimado ±15 %.

### Alcance mínimo

1. En el diálogo, campo **Corrida** (primero): vigente de producción, pruebas de versión (validación), pruebas del loop (entrenamiento) y corridas completas terminadas.
2. Campo **Llamadas**: el set (Entrenamiento / Validación / Todas, según lo que tenga la corrida) y **cuántas**: todas las del set o una muestra de N.
3. La lista de motivos, conteos de desacuerdos, costo y tiempo se recalculan con lo elegido.
4. Título, descripción y botón dicen qué se va a analizar: «Analizar · v3.0 corrida completa · entrenamiento · 200 llamadas · US$ 6,10».
5. El tipo de análisis sale de lo elegido (ver K3) y se muestra antes de confirmar.
6. El análisis guarda corrida, set y muestra; la línea de universo del Resumen y el Historial los muestran.
7. Backend: `AnalysisIn` y `/estimate` aceptan `sourceEvaluationId`, `split` y `sampleSize`; `table()` filtra por set y muestra.

### Fuera de alcance

- Correr de nuevo la IA de capa 2 (eso es la corrida, no el análisis).
- Analizar varias corridas en un mismo análisis, o encolar análisis (sigue «uno a la vez»).
- Elegir llamadas a mano o muestras estratificadas por motivo / segmento.
- Comparar dos análisis entre sí.
- Corridas en curso (`14`): solo corridas terminadas.
- Temas legales y anonimización.

## 3. Supuestos y riesgos

| ID | Tipo | Texto |
|---|---|---|
| H-K1 | Supuesto | Johannes apretó «Analizar de nuevo» mirando un análisis de una versión nueva (v3.0) y esperaba que repitiera sobre esa |
| H-K2 | Supuesto | La muestra por **llamadas** (no por casos ni por motivo) basta para controlar el costo; el costo baja más o menos en proporción |
| H-K3 | Supuesto | La vigente de producción (v2.10) ya casi no se analiza; las corridas que importan son las pruebas y la completa |
| R-K1 | Riesgo | Con muestras chicas, varios motivos quedan con < 3 casos y salen como observación: análisis barato pero pobre. Mitigación: avisar en el diálogo cuántos motivos quedarían como observación |
| R-K2 | Riesgo | Proponer reglas mirando validación o test infla la mejora de la próxima versión (regla de medición). Ya pasa con F4 A (decidir en análisis de causa con aviso N8); abrir «Todas» lo hace más fácil |
| R-K3 | Riesgo | La muestra debe ser fija (misma semilla) para que dos análisis sobre «100 llamadas» sean comparables; si no, el costo y los patrones cambian sin explicación |
| R-K4 | Riesgo | El aviso «Desactualizado» hoy solo existe para la vigente; para pruebas y corridas completas no aplica y no hay que mostrarlo |

## 4. Decisiones para el gate

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| K1 | ¿Qué corridas se ofrecen? | **A** todas las terminadas: vigente de producción + pruebas de versión + pruebas del loop + corridas completas, agrupadas en el select, más nuevas arriba · **B** solo corridas completas + vigente · **C** A pero sacando la vigente v2.10 (H-K3) | **A** |
| K2 | ¿Qué corrida viene elegida al abrir? | **A** la del análisis que estás mirando («de nuevo» = misma corrida); sin análisis abierto, la última corrida completa terminada · **B** siempre la última corrida completa · **C** la vigente, como hoy | **A** |
| K3 | ¿Qué sets se permiten y qué tipo de análisis sale? | **A** Entrenamiento por defecto → propone reglas (bandeja, como hoy). Validación o Todas → se lanza como **análisis de causa** (solo pinta el azul, propuestas fuera de la bandeja, aviso N8) con aviso en el diálogo: «Estas llamadas se usan para medir. Este análisis solo marca posibles errores del evaluador; no propone reglas para no inflar la mejora.» · **B** permitir cualquier set como reglas, solo con el aviso · **C** solo Entrenamiento | **A** |
| K4 | ¿Cómo se elige cuántas llamadas? | **A** «Todas las del set (N)» o «Muestra de [ ] llamadas» (número, mínimo 20, máximo el set), muestra fija y reproducible (mismo orden aleatorio que la muestra de 30), costo y «X motivos quedarían como observación» en vivo · **B** botones fijos 50 / 100 / 200 / todas · **C** tope por plata («hasta US$ X») | **A** |
| K5 | ¿El análisis de causa de la corrida completa (hoy en Verificación) usa este mismo diálogo? | **A** sí: Verificación abre este diálogo con corrida completa + Todas + causa ya elegidos; un solo lugar para lanzar · **B** dejar Verificación como está y cambiar solo «Analizar de nuevo» | **A** |

Sub-pregunta de K3: ¿«Todas» incluye el set de test (20 %, «se mira rara vez»)? Recomendación: **no**; «Todas» = entrenamiento + validación, y el test queda fuera del análisis.

## 5. Texto tentativo (reemplazado por §8)

- Título: **¿Qué quieres analizar?**
- Resumen antes del botón: «Análisis de causa · v3.0 corrida completa · validación · muestra de 100 de 220 llamadas · 18 motivos · 64 desacuerdos · Costo estimado: US$ 4,20 · ~6 min»
- Botón: `Analizar · US$ 4,20`
- Línea de universo en el Resumen: «Análisis de causa de v3.0 · 18-nov · US$ 4,18 · 18 motivos · muestra de 100 de las 220 llamadas de validación de su corrida completa»

---

# Detalle del cambio (después de aprobar K1-K5)

## 6. Reglas de negocio

| ID | Regla | Traza |
|---|---|---|
| N-K1 | Corridas ofrecidas: la vigente de producción y toda `PromptEvaluation` con `status = "done"` (prueba de versión, prueba del loop, corrida completa). En curso, fallidas o detenidas no aparecen | K1 A, R-K4 |
| N-K2 | Sets por tipo de corrida (solo se ofrecen los que la corrida tiene): vigente → Entrenamiento · prueba de versión → Validación · prueba del loop → Entrenamiento · corrida completa → Entrenamiento, Validación, Entrenamiento y validación. El test no se ofrece (salvo lo que se decida en K7) | K3 A + sub-pregunta A |
| N-K3 | **El tipo lo decide el servidor, no el cliente:** set Entrenamiento → propone reglas (vigente: `purpose = null`; con `source`: `purpose = "rules"`, a la bandeja). Validación o Entrenamiento y validación → `purpose = "attribution"` (análisis de causa, aviso N8) | K3 A, R-11, R-K2 |
| N-K4 | Cantidad: «Todas» o muestra de N, con 20 ≤ N ≤ llamadas del set. La muestra son las primeras N del set ordenadas por `golden_split._digest(call_id)` (semilla fija): misma corrida + set + N = mismas llamadas. Con «Entrenamiento y validación» sale del set unido, sin estratificar | K4 A, R-K3 |
| N-K5 | Al cambiar corrida, set o cantidad se recalculan llamadas, desacuerdos por motivo, preselección (≥ 3), costo, tiempo y motivos que quedarían como observación. Los motivos con 0 desacuerdos en el universo nuevo desaparecen de la lista | K4 A, R-K1 |
| N-K6 | Valores iniciales: con un análisis abierto, su corrida, su set y su cantidad (análisis viejos: vigente → Entrenamiento · Todas; con `source` → el set de esa prueba; corrida completa vieja con `split = None` → según K7). Sin análisis abierto: la última corrida completa terminada · Entrenamiento · Todas. Los motivos se preseleccionan siempre con la regla ≥ 3 sobre el universo nuevo (salvo «Analizar motivos pendientes», que conserva los suyos) | K2 A |
| N-K7 | Desde Verificación, el mismo diálogo abre con esa corrida completa · el set de K7 · Todas · todos los motivos con desacuerdo marcados | K5 A |
| N-K8 | Qué análisis de causa pinta el azul «Posible error del evaluador» de un mosaico: ver K6 | K6 |
| N-K9 | «Desactualizado» solo para análisis de la vigente (como hoy); con `source` nunca se muestra | R-K4 |
| N-K10 | Uno a la vez (sin cambio): si hay uno en curso, el diálogo se abre igual, pero el botón queda deshabilitado con el aviso | — |

## 7. Estructura del diálogo (orden de lectura)

1. **Corrida**: `select` con `optgroup`, lo más nuevo arriba en cada grupo: «Corridas completas» · «Pruebas de versión (validación)» · «Pruebas del loop (entrenamiento)» · «Producción».
2. **Llamadas**: `fieldset` con radios del set (si la corrida tiene un solo set, texto fijo en vez de radios) y, debajo, radios de cantidad: «Todas» / «Una muestra de [N] llamadas».
3. **Tipo de análisis**: una línea informativa que cambia según el set (no es un control).
4. **Motivos a analizar**: la lista de hoy con «Marcar todos» / «Desmarcar todos», con conteos del universo elegido.
5. **Modelo**: sin cambio.
6. **Resumen**: una línea con lo que se va a gastar, en región `aria-live="polite"`.
7. Pie: `Analizar · US$ X` · `Cancelar`.

## 8. Microcopy final

| Elemento | Texto |
|---|---|
| Botón en el Resumen (con análisis abierto) | `Analizar de nuevo` (sin cambio) |
| Botón en el Resumen (sin análisis) | `Analizar discrepancias` (sin cambio) |
| Botón en Verificación | el actual; ahora abre este diálogo (N-K7) |
| Título | **¿Qué quieres analizar?** |
| Etiqueta del campo 1 | Corrida |
| Opción corrida completa | `v3.0 · corrida completa · 17-nov · 1.104 llamadas` |
| Opción prueba de versión | `v3.0 · prueba · 15-nov · 220 llamadas` |
| Opción prueba del loop | `v3.1 · prueba del loop · 16-nov · 660 llamadas` |
| Opción vigente | `Vigente en producción · v2.10 · {modelo}` |
| Leyenda del campo 2 | Llamadas |
| Radios de set | `Entrenamiento (660)` · `Validación (220)` · `Entrenamiento y validación (880)` (+ K7 A: `Todas, incluido test (1.104)`) |
| Set único (texto fijo) | «Validación (220): es lo único que tiene esta prueba.» / «Entrenamiento (660): es lo único que tiene esta prueba.» |
| Radios de cantidad | `Todas (660)` · `Una muestra de [100] llamadas` |
| Ayuda de la muestra | «Siempre son las mismas llamadas para el mismo número, así puedes comparar análisis.» |
| Error de la muestra | «Escribe un número entre 20 y 660.» (el máximo es el del set) |
| Tipo: Entrenamiento | «**Propone reglas.** Las propuestas van a la bandeja de Seguimiento.» |
| Tipo: otros sets | «**Análisis de causa.** Estas llamadas se usan para medir. Este análisis solo marca posibles errores del evaluador; no propone reglas para no inflar la mejora.» |
| Aviso de observaciones (R-K1) | «Con esta muestra, 6 de los 18 motivos tienen menos de 3 desacuerdos y quedarían como observación.» (solo si > 0) |
| Aviso de azul (si K6 A, análisis de causa parcial) | «Como no cubre todas las llamadas y motivos, no cambia el azul del mosaico. Lo ves en Análisis de discrepancias.» |
| Leyenda de motivos | Motivos a analizar (12 de 18 con desacuerdos) (sin cambio) |
| Resumen antes del botón | «Análisis de causa · v3.0 corrida completa · validación · muestra de 100 de 220 llamadas · 12 motivos · 64 desacuerdos · Costo estimado: US$ 4,20 · ~6 min» (cifras de ejemplo) |
| Botón | `Analizar · US$ 4,20` · sin precio: `Analizar sin estimación` (sin cambio) |
| Pie fijo | «El análisis no cambia el prompt ni los resultados de las llamadas.» (sin cambio) |
| Ya hay uno en curso | «Ya hay un análisis en curso. Espera a que termine o detenlo en Historial.» (botón deshabilitado) |
| Sin desacuerdos en el universo | «En estas llamadas la corrida coincide con la planilla en todos los motivos. No hay nada que analizar.» (botón deshabilitado) |
| Sin corridas terminadas | «Todavía no hay corridas terminadas para analizar.» |
| Error de estimación | «No pudimos calcular el costo. Intenta de nuevo.» + `Reintentar` |
| Errores al iniciar (nuevos) | `source_not_done`: «Esa corrida ya no está disponible. Elige otra.» · `split_not_available`: «Esa corrida no tiene esas llamadas. Elige otro set.» · `sample_out_of_range`: igual que el error de la muestra |
| Línea de universo (Resumen) | «{Propone reglas / Análisis de causa} de v{X} · {fecha} · US$ {costo} · {k} motivos · {universo}». Universo: «las 660 llamadas de entrenamiento de su corrida completa» · «muestra de 100 de las 220 llamadas de validación de su prueba» · «las 880 llamadas de entrenamiento y validación de su corrida completa» · vigente: «las llamadas de entrenamiento de la corrida vigente» (sin cambio) |
| Historial: columnas nuevas | `Corrida` (v3.0 · corrida completa) · `Llamadas` (Validación · 100 de 220) · `Tipo` (Propone reglas / Análisis de causa) |
| Análisis viejo de corrida completa (`split = None`) | Llamadas: «Todas, incluido test (1.104)» |

## 9. Estados

| Estado | Comportamiento |
|---|---|
| Abriendo | Skeleton en Llamadas, Motivos y Resumen mientras llega el universo; Corrida ya elegida |
| Cambio de corrida | Set y cantidad vuelven a los valores por defecto de esa corrida (N-K6); se recalcula todo |
| Muestra inválida | Error bajo el campo (`aria-describedby`), botón deshabilitado, sin estimar |
| Estimando | Resumen en skeleton, botón deshabilitado (como hoy) |
| Sin precio | «No hay costo registrado para este modelo; no podemos estimarlo.» (como hoy) |
| En curso | N-K10 |
| Lanzado | Se abre el análisis nuevo en el Resumen con su línea de universo (como hoy) |

Accesibilidad: foco inicial en «Corrida»; radios en `fieldset`/`legend`; N es `input type="number"` con `inputmode="numeric"`, etiqueta visible, y se activa al elegir su radio; línea de tipo y resumen en `aria-live="polite"`; nada depende solo del color.

## 10. Contrato de API

Nuevos (no gastan):

```
GET /api/admin/discrepancies/sources
-> [{ id: "current" | <evaluationId>, kind: "current" | "test" | "loop" | "full",
      version, model, finishedAt, calls, splits: { train?: n, val?: n, test?: n } }]
   // solo done, más nuevas primero

GET /api/admin/discrepancies/universe?source=<id>&split=train|val|train_val[|all]&sample=<n?>
-> { calls, setCalls, purpose: null | "rules" | "attribution",
     paintsReviewer: bool,                               // según K6
     criteria: [{ criterionId, name, disagreements }] }  // solo los con > 0
```

Cambian (compatibles: sin `source` = vigente · train · todas, como hoy):

```
POST /api/admin/discrepancies/estimate
POST /api/admin/discrepancies/analyses   // con confirm: true
{ criteria, model, source?: <id>, split?: "train" | "val" | "train_val" | "all", sampleSize?: n }
estimate -> lo de hoy + { purpose, calls, setCalls, observationCriteria }
409: already_running · model_unavailable · no_criteria · source_not_done · split_not_available · sample_out_of_range
```

- `purpose` lo calcula el servidor (N-K3); el cliente no lo manda. `split = "all"` solo existe si K7 A, solo en corridas completas, y siempre da `attribution`.
- `DiscrepancyAnalysis`: columnas nuevas `split` (null = legado) y `sample_size` (int | null), con migración en `migrations/`. `analysis_out` las devuelve junto a `setCalls`.
- `discrepancy_runs.table(session, source, split, sample)` filtra por set y muestra; `estimate` y `start` reciben lo mismo.
- `layer2_series.runLabel` deja de decir siempre «Prueba v{X}»: «Corrida completa v{X}» / «Prueba del loop v{X}» / «Prueba v{X}».
- `GET/POST /admin/prompts/{version}/cause-analysis` se mantienen por compatibilidad; el front de Verificación pasa a usar el diálogo (K5 A).
- `agreement.attribution_of` se ajusta según K6.
- Frontend: `AnalyzeDialog` (`discrepancy-parts.tsx`), `discrepancy-summary.tsx` (línea de universo), Historial, `agreement-charts.tsx` (botón de Verificación), `lib/api/client.ts` y `admin-types.ts`.
- Tests: muestra determinística (mismas N llamadas), `purpose` derivado del set, 409 por set no disponible, línea de universo de análisis viejos, azul según K6.

## 11. Supuestos y riesgos nuevos

| ID | Tipo | Texto |
|---|---|---|
| H-K4 | Supuesto | El mosaico de una corrida completa en Calidad de la IA usa solo validación (`14`), pero la Verificación reparte las ~1.100 llamadas, incluido test (`13`, V1 B): de ahí K7 |
| R-K5 | Riesgo | Hoy `agreement.attribution_of` toma el **último** análisis de causa de la prueba: uno parcial (muestra o motivos desmarcados) lanzado después reemplazaría el azul completo por uno chico. Se resuelve con K6 |
| R-K6 | Riesgo | Con `purpose = "rules"` sobre una corrida completa, revisar al implementar que `prompt_loop.for_version` no lo confunda con el análisis de un loop |

## 12. Decisiones para el gate (K6-K7)

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| K6 | ¿Qué análisis de causa pinta el azul «Posible error del evaluador» del mosaico? | **A** solo el último análisis **completo** (sin muestra, con todos los motivos con desacuerdo y que cubra las llamadas del mosaico); los parciales quedan solo en Análisis de discrepancias, con el aviso del §8 · **B** mezclar: por llamada × motivo, el análisis más reciente que la cubra (más útil, más difícil de explicar) · **C** el último, sea como sea (como hoy: uno de 50 llamadas achica el azul) | **A** |
| K7 | La Verificación reparte las ~1.100 llamadas de la corrida completa, incluido test, y hoy su análisis de causa las cubre todas. Con «Todas» = entrenamiento + validación, las de test se quedan sin azul para los verificadores | **A** solo en corridas completas y solo como análisis de causa, una opción más: `Todas, incluido test (1.104)`, que es la que viene elegida desde Verificación · **B** regla estricta: test nunca; en la Verificación esas llamadas quedan «Causa sin analizar» | **A** |

Con K6 y K7 aprobadas queda listo para implementar. Construirlo no requiere correr nada pagado; probarlo de punta a punta sí (un análisis chico, con el costo para confirmar antes).
