"""Respuestas mal escritas de la capa 2: campos sin comillas y segundo intento. Sin APIs reales."""

import json
from pathlib import Path

import pytest

from call_audit.ingestion.import_bench import bench

GOOD = '{"criterios": [{"n": 1, "comentario": "dijo, ojo: {a: 1}, \\"bien\\""}], "motivos": []}'
UNQUOTED = GOOD.replace('"motivos"', "motivos")
BROKEN = '{"criterios": [{"n": 1'
CFG = {
    "name": "m",
    "provider": "gemini",
    "model": "m-1",
    "price_input_per_mtok": 1.0,
    "price_output_per_mtok": 1.0,
}


def test_unquoted_keys_are_read_without_touching_texts() -> None:
    with pytest.raises(json.JSONDecodeError):
        json.loads(UNQUOTED)
    assert bench.extract_audit(UNQUOTED) == json.loads(GOOD)


def test_unreadable_answer_still_fails() -> None:
    with pytest.raises(ValueError, match="criterios"):
        bench.extract_audit(BROKEN)


def run(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, answers: list, pipeline: bool) -> tuple[str, dict, int]:
    (tmp_path / "prompts").mkdir()
    (tmp_path / "prompts" / "call_1.txt").write_text("transcripción sintética", encoding="utf-8")
    monkeypatch.setattr(bench, "PROMPTS_DIR", tmp_path / "prompts")
    monkeypatch.setattr(bench, "RESULTS_DIR", tmp_path / "results")
    monkeypatch.setattr(bench, "USE_FALLBACK", pipeline)
    pending = list(answers)

    def fake_call(cfg: dict, system: str, user: str) -> tuple[str, str, dict]:
        answer = pending.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer, cfg["model"], {"input_tokens": 10, "output_tokens": 5}

    monkeypatch.setattr(bench, "call_openai_compatible", fake_call)
    assert bench.run_one(CFG, "call_1", "system", force=False).startswith("ok")
    out = tmp_path / "results" / "m"
    meta = json.loads((out / "call_1.meta.json").read_text(encoding="utf-8"))
    return (out / "call_1.json").read_text(encoding="utf-8"), meta, len(answers) - len(pending)


@pytest.mark.parametrize(
    ("answers", "pipeline", "saved", "calls", "tokens_in"),
    [
        ([BROKEN, GOOD], True, GOOD, 2, 20),  # se pide de nuevo y se suman los dos costos
        ([BROKEN, BROKEN, GOOD], True, BROKEN, 2, 20),  # una sola vez más
        ([BROKEN, RuntimeError("caído")], True, BROKEN, 2, 10),  # si el segundo falla, queda el primero
        ([UNQUOTED, GOOD], True, UNQUOTED, 1, 10),  # se puede leer: no se paga de nuevo
        ([BROKEN, GOOD], False, BROKEN, 1, 10),  # el bench no reintenta
    ],
)
def test_second_attempt(tmp_path, monkeypatch, answers, pipeline, saved, calls, tokens_in) -> None:
    text, meta, made = run(tmp_path, monkeypatch, answers, pipeline)
    assert (text, made, meta["usage"]["input_tokens"]) == (saved, calls, tokens_in)
