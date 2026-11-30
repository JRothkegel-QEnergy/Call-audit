# Cambio 23 · Observación de calidad en la vista de la llamada

- **Tipo:** cambio menor sobre diseño aprobado (revisión rápida, sin repetir fases).
- **Fecha:** 2026-11-30 · **Estado:** aprobado por Johannes (2026-11-30) e implementado. Johannes pidió que la tarjeta se llame «Observación de calidad», no «Planilla de calidad».
- **Pedido:** la planilla de retenciones (S4P / BancoEstado) trae la columna nueva «Observacion Calidad», el comentario del evaluador de calidad de la empresa que aprobó o rechazó la llamada. Johannes quiere que el supervisor la vea en la llamada, destacada y fácil de encontrar.
- **Pantalla:** detalle de llamada, `frontend/src/app/(app)/calls/[id]/call-detail.tsx`. Solo `seesClient` (supervisor y admin, D-24). El evaluador no la ve.
- **Trazabilidad:** extiende D-24/D-25 (veredicto de la planilla solo para el supervisor) y el glosario del Cambio 17 (D-71 a D-74, «Planilla de calidad»). Hipótesis H-160 a H-163.

## 1. Datos (lo que el front necesita del backend)

- Campo nuevo en `CaseDetail`: `externalQualityObservation: string | null`, leído de la columna «Observacion Calidad» al importar. Distinto de `externalComment` (columna COMENTARIO).
- Normalización al importar, no en el front: `trim`; si queda vacío, `"0"`, `"-"` o `"."` se guarda `null`. El resto se guarda tal cual («VSR», «sin ob», códigos de producto): son del evaluador y no los interpretamos.
- Llenar las llamadas ya cargadas con la reimportación de metadata sin IA (Cambio 15), sin re-correr la IA.

## 2. Ubicación y jerarquía

Reemplaza la fila actual «Planilla: [veredicto] [Planilla de calidad]» + `<details>` por **una sola tarjeta «Planilla de calidad»**, en el mismo lugar: bajo la cabecera y los banners de contexto (análisis / servicio), **antes** del aviso «Hallazgos generados por IA…». Así lo que dijo la persona de la empresa queda arriba y separado de lo que propone Qubyt.

```
┌─ Planilla de calidad ──────────────────────────────────────────────┐
│ [▣ Planilla de calidad]  [No cumple]                                │  ← fila 1: fuente + veredicto
│                                                                    │
│ Observación de calidad                                             │  ← etiqueta 12 px, muted
│ «[03:42] hasta [04:24] no menciona apoyo solidario 5 UF año 2018   │  ← 14 px, ink, peso 500
│  [04:25] hasta [06:44] no menciona Denuncia de siniestro 240 días» │     [mm:ss] = botón al audio
│ Ver observación completa                                           │  ← solo si se corta
│                                                                    │
│ ▸ Comentario en la planilla                                        │  ← lo de hoy, plegado
└────────────────────────────────────────────────────────────────────┘
```

Jerarquía: la observación es lo protagonista (texto más grande y con peso), el veredicto la acompaña, el comentario de la planilla queda secundario y plegado.

## 3. Estilo (tokens existentes, sin tokens nuevos)

| Elemento | Estilo |
|---|---|
| Tarjeta | `background: var(--blue-100)`; `border: 1px solid var(--blue-200)`; `border-left: 3px solid var(--blue-600)`; `border-radius: var(--radius-md)`; `padding: 10px 12px`; `max-width: 860px`; margen `mt-2`. Nueva clase `.client-note` en `globals.css`, hermana de `.banner` |
| Fila 1 | `SourceBadge source="client"` + `CallVerdictBadge` (sin cambios) |
| Etiqueta «Observación de calidad» | 12 px, `--muted-foreground`, peso 600 |
| Texto | 14 px, `--ink-900` (o `--blue-900`, 9.96:1 sobre `--blue-100`), peso 500, `line-height 1.5`, entre comillas «» como el comentario actual, `overflow-wrap: anywhere` |
| Minuto `[mm:ss]` | `<button>` inline, `--blue-900`, subrayado, `tabular-nums`, `padding: 2px 4px`, foco con el anillo estándar de la app |
| «Ver observación completa» | botón `ghost` chico, `--accent-foreground` |

Por qué azul y no ámbar: el ámbar ya significa «Dudoso» y marca las citas de evidencia (`.quote`). El azul claro de la marca no tiene significado de veredicto y destaca sobre el fondo de la página sin competir con rojo/verde.

## 4. Comportamiento

