# 27 · Activar una versión del prompt sin probar (pedido 2026-12-09)

- **Estado:** **aprobada** el 2026-12-09 (Johannes: «Apruebo todas A»; AG1-AG5 = A). Lista para programar.
- **Tipo:** cambio menor sobre `12`/`18` de `docs/ux/call-audit` y `25`/`26` de esta carpeta. Un solo gate (fases 0, 4, 6 y 7a en este archivo). Sin Fase 8: se usan los componentes existentes (`Button`, `ActivateDialog`, `StatusBadge`, banner ámbar de `26` §5.3).
- **Origen (Johannes, vía coordinador):** activar v3.4 sin correr la prueba (USD 8-10 con el modelo del pipeline). v3.4 cambia solo dos reglas: criterio 6, la diferencia de monto asegurado con lo dicho por el ejecutivo pasa a ser observación (pedido de S4P); TCR vuelve a tratarse como OTRO (como en v3.3). Ya decidido: no se prueba, se salta la regla.
- **Legal:** omitido por instrucción de Johannes.
- IDs: AG1-AG5 (decisiones), P-AG / R-AG / H-AG.

## 1. Problema y regla

- **P-AG1:** `prompt_registry.activate()` solo acepta `tested` (o volver a una retirada probada). Un cambio acotado y pedido por el cliente obliga a gastar una prueba completa.
- **R-AG1 (regla nueva):** un **admin** (rol `Admin`, no `AdminReader`) puede activar sin probar una versión en `draft` o `test_failed`. Motivo obligatorio. La activación queda marcada para siempre como «sin probar» hasta que la versión tenga una prueba terminada.
- **R-AG2:** no se puede si hay una prueba de esa versión en cola o corriendo (igual que hoy: «Espera a que termine la prueba para activar.»).
- **R-AG3:** el camino normal sigue siendo el principal: «Probar…» mantiene el estilo `primary`; el nuevo botón es secundario.

## 2. Dónde (pantalla de la versión, `prompt-version.tsx`)

Cabecera de acciones, solo si `status ∈ {draft, test_failed}` y el usuario es Admin:

```
[Descargar para el repo] [Descartar borrador] [Probar… (primary)] [Activar sin probar… (default)]
```

- Con prueba en curso: deshabilitado con la misma ayuda `activate-wait`.
- En `tested`/`retired` no aparece: ahí ya está «Activar v{n}» / «Volver a v{n}».

## 3. Diálogo de confirmación (variante `untested` de `ActivateDialog`)

```
¿Activar v3.4 sin probar?
Reemplaza a v3.3 para los lotes que lleguen desde ahora.

[ámbar, AlertTriangle, role="note"]
v3.4 no tiene ninguna prueba: no sabemos cómo evalúa frente a la planilla de la
corredora ni frente a v3.3. Los lotes nuevos se evaluarán con ella apenas la actives.

Cambia 2 reglas respecto de v3.3          Ver diferencias
 · Criterio 6 · Monto asegurado
 · Medio de pago · TCR

Las llamadas ya evaluadas no cambian.

Por qué la activas sin probar (obligatorio)
[ Ej.: cambio acotado a 2 reglas pedido por S4P; se prueba después si hace falta. ]

                         [Cancelar]   [Activar v3.4 sin probar]
```

Reglas:
- La lista de reglas sale de `diff()` (mismo dato de la pestaña Diferencias): título de cada regla, máximo 7 y luego «y {n} más». Si la versión es `source = "text"`: «Cambia el system prompt completo (sin detalle por regla).». «Ver diferencias» cierra el diálogo y abre la pestaña Diferencias.
- Sin casillas de día (no hay prueba que reusar): la activación no toca llamadas ya evaluadas.
- Si hay una pasada del pipeline en curso, la misma línea de `26` §2.6: «Hay una pasada del pipeline en curso con v3.3: esas llamadas quedarán con v3.3.».
- Motivo: `textarea` con `label` visible; el botón queda deshabilitado mientras esté vacío (solo espacios cuenta como vacío). Error del servidor si llega vacío: «Escribe por qué la activas sin probar.».
- El foco inicial va al campo de motivo; `Esc` y «Cancelar» cierran sin cambios. El botón de confirmar repite la acción completa («sin probar»): no hay casilla «Entiendo» (ver AG3).
- Error genérico: «No pudimos activar la versión. Intenta de nuevo.». 409 por prueba en curso: «Hay una prueba de v3.4 en curso: espera a que termine para activar.».
- Toast al activar: «Prompt v3.4 vigente, sin probar. Los lotes nuevos se evalúan con ella.».

