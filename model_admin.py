"""Admin diagnostics, live test-split verification, and continuous learning loop for NeuroMed."""
from datetime import datetime, timedelta, timezone
import io
import json
import threading
import time
from pathlib import Path

import joblib
import pandas as pd
from sklearn.model_selection import train_test_split

import auth_service
from training import train_all

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
MODEL_DIR = ROOT / "models"
REPORT_DIR = ROOT / "reports"

_TRAINING_LOCK = threading.Lock()
_TRAINING_STATE = {
    "status": "idle",
    "target": None,
    "strategy": "auto",
    "current_disease": None,
    "completed": [],
    "results": {},
    "started_at": None,
    "finished_at": None,
    "error": None,
}


def get_training_state() -> dict:
    return {
        **_TRAINING_STATE,
        "completed": list(_TRAINING_STATE["completed"]),
        "results": dict(_TRAINING_STATE["results"]),
    }


def _evaluate_health_flags(report: dict | None, model_exists: bool, meta_exists: bool, data_exists: bool) -> tuple[str, list[str]]:
    if not (model_exists and meta_exists and report):
        return "error", ["Modèle ou rapport manquant : lancez l'entraînement."]

    notes = []
    status = "healthy"
    stacking = report.get("metrics_stacking", {})
    baseline = report.get("metrics_random_forest_baseline", {})
    roc_auc = float(stacking.get("roc_auc", 0.0))
    accuracy = float(stacking.get("accuracy", 0.0))
    base_auc = float(baseline.get("roc_auc", 0.0))
    overfit_gap = float(report.get("overfit_gap") or 0.0)

    if not data_exists:
        notes.append("Dataset CSV source absent dans data/.")
        status = "warning"
    if roc_auc < 0.80:
        notes.append(f"ROC-AUC ({roc_auc:.3f}) sous le seuil cible de 0.800 — révision des variables conseillée.")
        status = "warning"
    if overfit_gap > 0.15:
        notes.append(f"Écart train/CV élevé ({overfit_gap:+.1%}) : risque de surapprentissage.")
        status = "warning"
    if roc_auc >= 0.995 or accuracy >= 0.99:
        notes.append(f"Score quasi-parfait (ROC-AUC {roc_auc:.3f}) : surveiller un éventuel surapprentissage ou séparabilité triviale.")
        if status == "healthy":
            status = "warning"
    if base_auc > roc_auc + 0.005:
        notes.append(f"Baseline Random Forest ({base_auc:.3f}) légèrement supérieure au modèle retenu ({roc_auc:.3f}).")
        if status == "healthy":
            status = "warning"
    if not notes:
        notes.append("Métriques conformes et généralisation stable sur validation croisée.")
    return status, notes


def build_model_diagnostics() -> list[dict]:
    telemetry = auth_service.get_telemetry_summary()["by_disease"]
    verifications = auth_service.get_model_verifications()
    items = []

    for disease, spec in train_all.DISEASES.items():
        model_path = MODEL_DIR / f"{disease}.joblib"
        meta_path = MODEL_DIR / f"{disease}_meta.json"
        report_path = REPORT_DIR / f"{disease}_metrics.json"
        data_path = DATA_DIR / spec["file"]

        report = json.loads(report_path.read_text(encoding="utf-8")) if report_path.exists() else None
        meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else None
        status, notes = _evaluate_health_flags(
            report, model_path.exists(), meta_path.exists(), data_path.exists()
        )
        stacking = (report or {}).get("metrics_stacking", {})
        baseline = (report or {}).get("metrics_random_forest_baseline", {})

        items.append({
            "disease": disease,
            "label": spec["label"],
            "health": status,
            "notes": notes,
            "selected_strategy": (report or {}).get("selected_strategy", "stacking"),
            "selected_strategy_label": (report or {}).get("selected_strategy_label", "Stacking Ensemble"),
            "artifacts": {
                "model_ready": model_path.exists(),
                "meta_ready": meta_path.exists(),
                "report_ready": report_path.exists(),
                "dataset_ready": data_path.exists(),
                "model_size_mb": round(model_path.stat().st_size / (1024 * 1024), 2) if model_path.exists() else 0.0,
                "updated_at": (
                    auth_service.datetime.fromtimestamp(model_path.stat().st_mtime, tz=auth_service.timezone.utc).isoformat(timespec="seconds")
                    if model_path.exists()
                    else None
                ),
            },
            "dataset_rows": (report or {}).get("dataset_rows_after_cleaning"),
            "train_rows": (report or {}).get("train_rows"),
            "test_rows": (report or {}).get("test_rows"),
            "feature_count": len((meta or {}).get("feature_order", [])),
            "cv_accuracy": (report or {}).get("cv_accuracy"),
            "cv_roc_auc": (report or {}).get("cv_roc_auc"),
            "train_accuracy": (report or {}).get("train_accuracy"),
            "overfit_gap": (report or {}).get("overfit_gap"),
            "metrics": stacking,
            "baseline_metrics": baseline,
            "strategy_benchmarks": (report or {}).get("strategy_benchmarks", []),
            "deltas": {
                "accuracy": round(float(stacking.get("accuracy", 0)) - float(baseline.get("accuracy", 0)), 4),
                "roc_auc": round(float(stacking.get("roc_auc", 0)) - float(baseline.get("roc_auc", 0)), 4),
            },
            "telemetry": telemetry.get(disease, {
                "total_calls": 0,
                "avg_latency_ms": 0.0,
                "high_risk_calls": 0,
                "last_called_at": None,
            }),
            "last_verification": verifications.get(disease),
        })
    return items


