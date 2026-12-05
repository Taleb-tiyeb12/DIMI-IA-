"""Détection du type de tâche : mots-clés (référence) et TF-IDF + régression logistique."""
import re
import joblib
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline, FeatureUnion
from .config import DATA, MODEL

KEYWORDS = {
    "code": r"\bcode\b|python|java|javascript|fonction|function|\bbug\b|\bsql\b|script|\bapi\b|html|compile",
    "maths": r"calcul|équation|equation|intégrale|integral|dérivée|derivative|probabilit|théorème|theorem|solve|résou",
    "contexte_long": r"ce document|ce rapport|ce contrat|ce texte|ci-dessus|ci-joint|this document|this report|attached|above|pages",
    "raisonnement": r"pourquoi|why|explique|explain|compare|analyse|analyze|physique|physics|chimie|biolog",
    "redaction": r"écris|rédige|write|email|e-mail|lettre|letter|traduis|translate|résume|summar|poste?\b",
}


def keyword_predict(text):
    t = text.lower()
    scores = {task: len(re.findall(p, t)) for task, p in KEYWORDS.items()}
    best = max(scores, key=scores.get)
    return best if scores[best] else "redaction"


def make_pipeline():
    features = FeatureUnion([
        ("mots", TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)),
        ("lettres", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True)),
    ])
    return Pipeline([("tfidf", features), ("clf", LogisticRegression(C=10, max_iter=3000))])


def train():
    data = pd.read_csv(DATA / "prompts_train.csv")
    pipe = make_pipeline().fit(data["prompt"], data["task"])
    joblib.dump(pipe, MODEL)
    return pipe, data


_cache = None


def predict(text):
    """Retourne (tâche, probabilité, méthode)."""
    global _cache
    if _cache is None and MODEL.exists():
        _cache = joblib.load(MODEL)
    if _cache is None:
        return keyword_predict(text), None, "mots-clés"
    probs = _cache.predict_proba([text])[0]
    i = probs.argmax()
    return str(_cache.classes_[i]), float(probs[i]), "modèle"
