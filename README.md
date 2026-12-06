<p align="center"><img src="extension/assets/logo.png" alt="Dimi AI" width="96"></p>

# Dimi AI : MindShift eco-engine + extension Chrome

Dimi AI aide à choisir **le modèle d'IA le plus sobre qui garde la qualité nécessaire** à une tâche.
Un prompt en entrée ; en sortie, des modèles plus sobres avec l'énergie, le carbone et l'eau économisés.

Le dépôt contient deux parties qui travaillent ensemble :

| Partie | Dossier | Rôle |
|---|---|---|
| Moteur (API Python) | `api.py`, `ecoengine/`, `data/` | Détecte la tâche et la longueur de réponse, compare les modèles du jeu de données, renvoie les suggestions |
| Extension Chrome | `extension/` | Affiche la suggestion directement dans ChatGPT, Claude et Gemini, aide à changer de modèle, suit les économies |

## Démarrage rapide (Windows, VS Code)

### 1. Lancer le moteur

Dans le terminal de VS Code, à la racine du dépôt :

    python -m venv .venv
    .venv\Scripts\Activate.ps1          # macOS / Linux : source .venv/bin/activate
    pip install -r requirements.txt
    python train.py                      # crée data/task_classifier.joblib (détecteur de tâche)
    uvicorn api:app --reload             # API sur http://127.0.0.1:8000

Vérifiez http://127.0.0.1:8000/health (doit répondre `{"status": "ok"}`). Laissez ce terminal ouvert.

`data/models_table.csv` est déjà fourni. Pour le reconstruire depuis le jeu de données complet,
placez `master_environmental_dataset.csv` (ou son .zip) dans `data/` puis lancez `python -m ecoengine.build_table`.

Tests : `python -m pytest -q`.

### 2. Charger l'extension

1. Dans Chrome, ouvrez `chrome://extensions` et activez le **Mode développeur**.
2. Cliquez sur **Charger l'extension non empaquetée** et choisissez le dossier `extension/` (celui qui contient `manifest.json`).
3. Ouvrez chatgpt.com, claude.ai ou gemini.google.com et tapez un prompt : le bouton Dimi apparaît sur la zone de saisie.

Après une modification du code : bouton **recharger** de Dimi AI dans `chrome://extensions`, puis rafraîchir l'onglet du chat.
Le détail de l'extension est dans [extension/README.md](extension/README.md).

## Ce que fait Dimi

