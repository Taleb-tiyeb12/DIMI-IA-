"""Tests avec une petite table FICTIVE : ils ne dépendent pas du CSV."""
import pandas as pd
import pytest
from ecoengine import rules
from ecoengine.recommend import recommend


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
