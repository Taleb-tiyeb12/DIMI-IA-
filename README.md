# Dimi AI : le bon modèle, au juste coût environnemental

Équipe **DIMI - IA**, hackathon MindShift 3.0 (GDSC ENET'Com, IIT Sfax, décembre 2026).

## Le problème

Beaucoup de demandes sont envoyées à des modèles de langage plus gourmands que nécessaire.
L'utilisateur ne voit ni l'énergie, ni le carbone, ni l'eau que son choix implique.

## La solution

Une extension Chrome pour ChatGPT, Claude et Gemini. Avant l'envoi d'un prompt, elle :

1. détecte le type de tâche et la longueur de réponse attendue (modifiables sur la carte) ;
2. lit le modèle utilisé sur le site ;
3. propose jusqu'à 3 modèles plus sobres dont le score de benchmark reste suffisant ;
4. affiche les économies estimées (énergie, CO₂, eau) et une note A à E ;
5. aide à changer de modèle, y compris vers un autre fournisseur ;
6. propose d'ajouter une demande de réponse concise.

L'utilisateur garde la décision : Dimi n'envoie jamais un prompt à sa place.

## Architecture

    ChatGPT / Claude / Gemini
              |  prompt saisi
    Extension Chrome (extension/)
              |  POST /recommend, en local
    API FastAPI (api.py)
              |
    Moteur (ecoengine/) : détection de tâche + règles + table des modèles

| Élément | Rôle |
|---|---|
| `ecoengine/build_table.py` | réduit le jeu de données à une ligne par modèle et par longueur |
| `ecoengine/classifier.py` | détection du type de tâche |
| `ecoengine/rules.py` | langue, longueur attendue, long contexte, prompt concis |
| `ecoengine/recommend.py` | sélection des modèles et calcul des économies |
| `api.py` | API locale |
| `train.py`, `evaluate.py` | entraînement et évaluation |
| `tests/` | tests du moteur |
| `data/` | table réduite, prompts d'entraînement et de test |
| `extension/` | extension Chrome, voir [extension/README.md](extension/README.md) |

## Installation du moteur

Dans le terminal de VS Code, à la racine du dépôt :

    python -m venv .venv
    # Windows (PowerShell)
    .venv\Scripts\Activate.ps1
    # macOS / Linux
    source .venv/bin/activate
    pip install -r requirements.txt

    python train.py                   # entraîne le détecteur de tâche (data/task_classifier.joblib)
    python -m pytest -q               # tests
    uvicorn api:app --reload          # API sur http://127.0.0.1:8000 (essai : /docs)

Vérifier http://127.0.0.1:8000/health et laisser ce terminal ouvert.

La table `data/models_table.csv` est fournie. Pour la reconstruire, placer
`master_environmental_dataset.csv` (ou son .zip) dans `data/`, puis lancer
`python -m ecoengine.build_table`.

## L'extension Chrome

Nom : **Dimi AI** (Manifest V3, interface en anglais). Détails : [extension/README.md](extension/README.md).

- Un bouton Dimi sur la zone de saisie affiche la note écologique après une pause de frappe.
- La carte de suggestion montre la tâche et la longueur de réponse attendue (Short, Medium, Long),
  toutes deux modifiables, le modèle actuel et le modèle proposé, la qualité conservée et les
  économies d'énergie, de CO₂ et d'eau.
- Si le site affiche un modèle plus récent que les données (ex. « Opus 4.5 », « GPT-5.2 »), Dimi
  utilise le modèle le plus proche de la même famille et l'indique sur la carte.
- « Keep mine » garde le modèle actuel ; l'option « Answer briefly » ajoute une demande de réponse concise.
- La fenêtre de l'extension règle la qualité à conserver (90, 95 ou 98 %), le modèle utilisé,
  le mode démo et l'adresse de l'API, et montre les économies de la semaine.
- Le tableau de bord présente les totaux, des graphiques, des équivalences et une projection.

### Changer de modèle

Une extension ne peut pas changer le modèle directement dans le compte ChatGPT, Claude ou Gemini
de l'utilisateur. Dimi fait donc :

| Cas | Ce que fait Dimi |
|---|---|
| Même fournisseur | « Switch model » ouvre le menu des modèles du site et clique le bon élément quand il le reconnaît ; sinon il laisse le menu ouvert et indique lequel choisir. |
| Autre fournisseur supporté (ex. ChatGPT vers Gemini) | « Open in Gemini » ouvre le site dans un nouvel onglet, y place le prompt et ouvre le menu des modèles. Le prompt n'est jamais envoyé automatiquement. |
| Autre fournisseur (Mistral, Meta, DeepSeek, Grok, Kimi) | Ouvre le site et copie le prompt : le coller (Ctrl+V) et choisir le modèle. |

Il faut être connecté sur l'autre site et que le modèle soit disponible dans son offre ;
l'historique de la conversation n'est pas transféré. Une économie n'est comptée dans le tableau
de bord que si le changement a vraiment eu lieu.

### Installation

1. Lancer l'API (ci-dessus) et la laisser ouverte.
2. Dans Chrome, ouvrir `chrome://extensions` et activer le mode développeur.
3. « Charger l'extension non empaquetée », puis choisir le dossier `extension/` (celui qui contient `manifest.json`).
4. Ouvrir chatgpt.com, claude.ai ou gemini.google.com et saisir un prompt.

Après une modification du code : recharger Dimi AI dans `chrome://extensions`, puis rafraîchir l'onglet du chat.
Conseil : si le modèle du site est mal reconnu, le choisir dans « My model ».

**Données de démonstration :** si le mode démo est activé, l'extension affiche des données
fictives signalées « Demo data ». Elles ne sont pas des résultats. Si l'API ne répond pas,
la carte affiche une erreur, jamais des chiffres inventés.

## API

`POST /recommend`

    {"prompt": "...", "current_model": "GPT-5 (high)", "tolerance": 0.95}

Seul `prompt` est obligatoire. `task` (`code`, `maths`, `raisonnement`, `redaction`, `contexte_long`)
et `length` (`Short`, `Medium`, `Long`, `Extra Long`) permettent de corriger la détection.

Réponse : `status` (`ok`, `already_optimal`, `unknown_model`, `no_score`, `no_data`), `task`,
`task_confidence`, `ask_user_to_confirm_task`, `length`, `length_used`, `better_prompt`, `reference`,
`suggestions` (0 à 3, chacune avec `company`, `same_company`, `grade`, `savings` et `why`), `message`.
Les gains (`energy_pct`, `carbon_pct`, `water_pct`) sont déjà en pourcentage.
Un pourcentage négatif dans `savings` signifie une hausse.

`GET /models` : modèles, tâches et longueurs. `GET /health` : état.

## Méthode

### Données

Le jeu `master_environmental_dataset.csv` (59 926 lignes, 109 colonnes) est réduit à sa date
la plus récente (18/11/2026) : 61 modèles, 164 combinaisons modèle × longueur. Les scores
écrits sous la forme « 76% » sont convertis en nombres.

### Étapes

1. **Tâche** : TF-IDF (mots et suites de lettres) + régression logistique. Les prompts de
   1 500 mots ou plus sont classés « long contexte » par une règle.
2. **Longueur** : règles (mots-clés, nombre de mots demandé), « Medium » par défaut. Par exemple
   « Show the steps » donne Medium et « briefly » donne Short. Il n'y a pas de ligne
   « Extra Long » dans la table : ces demandes utilisent les données « Long » (`length_used`).
3. **Référence** : le modèle actuel de l'utilisateur, sinon le meilleur modèle sur la tâche
   (l'extension demande alors à l'utilisateur de choisir son modèle).
4. **Choix** : score >= tolérance (95 %) × score de référence, énergie inférieure, tri par
   énergie croissante ; au moins un modèle du même fournisseur quand il en existe un.
5. **Note A à E** : position de l'énergie du modèle parmi les modèles comparables
   (A = 20 % les plus sobres).
6. **Confiance** « solide » si les intervalles moyenne ± écart-type de l'énergie ne se
   chevauchent pas.

| Tâche | Benchmark utilisé |
|---|---|
| code | LiveCodeBench |
| maths | AIME 2025 |
| raisonnement | GPQA Diamond (plutôt scientifique) |
| redaction | IFBench (suivi d'instructions, approximation) |
| contexte_long | AA-LCR |

Pourquoi un modèle aussi simple ? Il est entraîné en quelques secondes et tourne sur un
processeur : le conseil coûte très peu par rapport à une requête à un grand modèle
(coût non mesuré).

## Résultats

Test sur 90 prompts (`data/prompts_test.csv`). Reproduire avec `python evaluate.py`.

**Détection de la tâche** : 71 % de bonnes réponses, contre 50 % avec de simples mots-clés.
Le raisonnement reste le point faible (7 sur 18).

**Référence de comparaison** : sans l'outil, l'utilisateur prend le meilleur modèle pour la
tâche détectée. Avec l'outil, il suit la première suggestion (tolérance 95 %).

| Indicateur | Évolution |
|---|---|
| Énergie | -45 % |
| Carbone | -45 % |
| Eau | -47 % |
| Qualité de benchmark (tâche détectée) | 97,8 % |

**Contrôle plus sévère** (mesure complémentaire, non affichée par `evaluate.py`) : qualité
mesurée sur la vraie tâche, par rapport au meilleur score de cette tâche.

| Tolérance | Gain d'énergie | Qualité | Prompts sous le seuil |
|---|---|---|---|
| 98 % | 17 % | 99,2 % | 11 / 90 |
| 95 % | 45 % | 97,0 % | 15 / 90 |
| 90 % | 81 % | 92,7 % | 4 / 90 |

Les erreurs de détection de la tâche sont la cause des prompts sous le seuil à 95 % :
l'utilisateur peut corriger la tâche dans l'extension.

## Limites

- Les impacts sont des **estimations** du jeu de données, pas des mesures.
- Un score de benchmark ne garantit pas la qualité sur un prompt donné.
- Les prompts d'entraînement et de test sont générés par IA : la précision sur de vrais
  utilisateurs est inconnue.
- Les prompts d'entraînement sont courts (environ 7 mots), ceux du test plus longs (environ 74).
- Les résultats dépendent beaucoup de la longueur de réponse : un modèle peut être plus sobre
  pour des réponses courtes seulement. Certaines longueurs ou tâches manquent pour des modèles.
- Les données s'arrêtent à certaines versions (GPT-5, Claude 4.5, Gemini 2.5) : les modèles
  plus récents affichés par les sites sont approchés par le plus proche.
- Les gains dépendent du modèle de référence. Si l'utilisateur emploie déjà un modèle
  sobre, ils sont plus faibles ou nuls.
- Le gain ne compte pas l'effet du prompt concis.
- L'extension (lecture du modèle, changement de modèle) dépend de la structure des sites,
  qui change souvent.
- L'API tourne en local : il n'y a pas de service hébergé.

## Confidentialité

Le prompt est envoyé à l'API locale (`127.0.0.1`). Le moteur ne l'enregistre pas, et
l'historique de l'extension ne conserve pas son texte. Lors d'un changement de fournisseur,
le prompt est seulement copié dans le presse-papiers et gardé quelques minutes dans la mémoire
du navigateur pour être placé dans le nouvel onglet.

## Données externes et usage de l'IA

| Élément | Origine |
|---|---|
| `data/prompts_train.csv` | 200 prompts courts, générés avec un assistant IA (Claude) |
| `data/prompts_test.csv` | 90 prompts générés par IA |
| Code du moteur et de l'extension | écrit avec l'assistant Claude, relu et testé par l'équipe |
| Relecture de l'extension et ce README | avec l'assistant Claude |
| Équivalences de l'extension | charge de téléphone 15 Wh, ampoule 10 W pendant 1 h, voiture 120 g CO₂/km, verre 250 mL (valeurs externes, pas du jeu MindShift) |
| Projection de l'extension | hypothèse : 1 000 000 d'utilisateurs × 15 prompts par jour |
| « Load sample data » (tableau de bord) | historique fictif, pour la démonstration |
| Bibliothèques | pandas, scikit-learn, FastAPI, uvicorn, joblib, pytest, Chart.js (MIT), police Poppins (OFL 1.1) |

## Pistes d'amélioration

- Collecter de vrais prompts (avec accord) pour mieux détecter la tâche.
- Quand le détecteur hésite, exiger une bonne qualité sur les deux tâches probables.
- Mesurer l'énergie consommée par le moteur lui-même.
- Héberger l'API ou intégrer le modèle dans l'extension.

## Licence

MIT, voir [LICENSE](LICENSE).
