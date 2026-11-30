"""Cambio 21: fuera de las vistas de admin no se nombra la IA, el prompt, el modelo ni sus versiones.

Los textos que escribe la IA (título y explicación del análisis de causa) hablan de "la IA", "el prompt" y "fp de la
IA". Antes de mandarlos a un rol que no es de Qubico se reescriben como "Qubyt" (sin artículo y sin versión).
No toca "Pauta v…" ni "Ficha v…".
"""

import re

ADMIN_ROLES = ("qubico_admin", "qubico_viewer")

_MODEL = (
    r"(?:Gemini|Claude|Haiku|Sonnet|Opus|GPT|gpt|DeepSeek|Mistral|Llama)"
    r"(?:[-\s.]?(?:\d[\w.]*|flash|lite|mini|pro|luna))*"
)
_VERSION = r"(?:\s+v?\d+(?:\.\d+)+|\s+v\d+)"

# Del más largo al más corto (doc 21, ampliación).
_RULES: list[tuple[str, str]] = [
    (rf"\b{_MODEL}{_VERSION}?", "Qubyt"),
    (r"\bfp de la IA(?: evaluadora)?\b", "falso positivo de Qubyt"),
    (r"\bfn de la IA(?: evaluadora)?\b", "falso negativo de Qubyt"),
    (r"\bfp\b", "falso positivo"),
    (r"\bfn\b", "falso negativo"),
    (r"\b([Ll])a IA evaluadora\b", "Qubyt"),
    (r"\bde la IA\b", "de Qubyt"),
    (r"\ba la IA\b", "a Qubyt"),
    (r"\b(?:[Ll]a|[Uu]na|[Ee]sta) IA\b", "Qubyt"),
    (r"\bIA\b", "Qubyt"),
    (rf"\b([Ll])a regla del prompt{_VERSION}?", r"\1a regla de Qubyt"),
    (rf"\b([Rr])egla del prompt{_VERSION}?", r"\1egla de Qubyt"),
    (rf"\bdel prompt{_VERSION}?", "de Qubyt"),
    (rf"\bal prompt{_VERSION}?", "a Qubyt"),
    (rf"\b(?:[Ee]l|[Uu]n) prompt{_VERSION}?", "Qubyt"),
    (rf"\b[Pp]rompt{_VERSION}?", "Qubyt"),
    (r"\bdel modelo\b", "de Qubyt"),
    (r"\bal modelo\b", "a Qubyt"),
    (r"\b(?:[Ee]l|[Uu]n) modelo\b", "Qubyt"),
    # Versiones pegadas a Qubyt o sueltas ("Qubyt v2.7", "la v2.7"), nunca las de pauta o ficha.
    (r"\bQubyt\s+v?\d+(?:\.\d+)*\b", "Qubyt"),
    (r"(?<!Pauta )(?<!Ficha )(?<![\w.])\(?\bv\d+(?:\.\d+)+\b\)?", ""),
    # Sin artículo.
    (r"\bdel Qubyt\b", "de Qubyt"),
    (r"\bal Qubyt\b", "a Qubyt"),
    (r"\b(?:[Ee]l|[Ll]a) Qubyt\b", "Qubyt"),
    (r"\bQubyt Qubyt\b", "Qubyt"),
]
_COMPILED = [(re.compile(p), r) for p, r in _RULES]


def as_qubyt(text: str) -> str:
    out = text
    for pattern, repl in _COMPILED:
        out = pattern.sub(repl, out)
    out = re.sub(r"[ \t]{2,}", " ", out)
    out = re.sub(r"\s+([.,;:)])", r"\1", out)
    return out


def is_admin(role: str) -> bool:
    return role in ADMIN_ROLES
