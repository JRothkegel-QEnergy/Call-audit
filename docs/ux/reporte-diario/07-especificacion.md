# Reporte diario · Especificación (fases 3 a 7a)

Pendiente de aprobación de Johannes. No se programa antes. Dos partes independientes: **reportes diarios** del administrador (§1 a §3) y **filtro por día** en las bandejas del evaluador (§4).

Requisitos R-01 a R-06 en `00-brief.md`. Se agrega **R-07**: filtrar por fecha de la llamada las llamadas por evaluar y las evaluadas. "Día" es siempre la fecha de la llamada.

## 1. Navegación

Página **Reportes diarios** en `/admin/reports`, en la barra del Administrador Qubico, debajo de Empresas. Ícono `FileDown`.

## 2. Lista de días (R-01)

```
Reportes diarios
Un reporte por cada día de llamadas. Generarlo no lo envía a la empresa.

[ Empresa: S4P  v ]        <- solo si hay más de una empresa

Día de las llamadas    Llamadas   Reporte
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

118 llamadas · 40 revisadas

 Aprobadas   Rechazadas   Dudosas   Sin evaluar
    70           41          5           2

! Faltan 78 llamadas por revisar. En el reporte va lo que evaluó
  Qubyt, con los criterios que ya se calibraron.

[Generar reporte del 02 oct]  [Cerrar]
```

```
Reporte del 01 oct · S4P                        (generado, con cambios)

120 llamadas · 120 revisadas

 Aprobadas   Rechazadas   Dudosas   Sin evaluar
    81           39          0           0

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
| `reviewed` < `calls` | Aviso `.banner-warn` con ícono y texto. No bloquea (R-03). Singular: "Falta 1 llamada por revisar." |
| `notEvaluated` > 0 | Ayuda bajo el número: "Qubyt no pudo evaluarlas" |
| Generando | Botón con `loading`; no se puede enviar dos veces |

- Un clic genera: el diálogo ya es la confirmación. Al terminar sigue abierto, se recarga y muestra la versión nueva con **Descargar**. La lista también se actualiza.
- Descargar baja el CSV con el nombre que entrega el backend. Generar no descarga solo.
- Las cifras usan las palabras del archivo (Aprobada, Rechazada, Dudosa, Sin evaluar), no Cumple / No cumple.

| Caso | Texto |
|---|---|
| Generado (toast) | "Generamos la versión {n} del {día}. Ya puedes descargarla." |
| `no_calls` | "Este día ya no tiene llamadas." |
| `no_changes` | Recargar; queda "Nada cambió desde la versión {n}." |
| `version_conflict` | Recargar y "Otra persona acaba de generar este reporte. Revisa la versión nueva." |
| Otro error al generar | "No pudimos generar el reporte. Intenta de nuevo." |
| Error al descargar (toast) | "No pudimos descargar el reporte. Intenta de nuevo." |

### Registro de actividad (R-06)

| Evento | Texto |
|---|---|
| `report_generated` | Generó un reporte diario |
| `report_downloaded` | Descargó un reporte diario |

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
- Errores con `role="alert"`; contador de la Cola con `aria-live` (ya existe).

## 6. Para implementar

- `callDate` por fila en `GET /api/my-reviews` es necesario. El parámetro `callDate` de ese endpoint no: el filtro se hace en el front, igual que el de ID, y así se distingue "sin revisiones" de "sin revisiones de ese día".
- Agregar los reportes y `callDate` también al modo demo (`lib/api/mock`).
