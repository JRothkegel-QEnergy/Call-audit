"""Planilla por motivo para revisar y editar el prompt de la capa 2 a mano (Weekly 2026-11-16: reescribir los motivos
en máximo 3 líneas, revisándolos en equipo).

Sin IA y sin tocar la base: trabaja sobre el prompt.yaml de una versión (se descarga desde Admin › Prompts › vX ›
Exportar, o es `prompts/layer2/prompt.yaml`).

    uv run python -m call_audit.prompt_sheet export --base prompt.yaml --out motivos_v3.0.xlsx
    uv run python -m call_audit.prompt_sheet apply --base prompt.yaml --sheet motivos_v3.0.xlsx
        [--version 3.1] --out prompt_v3.1.yaml

`export` arma una fila por motivo (texto oficial, criterio vigente, reglas generales que lo mencionan) con columnas
para proponer el criterio nuevo, el origen, el porqué, comentarios, responsable y estado. `apply` toma solo las filas
en estado «Aprobado» cuyo criterio propuesto cambia algo, reescribe el `criterion` de esos motivos, agrega su entrada
de `history` y sube la versión. El resto del archivo queda igual (mismo formato). El .yaml resultante se sube como
borrador nuevo en Admin › Prompts › Nueva versión, que lo valida y lo deja para probar.
"""

from __future__ import annotations

import argparse
import hashlib
import re
import sys
import textwrap
from datetime import date
from pathlib import Path
from typing import Any

import yaml

from call_audit.prompt_followup import block_end, clean, criteria_of, item_bounds, next_version
from call_audit.prompt_registry import layer2_prompt

SHEET = "Motivos"
RULES_SHEET = "Reglas generales"
META_SHEET = "_meta"
STATES = ["Pendiente", "En revisión", "Aprobado", "Descartado"]
APPROVED = "Aprobado"
# Etiquetas en la planilla → origen del history (prompts/layer2/README.md § Origen de cada regla).
ORIGIN_LABELS = {
    "Ajuste tras revisar errores": "validation_feedback",
    "Aclaración de la corredora": "client_feedback",
    "Script de la corredora": "client_script",
    "Catálogo de la corredora": "client_catalog",
    "Decisión nuestra de formato o método": "design",
    "Análisis de discrepancias": "discrepancy_analysis",
    "Texto oficial de la corredora": "official_text",
}
DEFAULT_ORIGIN = "Ajuste tras revisar errores"
WRAP = 88  # ancho de línea del criterio en el yaml, como el resto del archivo
HEADERS = [
    ("N°", 6),
    ("Bloque", 22),
    ("Texto oficial", 34),
    ("Criterio vigente", 70),
    ("Líneas vigentes", 9),
    ("Reglas generales que lo mencionan", 22),
    ("Criterio propuesto (máx. 3 líneas)", 70),
    ("Líneas aprox.", 9),
    ("Origen del cambio", 26),
    ("Por qué (queda en el historial)", 40),
    ("Comentarios del equipo", 40),
    ("Responsable", 16),
    ("Estado", 13),
]
COL = {name: i + 1 for i, (name, _) in enumerate(HEADERS)}


class SheetError(Exception):
    pass


# --- Texto ---------------------------------------------------------------------------------------------------------


def unwrap(text: str) -> str:
    """El criterio del yaml viene cortado a ~90 columnas; en la planilla va como párrafos. Solo se une una línea que
    se cortó por ancho (la anterior es larga); se respeta el salto después de una línea corta o de «:», antes de una
    viñeta y en una línea en blanco."""
    out: list[str] = []
    previous = ""
    for line in clean(text).split("\n"):
        stripped = line.strip()
        starts_block = not stripped or re.match(r"^([-*•]|\d+[.)]|[a-z]\))\s", stripped)
        wrapped = len(previous.rstrip()) >= 60 and not previous.rstrip().endswith(":")
        if out and out[-1] and not starts_block and wrapped:
            out[-1] = f"{out[-1]} {stripped}"
        else:
            out.append(stripped)
        previous = line
    return "\n".join(out)


