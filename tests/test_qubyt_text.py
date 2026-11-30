import pytest

from call_audit.qubyt_text import as_qubyt


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Esperas anunciadas de 31 a 55 s: la IA incumple", "Esperas anunciadas de 31 a 55 s: Qubyt incumple"),
        ("La IA marcó incumple porque la ejecutiva", "Qubyt marcó incumple porque la ejecutiva"),
        (
            "En 230459 la revisión Qubico le da la razón a la IA.",
            "En 230459 la revisión Qubico le da la razón a Qubyt.",
        ),
        ("Recomendación que no pidió (fp de la IA)", "Recomendación que no pidió (falso positivo de Qubyt)"),
        ("Hay un fn en 181739", "Hay un falso negativo en 181739"),
        ("Cambio en la regla del prompt v2.7 del motivo 11", "Cambio en la regla de Qubyt del motivo 11"),
        ("Lo dice el prompt v2.10.", "Lo dice Qubyt."),
        ("La IA evaluadora de Claude Haiku 4.5 duda", "Qubyt de Qubyt duda"),
        ("Según el modelo, cumple", "Según Qubyt, cumple"),
        ("Qubyt v2.7 marca dudoso", "Qubyt marca dudoso"),
    ],
)
def test_rewrites_ai_prompt_and_model_as_qubyt(text: str, expected: str) -> None:
    assert as_qubyt(text) == expected


@pytest.mark.parametrize("text", ["Clase MEDIA y familia", "Según la Pauta v1.0.1", "Ficha v3.1 del seguro", "Diario"])
def test_leaves_other_words_and_rubric_versions(text: str) -> None:
    assert as_qubyt(text) == text
