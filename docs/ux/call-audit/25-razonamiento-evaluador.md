# Cambio 25 · Razonamiento del evaluador en Análisis de discrepancias

- **Tipo:** cambio menor sobre diseño aprobado (revisión rápida, sin repetir fases). No toca CUJ ni AI: suma un dato a tarjetas que ya existen.
- **Fecha:** 2026-12-02 · **Estado:** propuesta, **pendiente de aprobación** (§9).
- **Rama:** `feature/discrepancy-evaluator-reasoning`. Backend hecho (prompt `discrepancy_analysis` v1.4.0, `discrepancy_runs.for_role`); sin UI.
- **Pedido:** la IA del análisis de discrepancias ya recibe la «Observación de calidad» de cada llamada (Cambio 23) y devuelve, por patrón y por observación suelta, un juicio sobre el razonamiento del evaluador. Sirve para decidir si calibrar al evaluador.
- **Restricción dura (Johannes, 2026-12-02):** lo ve **solo `qubico_admin`**. Ni `qubico_viewer`, ni verificador, ni supervisor, ni evaluador. No aparece en la vista de verificación por llamada.
- **Trazabilidad:** extiende Cambio 16 (patrones, causa «evaluador», propuesta `calibrate_evaluator`), Cambio 19 (síntesis «Antes de aceptar»), Cambio 20 (D-93 a D-95: Patrones por motivo, observaciones, «Para calibrar con el evaluador») y Cambio 23 (término «Observación de calidad»). Supuestos H-164 a H-172. Decisiones D-111 a D-114 (textos de los estados, cuarto estado, marcas por caso).

## 1. Contrato (ya en el backend)

```ts
// En DiscrepancyPattern (patrón u observación suelta) y DiscrepancyPatternDetail
evaluatorReasoning?: { holds: "yes" | "partly" | "no"; text: string } | null;
```

| Valor | Significa | Quién lo recibe |
|---|---|---|
| objeto | La IA juzgó el razonamiento del evaluador con sus observaciones de calidad | solo `qubico_admin` |
| `null` | Ningún caso trae observación pertinente al motivo, o el análisis es anterior a v1.4.0 | solo `qubico_admin` |
| campo ausente | Rol sin permiso: la API lo quita a cualquier profundidad (`without_admin_only`) en `GET /api/admin/discrepancies`, `/patterns/{id}` y `/follow-up` | `qubico_viewer` |

`holds = "no"` incluye que el evaluador aplicó un criterio más estricto, más amplio o distinto que la pauta. El prompt prohíbe que el juicio aparezca en `title`, `explanation`, `summary` o en el texto de la observación, así que **el único lugar donde existe es este campo**.

### 1.1 Estados (cuatro)

Textos: decisiones textuales de Johannes (D-111 y D-112, 2026-12-02). Reemplazan a «Se sostiene / en parte / no se sostiene» de la primera versión de esta propuesta.

| Estado en UI | Cuándo | Tono del badge | Valor de filtro |
|---|---|---|---|
| **Observación incorrecta** | `holds = "no"` y **no** se cumple la regla de «no detallada» | `ink` (el accionable: candidato a calibrar) | `no` |
| **Observación en parte mal aplicada** | `holds = "partly"` | `neutral` | `partly` |
| **Observación no detallada para este criterio** | `holds = "no"` **y** la mayoría de los desacuerdos del grupo son fp (Qubyt no cumple, evaluador cumple): la observación habla de otra cosa y no explica la marca del evaluador en este criterio | `neutral`, con borde punteado en el badge (`border-style: dashed`) para distinguirlo de «en parte» sin usar color | `undetailed` |
| **Observación correcta** | `holds = "yes"` | `blue` | `yes` |

Sin rojo ni ámbar en ninguno (ya significan «No cumple» y «Dudoso»). El texto del badge siempre lleva el estado; el punteado es refuerzo, no la única señal (1.4.1).

