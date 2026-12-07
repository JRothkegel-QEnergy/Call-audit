# 26 · Prueba sobre un día de llamadas · especificación (flujo, pantallas, textos y backend)

- **Base:** Fase 0 aprobada en `25-prueba-sobre-un-dia.md` (2026-12-07). Respuestas de Johannes, textual: «AF1. B / AF2. A / AF3. A / AF4. A / AF5. A».
- **Cubre:** Fases 4 (flujo), 5 (patrones), 6 (textos) y 7a (wireframes en texto y estados). Sin alta fidelidad: se usan componentes existentes (`Dialog`, `Button`, `.banner`, `.summary-box`, `.tbl`, `Badge`, `MetricHelp`, `GoalBadge`, `Pager`, `AsyncView`).
- **Legal:** omitido por instrucción de Johannes.
- **Estado:** aprobada el 2026-12-07 (Johannes, textual: «apruebo»). Lista para programar; antes de la corrida pagada del 4-dic, validar con datos sintéticos según §8.

## 0. Decisiones que gobiernan esta especificación

| # | Decisión | Efecto |
|---|---|---|
| AF1 B | Para activar basta **cualquiera** de las dos pruebas | La prueba sobre un día también deja la versión `tested`. Si no hay prueba contra la referencia terminada, el diálogo de activación lo **avisa sin bloquear** (§5.3). |
| AF2 A | Selector de día, por defecto el más reciente, con llamadas y costo | §4.2 |
| AF3 A | Lo que una persona ya evaluó o está evaluando no se toca; el resumen dice cuántas | Regla de elegibilidad §2.3 |
| AF4 A | Casilla **desmarcada** para evaluar también lo que no estaba en la prueba, con costo | §5.2 bloque «No estaban en la prueba» |
| AF5 A | Casilla **marcada** por defecto con el resumen; botón «Activar v3.3 y evaluar el 4 de diciembre» | §5.2 |
| R-AF1 | Cerrado: el Excel del 4-dic no vino corrido (solo la cuenta de cargo trajo códigos internos); se trata en el prompt (v3.3) | Sin efecto en el diseño |

Reglas fijas de `25` §4 (se mantienen): mismo modelo que el pipeline; solo llamadas sin cambios desde la prueba; corrida nueva con etiqueta `v{n} automático` y paso por `doubts.settle`; la prueba congela la versión; nada se borra; aviso de «Hay cambios» en el reporte diario.

## 1. Glosario (se suma a `docs/ux/call-audit/06-ux-writing.md`)

| Término en la UI | Significa | En código |
|---|---|---|
| Prueba contra la referencia | La de hoy: set de validación del golden set, contra la planilla de la corredora | `purpose = "test"` |
| Prueba sobre un día | La versión corre sobre las llamadas diarias de una fecha y se compara con la evaluación vigente de esas mismas llamadas | `purpose = "day"` |
| Día de llamadas | Fecha de la llamada (`Case.call_date`), igual que en Llamadas diarias y Reportes diarios | `day` |
| Evaluación vigente | La corrida de Qubyt que hoy vale para la llamada | `ModelRun.is_current` |
| Evaluar el día con v{n} | Al activar, la corrida de la prueba pasa a ser la vigente de cada llamada elegible | `promote` |

No se usa «revisar» ni «corrida» en la UI de esta pantalla (en la UI, «corrida» ya nombra la corrida completa de calibración). «Lote» se mantiene solo en el texto existente del diálogo de activación.

## 2. Reglas de negocio

### 2.1 Qué llamadas entran en la prueba sobre un día
Llamadas con `call_date = día`, de la empresa del pipeline (`settings.sftp_company`), cuya corrida vigente es del pipeline (`run_label` termina en `automático`) y tiene `user_prompt`. Quedan fuera las llamadas del golden set importadas del bench y las que fallaron en el ASR (no tienen corrida). Entran también las evaluadas por una persona: no se cambian al activar (2.3), pero sirven para medir la coincidencia con el evaluador.

