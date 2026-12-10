# Reporte diario · Especificación (fases 3 a 7a)

En producción. El 2026-12-03 Johannes pidió el reporte en Excel y la opción de subirlo al SFTP (§3.1). Dos partes independientes: **reportes diarios** del administrador (§1 a §3) y **filtro por día** en las bandejas del evaluador (§4).

Requisitos R-01 a R-06 en `00-brief.md`. Se agrega **R-07**: filtrar por fecha de la llamada las llamadas por evaluar y las evaluadas. "Día" es siempre la fecha de la llamada. Se agrega también **R-08**: subir el reporte al SFTP de la empresa, y **R-09** (2026-12-10): rechazos por criterio del resumen de llamadas del día (§3.2). Reemplaza lo que el brief dejaba fuera (envío por SFTP) y su mención al CSV.

## 1. Navegación

Página **Reportes diarios** en `/admin/reports`, en la barra del Administrador Qubico, debajo de Empresas. Ícono `FileDown`.

## 2. Lista de días (R-01)

```
Reportes diarios
Un reporte por cada día de llamadas. Generarlo no lo envía a la empresa.

[ Empresa: S4P  v ]        <- solo si hay más de una empresa

Fecha de llamadas      Llamadas   Reporte
02 oct                      118   Sin generar    [Generar reporte]
01 oct                      120   Versión 02     [Ver reporte]
30 sep                       97   Versión 01     [Ver reporte]
```

- Tabla `.tbl`, del día más reciente al más antiguo. Un día por fila; nunca se juntan.
- Los dos botones abren el diálogo del §3. `aria-label`: "Generar reporte del 02 oct" / "Ver reporte del 01 oct".
- Un día que cambió desde su última versión lleva la etiqueta "Hay cambios" al lado de la versión (aprobado por Johannes, 2026-12-03).
- Empresa en la URL (`?company=`). Sin ese dato, la primera empresa con llamadas.
- Cargando y error: `AsyncView what="los reportes"`. Sin días: "Esta empresa todavía no tiene llamadas."

## 3. Diálogo del día (R-02 a R-05)

Se abre con los datos del momento (`GET …/daily-reports/{date}`). Ancho 640.

```
Reporte del 02 oct · S4P                        (sin generar, día parcial)

118 llamadas · 40 evaluadas por una persona

 Aprobadas   Rechazadas   Sin evaluar
    75           41            2

! Falta que una persona evalúe 78 llamadas. Mientras tanto, el reporte
  usa la evaluación de Qubyt.

[Generar reporte del 02 oct]  [Cerrar]
```

```
Reporte del 01 oct · S4P                        (generado, con cambios)

120 llamadas · 120 evaluadas por una persona

 Aprobadas   Rechazadas   Sin evaluar
    81           39            0

Hay cambios desde la versión 02.

Versiones
Versión 02 · 03 dic · 10:12 · Ana Pérez · 120 llamadas   [Descargar]
Versión 01 · 02 dic · 18:40 · Ana Pérez · 120 llamadas   [Descargar]

[Generar versión 03]  [Cerrar]
```

| Situación | Qué se ve |
|---|---|
| Sin versiones | Botón "Generar reporte del {día}" |
| Con versiones y `hasChanges` | "Hay cambios desde la versión {n}." y botón "Generar versión {n+1}" |
| Con versiones, sin cambios | "Nada cambió desde la versión {n}." Sin botón de generar |
| `reviewed` < `calls` | Aviso `.banner-warn` con ícono y texto. No bloquea (R-03). Singular: "Falta que una persona evalúe 1 llamada." |
| `notEvaluated` > 0 | Ayuda bajo el número: "Qubyt no pudo evaluarlas. No van en el Excel." |
| Generando | Botón con `loading`; no se puede enviar dos veces |

- Un clic genera: el diálogo ya es la confirmación. Al terminar sigue abierto, se recarga y muestra la versión nueva con **Descargar**. La lista también se actualiza.
- Descargar baja el Excel (`.xlsx`) con el nombre que entrega el backend: `report_<fecha de llamadas>_v<versión>.xlsx`, por ejemplo `report_2026-10-01_v2.xlsx`. Generar no descarga solo.
- Aprobadas y Rechazadas usan las palabras del archivo. Las llamadas sin evaluar no van en el Excel hasta que se evalúen. No hay "Dudosas" (Johannes, 2026-12-03). Las cifras van en 3 columnas; en móvil, una debajo de otra (`grid-cols-1 sm:grid-cols-3`).

| Caso | Texto |
|---|---|
| Generado (toast) | "Generamos la versión {n} del {día}. Ya puedes descargarla." |
| `no_calls` | "Este día ya no tiene llamadas." |
| `no_changes` | Recargar; queda "Nada cambió desde la versión {n}." |
| `version_conflict` | Recargar y "Otra persona acaba de generar este reporte. Mira la versión nueva." |
| Otro error al generar | "No pudimos generar el reporte. Intenta de nuevo." |
| Error al descargar (toast) | "No pudimos descargar el reporte. Intenta de nuevo." |

