"""Paper-faithful Bagging (Dagging) and Boosting (LogitBoost) classifiers for Mahajan et al. (2024)."""
from __future__ import annotations

import numpy as np
from sklearn.base import BaseEstimator, ClassifierMixin, clone
from sklearn.model_selection import StratifiedKFold
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor


class DaggingClassifier(ClassifierMixin, BaseEstimator):
    """Disjoint-fold decorrelated tree aggregation (Ting & Witten / Mahajan et al. Table 1 Dagging)."""

    def __init__(
        self,
        estimator=None,
        n_folds: int = 5,
        random_state: int = 42,
    ):
        self.estimator = estimator
        self.n_folds = n_folds
        self.random_state = random_state

    def fit(self, X, y):
        X_arr = np.asarray(X, dtype=np.float64)
        y_arr = np.asarray(y, dtype=int)
        self.classes_ = np.unique(y_arr)
        self.n_features_in_ = X_arr.shape[1]

        base = (
            self.estimator
            if self.estimator is not None
            else DecisionTreeClassifier(max_depth=6, min_samples_leaf=4, class_weight="balanced", random_state=self.random_state)
        )
        n_splits = max(2, min(int(self.n_folds), int(np.bincount(y_arr).min())))
        skf = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=self.random_state)

        self.estimators_ = []
        # Train each estimator strictly on a disjoint subset of samples (holdout fold slice)
        for fold_idx, (_, slice_idx) in enumerate(skf.split(X_arr, y_arr)):
            clf = clone(base)
            if hasattr(clf, "random_state"):
                clf.set_params(random_state=(self.random_state or 0) + fold_idx)
            clf.fit(X_arr[slice_idx], y_arr[slice_idx])
            self.estimators_.append(clf)
        return self

    def predict_proba(self, X):
        X_arr = np.asarray(X, dtype=np.float64)
        probs = np.mean([est.predict_proba(X_arr) for est in self.estimators_], axis=0)
        row_sums = probs.sum(axis=1, keepdims=True)
        return np.divide(probs, np.maximum(row_sums, 1e-12))

    def predict(self, X):
        probs = self.predict_proba(X)
        return self.classes_[np.argmax(probs, axis=1)]


class LogitBoostClassifier(ClassifierMixin, BaseEstimator):
    """Stagewise adaptive Bernoulli logistic regression boosting (Friedman, Hastie & Tibshirani)."""

    def __init__(
        self,
        n_estimators: int = 80,
        learning_rate: float = 0.15,
        max_depth: int = 1,
        min_samples_leaf: int = 6,
        z_max: float = 3.5,
        random_state: int = 42,
    ):
        self.n_estimators = n_estimators
        self.learning_rate = learning_rate
        self.max_depth = max_depth
        self.min_samples_leaf = min_samples_leaf
        self.z_max = z_max
        self.random_state = random_state

    def fit(self, X, y):
        X_arr = np.asarray(X, dtype=np.float64)
        y_arr = np.asarray(y, dtype=int)
        self.classes_ = np.unique(y_arr)
        self.n_features_in_ = X_arr.shape[1]

        y_bin = (y_arr == self.classes_[-1]).astype(np.float64)
        pos_rate = float(np.clip(y_bin.mean(), 1e-4, 1.0 - 1e-4))
        self.init_score_ = float(np.log(pos_rate / (1.0 - pos_rate)))

        F = np.full(X_arr.shape[0], self.init_score_, dtype=np.float64)
        self.estimators_ = []
        rng_seed = self.random_state or 0

        for step in range(int(self.n_estimators)):
            p = 1.0 / (1.0 + np.exp(-np.clip(F, -18.0, 18.0)))
            p = np.clip(p, 1e-4, 1.0 - 1e-4)
            w = np.maximum(p * (1.0 - p), 1e-4)
            z = np.clip((y_bin - p) / w, -self.z_max, self.z_max)

            stump = DecisionTreeRegressor(
                max_depth=self.max_depth,
                min_samples_leaf=self.min_samples_leaf,
                random_state=rng_seed + step,
            )
            stump.fit(X_arr, z, sample_weight=w)
            pred = stump.predict(X_arr)
            F = np.clip(F + self.learning_rate * pred, -18.0, 18.0)
            self.estimators_.append(stump)

        return self

    def decision_function(self, X):
        X_arr = np.asarray(X, dtype=np.float64)
        F = np.full(X_arr.shape[0], self.init_score_, dtype=np.float64)
        for stump in self.estimators_:
            F += self.learning_rate * stump.predict(X_arr)
        return np.clip(F, -18.0, 18.0)

    def predict_proba(self, X):
        F = self.decision_function(X)
        p1 = 1.0 / (1.0 + np.exp(-F))
        return np.column_stack([1.0 - p1, p1])

    def predict(self, X):
        probs = self.predict_proba(X)
        return self.classes_[np.argmax(probs, axis=1)]