### 2.2 Cuándo se puede probar
| Estado de la versión | «Probar…» | Opciones |
|---|---|---|
| `draft`, `test_failed` | Sí | Las dos. Pasa a `testing`; al terminar, `tested` (cualquiera de las dos, AF1 B). |
| `tested`, `retired` | Sí | Las dos. El estado no cambia mientras corre. Sirve para sumar la otra prueba o probar otro día. |
| `active` | No | La vigente no se compara consigo misma. |
| Cualquiera con una prueba en cola o corriendo | No | Una prueba a la vez por versión (cualquier tipo). |

La prueba sobre un día exige `model == pipeline_model` (se fija, no se elige): es la única forma de poder reusar sus resultados al activar. El diálogo lo dice (§4.1).

### 2.3 Qué llamadas se reevalúan al activar (elegibles)
Una llamada probada pasa a la corrida de v{n} solo si, **al momento de activar**:
1. Nadie la ha evaluado ni la está evaluando: `Case.status == "pending"`, `locked_by_id is None` y sin `Review` (AF3; misma regla que `doubts.settle_pending`).
2. Su corrida vigente es la misma que se comparó en la prueba (`baseRunId` del resultado).
3. El resultado de la prueba no tuvo error.

Las demás se cuentan por motivo en el resumen y quedan como estaban.

### 2.4 Qué pasa con las llamadas que no estaban en la prueba (AF4)
Se calculan al abrir el diálogo de activación:
- **Del mismo día:** llamadas que cumplen 2.1 y 2.3.1 pero no estaban en `case_ids` de la prueba (llegaron en una pasada posterior).
- **De días nuevos:** llamadas que cumplen 2.1 y 2.3.1, con `call_date` posterior al día probado, cuya corrida vigente no es de v{n} y se procesaron **después de terminar la prueba** (`ModelRun.run_at > evaluation.finished_at`). Un grupo por día.

Cada grupo es una casilla desmarcada con su costo estimado. Si se marca, al activar se encola una evaluación (`purpose = "apply"`) con v{n} sobre esas llamadas; cada resultado se aplica con las reglas 2.3 en el momento de guardarlo (si una persona empezó a evaluarla mientras tanto, no se toca).

### 2.5 Aplicar (promote)
Por cada llamada elegible, en la misma transacción de la activación:
- Se crea un `ModelRun` con `prompt_version = v{n}`, `model = pipeline_model`, `run_label = "v{n} automático"`, `cost_usd` y `latency_ms` de la prueba, `raw_response`, `findings`, `verdict`, `minor_only`, `applied_rule`, y se copian de la corrida anterior `input_data`, `user_prompt`, `rubric_version`, `catalog_refs`.
- La corrida anterior queda `is_current = False` (no se borra); la nueva `is_current = True`.
- Se pasa por `doubts.settle` (igual que el pipeline).
- `cost_usd` de la corrida nueva lleva el costo real de la prueba: el costo no se cuenta dos veces porque la prueba no crea `ModelRun`.

Historial de la versión: «Evaluó con v3.3 201 llamadas del 4 de diciembre (prueba del 7-dic, sin costo). No cambió 8: una persona ya las evaluó.». Bitácora (`accounts.log`): `prompt_day_applied`, con día y conteos.

Volver a la versión anterior **no** devuelve esas llamadas (R-AF4); el diálogo de «Volver a v{a}» lo avisa (§5.4).

### 2.6 Reporte diario y pasada en curso
- Si el día probado (o un día de AF4 marcado) ya tiene reporte generado, el resumen lo avisa; el reporte queda con «Hay cambios» (comportamiento existente). No se envía nada.
- Si hay una pasada del pipeline en curso al activar (Cambio 14, `pipeline_runs` con estado `running`), el resumen lo avisa: esa pasada termina con la versión con que partió.

