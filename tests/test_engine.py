"""Tests avec une petite table FICTIVE, plus quelques tests de couverture sur le vrai CSV."""
import pandas as pd
import pytest
from ecoengine import rules
from ecoengine.config import LENGTHS, LENGTH_FALLBACK
from ecoengine.recommend import load_table, recommend


def row(model, company, energy, code):
    return dict(model=model, company=company, length="Medium", energy_wh=energy, energy_std=energy * 0.1,
                carbon_g=energy * 0.35, water_ml=energy * 3, latency_s=1.0, code=code,
                maths=code, raisonnement=code, redaction=code, contexte_long=code)


TABLE = pd.DataFrame([row("Gros", "A", 20.0, 85), row("Moyen", "A", 10.0, 84),
                      row("Petit", "B", 1.0, 50), row("Autre", "B", 5.0, 83)])
ARGS = dict(task="code", length="Medium", table=TABLE)


def test_suggests_cheaper_models_with_enough_quality():
    r = recommend("x", current_model="Gros", **ARGS)
    assert [s["model"] for s in r["suggestions"]] == ["Autre", "Moyen"]
    assert r["suggestions"][0]["savings"]["energy_pct"] == 75.0


def test_without_current_model_reference_is_best():
    assert recommend("x", **ARGS)["reference"]["model"] == "Gros"


def test_already_optimal_and_unknown():
    assert recommend("x", current_model="Petit", **ARGS)["status"] == "already_optimal"
    assert recommend("x", current_model="Inconnu", **ARGS)["status"] == "unknown_model"


def test_extra_long_falls_back_to_long():
    long_table = TABLE.assign(length="Long")
    r = recommend("x", current_model="Gros", task="code", length="Extra Long", table=long_table)
    assert r["status"] == "ok" and r["suggestions"]
    assert r["length"] == "Extra Long" and r["length_used"] == "Long"
    assert recommend("x", current_model="Gros", **ARGS)["length_used"] == "Medium"


@pytest.mark.parametrize("length", LENGTHS)
def test_every_length_has_rows_in_real_table(length):
    real = load_table()
    used = length if (real["length"] == length).any() else LENGTH_FALLBACK.get(length)
    assert used is not None and (real["length"] == used).any(), f"no rows for {length}"


def test_comprehensive_report_gets_suggestions():
    r = recommend("Write a comprehensive report on climate policy", current_model="GPT-5 (high)")
    assert r["length"] == "Extra Long" and r["length_used"] == "Long"
    assert r["status"] in ("ok", "already_optimal") and r["status"] != "no_data"
    assert r["suggestions"] or r["status"] == "already_optimal"


def test_empty_prompt_rejected():
    with pytest.raises(ValueError):
        recommend("   ", **ARGS)


@pytest.mark.parametrize("text,expected", [
    ("Explique brièvement la gravité", "Short"),
    ("Écris un rapport complet sur le climat", "Extra Long"),
    ("Write 600 words about water", "Medium"),
    ("Explain in detail how engines work", "Long"),
    ("Summarize the attached report", "Medium"),
])
def test_expected_length(text, expected):
    assert rules.expected_length(text) == expected