def wrap(text: str) -> str:
    """Párrafos de la planilla → líneas del yaml (≤ WRAP columnas); una viñeta sigue con sangría de dos espacios."""
    lines: list[str] = []
    for para in clean(text.replace("\r\n", "\n").replace("\r", "\n")).split("\n"):
        para = " ".join(para.split())
        if not para:
            lines.append("")
            continue
        bullet = re.match(r"^([-*•]|\d+[.)])\s", para)
        lines += textwrap.wrap(para, WRAP, subsequent_indent="  " if bullet else "", break_long_words=False) or [""]
    return clean("\n".join(lines))


def same_text(a: str, b: str) -> bool:
    return " ".join(a.split()) == " ".join(b.split())


def mentions(text: str) -> set[int]:
    """Números de motivo (1-33) que menciona una regla general. Aproximado: deja fuera cantidades con unidad
    («30 s», «3 objeciones» no; «el 25», «26 y 25», «(8+6)» sí)."""
    found = set()
    for m in re.finditer(r"(?<![\w$/])(?<!\d[.,:])(\d{1,2})(?![\w%/]|[.,:]\d)", text):
        n = int(m.group(1))
        after = text[m.end() : m.end() + 14].lower()
        if 1 <= n <= 33 and not re.match(
            r"\s*(s\b|seg|segundo|min|hora|día|dia|mes|año|uf|pesos|vez|veces|objeci|cuota|%)", after
        ):
            found.add(n)
    return found