## 3. Flujo optimizado (Fase 4)

```mermaid
flowchart TD
  A[Versión v3.3 · borrador, probada o retirada] --> B[Botón «Probar…»]
  B --> C[Diálogo ¿Probar v3.3?]
  C -->|Contra la referencia| D[Igual que hoy · n del golden set · costo]
  C -->|Sobre un día de llamadas| E[Selector de día · por defecto el más reciente · n llamadas · costo]
  E -->|Sin llamadas que probar| E1[Botón deshabilitado + motivo]
  E -->|Correr prueba · US$| F[Banner «Probando v3.3 sobre el 4 de diciembre · k de n»]
  F -->|Detener prueba| F1[Detenida · no sirve para activar ni aplicar]
  F -->|Termina| G[Pestaña Prueba · vista «Sobre el 4 de diciembre»]
  D -->|Termina| G2[Pestaña Prueba · vista «Contra la referencia»]
  G --> H[Activar v3.3]
  G2 --> H
  H --> I{¿Hay prueba sobre un día terminada?}
  I -- No --> J[Diálogo de siempre + aviso si falta la referencia]
  I -- Sí --> K[Diálogo con resumen de impacto · casilla marcada · casillas AF4 desmarcadas]
  K -->|Activar v3.3 y evaluar el 4 de diciembre| L[v3.3 vigente · 201 llamadas evaluadas con v3.3 · toast]
  K -->|Desmarca y «Activar v3.3»| M[v3.3 vigente · el día queda como estaba]
  L -->|Marcó AF4| N[Banner «Evaluando con v3.3 las 12 llamadas que faltaban · k de n»]
  J --> M
```

### Auditoría del flujo

| Hallazgo | Tipo | Cambio |
|---|---|---|
| Hoy, para dejar el día evaluado: probar (golden) → activar → consola `--revalidate` (paga de nuevo) | Pasos de más, redundancia de costo | Prueba sobre el día + casilla al activar. Consola fuera del flujo. |
| El modelo de la prueba podría no ser el del pipeline y la prueba no serviría para aplicar | Callejón sin salida | Modelo fijo = `pipeline_model` en la prueba sobre un día (2.2). |
| Activar después de que llegue otro día dejaría ese día con la versión vieja sin que el admin lo note | Error silencioso | Grupo «No estaban en la prueba» con casilla y costo (2.4). |
| Una persona evalúa la llamada entre la prueba y la activación | Conflicto | Elegibilidad se calcula al activar y otra vez al guardar cada resultado de AF4 (2.3, 2.4). |
| Activar sin prueba contra la referencia | Riesgo (AF1 B) | Aviso visible en el diálogo + enlace «Probar contra la referencia», sin bloquear. |
| Detener una prueba sobre un día a medias | Estado ambiguo | Una prueba detenida no habilita activar ni se ofrece para aplicar (mismo criterio que la de referencia). |

**Conteo (caso 4-dic, desde la versión creada hasta el día evaluado):** hoy 5 pasos + consola + 2 pagos; propuesto 4 clics (Probar… → Correr prueba → Activar → Activar y evaluar) y 1 pago.

## 4. Pantallas: probar (Fases 5-7a)

### 4.1 Botón y diálogo «¿Probar v3.3?» (`TestDialog`, reemplaza al actual)

- Botón de la cabecera: **«Probar…»** (ícono `FlaskConical`), visible según 2.2. En `test_failed` sigue diciendo «Reintentar la prueba» y abre el mismo diálogo con la última opción usada.
- Patrón: `Dialog` con un grupo de radio (`fieldset` + `legend`), no pestañas: es una elección con consecuencias distintas.

