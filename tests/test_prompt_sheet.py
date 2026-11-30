"""Planilla por motivo del prompt de la capa 2 (call_audit.prompt_sheet). Usa el prompt.yaml del repo como base."""

from pathlib import Path

import openpyxl
import pytest
import yaml

from call_audit import prompt_sheet as ps
from call_audit.prompt_followup import clean, criteria_of
from call_audit.prompt_registry import layer2_prompt

BASE = layer2_prompt.SPEC.read_text(encoding="utf-8")


def exported(tmp_path: Path) -> Path:
    out = tmp_path / "motivos.xlsx"
    assert ps.export(BASE, out) == len(criteria_of(yaml.safe_load(BASE)))
    return out


def edit(path: Path, number: int, **values: str) -> None:
    wb = openpyxl.load_workbook(path)
    ws = wb[ps.SHEET]
    row = next(r for r in range(2, ws.max_row + 1) if ws.cell(row=r, column=ps.COL["N°"]).value == number)
    for name, value in values.items():
        ws.cell(row=row, column=ps.COL[name], value=value)
    wb.save(path)


def test_apply_changes_only_the_approved_criterion(tmp_path: Path) -> None:
    sheet = exported(tmp_path)
    new = "Un seguro que el cliente pidió renunciar o que se retuvo no tiene fila en la tipificación. " * 2
    edit(
        sheet,
        25,
        **{
            "Criterio propuesto (máx. 3 líneas)": new,
            "Por qué (queda en el historial)": "Simplificar",
            "Responsable": "Agustín",
            "Estado": "Aprobado",
        },
    )
    edit(
        sheet,
        18,
        **{
            "Criterio propuesto (máx. 3 líneas)": "Otro texto",
            "Por qué (queda en el historial)": "x",
            "Estado": "En revisión",
        },
    )
    meta, rows = ps.read_sheet(sheet)
    assert meta["base_digest"] == ps.digest(BASE)

    text, changes = ps.apply(BASE, rows, "9.1", "2026-11-17")
    spec, old = yaml.safe_load(text), yaml.safe_load(BASE)
    assert spec["version"] == "9.1" and [c["number"] for c in changes] == [25]
    m25 = criteria_of(spec)[25]
    assert ps.same_text(m25["criterion"], new) and all(len(line) <= ps.WRAP for line in m25["criterion"].split("\n"))
    assert m25["history"][-1] == {"version": "9.1", "origin": "validation_feedback", "note": "Simplificar (Agustín)"}
    before = {i["id"]: layer2_prompt.render_item(i) for _, i in layer2_prompt.items(old)}
    after = {i["id"]: layer2_prompt.render_item(i) for _, i in layer2_prompt.items(spec)}
    assert {k for k in before if before[k] != after[k]} == {"m25"}
    assert layer2_prompt.validate(spec, layer2_prompt.load_schema(), None) == []


def test_apply_requires_why_and_skips_unchanged(tmp_path: Path) -> None:
    sheet = exported(tmp_path)
    current = clean(criteria_of(yaml.safe_load(BASE))[1]["criterion"])
    edit(sheet, 1, **{"Criterio propuesto (máx. 3 líneas)": ps.unwrap(current), "Estado": "Aprobado"})
    _, rows = ps.read_sheet(sheet)
    _, changes = ps.apply(BASE, rows, "9.1", "2026-11-17")
    assert changes == []
    edit(sheet, 8, **{"Criterio propuesto (máx. 3 líneas)": "Texto nuevo", "Estado": "Aprobado"})
    _, rows = ps.read_sheet(sheet)
    with pytest.raises(ps.SheetError, match="Motivo 8: falta «Por qué»"):
        ps.apply(BASE, rows, "9.1", "2026-11-17")


def test_unwrap_and_wrap_keep_the_text() -> None:
    for item in criteria_of(yaml.safe_load(BASE)).values():
        current = clean(item.get("criterion") or "")
        assert ps.same_text(ps.wrap(ps.unwrap(current)), current)


def test_mentions_skips_quantities() -> None:
    assert ps.mentions("Pares que van juntos: 26 y 25, (8+6); marca también el 9.") == {25, 26, 8, 6, 9}
    assert ps.mentions("más de 30 s sin hablarle; máximo 3 objeciones; 12 meses") == set()
