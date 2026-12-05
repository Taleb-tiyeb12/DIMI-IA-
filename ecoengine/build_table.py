"""CSV complet -> petite table : une ligne par modèle et par longueur, à la date la plus récente."""
import sys
import pandas as pd
from .config import DATA, TABLE, TASKS, METRICS


def find_csv():
    files = sorted(DATA.glob("master*.csv")) + sorted(DATA.glob("master*.zip"))
    if not files:
        sys.exit(f"Placez le fichier master_environmental_dataset.csv (ou .zip) dans {DATA}")
    return files[0]


def build(source=None, out=TABLE):
    df = pd.read_csv(source or find_csv(), low_memory=False)
    missing = [c for c in [*TASKS.values(), *METRICS.values()] if c not in df.columns]
    if missing:
        sys.exit(f"Colonnes absentes du CSV : {missing}")

    dates = pd.to_datetime(df["SnapshotDate"], format="mixed")
    df = df[dates == dates.max()].copy()

    table = pd.DataFrame({
        "model": df["Model"].str.strip(),
        "company": df["Company"].str.strip(),
        "length": df["length"].str.strip(),
    })
    for name, col in METRICS.items():
        table[name] = pd.to_numeric(df[col], errors="coerce")
    for task, col in TASKS.items():  # "76%" -> 76.0
        table[task] = pd.to_numeric(df[col].astype(str).str.rstrip("%").str.strip(), errors="coerce")

    table = table.dropna(subset=["energy_wh"]).drop_duplicates(["model", "length"])
    table.to_csv(out, index=False)
    print(f"Date utilisée : {dates.max().date()}")
    print(f"{table['model'].nunique()} modèles, {len(table)} lignes -> {out}")
    print("Modèles avec score par tâche :")
    print(table.drop_duplicates("model")[list(TASKS)].notna().sum().to_string())


if __name__ == "__main__":
    build()