```
¿Probar v3.3?
──────────────────────────────────────────────────────────
¿Sobre qué llamadas?
( ) Contra la referencia
    142 llamadas de validación que traen la planilla de la corredora.
    Mide si la versión acierta más o menos que la vigente.
(•) Sobre un día de llamadas
    Compara v3.3 con la evaluación vigente en las mismas llamadas.
    No hay planilla: muestra qué cambia, no si acierta.

    Día   [ 4 de diciembre · 209 llamadas         ▾ ]
          209 llamadas · 7 ya evaluadas por una persona · evaluadas hoy con v3.2

Modelo: gemini-3-8-flash (el del pipeline diario)
Costo estimado: 1,25 USD (0,0060 USD por llamada, según las últimas corridas de este modelo).
Tiempo estimado: 4 min. Puedes detener la prueba en cualquier momento.
Al activar v3.3 podrás dejar estas llamadas evaluadas con v3.3 sin volver a pagar.

                                   [Correr prueba · 1,25 USD] [Cancelar]
```

Reglas del diálogo:
- Opción por defecto: «Contra la referencia» si la versión nunca se probó; «Sobre un día de llamadas» si ya tiene la de referencia. `?test=1` (Cambio 18) abre con «Contra la referencia».
- Al elegir «Contra la referencia» se muestra el contenido actual del diálogo (modelo elegible como hoy).
- Selector de día: `select` nativo con los últimos 14 días que tienen llamadas, más reciente primero. Texto de cada opción: «{d de mes} · {n} llamadas». Debajo, la línea de contexto del día elegido: «{n} llamadas · {r} ya evaluadas por una persona · evaluadas hoy con v{x}» (si hay mezcla: «con v3.2 (190) y v3.1 (19)»). Si la versión ya se probó sobre ese día: «v3.3 ya se probó sobre este día el {fecha}.» (no bloquea).
- El costo y el tiempo se recalculan al cambiar de día (`aria-live="polite"` en el bloque).
- Sin días con llamadas: el radio «Sobre un día de llamadas» queda deshabilitado con la ayuda «Aún no llegan llamadas diarias.».
- Día con 0 llamadas que probar (todas sin corrida): botón deshabilitado y «Ninguna llamada de este día tiene una evaluación de Qubyt para comparar.».

### 4.2 Banner de avance (`EvaluationBanner`)
Igual que hoy, con el texto según el tipo:
- Referencia: «Probando v3.3 contra la referencia · 40 de 142 llamadas · 0,24 USD» (hoy: «Probando v3.3 · …»).
- Día: «Probando v3.3 sobre el 4 de diciembre · 120 de 209 llamadas · 0,72 USD».
- Aplicar (AF4, tras activar): «Evaluando con v3.3 las 12 llamadas que faltaban del 4 de diciembre · 5 de 12 · 0,03 USD». Botón «Detener».
- Terminada: «Prueba sobre el 4 de diciembre terminada · 209 llamadas · Costo real: 1,19 USD».
- Detenida y fallida: textos actuales, con «sobre el {día}» cuando aplica.

Mientras haya una prueba en cola o corriendo, «Activar v3.3» queda deshabilitado con la ayuda «Espera a que termine la prueba para activar.» (`aria-describedby`).

### 4.3 Pestaña «Prueba»: dos vistas

Si la versión tiene las dos pruebas, arriba de la pestaña va un control segmentado (`role="radiogroup"`, mismo estilo `.tabs` en tamaño chico): **«Contra la referencia» · «Sobre el 4 de diciembre»**. Por defecto, la última que terminó. Si solo tiene una, no hay control: se muestra esa con su título. `?tab=test&view=day` abre la vista del día.

La vista «Contra la referencia» no cambia.

### 4.4 Vista «Sobre el 4 de diciembre»

