"""
Entraînement du modèle de prédiction de maladie cardiaque (MediStack).

Emplacement du script : <racine_projet>/training/train_heart.py
Données attendues     : <racine_projet>/data/heart.csv
Colonnes attendues    : age, sex, cp, trestbps, chol, fbs, restecg, thalach,
                        exang, oldpeak, slope, ca, thal, target

Aucune donnée synthétique n'est générée. Le script s'arrête si le dataset
est absent ou si son schéma est invalide.

Sorties :
    models/heart.joblib              -> pipeline complet (prétraitement + stacking)
    models/heart_meta.json           -> colonnes, ordre, métriques (utilisé par l'API)
    reports/heart_metrics.json       -> rapport détaillé
    reports/heart_confusion_matrix.png
"""
import json
from pathlib import Path

import joblib
import matplotlib

# CORRECTION : backend sans interface graphique, pour éviter les erreurs
# sur un serveur ou un terminal sans écran.
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from sklearn.compose import ColumnTransformer  # noqa: E402
from sklearn.ensemble import (ExtraTreesClassifier, RandomForestClassifier,  # noqa: E402
                              StackingClassifier)
from sklearn.impute import SimpleImputer  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.metrics import (accuracy_score, average_precision_score,  # noqa: E402
                             confusion_matrix, f1_score, precision_score,
                             recall_score, roc_auc_score)
from sklearn.model_selection import GridSearchCV, StratifiedKFold, train_test_split  # noqa: E402
from sklearn.pipeline import Pipeline  # noqa: E402
from sklearn.preprocessing import OneHotEncoder, StandardScaler  # noqa: E402

# CORRECTION 1 : suppression de "from pathlib import __file__" (import invalide).
# CORRECTION 2 : la racine est calculée depuis l'emplacement du script et non
# depuis Path.cwd(), donc ça marche peu importe d'où on lance la commande.
BASE_DIR = Path(__file__).resolve().parent.parent
DATA_PATH = BASE_DIR / "data" / "heart.csv"
MODEL_PATH = BASE_DIR / "models" / "heart.joblib"
META_PATH = BASE_DIR / "models" / "heart_meta.json"
REPORT_PATH = BASE_DIR / "reports" / "heart_metrics.json"
CM_PATH = BASE_DIR / "reports" / "heart_confusion_matrix.png"

NUMERIC_FEATURES = ["age", "trestbps", "chol", "thalach", "oldpeak", "ca"]
CATEGORICAL_FEATURES = ["sex", "cp", "fbs", "restecg", "exang", "slope", "thal"]
REQUIRED_FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES

RANDOM_STATE = 42


def inspect_dataset():
    """Charge le CSV, affiche un diagnostic et retire les doublons."""
    if not DATA_PATH.exists():
        raise FileNotFoundError(
            f"Jeu de données absent : {DATA_PATH}. "
            "Placez le CSV cardiaque sous data/heart.csv."
        )
    df = pd.read_csv(DATA_PATH)

    # CORRECTION : on normalise les noms de colonnes (espaces, majuscules)
    # pour éviter les erreurs de type "colonne manquante" à cause d'un détail.
    df.columns = df.columns.str.strip().str.lower()

    print("Dataset :", DATA_PATH)
    print("Shape initiale :", df.shape)
    print("Colonnes :", list(df.columns))
    print("Valeurs manquantes :", int(df.isna().sum().sum()))

    if "target" not in df.columns:
        raise ValueError("La colonne cible 'target' est obligatoire.")

    # CORRECTION IMPORTANTE : suppression des doublons AVANT le split.
    # Le dataset Kaggle "johnsmith88" contient des centaines de lignes en double.
    # Si elles restent, la même ligne se retrouve à la fois dans le train et le
    # test (fuite de données) et les scores sont artificiellement gonflés
    # (c'est probablement l'origine des 99-100 % de l'étude).
    n_dup = int(df.duplicated().sum())
    print("Lignes dupliquées supprimées :", n_dup)
    df = df.drop_duplicates().reset_index(drop=True)
    print("Shape après nettoyage :", df.shape)

    print("Répartition de la cible :")
    print(df["target"].value_counts(dropna=False).to_string())
    return df


