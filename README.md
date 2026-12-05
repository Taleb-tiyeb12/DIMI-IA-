# MindShift eco-engine (DIMI - IA)

Un prompt en entrée, une liste de modèles plus sobres et de qualité suffisante en sortie,
avec l'énergie, le carbone et l'eau économisés. Données : `master_environmental_dataset.csv`.

## Installation (VS Code, terminal)

    python -m venv .venv
    # Windows (PowerShell)
    .venv\Scripts\Activate.ps1
    # macOS / Linux
    source .venv/bin/activate
    pip install -r requirements.txt

Placez le CSV (ou son .zip) dans `data/`, puis :

    python -m ecoengine.build_table   # table des modèles (date la plus récente)
    python train.py                   # détecteur de tâche
    python -m pytest -q               # tests
    uvicorn api:app --reload          # API sur http://127.0.0.1:8000  (essai : /docs)

## API pour l'extension

`POST /recommend`

    {"prompt": "...", "current_model": "GPT-5 (high)", "tolerance": 0.95}

Seul `prompt` est obligatoire. `task` et `length` permettent de corriger la détection.

Réponse : `status` (`ok`, `already_optimal`, `unknown_model`, `no_score`, `no_data`), `task`,
`ask_user_to_confirm_task`, `length`, `better_prompt`, `reference`, `suggestions`
(0 à 3, chacune avec `savings` et `why`), `message`.
Un pourcentage négatif dans `savings` signifie une hausse : l'affichage doit le montrer.

`GET /models` : listes des modèles, tâches et longueurs. `GET /health` : état.

**Extension Chrome :** appelez l'API depuis le *service worker* (arrière-plan), pas depuis le
script de la page, avec dans `manifest.json` : `"host_permissions": ["http://127.0.0.1:8000/*"]`.

## Méthode

1. Tâche : TF-IDF (mots et lettres) + régression logistique ; règle pour les très longs prompts.
2. Longueur : règles (mots-clés, nombre de mots demandé).
3. Choix : score >= tolérance x référence, énergie inférieure, tri par énergie croissante.
4. Référence : le modèle actuel, sinon le meilleur modèle sur la tâche.
5. Confiance « solide » si les intervalles moyenne ± écart-type de l'énergie ne se chevauchent pas.

Évaluation : écrire 60 à 100 prompts dans `data/prompts_test.csv`, puis `python evaluate.py`.

## Limites

- Les impacts sont des estimations du jeu de données, pas des mesures.
- Un score de benchmark ne garantit pas la qualité sur un prompt donné.
- `redaction` (IFBench) et `raisonnement` (GPQA, scientifique) sont des approximations.
- Le gain compare des modèles à longueur égale ; il n'inclut pas l'effet du prompt raccourci.

## Données externes (déclaration d'usage)

`data/prompts_train.csv` : 200 prompts français et anglais, générés avec un assistant IA (Claude).
Le code du moteur a aussi été écrit avec cet assistant.