```
Resultado sobre el 4 de diciembre
Las mismas 209 llamadas, evaluadas con v3.2 (vigente) y con v3.3. No hay planilla de la
corredora: esto muestra qué cambia, no si acierta.            Probada el 7-dic por Johannes

┌ summary-box ────────────────────────────────────────────────────────────────────┐
│ No cumple: 121 con v3.2 → 43 con v3.3                                           │
│ 78 llamadas cambian de veredicto: 75 pasan a Cumple · 3 pasan a No cumple        │
│ Coincidencia con el evaluador en las 7 que evaluó una persona: 57 % → 86 % (?)  │
└─────────────────────────────────────────────────────────────────────────────────┘

Veredicto                v3.2 (vigente)   v3.3
Cumple                   85               163     +78
No cumple               121                43     −78
Dudosa                    3                 3      0
Con error                 —                 0

No cumple por criterio (ordenado por la diferencia)
Criterio                                  v3.2   v3.3   Diferencia
15 · Medio de pago                          84      6       −78
2  · Información del seguro                 20     22        +2
…  (solo filas con diferencia; «Ver todos los criterios» muestra el resto)

Llamadas que cambian (78)     Filtro: [Todas ▾ | Pasan a Cumple | Pasan a No cumple | Cambian criterios]
Hora   Ejecutivo        v3.2        v3.3       Criterios que cambian         Evaluador
10:42  J. Pérez         No cumple → Cumple     15 ya no falla                —
11:03  M. Soto          Cumple    → No cumple  2 ahora falla                 No cumple
…                                                                    [Pager, 25 por página]

Costo real 1,19 USD · 0,0057 USD por llamada · 0 con error · Latencia promedio 6,2 s
```

Reglas:
- Veredictos con texto + `Badge` (no solo color). Diferencias con signo y la palabra en `sr-only` («baja 78»). Las dudosas de v3.3 ya pasaron por `doubts.settle`, para comparar igual que el pipeline.
- «Coincidencia con el evaluador» solo si hay al menos 1 evaluada; con menos de 20, la ayuda dice «Pocas llamadas: tómalo como referencia, no como medida.». `MetricHelp`: «De las llamadas de este día que evaluó una persona, en cuántas el veredicto de Qubyt coincide con el de la persona.».
- La lista incluye también «Cambian criterios» (mismo veredicto, distintos criterios que fallan); el contador del título cuenta solo cambios de veredicto.
- Cada fila abre la llamada en `/admin/prompts/[version]/calls/[caseId]?view=day` (reusa `CaseReviewView`): en lugar de «Planilla de la corredora» muestra la columna «v3.2 (vigente)» por criterio, con comentario y citas de cada versión. Si una persona la evaluó, se muestra su decisión como hoy.
- Estado vacío (0 cambios): «v3.3 evalúa igual que v3.2 las 209 llamadas de este día.».
- Cargando / error: `AsyncView what="el resultado de la prueba"`.
- Si el día cambió desde la prueba (llamadas nuevas o evaluadas), banner informativo arriba: «Desde la prueba, 12 llamadas de este día llegaron después y 3 las evaluó una persona. Lo verás al activar.».

## 5. Pantallas: activar

### 5.1 Cuándo se muestra cada variante
- Sin prueba sobre un día terminada (o la última fue con otro modelo, o se detuvo): diálogo actual + aviso de referencia si corresponde (5.3).
- Con prueba sobre un día terminada: diálogo con resumen (5.2). Se usa la **última** prueba sobre un día terminada de la versión.

### 5.2 Diálogo con resumen (AF5 A)

```
¿Activar el prompt v3.3?
Reemplaza a v3.2 para los lotes que lleguen desde ahora.

[aviso ámbar si falta la referencia, ver 5.3]

Prueba sobre el 4 de diciembre (209 llamadas) · v3.2 → v3.3
[x] Dejar evaluadas con v3.3 las 201 llamadas del 4 de diciembre, sin costo
    · 76 cambian de veredicto (73 a Cumple, 3 a No cumple)
    · No cambian 8: una persona ya las evaluó o las está evaluando
    · Ese día ya tiene reporte generado: quedará con «Hay cambios». No se envía nada.

No estaban en la prueba
[ ] Evaluar también con v3.3 las 12 llamadas del 4 de diciembre que llegaron después · 0,07 USD
[ ] Evaluar también con v3.3 las 180 llamadas del 5 de diciembre (llegaron con v3.2) · 1,08 USD

Razón de la activación (obligatorio)
[ El lote del 4-dic trae códigos internos en la cuenta de cargo… ]

            [Activar v3.3 y evaluar el 4 de diciembre]   [Cancelar]
```

