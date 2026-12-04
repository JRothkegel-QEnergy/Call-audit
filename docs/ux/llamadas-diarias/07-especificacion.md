# Llamadas diarias · Especificación (fases 0 a 7a)

Vista del Supervisor 2 (`qubico_verifier`, que se ve como «Supervisor»). Un solo gate. Sin tokens ni componentes base nuevos.

## 0. Brief

**Problema (P-01):** el supervisor solo ve las llamadas que le asignan para calibrar. No puede ver cómo va la operación de cada día ni corregir una llamada cualquiera.

| ID | Requisito (pedido de Johannes, 2026-12-04) | Dónde |
|---|---|---|
| R-01 | Menú con dos módulos desplegables: calibración y operación | §2 |
| R-02 | Lista por fecha de llamadas, con cantidad, aprobadas, rechazadas, % de rechazo, evaluadas y no evaluadas | §3 |
| R-03 | Lista de llamadas del día, con criterios de Qubyt o de la persona que la evaluó | §4 |
| R-04 | Saber si el supervisor la modificó | §4 |
| R-05 | Abrir el ID, escuchar el audio y evaluar igual que el evaluador | §5 |

**CUJ:** elegir un día, encontrar una llamada, escucharla, guardar y volver a la misma lista. Falla si se pierde la decisión del evaluador, si la lista no calza con el reporte que recibe la empresa o si al volver se pierden los filtros.

## 1. Reglas

1. **Alcance:** todas las llamadas de la empresa del supervisor, no solo las asignadas para calibrar.
2. **Resultado de la llamada:** el de `daily_report.resolve()`, el mismo del reporte de la empresa. Manda la decisión humana más reciente; si no hay, Qubyt. Lo dudoso cumple.
3. **Evaluada:** la evaluó una persona en la app (evaluador o supervisor) o se marcó como evaluada en calibración. Calibrar un criterio suelto no basta. La planilla de la empresa no cuenta (decisión 1).
4. **Aprobadas y rechazadas** incluyen las que solo evaluó Qubyt.
5. **Sin resultado:** Qubyt no pudo evaluarla y nadie la evaluó. Cuenta en Llamadas y en No evaluadas, no en aprobadas ni rechazadas. No se le dice «Sin evaluar», para no confundirla con No evaluada.
6. **% de rechazo** = rechazadas / (aprobadas + rechazadas).
7. **Criterios aprobados** = los de la pauta que no están rechazados. Lo que no aplica cumple, como en el reporte.
8. **Modificada por el supervisor:** Sí cuando el resultado vigente de algún criterio es distinto del que habría sin las decisiones del Supervisor 2 (las de esta vista y las de calibración). Guardar sin cambiar nada es No, aunque la llamada queda evaluada. Si antes estaba Sin resultado, también es No: no había qué modificar. Se calcula; no es una marca guardada.

Siempre calza: Evaluadas + No evaluadas = Llamadas, y Aprobadas + Rechazadas + Sin resultado = Llamadas.

## 2. Menú (R-01)

```
v MÓDULO DE CALIBRACIÓN            > MÓDULO DE CALIBRACIÓN   12
   Por calibrar          12        v MÓDULO DE OPERACIÓN
   Calibradas                         Llamadas diarias
   Resumen
> MÓDULO DE OPERACIÓN
```

- Cada título es un `<button>` con `aria-expanded` y `aria-controls`, alto 36 px, `ChevronDown` / `ChevronRight` y el estilo del título actual. Los ítems no cambian.
- Al entrar se abre el módulo de la página actual. Se pueden tener los dos abiertos. No se recuerda entre sesiones.
- Un módulo cerrado muestra el contador de Por calibrar, y su título va en `text-foreground` si contiene la página actual.
- **Menú colapsado a íconos:** sin acordeón. Todos los íconos a la vista, con una línea entre módulos.
- Llamadas diarias: ícono `CalendarDays`, ruta `/daily-calls`, activo también en `/daily-calls/…` y `/calls/…`.
- La página de inicio del rol sigue siendo Por calibrar.

## 3. Llamadas diarias (R-02) · `/daily-calls`

```
Llamadas diarias
Resultado de las llamadas de cada día. Si nadie ha evaluado una llamada, vale lo que dijo Qubyt.

Fecha de llamadas   Llamadas         Rechazadas  Aprobadas  % de rechazo  Evaluadas  No evaluadas
02 oct              118                      41         75        35,3 %         40            78
                    2 sin resultado
01 oct              120                      39         81        32,5 %        120             0
```

