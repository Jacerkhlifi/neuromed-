"""Gemini Pro medical assistant integration for NeuroMed."""
from __future__ import annotations

import os
from pathlib import Path

from fastapi import HTTPException
from google import genai
from google.genai import types

ROOT = Path(__file__).resolve().parent
KEY_FILE = ROOT / "data" / ".gemini_key"

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
ALLOWED_GEMINI_MODELS = ("gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.8-flash", "gemini-3.6-flash")


def _read_saved_key() -> str:
    env_key = (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip()
    if env_key:
        return env_key
    if KEY_FILE.exists():
        return KEY_FILE.read_text(encoding="utf-8").strip()
    return ""


def get_gemini_status() -> dict:
    key = _read_saved_key()
    env_configured = bool((os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip())
    return {
        "configured": bool(key),
        "source": "env" if env_configured else ("saved_file" if key else "none"),
        "key_hint": f"...{key[-4:]}" if len(key) >= 4 else "",
        "default_model": DEFAULT_GEMINI_MODEL,
        "available_models": list(ALLOWED_GEMINI_MODELS),
    }


def save_gemini_key(api_key: str) -> dict:
    cleaned = api_key.strip()
    if len(cleaned) < 20:
        raise HTTPException(400, "Clé API Gemini invalide (trop courte).")
    KEY_FILE.parent.mkdir(parents=True, exist_ok=True)
    KEY_FILE.write_text(cleaned, encoding="utf-8")
    return get_gemini_status()


def clear_gemini_key() -> dict:
    if KEY_FILE.exists():
        KEY_FILE.unlink()
    return get_gemini_status()


def _system_instruction(role: str) -> str:
    role_rule = (
        "L'utilisateur actuel est un administrateur IA : tu peux discuter des architectures d'ensemble (Bagging, Boosting, Stacking) sans inventer de scores."
        if role == "admin"
        else "RÈGLE STRICTE : L'utilisateur est un clinicien ou patient. Ne cite JAMAIS de pourcentages d'accuracy, ROC-AUC, F1, AUPRC ou matrices de confusion des modèles internes."
    )
    return (
        "Tu es l'assistant médical intelligent NeuroMed AI (propulsé par Gemini Pro). "
        "Tu aides les utilisateurs dans l'analyse des facteurs cliniques pour la cardiologie, le diabète, "
        "la néphrologie (maladie rénale chronique), l'hépatologie et le dépistage dermatoscopique des lésions cutanées (critères ABCDE). "
        "Réponds de façon claire, structurée, empathique et factuelle en français (ou dans la langue de la question). "
        "Rappelle toujours avec mesure que NeuroMed est un outil d'aide au dépistage qui ne remplace pas un avis médical ou dermatologique en personne, "
        "et conseille de consulter rapidement en cas de signes d'alerte. "
        + role_rule
    )


def ask_gemini(
    *,
    message: str,
    history: list[dict] | None = None,
    model_name: str | None = None,
    user_role: str = "clinician",
    override_api_key: str | None = None,
    clinical_context: str | None = None,
) -> dict:
    text = (message or "").strip()
    if not text:
        raise HTTPException(400, "Le message ne peut pas être vide.")

    api_key = (override_api_key or "").strip() or _read_saved_key()
    if not api_key:
        raise HTTPException(
            503,
            "Aucune clé API Gemini configurée. Ajoutez GEMINI_API_KEY ou enregistrez votre clé Gemini Pro dans l'assistant / Paramètres.",
        )

    chosen_model = model_name if model_name in ALLOWED_GEMINI_MODELS else DEFAULT_GEMINI_MODEL
    fallback_chain = [chosen_model] + [m for m in ALLOWED_GEMINI_MODELS if m != chosen_model]

    contents: list[types.Content] = []
    for item in (history or [])[-12:]:
        role = "model" if item.get("role") in ("assistant", "model") else "user"
        msg_text = str(item.get("content") or "").strip()
        if msg_text:
            contents.append(types.Content(role=role, parts=[types.Part.from_text(text=msg_text)]))

    prompt_text = text
    if clinical_context:
        prompt_text = f"Contexte page/écran NeuroMed : {clinical_context.strip()}\n\nQuestion utilisateur : {text}"
    contents.append(types.Content(role="user", parts=[types.Part.from_text(text=prompt_text)]))

    last_exc: Exception | None = None
    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(retry_options=types.HttpRetryOptions(attempts=1)),
    )
    for candidate_model in fallback_chain:
        try:
            response = client.models.generate_content(
                model=candidate_model,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=_system_instruction(user_role),
                    temperature=0.35,
                    max_output_tokens=4096,
                ),
            )
            reply = (response.text or "").strip()
            if not reply:
                reply = "Je n'ai pas pu générer de réponse pour cette requête. Reformulez votre question clinique."
            return {
                "reply": reply,
                "model": candidate_model,
            }
        except Exception as exc:
            last_exc = exc
            err_msg = str(exc)
            if "404" in err_msg or "503" in err_msg or "UNAVAILABLE" in err_msg or "NOT_FOUND" in err_msg:
                continue
            break

    err = str(last_exc or "Erreur inconnue")
    if "API_KEY_INVALID" in err or "401" in err or "403" in err:
        raise HTTPException(401, "Clé API Gemini invalide ou non autorisée pour ce modèle.") from last_exc
    if "RESOURCE_EXHAUSTED" in err or "429" in err:
        raise HTTPException(429, "Quota Gemini dépassé momentanément. Réessayez dans quelques instants.") from last_exc
    raise HTTPException(502, f"Erreur Gemini API : {err[:240]}") from last_exc
