"""Télécharge les jeux de données Kaggle et les copie sous data/*.csv."""
import shutil
from pathlib import Path

import kagglehub
import pandas as pd

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
DATASETS = {
    "heart": ("johnsmith88/heart-disease-dataset", ("heart", "cardio", "heart_disease")),
    "diabetes": ("tigganeha4/diabetes-dataset-2019", ("diabetes",)),
    "kidney": ("mansoordaku/ckdisease", ("kidney", "ckd", "chronic")),
    "liver": ("uciml/indian-liver-patient-records", ("liver", "indian")),
}
EQUIVALENTS = {
    "heart": "kamilpytlak/personal-key-indicators-of-heart-disease",
    "diabetes": "mathchi/diabetes-data-set",
    "kidney": "mansoordaku/ckdisease",
    "liver": "uciml/indian-liver-patient-records",
}


def find_csv(download_path: Path, keywords: tuple[str, ...]) -> Path:
    csv_files = sorted(download_path.rglob("*.csv"), key=lambda p: str(p).lower())
    if not csv_files:
        raise FileNotFoundError(f"Aucun CSV trouvé dans {download_path}")
    for keyword in keywords:
        for csv_path in csv_files:
            if keyword in csv_path.name.lower():
                return csv_path
    return csv_files[0]


def download_one(name: str, slug: str, keywords: tuple[str, ...]) -> bool:
    print(f"\nTéléchargement {name}: {slug}")
    try:
        path = Path(kagglehub.dataset_download(slug))
        print("Path to dataset files:", path)
        source = find_csv(path, keywords)
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        destination = DATA_DIR / f"{name}.csv"
        shutil.copy2(source, destination)
        print(f"Copié: {source} -> {destination}")
        return True
    except Exception as error:
        print(f"ÉCHEC {name}: {type(error).__name__}: {error}")
        print(f"Équivalent proposé: {EQUIVALENTS[name]}")
        return False


def inspect_one(name: str) -> None:
    path = DATA_DIR / f"{name}.csv"
    if not path.exists():
        print(f"\n{name}: fichier absent")
        return
    try:
        frame = pd.read_csv(path)
        print(f"\n{name}.csv")
        print("Chemin:", path.resolve())
        print("Shape:", frame.shape)
        print("Colonnes:", list(frame.columns))
        print("Valeurs manquantes:", int(frame.isna().sum().sum()))
    except Exception as error:
        print(f"\n{name}: lecture impossible — {type(error).__name__}: {error}")


def main() -> int:
    print("Vérification import kagglehub: OK")
    successes, failures = [], []
    for name, (slug, keywords) in DATASETS.items():
        (successes if download_one(name, slug, keywords) else failures).append(name)

    print("\n=== Inspection des fichiers copiés ===")
    for name in DATASETS:
        inspect_one(name)

    print("\n=== Résumé ===")
    print("Téléchargés:", ", ".join(successes) if successes else "aucun")
    print("Échoués:", ", ".join(failures) if failures else "aucun")
    return 0 if not failures else 1


if __name__ == "__main__":
    raise SystemExit(main())