def digest(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


# --- Export --------------------------------------------------------------------------------------------------------


def rows_of(spec: dict) -> tuple[list[dict], list[dict]]:
    """Filas de motivos (en el orden del prompt) y de reglas generales (las que mencionan algún motivo)."""
    general = []
    for section in spec["sections"]:
        for item in section["items"]:
            if "number" in item:
                continue
            nums = mentions(item.get("text") or "")
            if nums:
                general.append(
                    {
                        "id": item["id"],
                        "section": section.get("heading") or section["id"],
                        "numbers": nums,
                        "text": item["text"],
                    }
                )
    motives = []
    for section in spec["sections"]:
        for item in section["items"]:
            if "number" not in item:
                continue
            n = int(item["number"])
            current = clean(item.get("criterion") or "")
            motives.append(
                {
                    "number": n,
                    "block": (section.get("heading") or "").lstrip("# ").strip(),
                    "official": clean(item["official"]),
                    "criterion": unwrap(current),
                    "lines": len(current.split("\n")) if current else 0,
                    "related": ", ".join(g["id"] for g in general if n in g["numbers"]),
                }
            )
    return motives, general


def export(spec_text: str, out: Path) -> int:
    from openpyxl import Workbook
    from openpyxl.formatting.rule import FormulaRule
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.worksheet.datavalidation import DataValidation

    spec = yaml.safe_load(spec_text)
    version = str(spec["version"])
    motives, general = rows_of(spec)
    wb = Workbook()
    help_ws = wb.active
    help_ws.title = "Instrucciones"
    ws = wb.create_sheet(SHEET)
    top = Alignment(vertical="top", wrap_text=True)
    bold = Font(bold=True)
    head_fill = PatternFill("solid", fgColor="DDE7F0")
    edit_fill = PatternFill("solid", fgColor="FFF7D6")

    for c, (name, width) in enumerate(HEADERS, start=1):
        cell = ws.cell(row=1, column=c, value=name)
        cell.font, cell.alignment, cell.fill = bold, top, head_fill
        ws.column_dimensions[cell.column_letter].width = width
    for r, m in enumerate(motives, start=2):
        values = {
            "N°": m["number"],
            "Bloque": m["block"],
            "Texto oficial": m["official"],
            "Criterio vigente": m["criterion"],
            "Líneas vigentes": m["lines"],
            "Reglas generales que lo mencionan": m["related"],
            "Criterio propuesto (máx. 3 líneas)": None,
            "Líneas aprox.": f'=IF(G{r}="","",ROUNDUP(LEN(G{r})/{WRAP},0))',
            "Origen del cambio": DEFAULT_ORIGIN,
            "Estado": "Pendiente",
        }
        for name, value in values.items():
            ws.cell(row=r, column=COL[name], value=value)
        for c in range(1, len(HEADERS) + 1):
            ws.cell(row=r, column=c).alignment = top
        for name in (
            "Criterio propuesto (máx. 3 líneas)",
            "Origen del cambio",
            "Por qué (queda en el historial)",
            "Comentarios del equipo",
            "Responsable",
            "Estado",
        ):
            ws.cell(row=r, column=COL[name]).fill = edit_fill
    last = len(motives) + 1
    ws.freeze_panes = "C2"
    ws.auto_filter.ref = f"A1:{ws.cell(row=1, column=len(HEADERS)).column_letter}{last}"
    origin_dv = DataValidation(type="list", formula1='"' + ",".join(ORIGIN_LABELS) + '"', allow_blank=True)
    state_dv = DataValidation(type="list", formula1='"' + ",".join(STATES) + '"', allow_blank=False)
    ws.add_data_validation(origin_dv)
    ws.add_data_validation(state_dv)
    origin_dv.add(f"I2:I{last}")
    state_dv.add(f"M2:M{last}")
    ws.conditional_formatting.add(
        f"H2:H{last}", FormulaRule(formula=['AND(H2<>"",H2>3)'], fill=PatternFill("solid", fgColor="F8D0D0"))
    )
    ws.conditional_formatting.add(
        f"M2:M{last}", FormulaRule(formula=['M2="Aprobado"'], fill=PatternFill("solid", fgColor="D4EDD9"))
    )

    rules_ws = wb.create_sheet(RULES_SHEET)
    for c, (name, width) in enumerate(
        [("Id", 26), ("Sección", 30), ("Motivos que menciona", 18), ("Texto vigente", 110)], start=1
    ):
        cell = rules_ws.cell(row=1, column=c, value=name)
        cell.font, cell.alignment, cell.fill = bold, top, head_fill
        rules_ws.column_dimensions[cell.column_letter].width = width
    for r, g in enumerate(general, start=2):
        for c, value in enumerate(
            [g["id"], g["section"].lstrip("# "), ", ".join(map(str, sorted(g["numbers"]))), unwrap(g["text"])], start=1
        ):
            rules_ws.cell(row=r, column=c, value=value).alignment = top
    rules_ws.freeze_panes = "A2"

    help_lines = [
        f"Prompt de la capa 2 · v{version} · revisión por motivo",
        "",
        "1. En la hoja «Motivos», cada fila es un motivo de la pauta. Las columnas amarillas son las que se editan.",
        "2. Escribe el criterio nuevo en «Criterio propuesto» (máx. 3 líneas). Déjalo vacío si el motivo queda igual.",
        "3. Elige el «Origen del cambio» y cuenta en «Por qué» qué fallaba o de dónde viene: queda en el historial "
        "del prompt.",
        "4. Comenten en «Comentarios del equipo» y pongan «Responsable».",
        "5. Cuando el equipo lo da por bueno, cambia «Estado» a «Aprobado». Solo lo aprobado entra a la versión nueva.",
        "",
        "«Texto oficial» es de la corredora y no se cambia acá. «Reglas generales que lo mencionan» son reglas "
        "del prompt (hoja «Reglas generales») que también hablan del motivo:",
        "revísalas para que el criterio nuevo no las contradiga.",
        "La detección de esas menciones es aproximada.",
        "",
        "«Líneas aprox.» se pone roja sobre 3 (cuenta ~88 caracteres por línea).",
        "",
        "Para armar la versión nueva (Johannes): python -m call_audit.prompt_sheet apply --base prompt.yaml "
        "--sheet <esta planilla> --out prompt_vX.Y.yaml",
        "y subir el .yaml como borrador en Admin › Prompts › Nueva versión.",
        "No cambies el nombre de las hojas ni de las columnas.",
    ]
    for r, line in enumerate(help_lines, start=1):
        help_ws.cell(row=r, column=1, value=line)
    help_ws["A1"].font = Font(bold=True, size=14)
    help_ws.column_dimensions["A"].width = 120

    meta = wb.create_sheet(META_SHEET)
    meta.append(["base_version", version])
    meta.append(["base_digest", digest(spec_text)])
    meta.sheet_state = "hidden"
    wb.active = wb.index(ws)
    out.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out)
    return len(motives)


