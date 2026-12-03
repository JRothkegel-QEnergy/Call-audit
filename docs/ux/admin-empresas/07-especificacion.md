# Empresas en el admin · Especificación (propuesta, pendiente de aprobación)

Cambio acotado sobre pantallas existentes del admin Qubico (`qubico_admin`). Fases 0 a 6 comprimidas en este documento, con un solo gate (ver `estado.md`). Temas legales y anonimización fuera de alcance por indicación de Johannes.

## 0. Brief comprimido

- **Problema:** con la entidad **empresa**, cada usuario no admin ve solo las llamadas de su empresa; un usuario no admin **sin empresa no ve nada**. El admin necesita crear empresas y asignar personas sin equivocarse, y detectar a quien quedó sin empresa.
- **Actor:** admin Qubico (único que gestiona empresas). Lectura Qubico no ve Cuentas ni Empresas (endpoints solo `Admin`).
- **Alcance sí:** ver / crear / renombrar empresas; ver, asignar y cambiar la empresa de una cuenta en Cuentas; empresa al invitar; señalar cuentas sin empresa; etiquetas del Registro de actividad para los 3 eventos nuevos.
- **Alcance no:** borrar empresas, mapear cuentas SFTP a empresas desde la UI, filtrar por empresa las vistas del admin (Estadísticas, Procesamiento, etc.), cambiar la empresa de llamadas a mano.
- **KPI:** 0 cuentas no admin activas sin empresa tras la migración y después de cada invitación (lo hace visible el aviso de §3.3).
- **Contrato:** el que ya existe en el backend (`GET/POST /api/admin/companies`, `PATCH /api/admin/companies/{id}`, `POST /api/admin/accounts/{id}/company`, `companyId` opcional en la invitación, `company` en `GET /api/admin/accounts`). Eventos: `company_created`, `company_renamed`, `account_company_changed`.

### Requisitos (trazabilidad)

| ID | Requisito | Dónde |
|---|---|---|
| R-01 | Listar empresas con personas y llamadas | §2 |
| R-02 | Crear empresa (nombre único) | §2.2 |
| R-03 | Renombrar empresa | §2.3 |
| R-04 | Ver y cambiar la empresa de una cuenta no admin | §3.1, §3.2 |
| R-05 | Elegir empresa al invitar (no admin) | §4 |
| R-06 | Señalar cuentas no admin sin empresa (no ven nada) | §3.3 |
| R-07 | Registro de actividad legible para los eventos nuevos | §5 |

| ID | Dolencia | Requisito |
|---|---|---|
| P-01 | Una cuenta sin empresa entra y ve todo vacío, sin saber por qué; el admin no se entera | R-06 |
| P-02 | Cambiar la empresa por error deja a la persona viendo llamadas de otra empresa (o nada) | R-04 (confirmación) |
| P-03 | Invitar sin empresa crea una cuenta que nace inútil | R-05 |

## 1. Navegación (Decisión 1)

**Recomendado (A):** página propia **Empresas** (`/admin/companies`) en la barra lateral del admin, justo debajo de **Cuentas**, ícono `Building2` (lucide, ya usado en el proyecto). Motivo: es una entidad propia que agrupa personas y llamadas, y es el lugar natural para lo que venga después (cuentas SFTP). Cuentas y Empresas se enlazan entre sí (§2.1, §3.4).

Alternativa (B): pestañas **Personas | Empresas** dentro de Cuentas. Menos ítems en la barra, pero mezcla dos entidades y deja a Empresas escondida.

## 2. Página Empresas

### 2.1 Lista

```
Empresas                                                   [+ Nueva empresa]
Agrupan a las personas y las llamadas que ven. El Administrador Qubico ve todas.

[Buscar empresa        ]

Nombre            Personas        Llamadas     Creada            
S4P               12 personas →   1.284        02-12-2026 10:14   [Renombrar]
Empresa Demo       0 personas →       0        02-12-2026 11:02   [Renombrar]
```

- Tabla `.tbl`, orden alfabético (lo entrega el backend). Buscador solo si hay más de 8 empresas (H-03); con menos, no se muestra.
- **Personas** es un enlace a Cuentas filtrada por esa empresa (`/admin/accounts?company={id}`). Texto: "12 personas", "1 persona", "0 personas" (con 0 no es enlace).
- **Llamadas** en `tabular`, sin enlace (no hay vista de llamadas por empresa en el admin).
- Se usa **Llamadas**, no "casos" ni "audios": en el glosario "Caso" ya significa un criterio de una llamada (Cambio 20).
- Estados: cargando y error con `AsyncView what="las empresas"`; vacío (no debería pasar tras la migración): `EmptyState` "Todavía no hay empresas." + acción "Nueva empresa".
- Sin acción de borrar (fuera de alcance; no se muestra deshabilitada para no prometerla).

