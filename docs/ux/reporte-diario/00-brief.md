# Reporte diario · Fase 0: brief

Aprobado por Johannes el 2026-12-03. Las pantallas están en `07-especificacion.md`, que agrega el filtro por día en las bandejas (R-07).

## Problema y objetivo

La empresa (hoy S4P) recibe un reporte por cada día de llamadas. El equipo Qubico necesita generarlo a mano, saber antes qué va a salir y emitir una versión nueva si después se recalibra un criterio.

**Actor:** Administrador Qubico (`qubico_admin`). Nadie más ve, genera ni descarga reportes.

**Deciden:** Johannes (diseño); la empresa confirma el formato y la entrega. Origen: reunión 2026-12-03 (Johannes, Agustín, Cristian).

## Requisitos

| ID | Requisito | Origen |
|---|---|---|
| R-01 | Ver los días con llamadas de una empresa, siempre separados | Reunión |
| R-02 | Antes de generar, ver cuántas llamadas quedan aprobadas, rechazadas, dudosas y sin evaluar | Reunión (aprobadas y rechazadas); backend (el resto) |
| R-03 | Generar con el día sin revisar, parcial o completo | Reunión |
| R-04 | Si algo cambió, generar la versión siguiente (02, 03…); las anteriores no cambian | Reunión, backend |
| R-05 | Descargar el CSV de cualquier versión | Backend |
| R-06 | Textos para `report_generated` y `report_downloaded` en el Registro de actividad | Backend |

| ID | Dolencia | Requisitos |
|---|---|---|
| P-01 | Mandar a la empresa datos que nadie validó | R-02, R-03 |
| P-02 | Que la empresa se quede con una versión vieja después de una recalibración | R-04 |

## Alcance

- **Sí:** R-01 a R-06, en escritorio, con los componentes actuales del admin.
- **No:** envío por SFTP o API, acceso de la empresa a los reportes, generación automática, cambiar las columnas del CSV. Formato y entrega siguen abiertos (`docs/client-open-questions.md`, 31 y 32).
- Generar **no envía** nada. El archivo se descarga y se entrega por fuera de la app; los textos no deben dar a entender otra cosa.

## Métricas de éxito [SUPUESTO]

- Cada día entregado tiene su reporte generado en la app.
- Ningún día queda con cambios sin una versión nueva después de una recalibración.

## Lo que encontré en el backend y afecta la pantalla

| ID | Hallazgo | Efecto |
|---|---|---|
| B-01 | La lista de días no trae `hasChanges`; solo lo trae el detalle | Para encontrar un día que necesita versión nueva habría que abrirlos uno por uno (sin resolver) |
| B-02 | `reviewed` cuenta una llamada aunque solo se haya calibrado un criterio | Un día puede verse "completo" sin estarlo (ya corregido en el backend) |
| B-03 | La columna EVALUADOR lleva a la última persona que decidió algo, que puede ser un calibrador o un administrador | Confirmar con la empresa junto con las columnas (pregunta 31) |
| B-04 | El resumen se calcula al abrir el día y el reporte, al generarlo | El diálogo pide el resumen al abrirse y lo recarga al generar |