**Regla de derivación de «no detallada» (R-25.4, sin IA):** `holds === "no" && kindCounts.fp * 2 > kindCounts.fp + kindCounts.fn + kindCounts.uncertain` (mayoría estricta; en empate queda «Observación incorrecta»). Se calcula en un solo helper del front (`reasoningState(p)` en `lib/discrepancy-labels.ts`) a partir de `kindCounts`, que ya viene en cada patrón y observación. El informe Markdown del backend (`EVALUATOR_HOLDS_LABEL` en `discrepancy_analysis.py`) debe usar la misma regla para no decir distinto que la UI. Si el prompt v1.4.1 trae su propio valor para este caso, ese valor manda y la derivación queda solo para análisis anteriores (H-171).

**Valores desconocidos:** cualquier otro valor de `holds` se trata como si no viniera juicio (no se pinta el bloque) hasta que tenga texto y tono (H-170).

**Regla de render (R-25.1):** el bloque se pinta solo si `p.evaluatorReasoning` es un objeto **y** el rol de la sesión es `qubico_admin`. La doble condición protege el modo demo (el mock no pasa por `for_role`) y cualquier regresión de la API. Con `null` o ausente no se pinta nada (no se escribe «sin dato»; ver Q4).

## 2. Dónde aparece

| # | Lugar | Componente | Qué se ve | Recomendación |
|---|---|---|---|---|
| 1 | Patrones · tarjeta del patrón | `PatternCard` → `PatternBody` | Bloque completo (§3), después de «Evidencia» y antes de «Propuesta» | Sí |
| 2 | Patrones · fila de observación | `ObservationRow` | Bloque compacto, bajo la explicación | Sí |
| 3 | Detalle del patrón · síntesis «Antes de aceptar» | `pattern-detail.tsx` (`PatternSynthesis`) | Bloque completo, como primera línea de «Antes de aceptar» (es insumo de la decisión, junto a «Más razón») | Sí; en el detalle **no** se repite en la tarjeta de abajo |
| 4 | Seguimiento · «Para calibrar con el evaluador» | `discrepancy-follow-up.tsx` | Bloque compacto bajo cada ítem | Sí (Q2) |
| 5 | Diálogo «¿Aceptar esta observación/propuesta?» | `AcceptDialog` | Solo lectura, en el contexto, **nunca** precargado en «Texto para calibrar» | Ver Q3 |
| 6 | Filtro en Patrones | `FilterSelect` | «Razonamiento del evaluador»: Todos · Observación incorrecta · Observación en parte mal aplicada · Observación no detallada para este criterio · Observación correcta · Sin juicio | Ver Q1 |
| — | Vista de la llamada (`calls/[id]`), verificación por llamada (`admin/prompts/[version]/calls/[caseId]`), Discrepancias con la planilla del supervisor (`/discrepancies`), Resumen y Evaluadores | — | **Nada** | Fuera (restricción dura y §8) |

## 3. El bloque

```
┌───────────────────────────────────────────────────────────────────────┐
│ Razonamiento del evaluador  [Observación incorrecta] 🔒 Solo admin Qubico │  ← 13 px peso 600 · badge · nota 12 px muted
│ Exige que el ejecutivo diga el medio de pago (min 5:17), algo que la   │  ← 14 px, texto de Qubyt
│ pauta del criterio 7 no pide. En 3 de los 4 desacuerdos anota lo mismo.│
└───────────────────────────────────────────────────────────────────────┘
```

| Elemento | Estilo (tokens existentes, sin tokens nuevos) |
|---|---|
| Contenedor | `<section aria-label="Razonamiento del evaluador, solo admin Qubico">`; `border-left: 3px solid var(--neutral-500)`; `background: var(--muted)` (o el gris de `.help`); `padding: 6px 10px`; `border-radius: var(--radius-sm)`. Clase nueva `.admin-only-note` en `globals.css` |
| Etiqueta | «Razonamiento del evaluador», 13 px, peso 600, `--ink-900` |
| Badge | `StatusBadge` con texto siempre visible: los cuatro estados de §1.1 (D-111, D-112): `ink` «Observación incorrecta», `neutral` «Observación en parte mal aplicada», `neutral` punteado «Observación no detallada para este criterio», `blue` «Observación correcta». El estado sale de `reasoningState(p)`, nunca directo de `holds` |
| Nota de acceso | ícono candado (lucide `Lock`, 12 px, `aria-hidden`) + «Solo admin Qubico», 12 px, `--muted-foreground`, alineada a la derecha; en < 640 px pasa bajo la etiqueta |
| Texto | 14 px, `--ink-900`, `line-height 1.5`, `overflow-wrap: anywhere`. Completo en tarjeta, detalle y seguimiento; en `ObservationRow` corta a 2 líneas con «Ver más» / «Ver menos» (`aria-expanded`) |
| Variante compacta (2 y 4) | Sin contenedor con fondo: una línea `help` con etiqueta + badge + texto; la nota «Solo admin Qubico» se mantiene |

