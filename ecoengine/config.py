from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TABLE = DATA / "models_table.csv"
MODEL = DATA / "task_classifier.joblib"

LENGTHS = ["Short", "Medium", "Long", "Extra Long"]
# longueur utilisée quand la table n'a aucune ligne pour la longueur détectée
LENGTH_FALLBACK = {"Extra Long": "Long"}

# tâche -> colonne de benchmark du CSV
TASKS = {
    "code": "LiveCodeBench (Coding)",
    "maths": "AIME 2025 (Competition Math)",
    "raisonnement": "GPQA Diamond (Scientific Reasoning)",  # plutôt scientifique
    "redaction": "IFBench (Instruction Following)",         # approximation
    "contexte_long": "AA-LCR (Long Context Reasoning)",
}

METRICS = {
    "energy_wh": "Mean Combined Energy (Wh)",
    "energy_std": "Std Combined Energy (Wh)",
    "carbon_g": "Mean Combined Carbon (gCO2e)",
    "water_ml": "Mean Combined Water (Site & Source, mL)",
    "latency_s": "First AnswerToken (s)",
}
