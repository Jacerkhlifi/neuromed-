import hmac
import json
import os
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlparse

import joblib
import pandas as pd
import uvicorn
from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

import auth_service
import chat_service
import model_admin
import training.features  # noqa: F401  # ensure ClinicalFeatureEngineer unpickles cleanly
import training.paper_ensembles  # noqa: F401
from training.skin_features import SKIN_DX_INFO, SKIN_FEATURE_LABELS, extract_skin_features_from_bytes

ROOT = Path(__file__).resolve().parent
MODEL_DIR = ROOT / "models"
REPORT_DIR = ROOT / "reports"
DISEASES = {
    "heart": "Cardiologie",
    "diabetes": "Diabète",
    "kidney": "Maladie rénale",
    "liver": "Foie",
    "skin": "Dermatologie (Cancer cutané)",
}

ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get(
        "NEUROMED_CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]

_MODEL_CACHE = {}
_SKIN_SUBTYPE_CLF = None
_RISK_BY_AGE_CACHE = None
_CACHE_LOCK = threading.Lock()

AGE_BAND_MIDPOINTS = {
    "less than 40": 35,
    "40-49": 45,
    "50-59": 55,
    "60 or older": 65,
    "<40": 35,
    "40-49 ans": 45,
}


class LoginRequest(BaseModel):
    email: str
    password: str


class RegisterRequest(BaseModel):
    full_name: str
    email: str
    password: str
    role: str = "patient"


class PatientProfileUpdateRequest(BaseModel):
    full_name: str | None = None
    date_of_birth: str | None = None
    phone: str | None = None
    blood_group: str | None = None
    allergies: str | None = None
    emergency_contact: str | None = None


class DiagnosticResultCreateRequest(BaseModel):
    record_code: str | None = None
    patient_user_id: int | None = None
    patient_email: str | None = None
    patient_name: str = ""
    disease: str
    disease_label: str
    probability: float
    prediction: int
    risk_level: str
    factors: list[dict] = []
    inputs: dict = {}
    clinical_note: str = ""
    source: str = "api"


class TrainRequest(BaseModel):
    disease: str = "all"
    strategy: str = "auto"


class VerifyRequest(BaseModel):
    disease: str | None = None


class UserUpdateRequest(BaseModel):
    role: str | None = None
    is_active: bool | None = None


def reload_model_caches() -> None:
    global _RISK_BY_AGE_CACHE
    with _CACHE_LOCK:
        _MODEL_CACHE.clear()
        global _SKIN_SUBTYPE_CLF
        _SKIN_SUBTYPE_CLF = None
        _RISK_BY_AGE_CACHE = None
    for disease in DISEASES:
        try:
            load_model(disease)
        except HTTPException:
            continue
    compute_risk_by_age()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    auth_service.init_db()
    threading.Thread(target=reload_model_caches, daemon=True).start()
    model_admin.start_loop_scheduler(on_complete=reload_model_caches)
    yield


app = FastAPI(title="NeuroMed API", version="2.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
    allow_headers=["Content-Type", "X-CSRF-Token"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("X-Frame-Options", "DENY")
    return response


def _check_origin(request: Request) -> None:
    origin = request.headers.get("origin")
    if origin and origin not in ALLOWED_ORIGINS:
        raise HTTPException(403, "Origine non autorisée.")
    if not origin:
        referer = request.headers.get("referer")
        if referer:
            parsed = urlparse(referer)
            ref_origin = f"{parsed.scheme}://{parsed.netloc}"
            if ref_origin not in ALLOWED_ORIGINS:
                raise HTTPException(403, "Origine de requête non autorisée.")


def _set_session_cookie(response: Response, request: Request, token: str) -> None:
    response.set_cookie(
        key=auth_service.SESSION_COOKIE_NAME,
        value=token,
        max_age=auth_service.SESSION_TTL_SECONDS,
        httponly=True,
        samesite="lax",
        secure=request.url.scheme == "https",
        path="/",
    )


def get_current_session(request: Request) -> tuple[dict, dict]:
    token = request.cookies.get(auth_service.SESSION_COOKIE_NAME)
    payload = auth_service.decode_session_token(token)
    if not payload:
        raise HTTPException(401, "Authentification requise.")
    user = auth_service.get_user_by_id(int(payload["sub"]))
    if not user:
        raise HTTPException(401, "Session expirée ou compte désactivé.")
    return user, payload


def require_user(request: Request) -> dict:
    user, _ = get_current_session(request)
    return user


def require_csrf_user(request: Request) -> dict:
    _check_origin(request)
    user, payload = get_current_session(request)
    csrf_header = request.headers.get("x-csrf-token", "")
    expected_csrf = str(payload.get("csrf", ""))
    if not csrf_header or not hmac.compare_digest(csrf_header, expected_csrf):
        raise HTTPException(403, "Jeton CSRF invalide ou manquant.")
    return user


def require_clinician_or_admin(user: dict = Depends(require_user)) -> dict:
    if user.get("role") not in {"clinician", "admin"}:
        raise HTTPException(403, "Accès réservé aux cliniciens et administrateurs.")
    return user


def require_csrf_clinician_or_admin(user: dict = Depends(require_csrf_user)) -> dict:
    if user.get("role") not in {"clinician", "admin"}:
        raise HTTPException(403, "Accès réservé aux cliniciens et administrateurs.")
    return user


def require_admin(user: dict = Depends(require_user)) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(403, "Accès réservé aux administrateurs.")
    return user


def require_csrf_admin(user: dict = Depends(require_csrf_user)) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(403, "Accès réservé aux administrateurs.")
    return user


def risk_level(probability: float) -> str:
    if probability >= 0.68:
        return "Élevé"
    if probability >= 0.35:
        return "Modéré"
    return "Faible"


def model_paths(disease: str):
    if disease not in DISEASES:
        raise HTTPException(404, f"Maladie inconnue : {disease}")
    return (
        MODEL_DIR / f"{disease}.joblib",
        MODEL_DIR / f"{disease}_meta.json",
        REPORT_DIR / f"{disease}_metrics.json",
    )


def public_report(report: dict) -> dict:
    disease = report.get("disease")
    return {
        "disease": disease,
        "label": report.get("label") or DISEASES.get(disease, disease),
        "selected_strategy": report.get("selected_strategy", "stacking"),
        "selected_strategy_label": report.get("selected_strategy_label", "Stacking Ensemble"),
        "dataset_rows": report.get("dataset_rows_after_cleaning", report.get("dataset_rows")),
        "test_rows": report.get("test_rows"),
        "train_rows": report.get("train_rows"),
        "class_balance": report.get("class_balance"),
        "best_parameters": report.get("best_parameters", {}),
        "cv_accuracy": report.get("cv_accuracy"),
        "cv_roc_auc": report.get("cv_roc_auc"),
        "train_accuracy": report.get("train_accuracy"),
        "overfit_gap": report.get("overfit_gap"),
        "metrics": report.get("metrics_stacking", report.get("metrics", {})),
        "baseline_random_forest_metrics": report.get(
            "metrics_random_forest_baseline", report.get("baseline_random_forest_metrics")
        ),
        "strategy_benchmarks": report.get("strategy_benchmarks", []),
        "feature_importance": report.get("feature_importance", []),
    }


def load_model(disease: str):
    if disease not in _MODEL_CACHE:
        model_path, meta_path, _ = model_paths(disease)
        if not model_path.exists() or not meta_path.exists():
            raise HTTPException(503, f"Modèle {disease} non disponible")
        with _CACHE_LOCK:
            if disease not in _MODEL_CACHE:
                _MODEL_CACHE[disease] = (
                    joblib.load(model_path),
                    json.loads(meta_path.read_text(encoding="utf-8")),
                )
    return _MODEL_CACHE[disease]


def base_row(meta: dict, disease: str) -> dict:
    """Ligne de base : médiane pour le numérique, mode pour le catégoriel."""
    row = {}
    for name in meta["feature_order"]:
        column = meta.get("columns", {}).get(name, {})
        if column.get("type") == "numeric":
            row[name] = float(column.get("median") or 0)
        else:
            value = str(column.get("mode") or (column.get("values") or [""])[0])
            if disease == "heart":
                try:
                    value = float(value)
                except ValueError:
                    pass
            row[name] = value
    return row


def compute_risk_by_age() -> dict:
    global _RISK_BY_AGE_CACHE
    if _RISK_BY_AGE_CACHE is not None:
        return _RISK_BY_AGE_CACHE

    with _CACHE_LOCK:
        if _RISK_BY_AGE_CACHE is not None:
            return _RISK_BY_AGE_CACHE
        ages = list(range(30, 81, 5))
        diseases = {}
        for disease in DISEASES:
            model_path, meta_path, _ = model_paths(disease)
            if not model_path.exists() or not meta_path.exists():
                continue
            if disease not in _MODEL_CACHE:
                _MODEL_CACHE[disease] = (
                    joblib.load(model_path),
                    json.loads(meta_path.read_text(encoding="utf-8")),
                )
            model, meta = _MODEL_CACHE[disease]
            columns = meta.get("columns") or meta.get("profile") or {}
            age_key = "age" if "age" in columns else ("Age" if "Age" in columns else None)
            age_column = columns.get(age_key, {}) if age_key else {}
            feat_order = meta.get("feature_order") or meta.get("features") or []
            row = base_row(meta, disease)
            points = []
            if age_key and age_column.get("type") == "numeric":
                low = float(age_column.get("min") or min(ages))
                high = float(age_column.get("max") or max(ages))
                for age in ages:
                    if low <= age <= high:
                        sample = dict(row)
                        sample[age_key] = float(age)
                        frame = pd.DataFrame([[sample[n] for n in feat_order]], columns=feat_order)
                        prob = float(model.predict_proba(frame)[0, 1])
                        points.append({"age": age, "risk": round(prob * 100, 1)})
            elif age_key:
                for value in age_column.get("values", []):
                    age = AGE_BAND_MIDPOINTS.get(str(value).strip().lower())
                    if age is None or age not in ages:
                        continue
                    sample = dict(row)
                    sample[age_key] = str(value)
                    frame = pd.DataFrame([[sample[n] for n in feat_order]], columns=feat_order)
                    prob = float(model.predict_proba(frame)[0, 1])
                    points.append({"age": age, "risk": round(prob * 100, 1)})
            if points:
                diseases[disease] = {"label": DISEASES[disease], "points": points}
        _RISK_BY_AGE_CACHE = {"ages": ages, "diseases": diseases}
        return _RISK_BY_AGE_CACHE


@app.get("/health")
def health():
    return {
        "status": "ok",
        "models_available": {name: (MODEL_DIR / f"{name}.joblib").exists() for name in DISEASES},
    }


@app.post("/auth/login")
def login(body: LoginRequest, request: Request, response: Response):
    _check_origin(request)
    user = auth_service.authenticate_user(body.email, body.password)
    if not user:
        raise HTTPException(401, "Identifiants incorrects ou compte désactivé.")
    token, csrf_token = auth_service.create_session_token(user)
    _set_session_cookie(response, request, token)
    return {"user": user, "csrf_token": csrf_token}


@app.post("/auth/register", status_code=201)
def register(body: RegisterRequest, request: Request, response: Response):
    _check_origin(request)
    try:
        user = auth_service.register_user(body.full_name, body.email, body.password, body.role)
    except ValueError as err:
        raise HTTPException(422, str(err)) from err
    except FileExistsError as err:
        raise HTTPException(409, str(err)) from err
    token, csrf_token = auth_service.create_session_token(user)
    _set_session_cookie(response, request, token)
    return {"user": user, "csrf_token": csrf_token}


@app.post("/auth/logout")
def logout(request: Request, response: Response):
    _check_origin(request)
    response.delete_cookie(auth_service.SESSION_COOKIE_NAME, path="/")
    response.headers["Clear-Site-Data"] = '"cookies", "storage", "cache"'
    return {"ok": True}


@app.get("/auth/me")
def me(request: Request):
    user, payload = get_current_session(request)
    return {"user": user, "csrf_token": payload.get("csrf")}


@app.get("/patient/profile")
def patient_profile(user: dict = Depends(require_user)):
    return auth_service.get_patient_profile(user)


@app.patch("/patient/profile")
def update_my_patient_profile(body: PatientProfileUpdateRequest, user: dict = Depends(require_csrf_user)):
    try:
        return auth_service.update_patient_profile(int(user["id"]), body.model_dump())
    except ValueError as err:
        raise HTTPException(422, str(err)) from err


@app.get("/patients/directory")
def patients_directory(_user: dict = Depends(require_clinician_or_admin)):
    return {"patients": auth_service.list_patient_directory()}


@app.get("/results")
def list_results(_user: dict = Depends(require_clinician_or_admin)):
    return {"results": auth_service.list_diagnostic_results()}


@app.post("/results", status_code=201)
def create_result(body: DiagnosticResultCreateRequest, user: dict = Depends(require_csrf_clinician_or_admin)):
    result = auth_service.create_diagnostic_result(user, body.model_dump())
    return {"result": result}


@app.patch("/results/{result_id}/feedback")
def confirm_result_feedback(
    result_id: int,
    payload: dict,
    user: dict = Depends(require_csrf_clinician_or_admin),
):
    raw_label = payload.get("confirmed_label")
    if raw_label not in (0, 1):
        raise HTTPException(422, "confirmed_label doit être 0 ou 1.")
    note = payload.get("clinical_note")
    updated = auth_service.confirm_diagnostic_feedback(
        result_id,
        int(raw_label),
        user,
        clinical_note=str(note) if note is not None else None,
    )
    if not updated:
        raise HTTPException(404, "Dossier introuvable.")
    return {"result": updated, "feedback_counts": auth_service.get_feedback_counts()}


@app.get("/reports")
def list_reports(_user: dict = Depends(require_admin)):
    return {
        "diseases": [
            {
                "disease": name,
                "label": label,
                "trained": (REPORT_DIR / f"{name}_metrics.json").exists(),
            }
            for name, label in DISEASES.items()
        ]
    }


@app.get("/reports/summary")
def reports_summary(_user: dict = Depends(require_admin)):
    summary_path = REPORT_DIR / "paper_comparison_summary.json"
    if not summary_path.exists():
        return {"diseases": [], "variants": []}
    return json.loads(summary_path.read_text(encoding="utf-8"))


@app.get("/reports/{disease}")
def disease_report(disease: str, _user: dict = Depends(require_admin)):
    _, _, report_path = model_paths(disease)
    if not report_path.exists():
        raise HTTPException(503, f"Rapport {disease} non disponible. Lancez training/train_all.py.")
    return public_report(json.loads(report_path.read_text(encoding="utf-8")))


@app.get("/risk-by-age")
def risk_by_age(_user: dict = Depends(require_clinician_or_admin)):
    return compute_risk_by_age()


@app.get("/models/metrics")
def model_metrics(disease: str = "heart", _user: dict = Depends(require_admin)):
    return disease_report(disease, _user)


@app.post("/predict/heart")
def predict_heart(payload: dict, user: dict = Depends(require_csrf_clinician_or_admin)):
    started = time.perf_counter()
    model, meta = load_model("heart")
    try:
        features = meta["feature_order"]
        missing = [name for name in features if name not in payload]
        if missing:
            raise HTTPException(422, f"Champs requis manquants: {missing}")

        frame = pd.DataFrame([[payload[name] for name in features]], columns=features)
        probability = float(model.predict_proba(frame)[0, 1])
        prediction = int(model.predict(frame)[0])
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(422, f"Prédiction invalide: {type(error).__name__}: {error}") from error

    age = float(payload["age"])
    cholesterol = float(payload["chol"])
    pressure = float(payload["trestbps"])
    oldpeak = float(payload["oldpeak"])
    vessels = float(payload["ca"])

    factors = [
        {"name": "Âge du patient", "impact": max(0, round((age - 45) * 2.8)), "value": f"{age:g} ans"},
        {"name": "Cholestérol sérique", "impact": max(0, round((cholesterol - 200) * 0.1)), "value": f"{cholesterol:g} mg/dl"},
        {"name": "Tension artérielle", "impact": max(0, round((pressure - 120) * 0.22)), "value": f"{pressure:g} mmHg"},
        {"name": "Dépression ST", "impact": round(oldpeak * 28), "value": f"{oldpeak:g}"},
        {"name": "Vaisseaux colorés", "impact": round(vessels * 28), "value": str(int(vessels))},
    ]
    factors.sort(key=lambda item: item["impact"], reverse=True)

    level = risk_level(probability)
    auth_service.log_prediction(user, "heart", probability, prediction, level, (time.perf_counter() - started) * 1000)

    return {
        "prediction": prediction,
        "probability": probability,
        "risk_level": level,
        "factors": factors[:5],
        "source": "api",
    }


@app.post("/predict/neuro")
def predict_neuro(_payload: dict, _user: dict = Depends(require_csrf_clinician_or_admin)):
    raise HTTPException(503, "Modèle neurologique non entraîné")


@app.post("/predict/{disease}")
def predict_disease(disease: str, payload: dict, user: dict = Depends(require_csrf_clinician_or_admin)):
    if disease == "heart":
        return predict_heart(payload, user)
    if disease == "neuro":
        return predict_neuro(payload, user)

    started = time.perf_counter()
    model, meta = load_model(disease)
    lower_payload = {str(k).lower(): v for k, v in payload.items()}
    try:
        features = meta.get("feature_order") or meta.get("features") or []
        resolved = {}
        missing = []
        for name in features:
            if name in payload:
                resolved[name] = payload[name]
            elif name.lower() in lower_payload:
                resolved[name] = lower_payload[name.lower()]
            else:
                missing.append(name)
        if missing:
            raise HTTPException(422, f"Champs requis manquants: {missing}")
        frame = pd.DataFrame([[resolved[name] for name in features]], columns=features)
        probability = float(model.predict_proba(frame)[0, 1])
        prediction = int(model.predict(frame)[0])
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(422, f"Prédiction invalide: {type(error).__name__}: {error}") from error

    factors = []
    columns = meta.get("columns") or meta.get("profile") or {}
    for name in features:
        column = columns.get(name, {})
        value = resolved[name]
        if column.get("type") == "numeric":
            median = float(column.get("median") or 0)
            span = max(abs(float(column.get("max") or 0) - float(column.get("min") or 0)), 1)
            impact = round(min(40, abs(float(value) - median) / span * 40))
        else:
            impact = 18 if str(value).lower() != str(column.get("mode") or "").lower() else 4
        factors.append({"name": name, "impact": impact, "value": str(value)})
    factors.sort(key=lambda item: item["impact"], reverse=True)

    level = risk_level(probability)
    auth_service.log_prediction(user, disease, probability, prediction, level, (time.perf_counter() - started) * 1000)

    return {
        "prediction": prediction,
        "probability": probability,
        "risk_level": level,
        "factors": factors[:5],
        "source": "api",
    }


@app.get("/admin/overview")
def admin_overview(_admin: dict = Depends(require_admin)):
    return {
        "models": model_admin.build_model_diagnostics(),
        "training": model_admin.get_training_state(),
        "loop": model_admin.get_loop_status(),
        "strategies": [
            {"id": k, "label": v}
            for k, v in model_admin.train_all.STRATEGIES.items()
        ],
        "telemetry": auth_service.get_telemetry_summary(),
        "users": auth_service.list_users(),
    }


@app.get("/admin/loop")
def admin_loop_status(_admin: dict = Depends(require_admin)):
    return model_admin.get_loop_status()


@app.post("/admin/loop/config")
def admin_update_loop(payload: dict, _admin: dict = Depends(require_csrf_admin)):
    try:
        return model_admin.update_loop_settings(payload)
    except (ValueError, TypeError) as err:
        raise HTTPException(422, str(err)) from err


@app.post("/admin/loop/run", status_code=202)
def admin_run_loop_now(payload: dict, _admin: dict = Depends(require_csrf_admin)):
    try:
        state = model_admin.run_loop_cycle(
            target=payload.get("target") or "all",
            strategy=payload.get("strategy") or "auto",
            trigger="manual_loop",
            on_complete=reload_model_caches,
        )
        return {"training": state}
    except ValueError as err:
        raise HTTPException(422, str(err)) from err
    except RuntimeError as err:
        raise HTTPException(409, str(err)) from err


@app.post("/admin/feedback/sample", status_code=201)
def admin_add_feedback_sample(payload: dict, admin: dict = Depends(require_csrf_admin)):
    disease = str(payload.get("disease") or "")
    if disease not in DISEASES:
        raise HTTPException(422, f"Maladie inconnue : {disease}")
    features = payload.get("features")
    label = payload.get("label")
    if not isinstance(features, dict) or not features or label not in (0, 1):
        raise HTTPException(422, "Fournissez 'features' (dict) et 'label' (0 ou 1).")
    inserted = auth_service.ingest_training_samples(
        disease,
        [{"features": features, "label": int(label)}],
        source="manual",
        added_by=admin["full_name"],
    )
    return {"inserted": inserted, "loop": model_admin.get_loop_status()}


@app.post("/admin/feedback/upload-csv", status_code=201)
async def admin_upload_feedback_csv(
    disease: str = Form(...),
    file: UploadFile = File(...),
    admin: dict = Depends(require_csrf_admin),
):
    raw_bytes = await file.read()
    if not raw_bytes or len(raw_bytes) > 15 * 1024 * 1024:
        raise HTTPException(400, "Fichier CSV vide ou trop volumineux (max 15 Mo).")
    try:
        res = model_admin.ingest_csv_feedback(disease, raw_bytes, added_by=admin["full_name"])
    except ValueError as err:
        raise HTTPException(422, str(err)) from err
    except Exception as err:
        raise HTTPException(400, f"CSV invalide : {err}") from err
    return {**res, "loop": model_admin.get_loop_status()}


@app.post("/admin/models/verify")
def admin_verify_models(body: VerifyRequest, _admin: dict = Depends(require_csrf_admin)):
    try:
        results = model_admin.verify_models(body.disease, model_loader=load_model)
        return {"results": results}
    except FileNotFoundError as err:
        raise HTTPException(404, str(err)) from err
    except Exception as err:
        raise HTTPException(500, f"Échec de vérification : {err}") from err


@app.post("/admin/train", status_code=202)
def admin_start_training(body: TrainRequest, _admin: dict = Depends(require_csrf_admin)):
    try:
        state = model_admin.start_training(body.disease, body.strategy, on_complete=reload_model_caches)
        return {"training": state}
    except ValueError as err:
        raise HTTPException(422, str(err)) from err
    except RuntimeError as err:
        raise HTTPException(409, str(err)) from err


@app.get("/admin/train/status")
def admin_training_status(_admin: dict = Depends(require_admin)):
    return {"training": model_admin.get_training_state()}


@app.patch("/admin/users/{user_id}")
def admin_update_user(user_id: int, body: UserUpdateRequest, admin: dict = Depends(require_csrf_admin)):
    try:
        updated = auth_service.update_user_account(
            target_id=user_id,
            actor_id=int(admin["id"]),
            role=body.role,
            is_active=body.is_active,
        )
        return {"user": updated}
    except ValueError as err:
        raise HTTPException(422, str(err)) from err
    except LookupError as err:
        raise HTTPException(404, str(err)) from err


@app.post("/skin/predict-image")
async def predict_skin_image(
    file: UploadFile = File(...),
    user: dict = Depends(require_csrf_clinician_or_admin),
):
    raw_bytes = await file.read()
    if not raw_bytes or len(raw_bytes) > 12 * 1024 * 1024:
        raise HTTPException(400, "Fichier image invalide ou trop volumineux (max 12 Mo).")

    try:
        features_df, image_summary = extract_skin_features_from_bytes(raw_bytes)
    except Exception as exc:
        raise HTTPException(400, f"Impossible de décoder l'image : {exc}") from exc

    model, meta = load_model("skin")
    features = meta.get("feature_order") or meta.get("features") or []
    frame = features_df[features]

    global _SKIN_SUBTYPE_CLF
    with _CACHE_LOCK:
        subtypes_path = MODEL_DIR / "skin_subtypes.joblib"
        if _SKIN_SUBTYPE_CLF is None and subtypes_path.exists():
            _SKIN_SUBTYPE_CLF = joblib.load(subtypes_path)
        subtype_clf = _SKIN_SUBTYPE_CLF

    t0 = time.perf_counter()
    prob = float(model.predict_proba(frame)[0][1])
    latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    threshold = float(meta.get("decision_threshold") or 0.5)
    prediction = 1 if prob >= threshold else 0

    if prob >= 0.65:
        level = "Élevé"
    elif prob >= 0.35:
        level = "Modéré"
    else:
        level = "Faible"

    top_subtypes = []
    predicted_subtype = "mel" if prediction == 1 else "nv"
    if subtype_clf is not None:
        sub_probs = subtype_clf.predict_proba(frame)[0]
        sub_classes = list(subtype_clf.classes_)
        ranked_sub = sorted(zip(sub_classes, sub_probs), key=lambda item: float(item[1]), reverse=True)
        predicted_subtype = str(ranked_sub[0][0])
        for code, p_val in ranked_sub[:4]:
            info = SKIN_DX_INFO.get(str(code), {"name": str(code), "malignant": False, "severity": "Indéterminé"})
            top_subtypes.append(
                {
                    "code": str(code),
                    "name": info["name"],
                    "malignant": bool(info["malignant"]),
                    "probability": round(float(p_val), 4),
                }
            )

    profile = meta.get("profile", {})
    diffs = []
    for col in features:
        val = float(frame[col].iloc[0])
        col_prof = profile.get(col, {})
        med = float(col_prof.get("median", val))
        rng = max(abs(float(col_prof.get("max", 1.0)) - float(col_prof.get("min", 0.0))), 1e-4)
        z_delta = abs(val - med) / rng
        diffs.append((col, z_delta, val))
    diffs.sort(key=lambda item: item[1], reverse=True)

    top_factors = [
        {
            "name": SKIN_FEATURE_LABELS.get(col, col),
            "impact": min(99, max(8, round(delta * 100))),
            "value": f"{val:.3f}",
        }
        for col, delta, val in diffs[:5]
    ]

    subtype_info = SKIN_DX_INFO.get(predicted_subtype, {"name": predicted_subtype, "severity": level})
    auth_service.log_prediction(user, "skin", prob, prediction, level, latency_ms)

    return {
        "disease": "skin",
        "label": DISEASES["skin"],
        "module": "Dermatologie",
        "probability": round(prob, 4),
        "prediction": prediction,
        "risk_level": level,
        "predicted_subtype": predicted_subtype,
        "predicted_subtype_name": subtype_info["name"],
        "severity": subtype_info["severity"],
        "top_subtypes": top_subtypes,
        "image_summary": image_summary,
        "extracted_features": {col: round(float(frame[col].iloc[0]), 6) for col in features},
        "top_factors": top_factors,
        "summary": (
            f"Analyse dermatoscopique ({image_summary['width']}×{image_summary['height']} px) · "
            f"Profil visuel proche : {subtype_info['name']} · Risque malin estimé à {round(prob * 100)}%"
        ),
    }


@app.get("/chat/status")
def chat_status(_user: dict = Depends(require_user)):
    return chat_service.get_gemini_status()


@app.post("/chat/config")
def chat_config(payload: dict, _user: dict = Depends(require_csrf_admin)):
    api_key = str(payload.get("api_key") or "")
    return chat_service.save_gemini_key(api_key)


@app.delete("/chat/config")
def chat_clear_config(_user: dict = Depends(require_csrf_admin)):
    return chat_service.clear_gemini_key()


@app.post("/chat")
def chat_endpoint(payload: dict, user: dict = Depends(require_csrf_user)):
    return chat_service.ask_gemini(
        message=str(payload.get("message") or ""),
        history=payload.get("history") if isinstance(payload.get("history"), list) else [],
        model_name=str(payload.get("model") or chat_service.DEFAULT_GEMINI_MODEL),
        user_role=user["role"],
        override_api_key=str(payload.get("api_key") or "") or None,
        clinical_context=str(payload.get("context") or "") or None,
    )


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
