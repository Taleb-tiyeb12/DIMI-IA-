"""Évalue sur data/prompts_test.csv (colonnes : prompt, task), écrit par une personne de l'équipe."""
import sys
import pandas as pd
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
from ecoengine import classifier
from ecoengine.config import DATA, TASKS, TABLE
from ecoengine.recommend import recommend

path = DATA / "prompts_test.csv"
test = pd.read_csv(path).dropna()
if len(test) < 20:
    sys.exit(f"Écrivez au moins 20 prompts (idéalement 60 à 100) dans {path}")
unknown = set(test["task"]) - set(TASKS)
if unknown:
    sys.exit(f"Tâches inconnues dans le test : {unknown}")

predictions = {"mots-clés": [classifier.keyword_predict(p) for p in test["prompt"]]}
if classifier.MODEL.exists():
    predictions["TF-IDF + régression"] = [classifier.predict(p)[0] for p in test["prompt"]]
for name, pred in predictions.items():
    print(f"\n=== {name} : précision {accuracy_score(test['task'], pred):.0%}")
    print(classification_report(test["task"], pred, zero_division=0))
    labels = list(TASKS)
    print(pd.DataFrame(confusion_matrix(test["task"], pred, labels=labels), index=labels, columns=labels))

if TABLE.exists():
    # référence : le meilleur modèle sur la tâche ; première suggestion supposée suivie
    ref_sum = {"energy_wh": 0, "carbon_g": 0, "water_ml": 0}
    new_sum = dict(ref_sum)
    quality, n = 0, 0
    for p in test["prompt"]:
        r = recommend(p)
        if not r["reference"]:
            continue
        chosen = r["suggestions"][0] if r["suggestions"] else r["reference"]
        for k in ref_sum:
            ref_sum[k] += r["reference"][k]
            new_sum[k] += chosen[k]
        quality += chosen["quality"] / r["reference"]["quality"]
        n += 1
    print(f"\n=== Gains sur {n} prompts (référence : meilleur modèle par tâche, tolérance 95 %)")
    for k in ref_sum:
        print(f"{k:10s} : {new_sum[k] / ref_sum[k] - 1:+.0%}")
    print(f"qualité de benchmark conservée : {quality / n:.1%}")