Reglas:
- Casilla principal **marcada** por defecto (AF5 A); casillas de «No estaban en la prueba» **desmarcadas** (AF4 A). Cada casilla es un `<input type="checkbox">` con su `<label>` completo; las viñetas son `aria-describedby` de la casilla.
- Los conteos vienen de `activation-preview` (§7) y se calculan al abrir el diálogo, no los de la prueba: así reflejan lo que pasó desde entonces.
- Viñetas condicionales: «No cambian {n}» solo si n > 0, con el detalle por motivo en una sola línea: «una persona ya las evaluó o las está evaluando ({a})», «cambiaron desde la prueba ({b})», «tuvieron error en la prueba ({c})». Aviso de reporte solo si hay reporte generado para ese día. Aviso de pasada en curso (2.6): «Hay una pasada del pipeline en curso con v3.2: esas llamadas quedarán con v3.2.».
- El bloque «No estaban en la prueba» solo aparece si hay algún grupo; máximo 7 grupos (días), el resto en una línea «y {n} días más: pruébalos aparte». Sin costo estimable: «costo no estimable».
- Texto del botón según las casillas:
  - Principal marcada: «Activar v3.3 y evaluar el 4 de diciembre».
  - Principal desmarcada y ninguna otra: «Activar v3.3».
  - Con casillas de AF4 marcadas, se agrega el costo total de esas: «Activar v3.3 y evaluar el 4 de diciembre · 1,15 USD».
- Si 0 llamadas son elegibles, la casilla principal no aparece; en su lugar: «Ninguna llamada del 4 de diciembre se puede dejar con v3.3: {motivo}.».
- Prueba con otro modelo (versiones probadas antes de este cambio): «La prueba sobre el 4 de diciembre usó {modelo}; el pipeline usa {modelo}. Para dejar el día evaluado con v3.3, pruébala de nuevo sobre ese día.» Sin casilla.
- Se mantiene el resumen y el aviso de «Coincidencia con la planilla» actuales cuando existe la prueba de referencia.
- Errores (409): «El día cambió mientras activabas. Revisa el resumen y vuelve a confirmar.» (recarga el preview); genérico: «No pudimos activar la versión. Intenta de nuevo.».

Después de activar:
- Toast: «Prompt v3.3 vigente. 201 llamadas del 4 de diciembre quedaron evaluadas con v3.3.» (sin aplicar: el toast actual).
- Si se marcaron grupos de AF4: banner de avance (4.2). Al terminar: «Listo: 190 de 192 llamadas quedaron evaluadas con v3.3. 2 no cambiaron porque una persona empezó a evaluarlas.».

### 5.3 Aviso cuando falta la prueba contra la referencia (AF1 B)
Si la versión no tiene una prueba contra la referencia terminada, arriba del diálogo (ámbar, ícono `AlertTriangle`, `role="note"`, no `alert`: no bloquea):

> v3.3 no se probó contra la referencia: no sabemos si acierta más o menos que v3.2 frente a la planilla de la corredora. **Probar contra la referencia** (enlace que cierra el diálogo y abre «Probar…» con esa opción)

No cambia el botón ni exige marcar nada.

### 5.4 Diálogo «Volver a v{a}» (rollback)
Si la versión que se retira dejó días evaluados con ella, se agrega una línea: «Las 201 llamadas del 4 de diciembre quedan evaluadas con v3.3. Volver no las cambia.».