def verify_models(target: str | None = None, model_loader=None) -> list[dict]:
    """Run live inference on the held-out stratified test split for one or all models."""
    targets = [target] if target and target in train_all.DISEASES else list(train_all.DISEASES.keys())
    results = []

    for disease in targets:
        spec = train_all.DISEASES[disease]
        data_path = DATA_DIR / spec["file"]
        model_path = MODEL_DIR / f"{disease}.joblib"
        report_path = REPORT_DIR / f"{disease}_metrics.json"
        if not data_path.exists() or not model_path.exists():
            raise FileNotFoundError(f"Fichiers manquants pour vérifier {disease}.")

        frame, _, _ = train_all.load_training_frame(disease, spec)
        X, y, _ = train_all.prepare(spec, frame)
        _, X_test, _, y_test = train_test_split(
            X, y, test_size=0.20, random_state=train_all.RANDOM_STATE, stratify=y
        )

        started = time.perf_counter()
        model = model_loader(disease)[0] if model_loader else joblib.load(model_path)
        probs = model.predict_proba(X_test)[:, 1]
        if not all(0.0 <= float(p) <= 1.0 for p in probs):
            raise ValueError(f"Probabilités invalides retournées par {disease}")
        live_metrics = train_all.calculate_metrics(model, X_test, y_test)
        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)

        saved_auc = None
        saved_rows = None
        if report_path.exists():
            saved_report = json.loads(report_path.read_text(encoding="utf-8"))
            saved_auc = saved_report.get("metrics_stacking", {}).get("roc_auc")
            saved_rows = saved_report.get("dataset_rows_after_cleaning")

        cohort_changed = saved_rows is not None and int(saved_rows) != int(len(frame))
        matches_report = (
            saved_auc is not None
            and (
                abs(float(live_metrics["roc_auc"]) - float(saved_auc)) < 1e-4
                or (
                    cohort_changed
                    and float(live_metrics["roc_auc"]) >= max(0.70, float(saved_auc) - 0.08)
                )
            )
        )
        status = "passed" if matches_report and float(live_metrics["roc_auc"]) >= 0.75 else "warning"
        note = (
            f"Test en direct sur {len(X_test)} cas : ROC-AUC {live_metrics['roc_auc']:.3f}, Accuracy {live_metrics['accuracy']:.1%} ({elapsed_ms} ms)."
        )
        if cohort_changed:
            note += f" Cohorte enrichie ({len(frame)} cas vs {saved_rows} pour le champion actif)."
        elif not matches_report and saved_auc is not None:
            note += f" Écart avec le rapport enregistré ({saved_auc:.3f})."

        record = {
            "disease": disease,
            "status": status,
            "accuracy": live_metrics["accuracy"],
            "precision": live_metrics["precision"],
            "recall": live_metrics["recall"],
            "f1_score": live_metrics["f1_score"],
            "roc_auc": live_metrics["roc_auc"],
            "auprc": live_metrics["auprc"],
            "test_rows": len(X_test),
            "latency_ms": elapsed_ms,
            "matches_report": matches_report,
            "notes": note,
            "verified_at": auth_service.utc_now_iso(),
        }
        auth_service.save_model_verification(record)
        results.append(record)

    return results


