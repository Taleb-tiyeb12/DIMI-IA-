"""Règles simples : langue, longueur attendue, contexte long, amélioration du prompt."""
import re

LONG_CONTEXT_WORDS = 1500

FR_WORDS = {"le", "la", "les", "un", "une", "des", "je", "est", "et", "pour", "avec", "dans",
            "ce", "cette", "mon", "ma", "moi", "quel", "quelle", "comment", "pourquoi", "écris", "donne"}
EN_WORDS = {"the", "a", "an", "is", "are", "and", "for", "with", "in", "this", "my", "me",
            "what", "how", "why", "write", "give", "of", "to"}


def language(text):
    words = re.findall(r"[a-zàâçéèêëîïôûùü]+", text.lower())
    fr = sum(w in FR_WORDS for w in words)
    en = sum(w in EN_WORDS for w in words)
    return "fr" if fr >= en else "en"


# du plus long au plus court : la première règle qui correspond gagne
PATTERNS = [
    ("Extra Long", r"très détaillé|très long|exhaustif|exhaustive|rapport complet|very detailed|comprehensive|full report|in depth|in-depth"),
    ("Short", r"\bbref\b|brièvement|en bref|en une phrase|en quelques mots|réponse courte|oui ou non|\bbriefly\b|in one sentence|short answer|yes or no|tl;?dr"),
    ("Long", r"détaillé|en détail|dissertation|\bessay\b|detailed|in detail|step by step|étape par étape"),
]


def expected_length(text):
    t = text.lower()
    m = re.search(r"(\d{2,5})\s*(?:mots|words)", t)
    if m:
        tokens = int(m.group(1)) * 1.4
        if tokens <= 500:
            return "Short"
        if tokens <= 1200:
            return "Medium"
        return "Long" if tokens <= 1700 else "Extra Long"
    for label, pattern in PATTERNS:
        if re.search(pattern, t):
            return label
    return "Medium"


def is_long_context(text):
    return len(text.split()) >= LONG_CONTEXT_WORDS


HINTS = {
    "fr": {"code": "Donne le code et une explication brève.",
           "maths": "Donne les étapes essentielles et le résultat.",
           "default": "Réponds de façon concise et directe."},
    "en": {"code": "Give the code and a brief explanation.",
           "maths": "Give the key steps and the result.",
           "default": "Answer concisely and directly."},
}


def better_prompt(text, task, length):
    """Ajoute une demande de concision, sauf si l'utilisateur veut une réponse longue."""
    if length in ("Long", "Extra Long"):
        return text.strip()
    hints = HINTS[language(text)]
    return f"{text.strip()}\n\n{hints.get(task, hints['default'])}"