## 4. Registro

- **Historial de la versión activada:** «Activó la versión sin probar · Motivo: {motivo}». En la retirada, lo de hoy: «Retirada al activar v3.4».
- **Bitácora (`/admin/activity`):** acción nueva `prompt_activated_untested`, etiqueta «Activó una versión del prompt sin probar», detalle = motivo.
- **Dato:** columna booleana `activated_without_test` en `PromptVersion` (migración chica, default `false`). No se deduce de `tested_at` vacío porque las versiones `repo`/`bench` tampoco lo tienen. `activation_reason` guarda el motivo como hoy.
- **Endpoint:** mismo `POST /admin/prompts/{version}/activate` con `withoutTest: true` (rechaza `applyDay`/`applyMissing` si vienen con este flag); `activate(..., without_test=True)` acepta `draft`/`test_failed`.

## 5. Cómo se ve después

- Etiqueta extra junto al estado: `StatusBadge tone="doubt"` «Sin probar», en la lista de versiones y en la pantalla de la versión. Ej.: «Vigente» «Sin probar»; si se retira: «Retirada» «Sin probar». El texto basta (no depende del color).
- En la línea de metadatos: «· activada sin probar el {fecha}».
- La etiqueta se quita sola cuando la versión tenga una prueba terminada (`tested_at` deja de ser nulo); el historial conserva «Activó la versión sin probar».
- Pestaña Prueba de una versión sin probar: estado vacío «v3.4 se activó sin probar. {Probar contra la referencia}» (solo si AG5 = A).

## 6. Reporte diario y «Hay cambios»

- Activar sin probar **no** reevalúa nada: los días ya evaluados (y sus reportes) siguen con la versión que tenían; no aparece «Hay cambios» por esta activación.
- Los lotes que lleguen después de activar se evalúan con v3.4; su reporte se genera como siempre.
- Una pasada del pipeline en curso termina con la versión con que partió (aviso del diálogo).
- Si se quiere dejar un día pasado con v3.4 (p. ej. S4P del 4-dic), es la prueba sobre un día de `26`: tiene costo y se decide aparte.

## 7. Accesibilidad (WCAG 2.2 AA)

- Aviso ámbar con ícono y texto; la etiqueta «Sin probar» es texto, no solo color.
- `label` visible en el motivo; el botón deshabilitado lleva `aria-describedby` a «Escribe el motivo para activar.».
- Foco atrapado en el diálogo y devuelto al botón al cerrar; objetivos de 24 px o más.

## 8. Supuestos y riesgos

- **H-AG1 [SUPUESTO]:** activar sin probar será excepcional (cambios acotados pedidos por el cliente); si se vuelve rutina, conviene una prueba barata (muestra chica) en vez de este atajo.
- **R-AG1:** v3.4 puede empeorar otros criterios sin que nadie lo vea hasta la calibración. Mitigación: etiqueta visible + historial; las métricas de calibración por versión siguen funcionando.
- **R-AG2:** un borrador tiene un solo autor que lo edita; al activarlo sin probar queda inmutable (igual que al probar). Si otro admin lo activa, el autor pierde la edición: se informa en el historial con el nombre de quien activó.

## 9. Decisiones (AG1-AG5) — aprobadas todas A el 2026-12-09

1. **AG1 Dónde va:** **A** botón secundario «Activar sin probar…» en la cabecera, junto a «Probar…»; B solo como enlace dentro del diálogo «Probar…» («¿No quieres probar? Activar sin probar»); C en un menú «Más».
2. **AG2 Desde qué estados:** **A** `Borrador` y `Error de prueba`; B solo `Borrador`.
3. **AG3 Fricción de la confirmación:** **A** aviso ámbar + reglas que cambian + motivo obligatorio + botón «Activar v3.4 sin probar»; B lo mismo + casilla «Entiendo que v3.4 no tiene prueba»; C escribir «3.4» para confirmar.
4. **AG4 Marca visible después:** **A** etiqueta «Sin probar» en lista y versión, mientras no tenga una prueba terminada; B solo en el historial y la bitácora.
5. **AG5 Qué se puede hacer después con la versión:** **A** se puede «Volver a v3.4» si se retira (estuvo en producción) y se puede probar la vigente contra la referencia más adelante si se quiere (opcional, con costo a la vista); B no se permite volver a una versión sin probar ni probar la vigente.