def start_training(target: str = "all", strategy: str = "auto", on_complete=None) -> dict:
    if target != "all" and target not in train_all.DISEASES:
        raise ValueError(f"Maladie inconnue : {target}")
    if strategy not in train_all.STRATEGIES:
        raise ValueError(f"Stratégie inconnue : {strategy}")

    if not _TRAINING_LOCK.acquire(blocking=False):
        raise RuntimeError("Un entraînement est déjà en cours.")

    diseases = list(train_all.DISEASES.keys()) if target == "all" else [target]
    _TRAINING_STATE.update({
        "status": "running",
        "target": target,
        "strategy": strategy,
        "current_disease": diseases[0],
        "completed": [],
        "results": {},
        "started_at": auth_service.utc_now_iso(),
        "finished_at": None,
        "error": None,
    })

    def _worker():
        try:
            all_reports = {}
            for disease in diseases:
                _TRAINING_STATE["current_disease"] = disease
                report = train_all.train_one(
                    disease, train_all.DISEASES[disease], strategy=strategy, trigger="manual"
                )
                all_reports[disease] = report
                _TRAINING_STATE["results"][disease] = {
                    "selected_strategy": report["selected_strategy"],
                    "accuracy": report["metrics_stacking"]["accuracy"],
                    "roc_auc": report["metrics_stacking"]["roc_auc"],
                    "f1_score": report["metrics_stacking"]["f1_score"],
                    "dataset_rows": report["dataset_rows_after_cleaning"],
                    "feedback_rows": report.get("feedback_rows", 0),
                }
                _TRAINING_STATE["completed"].append(disease)
            for d in train_all.DISEASES:
                p = REPORT_DIR / f"{d}_metrics.json"
                if d not in all_reports and p.exists():
                    all_reports[d] = json.loads(p.read_text(encoding="utf-8"))
            if all_reports:
                train_all.compute_rpi_summary(all_reports)
            if on_complete:
                on_complete()
            verify_models(None if target == "all" else target)
            _TRAINING_STATE["status"] = "completed"
            _TRAINING_STATE["current_disease"] = None
            _TRAINING_STATE["finished_at"] = auth_service.utc_now_iso()
        except Exception as error:
            _TRAINING_STATE["status"] = "failed"
            _TRAINING_STATE["error"] = f"{type(error).__name__}: {error}"
            _TRAINING_STATE["finished_at"] = auth_service.utc_now_iso()
        finally:
            _TRAINING_LOCK.release()

    threading.Thread(target=_worker, daemon=True).start()
    return get_training_state()


_LOOP_THREAD_LOCK = threading.Lock()
_LOOP_THREAD_STARTED = False
_LOOP_ON_COMPLETE = None


def _parse_label_value(raw, target_col: str) -> int | None:
    if raw is None or (isinstance(raw, float) and pd.isna(raw)):
        return None
    s = str(raw).strip().lower()
    if s in ("0", "0.0", "false", "no", "notckd", "not_ckd"):
        return 0
    if s in ("1", "1.0", "true", "yes", "ckd"):
        return 1
    if target_col == "Dataset":
        try:
            return 1 if int(round(float(s))) == 1 else 0
        except Exception:
            return None
    return None


