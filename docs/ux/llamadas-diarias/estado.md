# Estado del proceso UX · Llamadas diarias

- **Fase actual:** implementada en la rama, sin publicar. Especificación aprobada por Johannes el 2026-12-04.
- **Rama:** `feature/supervisor-daily-calls`.
- **Temas legales y anonimización:** fuera de este cambio por indicación de Johannes (sin `registro-legal.md`).

## Alcance del proceso (propuesto)

| Fase | Propuesta | Motivo |
|---|---|---|
| 0 Brief, 3 AI, 4 Flujos, 5 Patrones, 6 UX writing, 7a Wireframe | Un solo documento, una sola aprobación | Igual que `admin-empresas` y `reporte-diario` |
| 1 Investigación, 2 Ideación | Omitir | Pedido concreto, rol y reglas conocidos |
| 7b/7c Prototipo y test | Revisión en el navegador | Reusa pantallas existentes |
| 8 Alta fidelidad | Omitir | Sin tokens ni componentes base nuevos |

## Decisiones (Johannes, 2026-12-04: «Sí, prográmalo», con las recomendadas)

| # | Tema | Recomendación |
|---|---|---|
| 1 | Si la planilla de la empresa cuenta como evaluación humana | A · no, solo lo evaluado en la app |
| 2 | Si la evaluación del supervisor queda final | A · sí |
| 3 | Aprobar la especificación para programar | A · aprobar |

## Aprobaciones

| Paso | Estado | Fecha |
|---|---|---|
| Especificación y alcance del proceso | Aprobada | 2026-12-04 |
| Implementación | Hecha; revisada en el navegador con datos sintéticos | 2026-12-04 |

## Ajuste puntual · tipificación en tablas y detalle (2026-12-07)

Pedido de Johannes: «no pongas asumida, y el problemas economicos apenas se lee». Revisión rápida del diseñador: aprobado con cambios.

| # | Decisión |
|---|---|
| 1 | Se quita « (asumida)» del texto en lista, detalle y `title`. La tipificación asumida se ve igual que una informada (sin gris). Gris solo cuando falta el dato («no informado» / sin tipificación). |
| 2 | En el detalle se mantiene el ícono de ayuda con nombre accesible; texto: «El lote no trae la gestión tipificada; se considera Retención.» |
| 3 | Tablas (día, bandeja del verificador, llamadas del prompt en admin): sin truncado; la celda hace salto de línea (`whitespace-normal break-words`, `min-w-[12rem]`, sin `max-w`). Se quita el `title` porque el texto ya se ve completo. El motivo va en color normal, no atenuado. |
| 4 | Sin cambios en flujos, AI ni glosario. |

## Ajuste puntual · «Aprobada» en azul (2026-12-07)

Pedido de Johannes: «en el listado de llamadas, cambia el color de aprobadas a azul en vez de gris». Revisión rápida del diseñador: aprobado con cambios.

| # | Decisión |
|---|---|
| 1 | Solo `OutcomeBadge` «✓ Aprobada» cambia, con clase nueva `ct-approved`: fondo `--blue-100`, texto `--blue-900` (9.96:1), borde 1px `--blue-600`. El borde `--blue-600` (no `--blue-200`) mantiene visible la píldora sobre fila en hover o nav activa, que usan `--blue-100`, y no se confunde con foco (anillo de 2px). |
| 2 | Aplica en todo uso de `OutcomeBadge`: listado del día y detalle (encabezado «Qubyt ✓ Aprobada» y veredicto resultante de la barra inferior), para que «Aprobada» se vea igual en todas partes. |
| 3 | No cambian «Cumple» (`ct-pass` / `vt-pass`, discreto a propósito), «Rechazada» (`ct-fail`) ni los tokens globales. |
| 4 | Se mantienen ✓ / ✕ y el texto: el color no es la única señal (WCAG 1.4.1). Sin cambios en flujos, AI, microcopy ni glosario. |