# --- Apply ---------------------------------------------------------------------------------------------------------


def read_sheet(path: Path) -> tuple[dict[str, str], list[dict[str, Any]]]:
    from openpyxl import load_workbook

    wb = load_workbook(path, data_only=True)
    if SHEET not in wb.sheetnames:
        raise SheetError(f"La planilla no tiene la hoja «{SHEET}».")
    meta = (
        {str(r[0]): str(r[1]) for r in wb[META_SHEET].iter_rows(values_only=True) if r[0]}
        if META_SHEET in wb.sheetnames
        else {}
    )
    rows = wb[SHEET].iter_rows(values_only=True)
    header = [str(h).strip() if h is not None else "" for h in next(rows, ())]
    missing = [name for name, _ in HEADERS if name not in header]
    if missing:
        raise SheetError(f"Faltan columnas en «{SHEET}»: {', '.join(missing)}.")
    out = []
    for values in rows:
        row = {name: values[header.index(name)] if header.index(name) < len(values) else None for name, _ in HEADERS}
        if row["N°"] is None:
            continue
        out.append(row)
    return meta, out


def history_entry(version: str, origin: str, note: str) -> list[str]:
    """La entrada de history como bloque YAML (sirve igual en el estilo del repo, `- {version: ...}`, y en el de
    `yaml.dump` con que quedan las versiones guardadas en la app)."""
    entry = {"version": version, "origin": origin, "note": " ".join(note.split())}
    return yaml.safe_dump([entry], allow_unicode=True, sort_keys=False, width=10**6).rstrip("\n").split("\n")


def indent(line: str) -> int:
    return len(line) - len(line.lstrip(" "))


def set_criterion(text: str, number: int, criterion: str, entry: list[str]) -> str:
    """Reemplaza el `criterion` del motivo y agrega `entry` al final de su history, editando el texto para no tocar
    el resto del archivo (como prompt_followup.set_criterion, con el origen que eligió el equipo)."""
    lines = text.split("\n")
    start, end, key_indent = item_bounds(lines, number)
    pad, content_pad = " " * key_indent, " " * (key_indent + 2)
    body = [f"{content_pad}{line}" if line else "" for line in clean(criterion).split("\n")]
    keys = {
        m.group(1): i
        for i in range(start + 1, end)
        if (m := re.match(rf"^{pad}(\w+):", lines[i])) and indent(lines[i]) == key_indent
    }
    if "criterion" in keys:
        k = keys["criterion"]
        lines[k : block_end(lines, k, key_indent)] = [f"{pad}criterion: |-", *body]
    else:
        at = block_end(lines, keys["official"], key_indent)
        lines[at:at] = [f"{pad}criterion: |-", *body]
    _, end, _ = item_bounds(lines, number)
    k = next(i for i in range(start + 1, end) if re.match(rf"^{pad}history:", lines[i]))
    first = k + 1
    entry_indent = indent(lines[first])
    at = first
    while at < len(lines) and (
        not lines[at].strip()
        or indent(lines[at]) > entry_indent
        or (indent(lines[at]) == entry_indent and lines[at].lstrip().startswith("- "))
    ):
        at += 1
    while at > first and not lines[at - 1].strip():
        at -= 1
    lines[at:at] = [" " * entry_indent + line for line in entry]
    return "\n".join(lines)