| Caso | Qué se ve |
|---|---|
| Hay observación (con o sin veredicto) | Tarjeta completa. Si no hay veredicto, la fila 1 muestra solo el badge de fuente |
| No hay observación, hay veredicto | Tarjeta sin el bloque de observación (veredicto + comentario plegado), igual que hoy pero en la tarjeta. No se escribe «sin observación» |
| Observación `null` por ruido («0», vacío) | Igual que el caso anterior: el ruido se filtra al importar |
| Sin veredicto, sin observación, sin comentario | No hay tarjeta (como hoy) |
| Texto largo (hasta ~1.340 caracteres) | Se corta a **4 líneas** (`line-clamp: 4`; a 860 px caben ~400 caracteres, la mediana de 78 se ve entera). Solo si se corta aparece «Ver observación completa» → expande en el lugar → «Ver menos». Sin modal |
| Saltos de línea del Excel | Se respetan (`white-space: pre-line`); los espacios dobles se muestran como uno |
| Minutos en el texto | Patrón `\b\d{1,2}:\d{2}\b` (05:17, 5:17, 03:42). Cada uno es un botón que lleva el audio a ese minuto (`setCurrentMs(ms)`), sin dar play, igual que tocar un turno de la transcripción. Números sin `:` («175794», «2018») no se tocan |
| Minuto mayor que la duración, o audio no disponible | Se muestra como texto normal, sin botón |

**Recomendación sobre los minutos: sí, en este alcance.** Es una función pura de texto (regex + el `setCurrentMs` que ya existe), ~20 líneas, y ahorra el paso más lento del supervisor: buscar a mano en el audio lo que el evaluador señaló.

## 5. Textos (UX writing, español de Chile)

| Lugar | Texto |
|---|---|
| Título accesible de la tarjeta (`aria-labelledby`) | Planilla de calidad |
| Etiqueta del bloque | Observación de calidad |
| Botón de minuto · `aria-label` y `title` | Ir al minuto {mm:ss} del audio |
| Expandir | Ver observación completa |
| Contraer | Ver menos |
| Comentario plegado (sin cambio) | Comentario en la planilla |

Glosario (agregar a `06-ux-writing.md` §Cambio 17 cuando se apruebe):

| Término | Definición | Campo |
|---|---|---|
| **Observación de calidad** | Comentario del evaluador de calidad de la empresa sobre por qué aprobó o rechazó la llamada; suele citar minutos del audio. Llega con la planilla | `externalQualityObservation` |

No usar «cliente» (D-71) ni «Observacion» sin tilde.

## 6. Accesibilidad (WCAG 2.2 AA)

- Tarjeta como `<section aria-labelledby>`; el texto se lee completo aunque esté cortado visualmente (el corte es solo CSS).
- Contraste: `--blue-900` sobre `--blue-100` 9.96:1; `--muted-foreground` sobre `--blue-100` verificar ≥ 4.5:1 al implementar (si no cumple, usar `--blue-900` para la etiqueta).
- Minutos: `<button type="button">`, navegables con Tab, con nombre accesible propio; subrayado además del color (1.4.1). Al saltar, el foco queda en el botón (no se mueve al reproductor) y el reproductor anuncia el tiempo como ya lo hace.
- Objetivo táctil: los minutos son objetivos dentro de un texto (excepción inline de 2.5.8), pero con `padding: 2px 4px` quedan cerca de 24 px de alto.
- Expandir/contraer: `<button aria-expanded aria-controls>`.
- Los atajos de teclado de la vista no se activan mientras el foco esté en estos botones (mismo criterio que los otros controles).

## 7. Revisión rápida contra lo aprobado

| Chequeo | Resultado |
|---|---|
| Trazabilidad | D-24/D-25 (solo supervisor/admin), D-71 a D-74 (nombre «Planilla de calidad») |
| Patrones y navegación | Reusa `SourceBadge`, `CallVerdictBadge`, `<details>`, salto al audio de la transcripción. Sin navegación nueva |
| Accesibilidad | §6 |
| Microcopy y glosario | §5; término nuevo «Observación de calidad» |
| Dark patterns | No aplica |
| Registro Legal | Omitido por instrucción vigente de Johannes |

## 8. Fuera de alcance (posibles siguientes pasos)

- Mostrar la observación en la cola del supervisor o en Análisis de discrepancias (p. ej. como evidencia de la causa «Evaluador de la planilla»).
- Buscar o filtrar llamadas por texto de la observación.
- Marcadores de los minutos citados en la línea de tiempo del reproductor.

## 9. Preguntas para Johannes

1. **¿Minutos clicables que llevan el audio a ese punto?** Recomendación: sí (§4).
2. **¿Una sola tarjeta «Planilla de calidad» que reúne veredicto, observación y comentario?** Recomendación: sí, en vez de sumar un bloque más a la fila actual.
3. **Si la llamada trae observación pero no veredicto, ¿se muestra igual?** Recomendación: sí.

## 10. Decisiones de Johannes (2026-11-30)

1. Minutos clicables: **sí**.
2. Una sola tarjeta que reúne veredicto, observación y comentario: **sí**.
3. Observación sin veredicto se muestra igual: **sí**.
4. **Nombre:** la tarjeta se titula **«Observación de calidad»** (título visible, `<h2>` y `aria-labelledby`), no «Planilla de calidad». El badge de fuente `SourceBadge source="client"` sigue diciendo «Planilla de calidad» (D-71). Como el título ya dice «Observación de calidad», el texto de la observación va sin etiqueta propia.

Implementación: `frontend/src/components/call/quality-observation.tsx`, clase `.client-note*` en `globals.css`; campo `externalQualityObservation` (backend: `call_metadata.quality_observation`).
