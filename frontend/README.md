# Call Audit · Frontend (dummy)

Front de Call Audit para el evaluador y el supervisor, construido según el diseño aprobado en
`docs/ux/call-audit/` (fases 0–8). Hoy funciona **sin backend**: los datos son 100 % sintéticos y viven
en el navegador (`sessionStorage`), para probar los flujos.

## Correr

```bash
npm install
npm run dev
```

Abrir http://localhost:3000 y entrar con «entrar como evaluadora» o «entrar como supervisor».
En la sidebar, **Opciones de la demo** permite reiniciar los datos y simular errores de red.

## Estructura

```
src/
  app/
    login/, privacy/            acceso y textos legales en lenguaje claro
    (app)/                      pantallas con sesión (sidebar por rol)
      queue/                    Cola (evaluador) · Cola completa en lectura (supervisor)
      calls/[id]/               Detalle de llamada: modos evaluador, supervisor y lectura
      my-reviews/               Mis revisiones (evaluador)
      dashboard/, alerts/, reviews/, agents/, dashboard/criteria/, evaluadores/   supervisor
      discrepancies/            Discrepancias con el cliente (supervisor, Cambio 09)
      admin/                    Administrador Qubico: stats, prompts, accounts, activity (Cambio 10)
      settings/                 Preferencias (atajos de una tecla, velocidad del audio)
  components/
    ui/                         Button, badges, Dialog/Sheet, estados vacío/error/carga
    call/                       AudioPlayer, Transcript, RubricChecklist (FindingItem), ProductSheet,
                                ModelPanel (prompt y respuesta del modelo), notas, diálogos
    shell/                      AppShell, SidebarNav, contadores
  lib/
    api/types.ts                tipos del dominio = contrato con el backend
    api/client.ts               interfaz ApiClient
    api/mock/                   implementación mock (datos sintéticos + estado en el navegador)
  styles/tokens.css             copia de docs/ux/call-audit/08-tokens.css
```

## Conectar el backend

Las pantallas solo usan `api` (`src/lib/api/index.ts`), que implementa `ApiClient`. Para el backend:

1. Crear `src/lib/api/http-api.ts` que implemente `ApiClient` contra FastAPI con los mismos tipos de `types.ts`.
2. Elegirlo en `src/lib/api/index.ts` con `NEXT_PUBLIC_API_MODE=http`.
3. Mover la sesión a una cookie leída en el servidor y reactivar `cacheComponents` en `next.config.ts`.

Pendientes técnicos que afectan al contrato (ver `docs/ux/call-audit/08-alta-fidelidad.md` §6):
- H-34: estado `awaiting_approval` del caso.
- H-48: `not_applicable` se muestra como «Cumple» (D-20).
- H-32: el mapeo motivo → sección de la ficha debe venir de la rúbrica (`Criterion.productSheetSection`).

## Cambio 09 (calibración contra el cliente)

Ver `docs/ux/call-audit/09-cambio-auditoria-ia.md`.
- **Notas** por caso y por motivo (tecla N), con autor y fecha, y aviso si el texto parece traer un RUT.
- **Panel «Modelo X · Prompt vY»**: resumen de la corrida, datos enviados, prompt enviado y respuesta JSON.
  Lo ven el supervisor y los evaluadores con el permiso `view_model_io` (la evaluadora de la demo lo tiene).
- **Veredicto del cliente** (`ESTADO_CALIDAD`) opcional: por llamada, y por motivo si algún día viene.
  Solo lo recibe el supervisor; el evaluador nunca lo ve (D-24). El mock lo quita en las respuestas al evaluador;
  **el backend real debe hacer lo mismo** (H-58).
- **Discrepancias** (`/discrepancies`, supervisor): ramas Solo la IA detectó · Omitidos por la IA · IA dudosa ·
  Coinciden, clasificación «La IA acertó / se equivocó» y seguimiento «Por presentar al cliente».

## Cambio 10 (Administrador Qubico)

Ver `docs/ux/call-audit/10-cambio-admin-qubico.md`. Entrar con «entrar como admin Qubico».
- **Estadísticas** del sistema (operación, calidad de la IA por versión y modelo, costo), sin métricas por persona.
- **Prompt:** versiones en un registro inmutable. Flujo: borrador → en prueba → probada → vigente → retirada.
  Activar y volver atrás piden motivo y código MFA; «Descargar para el repo» baja el archivo con sus metadatos.
- **Cuentas** de todos los roles: invitar (crear un admin pide MFA), desactivar o reactivar, restablecer MFA,
  permiso «Ver prompt» para evaluadores. Nadie se desactiva a sí mismo y siempre queda un admin.
- **Registro de actividad** de solo lectura (cuentas, prompt, búsquedas por ejecutivo, exportaciones con PII).
- Pendiente fuera del front: ADR del registro de prompts y ajustar la regla 2 de `call-audit/CLAUDE.md`.

## Qué está simulado

- **Audio:** no hay archivo; el reproductor avanza con un reloj. Con el backend se usa wavesurfer.js con `audioUrl`.
- **Ingreso:** solo correo y contraseña (el SSO quedó fuera del MVP, D-28). Cualquier contraseña entra; si el correo contiene «sup», entra como supervisor, y si contiene «admin», como admin.
- **MFA:** cualquier código de 6 dígitos sirve. La prueba de un prompt termina sola a los pocos segundos con métricas inventadas.
- **Exportar e invitaciones:** muestran la confirmación, pero no generan archivos ni correos.
- **Gravedad de los motivos:** los críticos (28, 9, 17, 12) son solo de la demo; la gravedad real es `TBD` con el cliente.
- **Logo:** aproximación vectorial provisional (H-28).
- **Prompt y JSON del modelo:** textos sintéticos; con el backend vienen de la corrida real (anonimizada).
