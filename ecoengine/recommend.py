"""Le cœur : à partir d'un prompt, proposer des modèles plus sobres de qualité suffisante."""
import pandas as pd
from . import classifier, rules
from .config import TABLE, TASKS, LENGTHS, LENGTH_FALLBACK

LOW_CONFIDENCE = 0.40


def load_table(path=TABLE):
    if not path.exists():
        raise FileNotFoundError("Table absente : lancez d'abord  python -m ecoengine.build_table")
    return pd.read_csv(path)


def grade(energy, all_energies):
    """A (parmi les 20 % les plus sobres) à E."""
    share = (all_energies < energy).mean()
    return "ABCDE"[min(int(share * 5), 4)]


def describe(row, task, rows):
    return {
        "model": row["model"],
        "company": row["company"],
        "quality": round(float(row[task]), 1),
        "energy_wh": round(float(row["energy_wh"]), 3),
        "carbon_g": round(float(row["carbon_g"]), 3),
        "water_ml": round(float(row["water_ml"]), 3),
        "latency_s": round(float(row["latency_s"]), 1),
        "grade": grade(row["energy_wh"], rows["energy_wh"]),
    }


def savings(ref, row):
    def pct(k):
        return round(float((ref[k] - row[k]) / ref[k] * 100), 1)
    # prudent : "solide" seulement si les intervalles moyenne ± écart-type ne se chevauchent pas
    solid = row["energy_wh"] + row["energy_std"] < ref["energy_wh"] - ref["energy_std"]
    return {
        "energy_pct": pct("energy_wh"),
        "carbon_pct": pct("carbon_g"),
        "water_pct": pct("water_ml"),
        "energy_kwh_per_million_requests": round(float(ref["energy_wh"] - row["energy_wh"]) * 1000, 1),
        "confidence": "solide" if solid else "incertain",
    }


def recommend(prompt, current_model=None, tolerance=0.95, task=None, length=None,
              top_n=3, table=None):
    """
    prompt        : texte de l'utilisateur
    current_model : facultatif ; sinon la référence est le meilleur modèle sur la tâche
    tolerance     : part de la qualité de référence à conserver (0.95 = 95 %)
    task, length  : facultatifs, pour corriger la détection automatique
    """
    if not prompt or not prompt.strip():
        raise ValueError("Le prompt est vide.")
    if not 0 < tolerance <= 1:
        raise ValueError("tolerance doit être entre 0 et 1.")
    if task is not None and task not in TASKS:
        raise ValueError(f"task doit être parmi {list(TASKS)}")
    if length is not None and length not in LENGTHS:
        raise ValueError(f"length doit être parmi {LENGTHS}")

    confidence, method = None, "choisie par l'utilisateur"
    if task is None:
        if rules.is_long_context(prompt):
            task, method = "contexte_long", "règle"
        else:
            task, confidence, method = classifier.predict(prompt)
    length = length or rules.expected_length(prompt)

    result = {
        "status": "ok",
        "task": task,
        "task_method": method,
        "task_confidence": None if confidence is None else round(confidence, 2),
        "ask_user_to_confirm_task": confidence is not None and confidence < LOW_CONFIDENCE,
        "length": length,
        "length_used": length,
        "better_prompt": rules.better_prompt(prompt, task, length),
        "reference": None,
        "suggestions": [],
        "message": "",
    }

    table = load_table() if table is None else table
    at_length = table[table["length"] == length]
    if at_length.empty and length in LENGTH_FALLBACK:
        result["length_used"] = LENGTH_FALLBACK[length]
        at_length = table[table["length"] == result["length_used"]]
    rows = at_length.dropna(subset=[task])
    if rows.empty:
        result.update(status="no_data", message="Pas de données pour cette tâche et cette longueur.")
        return result

    if current_model:
        match = at_length[at_length["model"].str.lower() == current_model.strip().lower()]
        if match.empty:
            result.update(status="unknown_model", message=f"« {current_model} » n'est pas dans les données.")
            return result
        ref = match.iloc[0]
        if pd.isna(ref[task]):
            result.update(status="no_score", message=f"Pas de score « {task} » pour ce modèle.")
            return result
    else:
        ref = rows.sort_values([task, "energy_wh"], ascending=[False, True]).iloc[0]
    result["reference"] = describe(ref, task, rows)

    ok = rows[(rows[task] >= tolerance * ref[task])
              & (rows["energy_wh"] < ref["energy_wh"])].sort_values("energy_wh")
    if ok.empty:
        result.update(status="already_optimal", message="Ce modèle est déjà le juste niveau pour cette tâche.")
        return result

    top = ok.head(top_n)
    same = ok[ok["company"] == ref["company"]]
    # toujours proposer au moins un modèle du même fournisseur quand il en existe un
    if current_model and not same.empty and not (top["company"] == ref["company"]).any():
        top = pd.concat([top.head(top_n - 1), same.head(1)])

    for _, row in top.iterrows():
        item = describe(row, task, rows)
        item["same_company"] = bool(row["company"] == ref["company"])
        item["savings"] = savings(ref, row)
        item["why"] = (f"{task} : score {row[task]:.0f} contre {ref[task]:.0f}, "
                       f"énergie -{item['savings']['energy_pct']:.0f} %")
        result["suggestions"].append(item)
    return result