def apply(spec_text: str, sheet: list[dict[str, Any]], version: str, day: str) -> tuple[str, list[dict]]:
    """prompt.yaml con los criterios aprobados. Devuelve el texto y, por motivo cambiado, antes y después."""
    spec = yaml.safe_load(spec_text)
    items = criteria_of(spec)
    errors, changes = [], []
    text = re.sub(r"^version: .*$", f'version: "{version}"', spec_text, count=1, flags=re.M)
    text = re.sub(r"^date: .*$", f'date: "{day}"', text, count=1, flags=re.M)
    for row in sheet:
        if str(row["Estado"] or "").strip() != APPROVED:
            continue
        proposed = str(row["Criterio propuesto (máx. 3 líneas)"] or "").strip()
        try:
            n = int(row["N°"])
        except (TypeError, ValueError):
            errors.append(f"Fila con N° inválido: {row['N°']!r}.")
            continue
        if not proposed:
            continue
        item = items.get(n)
        if item is None:
            errors.append(f"Motivo {n}: no está en la versión base.")
            continue
        before = clean(item.get("criterion") or "")
        if same_text(proposed, before):
            continue
        label = str(row["Origen del cambio"] or "").strip()
        origin = ORIGIN_LABELS.get(label, label)
        if origin not in (spec.get("origins") or {}):
            errors.append(f"Motivo {n}: origen «{label}» no es uno de la lista.")
            continue
        why = str(row["Por qué (queda en el historial)"] or "").strip()
        if not why:
            errors.append(f"Motivo {n}: falta «Por qué» (queda en el historial del prompt).")
            continue
        who = str(row["Responsable"] or "").strip()
        after = wrap(proposed)
        text = set_criterion(text, n, after, history_entry(version, origin, f"{why}{f' ({who})' if who else ''}"))
        changes.append({"number": n, "before": before, "after": after, "origin": origin, "why": why})
    if errors:
        raise SheetError("\n".join(errors))
    new_spec = yaml.safe_load(text)
    for change in changes:
        if clean(criteria_of(new_spec)[change["number"]].get("criterion") or "") != change["after"]:
            raise AssertionError(f"el criterio del motivo {change['number']} no quedó como se esperaba")
    problems = layer2_prompt.validate(new_spec, layer2_prompt.load_schema(), None)
    if problems:
        raise SheetError("\n".join(problems))
    return text, changes


# --- CLI -----------------------------------------------------------------------------------------------------------


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    ex = sub.add_parser("export", help="prompt.yaml → planilla por motivo")
    ex.add_argument("--base", required=True, help="prompt.yaml de la versión a revisar")
    ex.add_argument("--out", required=True, help="planilla .xlsx a crear")
    ap = sub.add_parser("apply", help="planilla editada → prompt.yaml de la versión nueva")
    ap.add_argument("--base", required=True, help="el mismo prompt.yaml con que se exportó la planilla")
    ap.add_argument("--sheet", required=True, help="planilla .xlsx editada")
    ap.add_argument("--version", help="versión nueva (por defecto, la siguiente menor de la base)")
    ap.add_argument("--out", required=True, help="prompt.yaml nuevo a escribir")
    ap.add_argument("--force", action="store_true", help="aplicar aunque la planilla venga de otra versión base")
    args = parser.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # consola de Windows (cp1252)

    spec_text = Path(args.base).read_text(encoding="utf-8")
    if args.command == "export":
        n = export(spec_text, Path(args.out))
        print(f"Listo: {n} motivos en {args.out}")
        return
    meta, sheet = read_sheet(Path(args.sheet))
    base_version = str(yaml.safe_load(spec_text)["version"])
    if meta and meta.get("base_digest") != digest(spec_text) and not args.force:
        raise SystemExit(
            f"La planilla se exportó de v{meta.get('base_version')} y --base es v{base_version} (u otro archivo). "
            "Usa el mismo prompt.yaml, o --force si sabes lo que haces."
        )
    version = args.version or next_version(base_version, set())
    try:
        text, changes = apply(spec_text, sheet, version, date.today().isoformat())
    except SheetError as exc:
        raise SystemExit(f"No se armó la versión:\n{exc}") from None
    if not changes:
        raise SystemExit(
            "No hay motivos «Aprobado» con un criterio propuesto distinto del vigente: no se escribió nada."
        )
    Path(args.out).write_text(text, encoding="utf-8")
    print(f"v{version} desde v{base_version}: {len(changes)} motivos cambiados → {args.out}")
    for c in changes:
        print(
            f"\n— Motivo {c['number']} ({c['origin']}): {c['why']}"
            f"\n  antes:   {' '.join(c['before'].split())[:300]}"
            f"\n  después: {' '.join(c['after'].split())[:300]}"
        )
    motives = ", ".join(str(c["number"]) for c in changes)
    print(
        "\nTexto sugerido para «Qué cambió»: Revisión manual por motivo (planilla): "
        f"motivo{'s' if len(changes) > 1 else ''} {motives}."
    )


if __name__ == "__main__":
    main()
