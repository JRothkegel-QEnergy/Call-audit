# Estado del proceso UX · Reporte diario

- **Fase actual:** en producción (informado por el agente principal, 2026-12-03). Cambio menor en curso: Excel y subida al SFTP, §3.1 de `07-especificacion.md`, pedido por Johannes ese día.
- **Rama:** `feature/daily-report`. Backend en curso; el front no ha empezado.
- **Temas legales y anonimización:** fuera de este cambio por indicación de Johannes (sin `registro-legal.md`).

## Alcance del proceso (aprobado)

| Fase | Propuesta | Motivo |
|---|---|---|
| 0 Brief | Hecho | `00-brief.md` |
| 1 Investigación, 2 Ideación | Omitir | Un solo actor interno y reglas ya acordadas en la reunión |
| 3 AI, 4 Flujos, 5 Patrones, 6 UX writing, 7a Wireframe | Un solo documento, `07-especificacion.md`, con una sola aprobación | Igual que `docs/ux/admin-empresas` |
| 7b/7c Prototipo y test | Reemplazar por una revisión en el navegador | Pantalla interna pequeña |
| 8 Alta fidelidad | Omitir | Sin tokens ni componentes nuevos |

## Respuestas de Johannes (2026-12-03, transmitidas por el agente principal)

| Tema | Respuesta |
|---|---|
| Brief y proceso comprimido | Aprobados |
| Bandeja | «Es la bandeja de audios por evaluar y evaluados por los evaluadores. Debe tener filtro diario.» |
| Lista de reportes | «La lista del reporte siempre va a ser diaria. Debería tener un botón de generar reporte X día. La idea es que el reporte sea sobre llamadas hechas en el día X.» |
| Aviso en la lista de días con cambios | Sin respuesta: se diseñó sin aviso |
| Qué cuenta como revisada | Revisión enviada o marca de revisada en calibración |
| Ubicación | Página propia en la barra del admin |

## Cambio de textos (Johannes, 2026-12-03)

En Reportes diarios no se usa "revisar" ni sus derivados: se dice "evaluada por una persona", para no confundirla con "Sin evaluar" (Qubyt no pudo evaluarla). La columna pasa a "Fecha de llamadas" y el archivo, a `report_<fecha de llamadas>_v<versión>.xlsx`. Textos en `07-especificacion.md`, §2 a §3.1.

## Decisiones pendientes

| # | Tema | Recomendación |
|---|---|---|
| 1 | Qué bandejas llevan el filtro por día | A · Cola y Mis revisiones |
| 2 | Avisar en la lista qué días cambiaron desde su última versión | A · sí (requiere backend) |
| 3 | Aprobar la especificación para programar | A · aprobar |

## Cambio menor 2026-12-10 · Rechazos por criterio (§3.2, R-09)

Pedido de Johannes: por corrida, % de rechazos por criterio y cuántos son únicos de la llamada. Proceso comprimido: sin fases nuevas; un anexo (§3.2 de `07-especificacion.md`) con una sola aprobación y revisión en el navegador al implementar. Sin temas legales (por indicación de Johannes).

**Respuesta de Johannes (2026-12-10):** «Corrida hace referencia al resumen de llamadas de ese día. El resto solo A». §3.2 aprobado con ese cambio; implementación en curso.

| # | Decisión | Resultado |
|---|---|---|
| 1 | Ubicación | A · pestaña "Rechazos por criterio" dentro del diálogo del día |
| 2 | Qué es "corrida" | Resumen de llamadas del día (estado actual, mismos datos que Resumen); sin selector de versión |
| 3 | Base del % | A · sobre llamadas evaluadas de la corrida (no sobre rechazadas) |
| 4 | Criterios sin rechazos | A · ocultarlos con una línea "Los otros n criterios no tienen rechazos." |
| 5 | Aprobar §3.2 para programar | A · aprobar |

## Aprobaciones

| Paso | Estado | Fecha |
|---|---|---|
| Fase 0 y alcance del proceso | Aprobado | 2026-12-03 |
| Especificación | Pendiente | |
| Implementación | Pendiente | |
| §3.2 Rechazos por criterio | Aprobado (con cambio en decisión 2); implementación en curso | 2026-12-10 |