Por qué estos tonos: rojo y ámbar ya significan «No cumple» y «Dudoso» en toda la app (y el ámbar marca citas); verde/rojo para el evaluador se leería como un veredicto sobre la llamada. `ink` destaca el caso accionable («Observación incorrecta» = candidato a calibrar) sin reusar un color de veredicto. El gris y el candado separan el bloque de lo que se puede compartir (H-166).

## 4. Comportamiento

| Caso | Qué se ve |
|---|---|
| Admin, juicio presente | Bloque en los lugares 1–4 (y 5 si Q3 = sí) |
| Admin, `null` | Nada en tarjeta, fila ni seguimiento. En el detalle, nada (Q4 propone alternativa) |
| `qubico_viewer` y cualquier otro rol | Nada; tampoco el filtro del §2.6 ni la opción en URL (`?reasoning=` se ignora) |
| Análisis anterior (`readOnly`) | Se muestra igual si vino; es lectura |
| Decidido (aceptado, descartado, calibrado) | Se sigue mostrando: explica por qué se calibró |
| «Copiar» de Seguimiento, texto para calibrar, nombre de la versión del prompt, exportaciones | **Nunca** incluyen el juicio (R-25.3) |
| Filtro (si Q1 = sí) | Parámetro `reasoning=no|partly|undetailed|yes|none` (`no` filtra solo «incorrecta», ya sin las «no detalladas») en la URL de Patrones, junto a `cause`, `type`, etc.; cuenta en «Quitar filtros». Cuenta del panel lateral sin cambios |

## 5. Textos (UX writing)

| Lugar | Texto |
|---|---|
| Etiqueta del bloque y del filtro | Razonamiento del evaluador |
| `holds = yes` | Observación correcta |
| `holds = partly` | Observación en parte mal aplicada |
| `holds = no` | Observación incorrecta |
| `holds = no` + mayoría fp (R-25.4) | Observación no detallada para este criterio |
| `title` del badge «no detallada» | La observación del evaluador habla de otra cosa y no explica su marca en este criterio. |
| Opción de filtro sin dato | Sin juicio |
| Nota de acceso | Solo admin Qubico |
| `title` del candado / tooltip | Lo ve solo el admin Qubico. No lo copies en textos para la empresa ni para el evaluador. |
| Expandir / contraer | Ver más / Ver menos |
| Ayuda del filtro (si Q1 = sí) | Lo que Qubyt opina de las observaciones de calidad del evaluador en estos desacuerdos. |

Reglas: «evaluador» siempre (no auditor ni revisor); la IA es «Qubyt»; nunca «criterio obtuso» ni juicios sobre la persona en el copy fijo (el texto variable es de Qubyt y ya viene acotado por el prompt).

Glosario (agregar a `06-ux-writing.md` al aprobar):

| Término | Definición | Campo |
|---|---|---|
| **Razonamiento del evaluador** | Juicio de Qubyt, por patrón u observación, sobre si las observaciones de calidad del evaluador se sostienen contra la pauta y la transcripción. Solo lo ve el admin Qubico | `evaluatorReasoning` |
| **Observación correcta / en parte mal aplicada / incorrecta** | `yes` / `partly` / `no` (D-111). «Incorrecta» incluye exigir algo que la pauta no pide | `evaluatorReasoning.holds` |
| **Observación no detallada para este criterio** | `no` con mayoría de desacuerdos fp: la observación del evaluador habla de otra cosa y no explica su marca en este criterio (D-112, R-25.4) | derivado: `reasoningState(p)` |
| **Qubyt cumple / Qubyt no cumple / Qubyt dudoso** | Marca de Qubyt en un caso. Nunca «IA cumple / IA incumple / IA dudosa» (D-113) | `aiVerdict` |
| **Evaluador cumple / Evaluador no cumple** | Marca del evaluador de la corredora (planilla) en un caso (D-113) | `clientFail` |