def ingest_csv_feedback(disease: str, csv_bytes: bytes, added_by: str) -> dict:
    if disease not in train_all.DISEASES:
        raise ValueError(f"Maladie inconnue : {disease}")
    spec = train_all.DISEASES[disease]
    base_df = train_all.clean_frame(DATA_DIR / spec["file"])
    target_col = spec["target"]
    feature_cols = [c for c in base_df.columns if c != target_col and c not in spec.get("drop", [])]

    df = pd.read_csv(io.BytesIO(csv_bytes), encoding="utf-8-sig")
    df.columns = [str(c).lstrip("\ufeff").strip() for c in df.columns]
    lower_cols = {c.lower(): c for c in df.columns}
    target_src = target_col if target_col in df.columns else lower_cols.get(target_col.lower())
    if not target_src:
        for alt in ("target", "label", "outcome", "class", "y"):
            if alt in lower_cols:
                target_src = lower_cols[alt]
                break
    if not target_src:
        raise ValueError(f"Colonne cible '{target_col}' (ou 'label'/'target') manquante dans le CSV.")

    samples = []
    rejected = 0
    for _, row in df.iterrows():
        lbl = _parse_label_value(row[target_src], target_col)
        if lbl is None:
            rejected += 1
            continue
        feats = {}
        matched = 0
        for col in feature_cols:
            src_col = col if col in df.columns else lower_cols.get(col.lower())
            if src_col:
                val = row[src_col]
                if pd.notna(val):
                    feats[col] = val.item() if hasattr(val, "item") else val
                    matched += 1
        if matched < max(2, len(feature_cols) // 4):
            rejected += 1
            continue
        samples.append({"features": feats, "label": lbl})

    inserted = auth_service.ingest_training_samples(
        disease, samples, source="csv_upload", added_by=added_by
    )
    return {
        "disease": disease,
        "inserted": inserted,
        "rejected": rejected,
        "feedback_counts": auth_service.get_feedback_counts(),
    }


def _compute_pending_counts(config: dict, counts: dict[str, int]) -> dict[str, int]:
    consumed = config.get("consumed_counts") or {}
    return {
        d: max(0, int(counts.get(d, 0)) - int(consumed.get(d, 0)))
        for d in train_all.DISEASES
    }


def get_loop_status() -> dict:
    cfg = auth_service.get_loop_config()
    counts = auth_service.get_feedback_counts()
    pending = _compute_pending_counts(cfg, counts)
    return {
        "config": cfg,
        "feedback_counts": {d: int(counts.get(d, 0)) for d in train_all.DISEASES},
        "pending_counts": pending,
        "total_pending": sum(pending.values()),
        "runs": auth_service.list_training_runs(30),
        "training": get_training_state(),
    }


def update_loop_settings(patch: dict) -> dict:
    cfg = auth_service.get_loop_config()
    clean_patch = dict(patch)
    interval = int(clean_patch.get("interval_minutes", cfg["interval_minutes"]))
    enabled = bool(clean_patch["enabled"]) if "enabled" in clean_patch else cfg["enabled"]
    if enabled and (not cfg["next_tick_at"] or "interval_minutes" in clean_patch or clean_patch.get("enabled") is True):
        nxt = datetime.now(timezone.utc) + timedelta(minutes=max(1, interval))
        clean_patch["next_tick_at"] = nxt.isoformat(timespec="seconds")
    auth_service.update_loop_config(clean_patch)
    return get_loop_status()


def run_loop_cycle(
    target: str | None = None,
    strategy: str | None = None,
    *,
    trigger: str = "manual_loop",
    on_complete=None,
) -> dict:
    cfg = auth_service.get_loop_config()
    chosen_target = target or cfg["target"] or "all"
    chosen_strategy = strategy or cfg["strategy"] or "auto"
    auto_promote = bool(cfg["auto_promote"])

    if chosen_target != "all" and chosen_target not in train_all.DISEASES:
        raise ValueError(f"Maladie inconnue : {chosen_target}")
    if chosen_strategy not in train_all.STRATEGIES:
        raise ValueError(f"Stratégie inconnue : {chosen_strategy}")
    if not _TRAINING_LOCK.acquire(blocking=False):
        raise RuntimeError("Un cycle d'entraînement est déjà en cours.")

    diseases = list(train_all.DISEASES.keys()) if chosen_target == "all" else [chosen_target]
    _TRAINING_STATE.update({
        "status": "running",
        "target": chosen_target,
        "strategy": chosen_strategy,
        "current_disease": diseases[0],
        "completed": [],
        "results": {},
        "started_at": auth_service.utc_now_iso(),
        "finished_at": None,
        "error": None,
    })

    def _worker():
        callback = on_complete or _LOOP_ON_COMPLETE
        try:
            all_reports = {}
            for disease in diseases:
                _TRAINING_STATE["current_disease"] = disease
                report = train_all.train_one(
                    disease,
                    train_all.DISEASES[disease],
                    strategy=chosen_strategy,
                    fast_loop=True,
                    promote_gate=auto_promote,
                    trigger=trigger,
                )
                all_reports[disease] = report
                loop_eval = report.get("loop_evaluation") or {}
                _TRAINING_STATE["results"][disease] = {
                    "selected_strategy": report["selected_strategy"],
                    "accuracy": report["metrics_stacking"]["accuracy"],
                    "roc_auc": report["metrics_stacking"]["roc_auc"],
                    "f1_score": report["metrics_stacking"]["f1_score"],
                    "dataset_rows": report["dataset_rows_after_cleaning"],
                    "feedback_rows": report.get("feedback_rows", 0),
                    "promoted": loop_eval.get("promoted", True),
                    "delta_auc": loop_eval.get("delta_auc", 0.0),
                }
                _TRAINING_STATE["completed"].append(disease)

            for d in train_all.DISEASES:
                p = REPORT_DIR / f"{d}_metrics.json"
                if d not in all_reports and p.exists():
                    all_reports[d] = json.loads(p.read_text(encoding="utf-8"))
            if all_reports:
                train_all.compute_rpi_summary(all_reports)

            if callback:
                callback()
            verify_models(None if chosen_target == "all" else chosen_target)

            latest_counts = auth_service.get_feedback_counts()
            cur_cfg = auth_service.get_loop_config()
            consumed = dict(cur_cfg.get("consumed_counts") or {})
            for d in diseases:
                consumed[d] = int(latest_counts.get(d, 0))
            now_dt = datetime.now(timezone.utc)
            next_dt = now_dt + timedelta(minutes=max(1, int(cur_cfg["interval_minutes"])))
            auth_service.update_loop_config({
                "consumed_counts": consumed,
                "last_tick_at": now_dt.isoformat(timespec="seconds"),
                "next_tick_at": next_dt.isoformat(timespec="seconds"),
                "total_cycles": int(cur_cfg.get("total_cycles") or 0) + 1,
            })

            _TRAINING_STATE["status"] = "completed"
            _TRAINING_STATE["current_disease"] = None
            _TRAINING_STATE["finished_at"] = auth_service.utc_now_iso()
        except Exception as error:
            _TRAINING_STATE["status"] = "failed"
            _TRAINING_STATE["error"] = f"{type(error).__name__}: {error}"
            _TRAINING_STATE["finished_at"] = auth_service.utc_now_iso()
        finally:
            _TRAINING_LOCK.release()

    threading.Thread(target=_worker, daemon=True).start()
    return get_training_state()


def start_loop_scheduler(on_complete=None) -> None:
    """Start idempotent background daemon checking loop schedule and new clinical feedback thresholds."""
    global _LOOP_THREAD_STARTED, _LOOP_ON_COMPLETE
    with _LOOP_THREAD_LOCK:
        if on_complete is not None:
            _LOOP_ON_COMPLETE = on_complete
        if _LOOP_THREAD_STARTED:
            return
        _LOOP_THREAD_STARTED = True

    def _loop_watcher():
        while True:
            time.sleep(15)
            try:
                cfg = auth_service.get_loop_config()
                if not cfg.get("enabled"):
                    continue
                if _TRAINING_LOCK.locked():
                    continue
                counts = auth_service.get_feedback_counts()
                pending = _compute_pending_counts(cfg, counts)
                total_pending = sum(pending.values())
                threshold_hit = total_pending >= int(cfg.get("min_new_samples") or 5)

                timer_hit = False
                nxt_str = cfg.get("next_tick_at") or ""
                if nxt_str:
                    try:
                        nxt_dt = datetime.fromisoformat(nxt_str)
                        if nxt_dt.tzinfo is None:
                            nxt_dt = nxt_dt.replace(tzinfo=timezone.utc)
                        timer_hit = datetime.now(timezone.utc) >= nxt_dt
                    except Exception:
                        timer_hit = False

                if threshold_hit or timer_hit:
                    trig = "auto_threshold" if threshold_hit else "auto_schedule"
                    target = cfg.get("target") or "all"
                    if threshold_hit and target == "all":
                        # Focus threshold trigger on diseases that actually received new feedback
                        dirty = [d for d, c in pending.items() if c > 0]
                        if len(dirty) == 1:
                            target = dirty[0]
                    run_loop_cycle(target=target, strategy=cfg.get("strategy") or "auto", trigger=trig)
            except Exception:
                continue

    threading.Thread(target=_loop_watcher, daemon=True).start()