def prepare_binary_target(df):
    """Retourne X (features) et y (cible binaire 0/1)."""
    y = df["target"]

    # Cible UCI d'origine : 0 = sain, 1 à 4 = différents degrés de maladie.
    if y.nunique() > 2:
        y = (y > 0).astype(int)
        print("Cible convertie en binaire : 0 = pas de maladie, 1 = maladie")
    elif set(y.dropna().unique()).issubset({0, 1}):
        y = y.astype(int)
    else:
        raise ValueError("La cible doit être binaire (0/1) ou utiliser les valeurs UCI 0 à 4.")

    # CORRECTION : on retire les lignes dont la cible est manquante
    # (sinon train_test_split et le modèle plantent).
    valid = y.notna()
    missing_features = [c for c in REQUIRED_FEATURES if c not in df.columns]
    if missing_features:
        raise ValueError(f"Colonnes cardiaques manquantes : {missing_features}")

    X = df.loc[valid, REQUIRED_FEATURES].copy()
    y = y[valid].astype(int)
    return X, y


def build_preprocessing():
    """Imputation + normalisation des numériques, imputation + one-hot des catégories."""
    numeric_pipeline = Pipeline([
        ("imputer", SimpleImputer(strategy="median")),
        ("scaler", StandardScaler()),
    ])
    categorical_pipeline = Pipeline([
        ("imputer", SimpleImputer(strategy="most_frequent")),
        # handle_unknown="ignore" : une valeur jamais vue à l'entraînement
        # ne fait pas planter l'API en production.
        ("encoder", OneHotEncoder(handle_unknown="ignore")),
    ])
    return ColumnTransformer([
        ("num", numeric_pipeline, NUMERIC_FEATURES),
        ("cat", categorical_pipeline, CATEGORICAL_FEATURES),
    ])


def build_base_models():
    """Construit la liste des modèles de base du stacking."""
    models = [
        ("random_forest", RandomForestClassifier(random_state=RANDOM_STATE, class_weight="balanced")),
        ("extra_trees", ExtraTreesClassifier(random_state=RANDOM_STATE, class_weight="balanced")),
    ]

    # Les bibliothèques optionnelles sont ajoutées seulement si elles sont installées.
    try:
        from xgboost import XGBClassifier
        models.append(("xgboost", XGBClassifier(
            random_state=RANDOM_STATE, eval_metric="logloss", n_estimators=200)))
    except ImportError:
        # CORRECTION : message corrigé (l'ancien était trompeur).
        print("XGBoost non installé : ignoré (pip install xgboost).")

    try:
        from lightgbm import LGBMClassifier
        models.append(("lightgbm", LGBMClassifier(
            random_state=RANDOM_STATE, verbose=-1, class_weight="balanced")))
    except ImportError:
        print("LightGBM non installé : ignoré (pip install lightgbm).")

    try:
        from catboost import CatBoostClassifier
        models.append(("catboost", CatBoostClassifier(
            random_state=RANDOM_STATE, verbose=False, allow_writing_files=False)))
    except ImportError:
        print("CatBoost non installé : ignoré (pip install catboost).")

    return models


def calculate_metrics(model, X_test, y_test):
    """Calcule les 6 métriques de l'étude + la matrice de confusion (sur le TEST uniquement)."""
    prediction = model.predict(X_test)
    probability = model.predict_proba(X_test)[:, 1]
    return {
        "accuracy": float(accuracy_score(y_test, prediction)),
        "precision": float(precision_score(y_test, prediction, zero_division=0)),
        "recall": float(recall_score(y_test, prediction, zero_division=0)),
        "f1_score": float(f1_score(y_test, prediction, zero_division=0)),
        "roc_auc": float(roc_auc_score(y_test, probability)),
        "auprc": float(average_precision_score(y_test, probability)),
        "confusion_matrix": confusion_matrix(y_test, prediction).tolist(),
    }


def save_confusion_matrix(cm_list):
    """Enregistre la matrice de confusion en image."""
    cm = np.array(cm_list)
    fig, ax = plt.subplots(figsize=(5, 4))
    ax.imshow(cm, cmap="Blues")
    ax.set_xlabel("Prédiction")
    ax.set_ylabel("Réalité")
    ax.set_xticks([0, 1])
    ax.set_yticks([0, 1])
    for i in range(2):
        for j in range(2):
            ax.text(j, i, cm[i, j], ha="center", va="center")
    fig.tight_layout()
    fig.savefig(CM_PATH, dpi=150)
    plt.close(fig)