- `.tbl`, del día más reciente al más antiguo, sin orden por columna. 30 días por página (`Pager`): solo se calculan los días visibles.
- Números a la derecha con `tabular`. «{n} sin resultado» solo si hay.
- Toda la fila abre el día. La fecha es el enlace real, para teclado y lector de pantalla.
- `MetricHelp` en «Evaluadas»: «Llamadas que evaluó una persona. Las demás muestran el resultado de Qubyt.» En «% de rechazo»: «Rechazadas sobre el total de aprobadas y rechazadas.»
- Si ninguna llamada tiene resultado, el % es «—».

| Estado | Texto |
|---|---|
| Cargando / error | `AsyncView what="las llamadas diarias"` |
| Vacío | «Todavía no hay llamadas.» |
| Sin empresa | El aviso que ya muestra `app-shell` |

## 4. Llamadas del día (R-03, R-04) · `/daily-calls/{fecha}`

```
< Volver a Llamadas diarias
Llamadas del 02 oct
118 llamadas · 41 rechazadas · 75 aprobadas · 40 evaluadas · 78 no evaluadas

ID de llamada [    ]  Tipo [Todos v]  Veredicto [Todos v]  Criterio rechazado [Todos v]  Evaluación [Todas v]

ID de llamada  Fecha llamada  Tipo de llamada        Veredicto  Criterios rechazados  Criterios aprobados  Evaluada por  Modificada por el supervisor
229668         02 oct         Renuncia · Problemas…  Rechazada  C18 C30               > 31                 Qubyt         No
229701         02 oct         Retención              Aprobada   —                     > 33                 Ana Pérez     Sí
229750         02 oct         Retención              Sin resultado  —                 —                    —             No
```

| Columna | Detalle |
|---|---|
| ID de llamada | Enlace a la llamada (§5). Ordenable |
| Fecha llamada | `shortDate` |
| Tipo de llamada | `typificationLabel(…, { short: true })`, cortado a una línea con `title`, como en las bandejas. Ordenable |
| Veredicto | «Aprobada» / «Rechazada» con `ct-pass` / `ct-fail` (ícono y texto). «Sin resultado» en gris. Ordenable |
| Criterios rechazados | Chips `chip-muted` «C18», con el nombre del criterio en `title` y `sr-only`. Sin los colores de calibración: aquí hay un solo resultado. Ordenable por cantidad |
| Criterios aprobados | Cantidad en un `<details>`; al abrirlo aparecen los chips |
| Evaluada por | Nombre de la última persona si está evaluada; si no, «Qubyt». Se agrega al pedido porque dice de quién son los criterios |
| Modificada por el supervisor | «Sí» (`StatusBadge tone="blue"`) o «No» |

- La fila no es clicable: se entra por el ID, y así el detalle de criterios se abre sin salir de la lista.
- Orden inicial: ID ascendente. `SortableTh` con el ciclo de siempre. 50 por página. Filtros, orden y página los resuelve el servidor y viven en la URL; cambiar un filtro vuelve a la página 1.
- **Evaluación:** Todas · Evaluadas · No evaluadas · Modificadas por el supervisor. **Veredicto:** Todos · Aprobadas · Rechazadas · Sin resultado (solo si hay).
- El resumen bajo el título es del día completo, no del filtro. Con filtros, sobre la tabla: «{n} llamadas con estos filtros.» (`aria-live="polite"`).
- La tabla va en `overflow-x-auto`.

| Estado | Texto |
|---|---|
| Cargando / error | `AsyncView what="las llamadas del día"` |
| Sin resultados del filtro | «No hay llamadas con este filtro.» + «Quitar filtros» |
| Fecha inválida o sin llamadas | «No hay llamadas este día.» + «Volver a Llamadas diarias» |

## 5. Evaluar una llamada (R-05) · `/calls/{id}?back=/daily-calls/…`

Es la pantalla del evaluador: audio, transcripción, pauta, ficha del seguro y notas. Cambia lo siguiente.

| Tema | Comportamiento |
|---|---|
| Volver | «Volver a Llamadas del 02 oct», con filtros, orden y página. `back` solo acepta rutas `/daily-calls` |
| Punto de partida | Cada criterio parte del **resultado vigente**, el mismo de la lista. Si Qubyt lo rechazó y el evaluador lo aprobó, parte aprobado. Incluye los hallazgos que agregó el evaluador y lo calibrado |
| Origen de cada criterio | Si alguien lo cambió, una línea: «Qubyt: Incumple → Evaluador: Cumple» (y «→ Supervisor: …»). Es la línea que ya existe en solo lectura |
| «Solo los que piden acción» | Muestra los que rechazó Qubyt o están rechazados hoy |
| Decidir | Confirmar, o cambiar con razón y comentario, igual que el evaluador. También agregar un hallazgo |
| Cabecera | «Qubyt: Rechazada · Evaluador Ana Pérez: Aprobada». Los veredictos de llamada dicen Aprobada / Rechazada en este rol |
| Oculto | Modelo, prompt, observación de la planilla, y **Escalar**: no hay a quién escalar |
| Abrir | No toma la llamada ni la saca de la cola del evaluador. Siempre se puede editar, en cualquier estado |

