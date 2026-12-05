"""Entraîne le détecteur de tâche."""
from sklearn.model_selection import cross_val_score, StratifiedKFold
from ecoengine.classifier import train, make_pipeline

_, data = train()
scores = cross_val_score(make_pipeline(), data["prompt"], data["task"],
                         cv=StratifiedKFold(5, shuffle=True, random_state=0))
print(f"{len(data)} prompts d'entraînement")
print(f"Validation croisée : {scores.mean():.0%} (indicatif seulement, voir evaluate.py)")
