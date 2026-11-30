# Cambio 21 · Sin "prompt" fuera de las vistas de administrador

> Revisión rápida sobre lo aprobado. Fecha: 2026-11-23. **Estado: aprobado por regla de Johannes; implementable.**
> **Regla de Johannes (2026-11-23):** "IA", los nombres de modelos y los prompts solo se mencionan en vistas de administrador (`isAdminRole`: `qubico_admin`, `qubico_viewer`). Para evaluador, supervisor y verificador la capa de IA se llama **Qubyt** (sin artículo).
> Registro Legal: se omite por instrucción vigente de Johannes.

## Cambios

| # | Dónde | Admin (`isAdminRole`) | No admin |
|---|---|---|---|
| 1 | Detalle de llamada, cabecera (`call-detail.tsx`) + `model-panel.tsx` | Sin cambio: botón "Modelo {model} · Prompt v{version}" y panel | Sin botón ni panel. `canSeeModel = isAdminRole(role)` |
| 2 | Panel del supervisor, banner de cambio de versión (`dashboard/page.tsx`) | — | "Qubyt se actualizó el {fecha}." (sin versión, ampliación) |
| 3 | Modal de motivos de renuncia, pie (`renunciation-reasons.tsx`) | Sin cambio: "Lista oficial de la corredora · regla según el prompt {version}" | "Lista oficial de la corredora" |

- **Supera D-22** (permiso `view_model_io` para evaluadores): el permiso queda sin efecto. Mientras Johannes decide si se elimina, la fila "Ver prompt y respuesta del modelo" se oculta en Cuentas para no ofrecer un control que no hace nada.
- **Backend:** el endpoint que entrega entrada, prompt y respuesta del modelo debe exigir `isAdminRole`; ocultar el botón no basta.
- **Formato de versión:** usar el valor sin "v" duplicada (si `version` ya trae "v", no anteponer otra).
- **Fuera de alcance:** `/discrepancies` (solo `qubico_admin`), URLs `/admin/prompts/...` del verificador, comentarios de código.
- Búsqueda en `frontend/src` (2026-11-23): fuera de admin no quedan otros textos visibles con "prompt", "IA" ni nombres de modelo.

## Ampliación (2026-11-23)

Johannes: "asegúrate que en ningún lugar diga IA en esas vistas y tampoco la versión del prompt o modelo". Las versiones de pauta ("Pauta v1.0.1") y de ficha ("Ficha v3") se mantienen.

| # | Dónde (verificador salvo 1) | Admin | No admin |
|---|---|---|---|
| 1 | Banner del supervisor | — | "Qubyt se actualizó el {fecha}." |
| 2a | case-review, origen de la corrida | "v{version} (corrida completa \| prueba de validación)" | "Corrida completa" / "Prueba de validación" |
| 2a | case-review, decisión | "Qubyt v{version}: Cumple" | "Qubyt: Cumple" |
| 2a | case-review, registro heredado | "Registrado por {nombre} desde v{version}" | "Registrado por {nombre} en una revisión anterior" |
| 2b | calls-list, título | "{lista} · v{version}"; "Volver a v{version}" | "{lista}"; sin "Volver a…" |
| 2c | verification/summary | "Avance de la verificación · v{version}" | "Avance de la verificación" |
| 2d | Causa `rule_text` | "Regla del prompt" | "Regla de Qubyt" |
| 3 | Título y explicación del análisis de causa | Texto original | Texto reescrito (abajo) |

### Reescritor para no-admin (punto 3)

- Reemplazos, del más largo al más corto, sensibles a mayúsculas en "IA" y con límite de palabra (no tocar "MEDIA", "familia"): "la IA evaluadora" → "Qubyt"; "de la IA" → "de Qubyt"; "a la IA" → "a Qubyt"; "la IA" / "IA" → "Qubyt"; "la regla del prompt" → "la regla de Qubyt"; "del prompt" → "de Qubyt"; "al prompt" → "a Qubyt"; "el prompt" / "prompt" → "Qubyt"; "del modelo" → "de Qubyt"; nombres de modelo (lista de configuración) → "Qubyt"; versión pegada ("prompt v2.7", "Qubyt v2.7", "v2.7" sola) → se elimina con su espacio.
- Sin artículo delante: después de reemplazar, colapsar "el Qubyt" / "la Qubyt" / "del Qubyt" → "Qubyt" / "Qubyt" / "de Qubyt".
- Siglas: "fp de la IA" → "falso positivo de Qubyt"; "fn" → "falso negativo".
- Dónde: en el backend al serializar para no-admin (el texto original no llega al navegador del verificador); si no es viable ahora, en el front al mostrar.
- Tests con frases reales del análisis (`prod-2026-11-04`) más casos borde ("MEDIA", "familia", "v1.0.1" de pauta: no se toca porque va precedido de "Pauta").
- En la fuente: en la próxima versión del prompt de análisis de causa, pedir que escriba "Qubyt" y no mencione versiones. Sin re-corridas pagadas por esto.
- Revisar también `title`, `aria-label`, tooltips y exportaciones de esas vistas.