### 3.1 Subir al SFTP (R-08)

```
Versión 02 · 03 dic · 10:12 · Ana Pérez · 120 llamadas   [Subir al SFTP] [Descargar]

! S4P verá este archivo apenas se suba: report_2026-10-01_v2.xlsx
  Falta que una persona evalúe 78 llamadas.
  [Subir versión 02]  [Cancelar]

Versión 01 · 02 dic · 18:40 · Ana Pérez · 120 llamadas                   [Descargar]
Subida al SFTP · 02 dic · 18:45 · Ana Pérez
```

- **Subir al SFTP** va solo en la última versión, al lado de Descargar. No aparece si la empresa no tiene SFTP, si la versión ya se subió o si es un CSV antiguo.
- Pide confirmación porque la empresa lo ve de inmediato. La confirmación se abre bajo la versión, en el mismo diálogo, con `.banner-warn`. No se usa otro `Dialog` encima: al cerrarse, el foco no vuelve al botón.
- La confirmación repite cuántas llamadas falta que evalúe una persona y, si corresponde, "Hay cambios desde esta versión." No bloquean.

| Estado | Qué se ve |
|---|---|
| Subiendo | Botón "Subiendo…" con `loading`; Cancelar desactivado |
| Subido | Toast "Subimos la versión {n} al SFTP de {empresa}." Bajo la versión queda "Subida al SFTP · {fecha y hora} · {persona}" |
| Error | "No pudimos subir el reporte al SFTP. Intenta de nuevo." La confirmación sigue abierta |

### 3.2 Rechazos por criterio (R-09) · aprobado por Johannes 2026-12-10

Pedido de Johannes (2026-12-10): por cada corrida, el % de rechazos por criterio y cuántos de esos rechazos son **únicos** (la llamada no tiene otro criterio en NO CUMPLE). **R-09:** ver, sobre el resumen de llamadas del día (los mismos datos de la pestaña Resumen), cuántas llamadas incumplen cada criterio, su % y cuántas lo tienen como único incumplimiento.

```
Reporte del 01 oct · S4P

[ Resumen ] [ Rechazos por criterio ]

39 de 120 llamadas evaluadas fueron rechazadas (33 %).
22 tienen un solo criterio incumplido.

Criterio                                   Rechazos      %   Único motivo
C05 · Informa el monto a devolver...             18   15 %             9
C12 · Ofrece alternativas de retención...        11    9 %             4
C02 · Valida la identidad del cliente...          6    5 %             0
...
Los otros 28 criterios no tienen rechazos.

[Generar versión 03]  [Cerrar]          <- el pie del diálogo no cambia
```

**Ubicación.** Pestañas dentro del diálogo del día (§3): **Resumen** (lo que existe hoy, sin cambios) y **Rechazos por criterio**. Se abre siempre en Resumen. Clases `.tabs` / `.tab` existentes, como en Evaluadores.

**Corrida = resumen de llamadas del día** (Johannes, 2026-12-10). La pestaña usa el estado actual del día, los mismos datos que Resumen (`day_results`, en vivo). Sin selector y sin leer las versiones guardadas. Si hay cambios desde la última versión, las cifras pueden no coincidir con ese Excel.

**Tabla** (`.tbl`, cifras con `tabular`, alineadas a la derecha):

| Columna | Contenido |
|---|---|
| Criterio | `C05 · {descripción de la rúbrica}`, máx. 2 líneas (`line-clamp`); el texto completo queda en el DOM para lectores de pantalla y en `title` |
| Rechazos | Llamadas con ese criterio en NO CUMPLE |
| % | Rechazos / llamadas evaluadas del día (no cuentan las sin evaluar). Entero; "<1 %" si es mayor que 0 y menor que 1 |
| Único motivo | Llamadas de esas en que es el único criterio en NO CUMPLE |

- Orden: Rechazos de mayor a menor; empate, por número de criterio. Sin ordenar por columna.
- Solo criterios con al menos un rechazo. Debajo: "Los otros {n} criterios no tienen rechazos." (singular: "El otro criterio no tiene rechazos.").
- Los % no suman 100: una llamada puede tener varios criterios. Ayuda bajo la tabla: "Una llamada rechazada puede incumplir varios criterios."
- Encabezado de resumen: "{r} de {e} llamadas evaluadas fueron rechazadas ({p} %)." y "{u} tienen un solo criterio incumplido." (singular: "1 tiene…").
- Si quedan llamadas sin evaluación de una persona, se repite el aviso del Resumen: "Falta que una persona evalúe {n} llamadas. Mientras tanto, estas cifras usan la evaluación de Qubyt."

