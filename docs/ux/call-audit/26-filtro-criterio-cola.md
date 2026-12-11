# Cambio 26 · Filtro por criterio en la Cola

- **Origen (Johannes, 2026-12-03):** «quiero agregar un filtro en la cola del evaluador, filtrar por criterio».
- **Gate:** revisión rápida sobre lo aprobado. El filtro ya estaba en la arquitectura aprobada (`03-arquitectura-informacion.md`, «Cola: filtros (decisión, motivo, bloque…)»; «motivo» hoy se llama «criterio»). Usa el patrón de barra de filtros de `05-patrones.md`. **Implementable.**

## 1. Control

`select.control` nativo, justo después de «Bloque», con `max-w-[320px]` (hay nombres de 77 caracteres).

- `aria-label="Criterio"`. Primera opción: «Criterio: todos».
- Opciones: «28 · Niega devolución de primas», por número ascendente, igual que en Análisis > Ejecutivos.
- En la URL: `?criterion=28`. Se quita eligiendo «Criterio: todos», sin chip, igual que Bloque y Decisión.
- El supervisor también lo tiene, en su Cola de solo lectura.

## 2. Relación con Bloque

- Sin bloque: los 33 criterios. Con bloque: solo los de ese bloque.
- Al cambiar a un bloque que no contiene el criterio elegido, el criterio se quita en la misma actualización de la URL.
- Elegir un criterio no cambia el bloque. Los demás filtros se suman (Y).

## 3. Qué llamadas calzan

Las que tienen ese criterio en **No cumple** o **Dudoso** en la corrida vigente.

- `not_applicable` no calza: en pantalla se muestra como Cumple (D-20).
- Cuenta el resultado de la corrida, no las correcciones del evaluador (importa en casos reabiertos).
- El filtro de bloque usa la misma regla (antes incluía `not_applicable` y mostraba llamadas sin nada que revisar en ese bloque).

## 4. Revisar en serie

El criterio se conserva como el día: en el enlace de la llamada, en «Volver» y al pasar a la siguiente después de guardar o escalar. Si no quedan llamadas, se vuelve a la Cola con el filtro puesto.

## 5. Textos

| Situación | Texto |
|---|---|
| Ayuda, solo con el filtro puesto | Llamadas con No cumple o Dudoso en el criterio 28. |
| Vacío, solo con criterio (con o sin bloque) | No quedan llamadas por evaluar con No cumple o Dudoso en el criterio 28. · Botón: Ver todos los criterios |
| Vacío, con otros filtros además | El general que ya existe: «No hay casos con estos filtros.» · Limpiar filtros |

«Ver todos los criterios» quita el criterio y el bloque.

## 6. Accesibilidad

- Select nativo: teclado y búsqueda al escribir el número, sin trabajo extra.
- La ayuda va en la línea bajo los filtros y se enlaza al select con `aria-describedby`.
- El contador «n de total con el filtro» ya tiene `aria-live`.
