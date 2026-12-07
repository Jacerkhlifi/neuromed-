"""Domain clinical feature engineering transformer for NeuroMed tabular pipelines."""
import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin

ENGINEERED_COLUMNS = {
    "heart": ["hr_reserve_ratio", "bp_chol_product", "st_stress"],
    "diabetes": ["deep_sleep_ratio", "sleep_deficit"],
    "kidney": ["bun_creat_ratio", "electrolyte_ratio"],
    "liver": ["bilirubin_ratio", "ast_alt_ratio", "globulin_est", "enzyme_log_load"],
}


class ClinicalFeatureEngineer(BaseEstimator, TransformerMixin):
    """Adds non-leaky, clinically meaningful ratios and interaction features."""

    def __init__(self, disease: str):
        self.disease = disease

    def fit(self, X, y=None):
        return self

    def transform(self, X):
        df = X.copy() if isinstance(X, pd.DataFrame) else pd.DataFrame(X)

        def num_col(name: str, fallback: float) -> pd.Series:
            if name not in df.columns:
                return pd.Series(fallback, index=df.index, dtype=float)
            return pd.to_numeric(df[name], errors="coerce").fillna(fallback)

        if self.disease == "heart":
            age = num_col("age", 55.0)
            thalach = num_col("thalach", 150.0)
            trestbps = num_col("trestbps", 130.0)
            chol = num_col("chol", 240.0)
            oldpeak = num_col("oldpeak", 0.8)
            ca = num_col("ca", 0.0)
            df["hr_reserve_ratio"] = thalach / np.maximum(220.0 - age, 60.0)
            df["bp_chol_product"] = (trestbps * chol) / 1000.0
            df["st_stress"] = oldpeak * (1.0 + ca)
        elif self.disease == "diabetes":
            sleep = num_col("sleep", 7.0)
            soundsleep = num_col("soundsleep", 5.0)
            df["deep_sleep_ratio"] = soundsleep / np.maximum(sleep, 1.0)
            df["sleep_deficit"] = np.maximum(0.0, 7.5 - sleep)
        elif self.disease == "kidney":
            bu = num_col("bu", 42.0)
            sc = num_col("sc", 1.3)
            sod = num_col("sod", 138.0)
            pot = num_col("pot", 4.4)
            df["bun_creat_ratio"] = bu / np.maximum(sc, 0.1)
            df["electrolyte_ratio"] = sod / np.maximum(pot, 0.5)
        elif self.disease == "liver":
            tb = num_col("total_bilirubin", 1.0)
            db = num_col("direct_bilirubin", 0.3)
            alp = num_col("alkaline_phosphotase", 208.0)
            alt = num_col("alamine_aminotransferase", 35.0)
            ast = num_col("aspartate_aminotransferase", 41.0)
            tp = num_col("total_protiens", 6.6)
            alb = num_col("albumin", 3.1)
            df["bilirubin_ratio"] = db / np.maximum(tb, 0.1)
            df["ast_alt_ratio"] = ast / np.maximum(alt, 1.0)
            df["globulin_est"] = np.maximum(0.2, tp - alb)
            df["enzyme_log_load"] = np.log1p(np.maximum(0.0, alp)) + np.log1p(np.maximum(0.0, alt))
        return df