| Estado | Texto |
|---|---|
| Cargando / error | `AsyncView what="los rechazos"` |
| Sin rechazos | "Ninguna llamada fue rechazada este día." |
| Sin llamadas evaluadas | "Todavía no hay llamadas evaluadas este día." |
| Criterio que ya no está en la rúbrica | Se muestra solo `C34` |

**Accesibilidad.** `role="tablist"` con botones `role="tab"`, `aria-selected`, `aria-controls`; flechas izquierda/derecha cambian de pestaña. Tabla con `<caption class="sr-only">` "Rechazos por criterio del {día}".

**Para implementar.** Sin migración y sin IA. Un endpoint, p. ej. `GET …/daily-reports/{date}/criteria` (o los mismos datos dentro del preview), que devuelve `{evaluated, rejected, onlyOne, rows: [{criterionId, description, rejected, only}]}`. Se calcula con `day_results` → `CallResult.rejected`, sobre las llamadas con veredicto. Agregarlo al modo demo (`lib/api/mock`). Fuera de alcance: descargarlo y llevarlo al Excel.

### Registro de actividad (R-06)

| Evento | Texto |
|---|---|
| `report_generated` | Generó un reporte diario |
| `report_downloaded` | Descargó un reporte diario |
| `report_uploaded` | Subió un reporte diario al SFTP |

## 4. Filtro por día en las bandejas (R-07)

Se parte de las pantallas actuales, sin bandeja nueva (H-01): **Cola** (`/queue`, por evaluar) y **Mis revisiones** (`/my-reviews`, evaluadas).

```
Cola de casos                       38 de 214 con el filtro  [Tomar siguiente]

[Ejecutivo] [ID de llamada] [Decisión: todas v] [Bloque: todos v]
Día de la llamada [ 01-10-2026 ]   (Día: 01 oct  x)
```

```
Mis revisiones

[ID de llamada]  Día de la llamada [ 01-10-2026 ]   (Día: 01 oct  x)

Llamada   Día de la llamada   Revisada        Estado      Tu decisión   Detalle
229668    01 oct              02 oct · 11:20  Por aprobar  Cumple       Editar revisión
```

- Campo `input type="date"` con etiqueta visible "Día de la llamada". Sin valor inicial: se ven todos los días. Vive en la URL (`?date=2026-10-01`) y se quita con la x del chip, como los filtros actuales.
- En la Cola reemplaza al selector "Hoy / Últimos 7 días", que hoy no filtra nada.
- **Tomar siguiente** respeta el día. Al enviar o escalar una llamada, la siguiente también es de ese día: hoy `goNext` (`call-detail.tsx`) pide la siguiente sin filtros. El enlace de la llamada lleva `date`, y "Volver" lo conserva.
- Si no quedan llamadas del día, vuelve a la Cola con el filtro puesto.
- En Mis revisiones, "Fecha" pasa a llamarse "Revisada" y se agrega "Día de la llamada".
- El supervisor usa la misma Cola en solo lectura y también tendrá el filtro.

| Vacío | Texto | Acción |
|---|---|---|
| Cola, con ese día | "No quedan llamadas por evaluar del 01 oct." | Ver todos los días |
| Mis revisiones, con ese día | "No tienes revisiones de llamadas del 01 oct." | Ver todos los días |

Con otros filtros además del día, se usa el vacío general que ya existe ("No hay casos con estos filtros."); en Mis revisiones, "No hay revisiones con estos filtros.", con **Limpiar filtros**.

**Error que hay que corregir a la vez:** la Cola muestra la fecha de la llamada con `shortDateTime`. Como llega sin hora, en Chile una llamada del 01 oct se ve como "30 sep · 21:00". Usar `shortDate`; si no, el filtro parecería equivocado.

## 5. Accesibilidad

- `Dialog` existente: foco atrapado, Esc cierra y el foco vuelve a la fila.
- Las cifras son texto con su etiqueta; el aviso lleva ícono y texto, no solo color.
- Subir al SFTP: `aria-label` "Subir al SFTP la versión 02". Al abrir la confirmación, el foco pasa a Cancelar; al cancelar, vuelve a Subir al SFTP; al terminar, pasa a Descargar de esa versión.
- Errores con `role="alert"`; contador de la Cola con `aria-live` (ya existe).

## 6. Para implementar

- Cada versión necesita `fileName`, `canUpload`, `uploadedAt` y `uploadedBy`. `canUpload` resume en el backend cuándo se muestra el botón.
- Si la última versión de un día es un CSV antiguo, `hasChanges` debe ser verdadero. Si no, no se podría generar el Excel ni subirlo.
- `callDate` por fila en `GET /api/my-reviews` es necesario. El parámetro `callDate` de ese endpoint no: el filtro se hace en el front, igual que el de ID, y así se distingue "sin revisiones" de "sin revisiones de ese día".
- Agregar los reportes y `callDate` también al modo demo (`lib/api/mock`).