### 5.5 Historial y bitácora
Nuevas entradas en el historial de la versión:
- «Inició la prueba sobre el 4 de diciembre · 209 llamadas» / «Terminó la prueba sobre el 4 de diciembre · 209 llamadas · 1,19 USD».
- «Activó la versión» + «Evaluó con v3.3 201 llamadas del 4 de diciembre (prueba del 7-dic, sin costo). No cambió 8.»
- «Evaluó con v3.3 190 de 192 llamadas que no estaban en la prueba (4 y 5 de diciembre) · 1,10 USD.»

## 6. Accesibilidad (WCAG 2.2 AA)
- Radio y casillas con `label` completos; foco visible; el orden de tabulación sigue el visual.
- Bloques que se recalculan (costo al cambiar de día, conteos del preview) con `aria-live="polite"`.
- Cambios de veredicto con texto y signo, no solo color; los avisos ámbar con ícono y texto.
- Objetivos de 24 px o más (casillas, filtro, control segmentado).
- El control segmentado es `role="radiogroup"` con flechas del teclado nativas de los radios (no se reactivan atajos: AE10).

## 7. Backend (para programar)

### 7.1 Modelo
- `PromptEvaluation.purpose`: nuevos valores `"day"` (prueba sobre un día) y `"apply"` (evaluar lo que no estaba en la prueba, AF4). Nuevo campo `day: str | None` (fecha `YYYY-MM-DD`) y `source_evaluation_id: str | None` (para `apply`, la prueba de origen). Migración chica (dos columnas nulas).
- Resultado por llamada para `day`/`apply`, además de lo actual: `raw` (dict de `extract_audit`), `appliedRule`, `minorOnly`, `baseRunId`, `baseVersion`, `baseVerdict`, `baseFailCriteria`, `app` (decisión de la persona si hay). `score()` ya calcula casi todo; falta devolver `audit`, `applied_rule` y `minor_only` de `real_calls.verdict`.
- Las dudosas del resultado se pasan por la misma lógica de `doubts.settle` antes de guardar (para comparar igual que el pipeline). Extraer de `settle` una función pura sobre `(verdict, findings, raw)`.

### 7.2 Servicio (`prompt_evaluation.py`)
- `day_cases(session, day) -> list[(Case, ModelRun)]` según 2.1.
- `days(session, limit=14)` → `[{day, calls, reviewed, versions: {"3.2": 190}, testedOn: [fechas]}]`.
- `estimate_day(session, day)` → como `estimate`, con `pipeline_model`.
- `start_day(session, row, actor, day)`: valida 2.2, crea la evaluación (`purpose="day"`, `model=pipeline_model`); si `row.status in ("draft","test_failed")` pasa a `testing`. Historial.
- En `run_evaluation`, al terminar: para `day` también `row.status="tested"` y `tested_at` si venía de `testing`; métricas con `day_metrics(results)` (veredictos, cambios, por criterio, coincidencia con el evaluador, costo, errores).
- `latest(session, version)` sigue devolviendo la de referencia; nuevo `latest_day(session, version)`; `running(session, version)` = cualquiera en cola o corriendo (para 2.2 y para deshabilitar activar).
- `activation_preview(session, version)` → `{day, testId, model, modelMatches, eligible, changed: {toCompliant, toNonCompliant}, skipped: {reviewed, changedSince, error}, reportGenerated, pipelineRunning, missing: [{day, calls, totalUsd}], referenceTested}`.
- `promote(session, evaluation, actor, case_ids=None)`: aplica 2.3 y 2.5; devuelve conteos. Usado por `activate` y por el guardado de lotes de `apply`.
- `start_apply(session, version, actor, groups)`: crea `purpose="apply"` con los `case_ids` de los grupos marcados; en `save()` de `run_evaluation`, si `purpose=="apply"`, llama a `promote` con los resultados del lote.