Aviso bajo la cabecera (reemplaza «Hallazgos generados por IA…»):

| Caso | Texto |
|---|---|
| Nadie la evaluó | «Hallazgos de Qubyt. Todavía no la evalúa una persona.» |
| Evaluada | «Evaluada por {nombre} el {fecha}. Si guardas cambios, vale tu decisión.» |
| La tiene abierta un evaluador | «{nombre} está evaluando esta llamada. Si guardas antes, vale tu decisión.» (`.banner-warn`, no bloquea) |
| Sin resultado | «Qubyt no pudo evaluar esta llamada. Escúchala antes de guardar.» (`.banner-warn`) |

### Guardar

Barra inferior: «Veredicto resultante [Aprobada]» y un botón **Guardar evaluación**. No hay «Guardar y siguiente»: el supervisor elige qué llamadas abrir. Si se sale sin guardar, no cambia nada.

1. Se guarda aparte, sin tocar la evaluación del evaluador.
2. La llamada queda cerrada, sin pasar por aprobación (decisión 2), y sale de la cola y de Evaluaciones. El evaluador la ve en Mis evaluaciones con su propio veredicto y el estado «Cambiado por el supervisor» si hubo cambios, o «Cerrado».
3. Vuelve a la lista del día, ya actualizada, con el toast «Evaluación guardada.»
4. Si ya se generó el reporte de ese día, el admin ve «Hay cambios» en Reportes diarios. No se envía nada solo.

| Caso | Texto |
|---|---|
| Error | «No pudimos guardar la evaluación. Tus cambios siguen aquí.» + «Reintentar» |
| Otra persona guardó mientras tanto | «{nombre} acaba de evaluar esta llamada. Recárgala para ver su decisión antes de guardar.» + «Recargar» |
| Al evaluador que guarda después del supervisor | «El supervisor ya evaluó esta llamada. Tu evaluación no se guardó.» y vuelve a su cola |

En los componentes que esta pantalla comparte con el evaluador, «La IA propone», «IA:», «comentario de la IA» y similares pasan a decir **Qubyt**, para los dos roles. Las razones de corrección ya guardadas no cambian.

## 6. Flujo

```mermaid
flowchart LR
  A[Menú: Llamadas diarias] --> B[Días]
  B --> C[Llamadas del día + filtros]
  C -->|ID| D[Audio y pauta]
  D -->|Volver| C
  D -->|Guardar evaluación| E{¿Alguien guardó antes?}
  E -->|No| C
  E -->|Sí| F[Recargar] --> D
```

Tres clics desde el menú hasta el audio. Sin pasos duplicados ni callejones sin salida.

## 7. Notas para el backend

- **Evaluación del supervisor:** tabla propia, una vigente por caso. `resolve()` la suma como otra decisión humana con fecha; `reviewed` y `touched_days()` también la consideran. Sus ítems confirmados cuentan como decisión: así el resultado guardado es el que se vio en pantalla, aunque después se recalcule Qubyt.
- **`POST /cases/{id}/review`** hoy acepta a cualquier rol: se rechaza para `qubico_verifier`. El endpoint nuevo recibe la fecha de la última decisión que vio el supervisor y responde 409 si hay otra más nueva.
- **`GET /cases/{id}`** para este rol: agrega el resultado vigente por criterio y nunca incluye `modelRuns`.
- Si un criterio crítico ya tiene alerta en la llamada, no se crea otra.
- Se registra en la actividad: «Evaluó una llamada».
- Rutas en `app-shell`: el rol suma `/daily-calls` y `/calls/`.
- Calidad del servicio y las estadísticas del admin siguen usando la evaluación del evaluador. No cambian ahora.

## 8. Accesibilidad y revisión en el navegador

Estados con texto además de color; foco visible; objetivos de 24 px o más (`summary` y encabezados incluidos); `aria-current` en el menú. Al implementar, probar: acordeón con teclado y colapsado; un día de miles de llamadas; las sumas contra el reporte diario del mismo día; una llamada con cada origen (Qubyt, evaluador, calibración, supervisor); volver con filtros; los dos 409.