## 5.1 Marcas por caso en el detalle del patrón (D-113, D-114)

Decisión textual de Johannes: nunca «IA incumple / IA cumple / IA dudosa». En el detalle del patrón (`pattern-detail.tsx`) y en cualquier columna de desacuerdo o marca:

| Lugar | Hoy | Queda |
|---|---|---|
| Encabezados de la tabla de desacuerdos | «IA» · «Planilla» | **«Qubyt»** · **«Evaluador»** |
| Celda de la marca de la IA | Cumple / No cumple / Dudosa | **Qubyt cumple / Qubyt no cumple / Qubyt dudoso** (No aplica → «Qubyt no aplica») |
| Celda de la planilla | Cumple / No cumple | **Evaluador cumple / Evaluador no cumple** |
| Encabezado de la cita | «Cita de la IA · comentario en la planilla» | **«Cita de Qubyt · comentario del evaluador»** |
| Prefijos dentro de la celda | «IA:» · «Planilla:» | **«Qubyt:»** · **«Evaluador:»** |
| Leyenda de `CaseMix` (tarjetas y síntesis) | «{n} solo la IA · {n} omitidos · {n} dudosas» | **«{n} Qubyt no cumple, evaluador cumple · {n} Qubyt cumple, evaluador no cumple · {n} Qubyt dudoso»** |
| Badge de dirección (`DIRECTION`) | «Solo la IA detectó» · «Omitidos por la IA» · «IA dudosa» | **«Qubyt no cumple, evaluador cumple»** · **«Qubyt cumple, evaluador no cumple»** · **«Qubyt dudoso»** (· «Mixto» sin cambio) |

La columna «Revisión manual» (revisión Qubico) mantiene «Cumple / No cumple / Dudosa» sin prefijo: no es Qubyt ni el evaluador. La marca repite el sujeto en cada celda a propósito: la tabla se lee por fila y con lector de pantalla sin depender del encabezado (D-114).

Fuera de este cambio pero afectado por D-113: «IA dudosa» en `/discrepancies` del supervisor (`app/(app)/discrepancies/page.tsx`, métrica y rama). Queda como pendiente para la revisión rápida de esa vista.

## 6. Accesibilidad (WCAG 2.2 AA)

- El estado va en texto en el badge, no solo por tono (1.4.1). El candado es decorativo; «Solo admin Qubico» está en texto.
- `<section aria-label>` en la variante completa; en la compacta, la etiqueta forma parte de la frase leída.
- Contraste: `--ink-900` y `--muted-foreground` sobre el fondo gris del bloque, verificar ≥ 4,5:1 al implementar; badges existentes ya validados.
- «Ver más»: `<button type="button" aria-expanded aria-controls>`; el texto completo está en el DOM (el corte es CSS).
- No agrega atajos; J/K/A/D/M (H-155) siguen igual y no se disparan con foco en «Ver más».
- Filtro: mismo `FilterSelect` con `<label>` visible.

## 7. Implementación (para el desarrollador)

1. `lib/api/admin-types.ts`: `EvaluatorReasoning` + campo opcional en `DiscrepancyPattern` y `DiscrepancyPatternDetail`.
2. `components/admin/evaluator-reasoning.tsx`: `EvaluatorReasoning({ p, compact })` con la regla R-25.1 (lee el rol de `useSession`). Etiquetas en `lib/discrepancy-labels.ts` (`HOLDS`).
3. Usarlo en `PatternBody` (no en el detalle, que lo muestra en `PatternSynthesis`; prop `withReasoning`), `ObservationRow`, `PatternSynthesis` y `discrepancy-follow-up.tsx`.
4. Mock (`discrepancy-mock.ts`, `mock-api.ts`): 3–4 ejemplos (`no`, `partly`, `yes`, `null`) y quitar el campo si el rol simulado no es `qubico_admin`.
5. Si Q1 = sí: filtro en `discrepancy-patterns.tsx` y `lib/discrepancy-url.ts`, visible solo para `qubico_admin`.
6. Prueba de front: con rol `qubico_viewer` el texto del juicio no está en el DOM.
7. Prueba unitaria de `reasoningState` (no + mayoría fp → no detallada; empate → incorrecta; valor desconocido → sin juicio).
8. Textos de §5.1 en `pattern-detail.tsx`, `discrepancy-charts.tsx` (`CaseMix`) y `discrepancy-labels.ts` (`DIRECTION`).

