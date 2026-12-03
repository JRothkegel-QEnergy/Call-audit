# Estado del proceso UX · Empresas en el admin

- **Tipo de cambio:** funcionalidad nueva acotada sobre pantallas existentes (`/admin/accounts`) + una página nueva chica (`/admin/companies`). Proceso comprimido con un solo gate.
- **Fase actual:** implementado. Johannes aprobó el 2026-12-02 todas las recomendaciones (decisiones 1-5 en A, las tres piezas de la decisión 4 y liberar llamadas en H-01). Revisado en el navegador contra `07-especificacion.md` con una base local.
- **Temas legales y anonimización:** fuera de este cambio, por indicación de Johannes (sin `registro-legal.md`).
- **Rama:** `feature/companies`. Backend ya implementado (contrato en `07-especificacion.md` §0).

## Alcance del proceso

| Fase | Aplica | Motivo |
|---|---|---|
| 0 Brief | Comprimido | §0 |
| 1 Investigación, 2 Ideación | No | Actor único (admin) y conocido; reglas de negocio ya decididas |
| 3 AI | Comprimido | §1 (ubicación de Empresas) |
| 4 Flujos, 5 Patrones, 6 UX writing | Comprimido | §2 a §7 |
| 7a Wireframe | Comprimido | Bocetos en texto en §2.1 y §3.2 |
| 7b/7c Prototipo y test | No | Revisión rápida post-implementación en el navegador |
| 8 Alta fidelidad | No | Sin tokens ni componentes nuevos (Dialog, StatusBadge, tbl, control) |

## Decisiones ya tomadas por Johannes (no se reabren)

| Fecha | Decisión |
|---|---|
| 2026-12-02 | Empresa: solo nombre. Todos los roles menos `qubico_admin` pueden tener empresa; una sola por usuario |
| 2026-12-02 | La empresa filtra desde ya: sin empresa, un usuario no admin no ve nada (listas vacías o 403 `no_company`) |
| 2026-12-02 | Migración: empresa "S4P" con todos los audios y los usuarios no admin @s4p.cl; audios nuevos según la cuenta SFTP |
| 2026-12-02 | El evaluador invitado por un supervisor hereda su empresa (sin UI nueva) |
| 2026-12-02 | No existe borrar empresa |

## Decisiones pendientes (gate)

| # | Tema | Recomendación |
|---|---|---|
| 1 | Dónde se gestionan las empresas | A · página Empresas en la barra, bajo Cuentas |
| 2 | Cómo se cambia la empresa de una cuenta | A · botón Cambiar/Asignar → diálogo con consecuencias |
| 3 | Empresa al invitar | A · obligatoria para no admin; preseleccionada si hay una sola |
| 4 | Señalar cuentas sin empresa | Badge + filtro Empresa (`?company=`) + aviso con conteo |
| 5 | Línea "Empresa: BancoEstado…" y aviso a la persona sin empresa | A · quitarla al admin, mostrar la empresa propia o el aviso a los demás (requiere `company` en `/api/me`) |

## Aprobaciones

| Paso | Estado | Fecha | Notas |
|---|---|---|---|
| Pedido (entidad empresa y asignación) | Aprobado | 2026-12-02 | Johannes |
| Decisiones 1 a 5 y especificación | Pendiente | | |
| Implementación | Pendiente | | |
| Revisión post-implementación | Pendiente | | |