### 2.2 Nueva empresa (diálogo)

- Título: **Nueva empresa**. Campo **Nombre** (autofocus, `maxLength` 80, H-04). Ayuda: "Así la verán las personas de la empresa."
- Botones: **Crear empresa** (primario) · Cancelar. Enter envía.
- Validación al enviar: vacío → "Escribe el nombre de la empresa." · `409 duplicate_name` → "Ya existe una empresa con ese nombre." · `422` → "Escribe un nombre válido." · otro → "No pudimos crear la empresa. Intenta de nuevo."
- Error inline con `role="alert"` y `aria-describedby` al campo; el diálogo queda abierto con el texto escrito.
- Éxito: cierra, toast "Creamos la empresa {nombre}. Ahora puedes asignarle personas." y la fila aparece en la lista.

### 2.3 Renombrar (diálogo)

- Título: **Renombrar {nombre actual}**. Campo **Nombre** precargado y seleccionado.
- Texto: "Las {n} personas de la empresa la verán con el nombre nuevo. Las llamadas y las cuentas no cambian." (con 0 personas, solo la segunda oración).
- Botones: **Guardar nombre** · Cancelar. Si el nombre no cambió, Guardar cierra sin llamar a la API.
- Errores: los mismos de §2.2. Éxito: toast "Renombramos la empresa a {nombre}."

## 3. Cuentas

### 3.1 Columna Empresa

Nueva columna **Empresa** después de **Rol**:

| Cuenta | Celda |
|---|---|
| No admin con empresa | `S4P` · botón ghost sm **Cambiar** |
| No admin sin empresa | `StatusBadge tone="doubt"` **Sin empresa** + texto `help` "No ve llamadas" · botón ghost sm **Asignar** |
| Administrador Qubico | `help` "Todas (administrador)" · sin botón |
| Desactivada sin empresa | Badge **Sin empresa**, sin el texto "No ve llamadas" (igual no puede ingresar). Cuenta para el filtro, no para el aviso de §3.3 |

El badge combina color + texto (no depende solo del color, WCAG 1.4.1). Botón con `aria-label="Cambiar empresa de {nombre}"`.

### 3.2 Cambiar / asignar empresa (Decisión 2)

**Recomendado (A): diálogo con confirmación**, no un `select` en la fila. Motivo: el cambio altera por completo lo que la persona ve, y un `select` que guarda al cambiar es fácil de disparar por error (en Windows, las flechas sobre un select cerrado cambian el valor; WCAG 3.2.2 "Al introducir datos").

```
Cambiar empresa de Ana Pérez                       (o: Asignar empresa a Ana Pérez)
Ana verá solo las llamadas de la empresa que elijas.

Empresa  [ S4P                  v ]
         Opciones: empresas en orden alfabético + "Sin empresa (no verá llamadas)"

[si rol = supervisor]  Sus evaluadores siguen en S4P. Cámbialos uno por uno si corresponde.
[si elige Sin empresa] Ana no verá ninguna llamada hasta que le asignes una empresa.

                                         [Guardar empresa]  [Cancelar]
```

- El select arranca en la empresa actual; Guardar deshabilitado mientras no cambie.
- "Sin empresa" va al final y solo aparece si la cuenta hoy tiene empresa (quitarla es raro y queda explícito).
- Si no existen empresas: el diálogo muestra "Todavía no hay empresas." + enlace "Crear una en Empresas".
- Éxito: toast "{Nombre} ahora es de {empresa}." / "{Nombre} quedó sin empresa: no verá llamadas." Error `422` (admin) no debería ocurrir porque el botón no existe para admins; texto de respaldo: "Los Administradores Qubico no tienen empresa: ven todas." · `not_found` usa el texto existente.

Alternativa (B): `select` inline que guarda al cambiar + toast con "Deshacer". Más rápido para asignar a muchos, pero con el riesgo de arriba.

### 3.3 Señalar cuentas sin empresa (Decisión 4)

Recomendado: las tres piezas juntas.

1. **Badge** en la fila (§3.1).
2. **Filtro** nuevo junto a Rol y Estado: `Empresa: todas` · `Sin empresa` · cada empresa por nombre. Sincronizado con `?company=` en la URL (`none` para sin empresa) para que funcione el enlace desde Empresas.
3. **Aviso** sobre la tabla, solo si hay ≥ 1 cuenta no admin, no desactivada, sin empresa:
   > **3 personas no ven ninguna llamada** porque no tienen empresa. [Ver cuáles]
   
   Tono de advertencia (ámbar, ícono + texto), `role="status"`. "Ver cuáles" aplica el filtro Sin empresa. Desaparece al resolverlas. Singular: "1 persona no ve ninguna llamada porque no tiene empresa."