## 8. Fuera de alcance (posibles siguientes pasos)

- Tasa de «Observación incorrecta» por evaluador en la pestaña Evaluadores (requiere juicio por caso, hoy es por patrón).
- Mostrar la observación de calidad cruda de cada llamada en la tabla de desacuerdos del detalle (Q5).
- Cualquier presencia en la vista de la llamada o de verificación: excluida por la restricción.

## 9. Preguntas para Johannes

1. **¿Filtro «Razonamiento del evaluador» en Patrones** (Todos · Observación incorrecta · Observación en parte mal aplicada · Observación no detallada para este criterio · Observación correcta · Sin juicio), visible solo para el admin? Recomendación: **sí**; es la forma rápida de juntar los candidatos a calibrar de todos los motivos, y reusa `FilterSelect`.
2. **¿Mostrar el juicio también en Seguimiento → «Para calibrar con el evaluador»?** Recomendación: **sí**; es donde se prepara la conversación con el evaluador y ahí sirve saber qué exige de más. Con la nota «Solo admin Qubico» y fuera de cualquier texto copiable.
3. **En el diálogo «¿Aceptar…?» de una observación o de un patrón con propuesta «Calibrar con el evaluador», ¿mostrar el juicio como contexto de solo lectura?** Recomendación: **sí, solo lectura, sin precargarlo** en «Texto para calibrar», para que no termine por accidente en un texto que se comparte. Alternativa: no mostrarlo en el diálogo.
4. **Cuando el juicio es `null`, ¿el detalle del patrón dice algo?** Recomendación: **no decir nada** (A). Alternativa (B): una línea en «Antes de aceptar»: «Razonamiento del evaluador: sin observaciones de calidad sobre este criterio en estos desacuerdos». B tiene un problema: con un análisis anterior a v1.4.0 también llega `null` y la frase sería falsa.
5. **¿Mostrar la observación de calidad cruda de cada llamada en la tabla de desacuerdos del detalle del patrón**, para que el admin contraste el juicio con lo que escribió el evaluador? Recomendación: **sí, pero en un cambio aparte**; hoy el backend no la manda en `cases`. Y hay que decidir si la ve `qubico_viewer` (la observación cruda no es el juicio; en la llamada la ven supervisor y admin, D-24).

## 10. Revisión rápida contra lo aprobado

| Chequeo | Resultado |
|---|---|
| Trazabilidad | Cambio 16 (causa evaluador, `calibrate_evaluator`), 19 («Antes de aceptar»), 20 (D-93 a D-95), 23 (Observación de calidad). Requisitos R-25.1 a R-25.5 |
| Patrones y navegación | Reusa `StatusBadge`, `FilterSelect`, tarjeta y fila existentes; sin pantallas ni rutas nuevas |
| Accesibilidad | §6 |
| Microcopy y glosario | §5; términos nuevos «Razonamiento del evaluador», los cuatro estados (D-111, D-112) y las marcas «Qubyt …» / «Evaluador …» (D-113) |
| Dark patterns | No aplica |
| Registro Legal | Omitido por instrucción vigente de Johannes. La restricción de acceso es una decisión de producto, ya implementada en la API |

### Requisitos

- **R-25.1** El juicio se pinta solo si viene en la respuesta y la sesión es `qubico_admin`.
- **R-25.2** Nunca aparece en la vista de la llamada, en la verificación por llamada ni en `/discrepancies` del supervisor.
- **R-25.3** Nunca entra en textos copiables, editables ni exportables (texto para calibrar, «Copiar», versión del prompt).
- **R-25.4** «Observación no detallada para este criterio» = `holds "no"` + mayoría estricta de fp; una sola función, con el mismo criterio en el informe del backend.
- **R-25.5** Las marcas por caso nombran a Qubyt y al evaluador («Qubyt no cumple», «Evaluador cumple»); nunca «IA …».