def main():
    # CORRECTION : création des dossiers de sortie. Sans ça, joblib.dump et
    # write_text plantent avec FileNotFoundError si models/ ou reports/ n'existent pas.
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)

    df = inspect_dataset()
    X, y = prepare_binary_target(df)

    # Split stratifié 80/20 : le test n'est jamais utilisé pendant le réglage.
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, random_state=RANDOM_STATE, stratify=y
    )
    print(f"Train : {len(X_train)} lignes | Test : {len(X_test)} lignes")

    stacking = StackingClassifier(
        estimators=build_base_models(),
        final_estimator=LogisticRegression(max_iter=1000, class_weight="balanced"),
        stack_method="predict_proba",
        cv=5,
        # CORRECTION : n_jobs=None ici. Avant, n_jobs=-1 était mis à la fois sur
        # le stacking ET sur GridSearchCV : le parallélisme imbriqué ralentit
        # tout et sature la mémoire. On ne parallélise que la recherche.
        n_jobs=None,
        passthrough=False,
    )
    pipeline = Pipeline([
        ("preprocessing", build_preprocessing()),
        ("model", stacking),
    ])

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    param_grid = {
        "model__random_forest__n_estimators": [200, 400],
        "model__random_forest__max_depth": [None, 12],
    }
    # CORRECTION : scoring="roc_auc" (mesure la qualité des probabilités, dont
    # l'API a besoin) au lieu de "f1" qui dépend d'un seuil fixe à 0.5.
    search = GridSearchCV(pipeline, param_grid, scoring="roc_auc", cv=cv, n_jobs=-1)
    search.fit(X_train, y_train)
    print("Meilleurs paramètres :", search.best_params_)
    print("AUC moyen en validation croisée :", round(float(search.best_score_), 4))

    metrics = calculate_metrics(search.best_estimator_, X_test, y_test)

    # AJOUT : référence Random Forest seul, pour vérifier que le stacking
    # apporte vraiment quelque chose sur ces données.
    baseline = Pipeline([
        ("preprocessing", build_preprocessing()),
        ("model", RandomForestClassifier(random_state=RANDOM_STATE, class_weight="balanced")),
    ])
    baseline.fit(X_train, y_train)
    baseline_metrics = calculate_metrics(baseline, X_test, y_test)

    # CORRECTION : on sauvegarde le pipeline SEUL dans heart.joblib, pour que
    # l'API puisse faire directement joblib.load(...).predict_proba(df).
    # Les informations annexes vont dans un fichier JSON séparé.
    joblib.dump(search.best_estimator_, MODEL_PATH)

    meta = {
        "disease": "heart",
        "feature_order": REQUIRED_FEATURES,
        "numeric_features": NUMERIC_FEATURES,
        "categorical_features": CATEGORICAL_FEATURES,
        "target_meaning": {"0": "pas de maladie", "1": "maladie"},
        "metrics": metrics,
        "baseline_random_forest_metrics": baseline_metrics,
    }
    META_PATH.write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")

    REPORT_PATH.write_text(json.dumps({
        "disease": "heart",
        "dataset_rows_after_cleaning": int(len(df)),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "best_parameters": search.best_params_,
        "cv_roc_auc": float(search.best_score_),
        "metrics_stacking": metrics,
        "metrics_random_forest_baseline": baseline_metrics,
    }, indent=2, ensure_ascii=False), encoding="utf-8")

    save_confusion_matrix(metrics["confusion_matrix"])

    print("\n=== Stacking ===")
    print(json.dumps(metrics, indent=2))
    print("\n=== Random Forest seul (référence) ===")
    print(json.dumps(baseline_metrics, indent=2))

    # Alerte si le score est suspect (fuite de données ou dataset trop facile).
    if metrics["accuracy"] >= 0.99 or metrics["roc_auc"] >= 0.995:
        print("\nATTENTION : score proche de 100 %. Vérifiez une éventuelle fuite de données.")

    print("\nModèle sauvegardé :", MODEL_PATH)
    print("Métadonnées      :", META_PATH)


if __name__ == "__main__":
    main()