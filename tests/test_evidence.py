"""Cita del audio de los criterios dudosos que Qubyt deja sin cita."""

from call_audit.evidence import with_evidence

TURNS = [
    {"speaker": "agent", "startMs": 0, "endMs": 4000, "text": "Buenos días."},
    {"speaker": "agent", "startMs": 65400, "endMs": 70000, "text": "El seguro cubre 180 días."},
    {"speaker": "customer", "startMs": 70500, "endMs": 77000, "text": "Ya, ¿y después?"},
]
AUDIT = {
    "afirmaciones_producto": [
        {"t": "00:00", "verificacion": "CORRECTA"},
        {"t": "01:05", "verificacion": "NO_VERIFICABLE"},
    ]
}


def finding(comment: str, verdict: str = "uncertain", evidence: dict | None = None) -> dict:
    return {"criterionId": 6, "verdict": verdict, "comment": comment, "evidence": evidence}


def test_without_a_product_sheet_quotes_the_unverified_claim() -> None:
    [f] = with_evidence([finding("Sin información del seguro para contrastar")], AUDIT, TURNS)
    assert (f["evidence"]["startMs"], f["evidence"]["quote"]) == (65400, "El seguro cubre 180 días.")


def test_a_cut_call_quotes_the_last_thing_heard() -> None:
    for comment in ("Transcripción cortada a los 01:14: no es posible evaluar", "La llamada se corta a los 01:17"):
        [f] = with_evidence([finding(comment)], AUDIT, TURNS)
        assert f["evidence"]["startMs"] == 70500


def test_keeps_the_rest_as_is() -> None:
    quote = {"quote": "x", "startMs": 1, "endMs": 2, "quoteValidated": True}
    same = [finding("", "compliant"), finding("Transcripción cortada", evidence=quote)]
    assert with_evidence(same, AUDIT, TURNS) == same
    unknown = [finding("Otro motivo")]
    assert with_evidence(unknown, {}, TURNS) == unknown