### 3.4 Encabezado de Cuentas

- Descripción actual: "Personas con acceso a Call Audit en {clientName}." Pasa a: "Personas con acceso a Call Audit y la empresa cuyas llamadas ven." (ver Decisión 5 sobre la línea "Empresa: …").
- Nota al pie existente se mantiene; se agrega: "Cambiar la empresa de un supervisor no mueve a sus evaluadores."

## 4. Invitar persona (Decisión 3)

**Recomendado (A): Empresa obligatoria para roles no admin.**

- Campo **Empresa** (select) **después de Rol**, porque depende del rol: se muestra para Evaluador, Supervisor, Lectura Qubico y Supervisor 2; se oculta para Administrador Qubico con la nota `help` "Ve todas las empresas."
- Valor inicial: si hay una sola empresa, preseleccionada; si hay varias, "Elige una empresa" (sin preselección, para que la elección sea consciente). Recordar la última usada en la sesión (H-05).
- Validación al enviar: "Elige la empresa de la persona."
- Si no hay empresas: el campo muestra "Todavía no hay empresas." + enlace a Empresas, y Enviar correo queda deshabilitado para roles no admin.
- Se envía `companyId`; al cambiar a Administrador Qubico se descarta.
- La confirmación de invitar Administrador Qubico no cambia.

Alternativa (B): opcional con "Sin empresa"; la cuenta nace sin ver nada y depende del aviso de §3.3.

## 4b. Línea "Empresa:" del encabezado y la sesión (Decisión 5)

Hoy `AdminHeader` muestra "Empresa: {clientName}" (valor fijo de configuración: "BancoEstado Corredores de Seguros") en todas las páginas del admin y de Lectura Qubico. Con la entidad nueva, esa línea diría "Empresa: BancoEstado…" mientras la tabla de Empresas dice "S4P": dos significados para la misma palabra.

**Recomendado (A):**
- Admin Qubico: se quita la línea (ve todas las empresas).
- Lectura Qubico: "Empresa: {su empresa}" o, sin empresa, "Sin empresa: no ves llamadas. Pide a un Administrador Qubico que te asigne una."
- Evaluador, supervisor y Supervisor 2 sin empresa: el mismo aviso en lugar de los estados vacíos de su página de inicio (hoy verían "no hay casos" sin explicación).
- Requiere que `/api/me` devuelva `company: {id, name} | null` (cambio chico de backend).

Alternativa (B): dejar la línea como está y no avisar a la persona sin empresa (solo lo ve el admin en Cuentas).

## 5. Registro de actividad

Etiquetas nuevas en `frontend/src/app/(app)/admin/activity/page.tsx`:

| Evento | Etiqueta | Detalle mostrado |
|---|---|---|
| `company_created` | Creó una empresa | {nombre} |
| `company_renamed` | Renombró una empresa | {nombre nuevo} · Antes: {nombre} |
| `account_company_changed` | Cambió la empresa de una cuenta | {correo} → {empresa} / sin empresa |

## 6. Microcopy y glosario

| Término | Uso | No usar |
|---|---|---|
| **Empresa** | Organización que agrupa personas y llamadas | "cliente" (es quien llama), "organización", "tenant" |
| **Sin empresa** | Cuenta no admin sin empresa asignada; no ve llamadas | "sin asignar" (ya se usa para llamadas en la cola) |
| **Llamadas** (de una empresa) | Conteo `caseCount` | "casos", "audios" |

Botones con verbo: Nueva empresa, Crear empresa, Renombrar, Guardar nombre, Cambiar, Asignar, Guardar empresa.

## 7. Accesibilidad (WCAG 2.2 AA)

- Diálogos con el componente `Dialog` existente (foco atrapado, Esc cierra, foco vuelve al botón que lo abrió).
- Errores con `role="alert"` asociados al campo; aviso de §3.3 con `role="status"`.
- Badge con texto, no solo color; ámbar con contraste ≥ 4.5:1 (tokens `doubt` ya validados en `08-tokens.css`).
- Botones de fila con `aria-label` que nombra a la persona o la empresa; objetivos ≥ 24×24 px (botón `sm` existente).

## 8. Pendientes de backend que la UI necesita

- **Filtro `?company=`** es solo de front (la lista ya trae `company`).
- **Decisión 5:** `/api/me` no trae la empresa del usuario. Si se aprueba mostrarla, agregar `company: {id, name} | null` al usuario de sesión.
- **H-01:** al cambiar la empresa de un evaluador, ¿qué pasa con las llamadas de la empresa anterior que tiene tomadas o en revisión? Hoy `set_account_company` no las libera. Lo debe resolver backend (recomendación: devolverlas a la cola, como al desactivar) antes o junto con la UI.