- **Détecte la tâche** (code, maths, raisonnement, rédaction, contexte long) et la **longueur de réponse attendue** (Short, Medium, Long). L'utilisateur peut corriger les deux sur la carte.
- **Lit le modèle utilisé** sur le site. Si le site affiche un modèle plus récent que les données (ex. « Opus 4.5 », « GPT-5.2 »), Dimi prend le plus proche de la même famille et l'indique.
- **Propose jusqu'à 3 modèles plus sobres** qui gardent au moins 90, 95 ou 98 % de la qualité (réglable), avec l'énergie, le CO₂ et l'eau économisés par prompt et une note A à E.
- **Aide à changer de modèle**, y compris vers un autre fournisseur (voir ci-dessous).
- **Suit les économies** dans un tableau de bord (totaux, graphiques, équivalents, projection « 1 million d'utilisateurs »).

### Changer de modèle

Une extension **ne peut pas changer le modèle directement dans votre compte** ChatGPT, Claude ou Gemini. Dimi fait donc :

| Cas | Ce que fait Dimi |
|---|---|
| Même fournisseur | Ouvre le menu des modèles du site et essaie de cliquer le bon. Sinon, laisse le menu ouvert et dit lequel choisir. |
| Autre fournisseur supporté (ex. ChatGPT → Gemini) | Bouton **Open in Gemini** : ouvre le site dans un nouvel onglet, y colle le prompt et ouvre le menu des modèles. **N'envoie jamais le prompt** à votre place. |
| Autre fournisseur (Mistral, Meta, DeepSeek, Grok, Kimi) | Ouvre le site et copie le prompt : collez-le (Ctrl+V) et choisissez le modèle. |

Il faut être connecté sur l'autre site et que le modèle soit disponible dans votre offre. L'historique de la conversation n'est pas transféré.

## API

`POST /recommend`

    {"prompt": "...", "current_model": "GPT-5 (high)", "tolerance": 0.95}

Seul `prompt` est obligatoire. `task` (`code`, `maths`, `raisonnement`, `redaction`, `contexte_long`) et
`length` (`Short`, `Medium`, `Long`, `Extra Long`) permettent de corriger la détection.

Réponse : `status` (`ok`, `already_optimal`, `unknown_model`, `no_score`, `no_data`), `task`,
`ask_user_to_confirm_task`, `length`, `better_prompt`, `reference`, `suggestions`
(0 à 3, chacune avec `company`, `same_company`, `grade`, `savings` et `why`), `message`.
Les gains (`energy_pct`, `carbon_pct`, `water_pct`) sont déjà en pourcentage. Un pourcentage négatif signifie une hausse.

`GET /models` : listes des modèles, tâches et longueurs. `GET /health` : état.

L'extension appelle l'API depuis son *service worker* (`extension/background.js`), avec
`"host_permissions": ["http://127.0.0.1:8000/*"]` dans `manifest.json`.

## Méthode

1. Tâche : TF-IDF (mots et lettres) + régression logistique ; règle pour les très longs prompts.
2. Longueur : règles (mots-clés, nombre de mots demandé). « Show the steps » donne Medium, « briefly » donne Short.
3. Choix : score >= tolérance x référence, énergie inférieure, tri par énergie croissante ; au moins un modèle du même fournisseur quand il en existe un.
4. Référence : le modèle actuel de l'utilisateur (sans `current_model`, le meilleur modèle de la tâche ; l'extension demande alors à l'utilisateur de choisir son modèle).
5. Note A à E : place de l'énergie du modèle parmi tous les modèles des données (A = 20 % les plus sobres).
6. Confiance « solide » si les intervalles moyenne ± écart-type de l'énergie ne se chevauchent pas.

Évaluation : `data/prompts_test.csv` (90 prompts), puis `python evaluate.py`.

## Structure

```
api.py                 API FastAPI (/health, /models, /recommend)
ecoengine/             moteur : classifier, rules (longueur), recommend, build_table, config
data/                  models_table.csv (table des modèles), prompts d'entraînement et de test
tests/                 tests pytest du moteur
train.py, evaluate.py  entraînement et évaluation du détecteur de tâche
extension/             extension Chrome (Manifest V3), voir extension/README.md
```

## Limites

- Les impacts sont des **estimations** du jeu de données MindShift, pas des mesures de vos prompts.
- Un score de benchmark ne garantit pas la qualité sur un prompt donné. `redaction` (IFBench) et `raisonnement` (GPQA, scientifique) sont des approximations.
- Les résultats dépendent beaucoup de la longueur de réponse : un modèle peut être plus sobre pour des réponses courtes seulement. Vérifiez la longueur choisie sur la carte.
- Certains modèles n'ont pas de score pour toutes les tâches ou longueurs ; la carte l'indique.
- Les données s'arrêtent à certaines versions (GPT-5, Claude 4.5, Gemini 2.5) : les modèles plus récents sont approchés.
- Le changement de modèle dépend de la page de chaque site, qui change souvent.
- Le gain compare des modèles à longueur égale ; il n'inclut pas l'effet du prompt raccourci.

## Données externes et usage d'un assistant IA

- `data/prompts_train.csv` : 200 prompts français et anglais, générés avec un assistant IA (Claude).
- Les équivalents de l'extension (charge de téléphone, km en voiture, ampoule LED, verre d'eau) sont des valeurs de référence externes, pas des données du jeu MindShift (sources dans [extension/README.md](extension/README.md)).
- « Load sample data » dans le tableau de bord génère un historique **fictif** pour la démonstration.
- Le code du moteur et de l'extension a été écrit avec l'aide d'un assistant IA (Claude, Anthropic). L'équipe l'a relu, testé et en est responsable.

## Licence

MIT, voir [LICENSE](LICENSE). Tiers : Chart.js (MIT), police Poppins (SIL Open Font License 1.1).