### 7.3 Registro (`prompt_registry.activate`)
Sin cambios de regla (ya acepta `tested`). La aplicación va en la ruta, en la misma transacción que la activación.

### 7.4 API (`routes_admin.py`)
| Método | Ruta | Cuerpo / query | Respuesta |
|---|---|---|---|
| GET | `/admin/prompts/{v}/days` | — | lista de 7.2 `days` |
| GET | `/admin/prompts/{v}/estimate` | `?day=YYYY-MM-DD` (nuevo, opcional) | con `day`: estimación de la prueba sobre ese día |
| POST | `/admin/prompts/{v}/evaluation` | `{ model?, confirm, day? }` | con `day`: `start_day`; 409 `no_day_calls`, `test_running`, `invalid_state` |
| POST | `/admin/prompts/{v}/evaluation/stop` | — | detiene la que esté corriendo (cualquier tipo) |
| GET | `/admin/prompts/{v}` | — | suma `dayEvaluation` (última `day`), `applyEvaluation` (última `apply`), `testRunning` |
| GET | `/admin/prompts/{v}/day-test/calls` | `?change=all\|to_compliant\|to_non_compliant\|criteria&page=` | filas de la lista de 4.4 |
| GET | `/admin/prompts/{v}/activation-preview` | — | 7.2 |
| POST | `/admin/prompts/{v}/activate` | `{ reason, applyDay: bool, applyMissing: string[] }` (días de AF4) | 204; 409 `preview_changed` si el conteo elegible bajó a 0 o cambió la prueba usada |

Bitácora: `prompt_day_tested`, `prompt_day_applied`, `prompt_apply_started`.

### 7.5 Front
- `prompt-version.tsx`: `TestDialog` con radio y selector (4.1); `EvaluationBanner` por tipo (4.2); `canTest` según 2.2 y `testRunning`; `TestTab` con control segmentado y nueva `DayTestView` (4.4); `ActivateDialog` con preview, casillas y textos (5.2-5.4).
- `calls/[caseId]/case-review.tsx`: modo `view=day` con la columna «v{a} (vigente)» en lugar de la planilla.
- `lib/api`: `listPromptDays`, `estimatePromptTest(version, model, day?)`, `startPromptTest(version, model, day?)`, `getDayTestCalls`, `getActivationPreview`, `activatePromptVersion(v, reason, applyDay, applyMissing)`.

### 7.6 Tests mínimos
- Elegibilidad 2.3: evaluada por persona, bloqueada, corrida cambiada, error → no se tocan.
- `promote` crea `ModelRun` vigente con etiqueta `automático`, deja la anterior y no suma costo de nuevo.
- `day` con `draft` deja `tested`; con `tested` no cambia el estado; no se puede probar la `active`; una prueba a la vez.
- `apply` respeta 2.3 al guardar cada lote.
- Preview: grupos AF4 del mismo día y de días posteriores.

## 8. Plan de validación (7c, comprimido)
Sin test con usuarios (D-21). Revisión en el navegador con datos sintéticos, con el doble de la IA (sin costo, por la regla de no correr IA pagada sin motivo): un día con 20 llamadas, 3 evaluadas por una persona, 1 bloqueada, 2 que llegan después de la prueba; activar con y sin la casilla; con y sin prueba de referencia; rollback. Después, con OK de Johannes y el costo a la vista, el caso real del 4-dic.

**Heurísticas (Nielsen) revisadas:** visibilidad del estado (banner por tipo, conteos al activar), control y libertad (casillas, nada se borra), prevención de errores (modelo fijo, elegibilidad al activar, aviso de referencia), consistencia (mismo «día» que Llamadas diarias y Reportes diarios), reconocimiento antes que recuerdo (resumen con números, no «ver la prueba»). Severidad residual: menor, el rollback no devuelve el día (R-AF4), avisado.
