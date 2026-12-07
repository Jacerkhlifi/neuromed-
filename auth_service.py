"""Authentication, SQLite user store, CSRF helpers, and prediction telemetry for NeuroMed."""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
DB_PATH = DATA_DIR / "neuromed.db"
SECRET_PATH = DATA_DIR / ".session_secret"

SESSION_COOKIE_NAME = "neuromed_session"
SESSION_TTL_SECONDS = 60 * 60 * 12  # 12 hours

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PASSWORD_RE = re.compile(r"^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[\W_]).{8,}$")


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _load_secret() -> bytes:
    env_secret = os.environ.get("NEUROMED_SESSION_SECRET")
    if env_secret:
        return env_secret.encode("utf-8")
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if SECRET_PATH.exists():
        secret = SECRET_PATH.read_text(encoding="utf-8").strip()
        if len(secret) >= 32:
            return secret.encode("utf-8")
    secret = secrets.token_hex(32)
    SECRET_PATH.write_text(secret, encoding="utf-8")
    return secret.encode("utf-8")


_SESSION_SECRET = _load_secret()


@contextmanager
def get_conn():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=15, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
    return "scrypt$%s$%s" % (
        base64.urlsafe_b64encode(salt).decode("ascii"),
        base64.urlsafe_b64encode(digest).decode("ascii"),
    )


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, salt_b64, digest_b64 = stored_hash.split("$", 2)
        if algo != "scrypt":
            return False
        salt = base64.urlsafe_b64decode(salt_b64.encode("ascii"))
        expected = base64.urlsafe_b64decode(digest_b64.encode("ascii"))
        actual = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=len(expected))
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode((data + padding).encode("ascii"))


def create_session_token(user: dict) -> tuple[str, str]:
    csrf_token = secrets.token_urlsafe(24)
    payload = {
        "sub": int(user["id"]),
        "email": user["email"],
        "role": user["role"],
        "csrf": csrf_token,
        "exp": int(time.time()) + SESSION_TTL_SECONDS,
    }
    encoded = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signature = hmac.new(_SESSION_SECRET, encoded.encode("ascii"), hashlib.sha256).digest()
    return f"{encoded}.{_b64url_encode(signature)}", csrf_token


def decode_session_token(token: str | None) -> dict | None:
    if not token or "." not in token:
        return None
    try:
        encoded, sig_b64 = token.split(".", 1)
        expected_sig = hmac.new(_SESSION_SECRET, encoded.encode("ascii"), hashlib.sha256).digest()
        provided_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, provided_sig):
            return None
        payload = json.loads(_b64url_decode(encoded).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def public_user(row: sqlite3.Row | dict) -> dict:
    return {
        "id": int(row["id"]),
        "full_name": row["full_name"],
        "email": row["email"],
        "role": row["role"],
        "is_active": bool(row["is_active"]),
        "created_at": row["created_at"],
        "last_login_at": row["last_login_at"],
    }


def _seed_user(conn: sqlite3.Connection, full_name: str, email: str, password: str, role: str) -> None:
    existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
    if existing:
        return
    conn.execute(
        """
        INSERT INTO users (full_name, email, password_hash, role, is_active, created_at)
        VALUES (?, ?, ?, ?, 1, ?)
        """,
        (full_name, email, hash_password(password), role, utc_now_iso()),
    )


def _migrate_users_table_if_needed(conn: sqlite3.Connection) -> None:
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'"
    ).fetchone()
    if row and "'patient'" not in (row["sql"] or ""):
        conn.execute("ALTER TABLE users RENAME TO users_legacy")
        conn.execute(
            """
            CREATE TABLE users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('patient', 'clinician', 'admin')),
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                last_login_at TEXT
            )
            """
        )
        conn.execute(
            """
            INSERT INTO users (id, full_name, email, password_hash, role, is_active, created_at, last_login_at)
            SELECT id, full_name, email, password_hash, role, is_active, created_at, last_login_at
            FROM users_legacy
            """
        )
        conn.execute("DROP TABLE users_legacy")


def _seed_patient_samples(conn: sqlite3.Connection) -> None:
    patient = conn.execute("SELECT * FROM users WHERE email = ?", ("patient@neuromed.local",)).fetchone()
    if not patient:
        return
    pid = int(patient["id"])
    now = utc_now_iso()
    conn.execute(
        """
        INSERT OR IGNORE INTO patient_profiles (
            user_id, date_of_birth, phone, blood_group, allergies, emergency_contact, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (pid, "1984-05-14", "+33 6 48 92 10 34", "O+", "Pénicilline", "Karim Mansouri (+33 6 12 34 56 78)", now),
    )
    existing_count = conn.execute(
        "SELECT COUNT(*) FROM diagnostic_results WHERE patient_user_id = ?", (pid,)
    ).fetchone()[0]
    if existing_count == 0:
        clinician = conn.execute("SELECT id, full_name FROM users WHERE role = 'clinician' ORDER BY id ASC LIMIT 1").fetchone()
        actor_id = int(clinician["id"]) if clinician else pid
        actor_name = clinician["full_name"] if clinician else "Dr. Claire Martin"
        samples = [
            (
                "NM-2026-8101",
                pid,
                patient["email"],
                patient["full_name"],
                actor_id,
                actor_name,
                "heart",
                "Cardiologie",
                0.24,
                0,
                "Faible",
                json.dumps([
                    {"name": "Âge du patient", "impact": 8, "value": "42 ans"},
                    {"name": "Tension artérielle", "impact": 6, "value": "118 mmHg"},
                    {"name": "Cholestérol sérique", "impact": 5, "value": "188 mg/dl"},
                ], ensure_ascii=False),
                json.dumps({"age": 42, "trestbps": 118, "chol": 188, "thalach": 168, "oldpeak": 0.4, "ca": 0}, ensure_ascii=False),
                "Bilan cardiologique préventif rassurant. Poursuite de l'activité physique régulière.",
                "api",
                "2026-12-01T09:30:00+00:00",
            ),
            (
                "NM-2026-8102",
                pid,
                patient["email"],
                patient["full_name"],
                actor_id,
                actor_name,
                "diabetes",
                "Diabète",
                0.42,
                0,
                "Modéré",
                json.dumps([
                    {"name": "IMC (bmi)", "impact": 18, "value": "27.4"},
                    {"name": "Sommeil", "impact": 10, "value": "6 h"},
                    {"name": "Antécédent familial", "impact": 14, "value": "Oui"},
                ], ensure_ascii=False),
                json.dumps({"bmi": 27.4, "sleep": 6, "soundsleep": 4, "age": "40-49", "family_diabetes": "yes"}, ensure_ascii=False),
                "Surveillance glycémique à jeun recommandée dans 6 mois et suivi nutritionnel.",
                "api",
                "2026-12-04T14:15:00+00:00",
            ),
        ]
        conn.executemany(
            """
            INSERT INTO diagnostic_results (
                record_code, patient_user_id, patient_email, patient_name,
                created_by_user_id, created_by_name, disease, disease_label,
                probability, prediction, risk_level, factors_json, inputs_json,
                clinical_note, source, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            samples,
        )


def init_db() -> None:
    with get_conn() as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        _migrate_users_table_if_needed(conn)
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('patient', 'clinician', 'admin')),
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                last_login_at TEXT
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS patient_profiles (
                user_id INTEGER PRIMARY KEY,
                date_of_birth TEXT NOT NULL DEFAULT '',
                phone TEXT NOT NULL DEFAULT '',
                blood_group TEXT NOT NULL DEFAULT '',
                allergies TEXT NOT NULL DEFAULT '',
                emergency_contact TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS diagnostic_results (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                record_code TEXT NOT NULL,
                patient_user_id INTEGER,
                patient_email TEXT NOT NULL DEFAULT '',
                patient_name TEXT NOT NULL,
                created_by_user_id INTEGER NOT NULL,
                created_by_name TEXT NOT NULL,
                disease TEXT NOT NULL,
                disease_label TEXT NOT NULL,
                probability REAL NOT NULL,
                prediction INTEGER NOT NULL,
                risk_level TEXT NOT NULL,
                factors_json TEXT NOT NULL,
                inputs_json TEXT NOT NULL,
                clinical_note TEXT NOT NULL DEFAULT '',
                source TEXT NOT NULL DEFAULT 'api',
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS prediction_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER,
                user_email TEXT NOT NULL,
                disease TEXT NOT NULL,
                probability REAL NOT NULL,
                prediction INTEGER NOT NULL,
                risk_level TEXT NOT NULL,
                latency_ms REAL NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS model_verifications (
                disease TEXT PRIMARY KEY,
                status TEXT NOT NULL,
                accuracy REAL NOT NULL,
                precision REAL NOT NULL,
                recall REAL NOT NULL,
                f1_score REAL NOT NULL,
                roc_auc REAL NOT NULL,
                auprc REAL NOT NULL,
                test_rows INTEGER NOT NULL,
                latency_ms REAL NOT NULL,
                matches_report INTEGER NOT NULL,
                notes TEXT NOT NULL,
                verified_at TEXT NOT NULL
            )
            """
        )
        # Safe migrations for continuous-learning ground-truth feedback
        diag_cols = {r[1] for r in conn.execute("PRAGMA table_info(diagnostic_results)").fetchall()}
        if "confirmed_label" not in diag_cols:
            conn.execute("ALTER TABLE diagnostic_results ADD COLUMN confirmed_label INTEGER")
        if "confirmed_by" not in diag_cols:
            conn.execute("ALTER TABLE diagnostic_results ADD COLUMN confirmed_by TEXT NOT NULL DEFAULT ''")
        if "confirmed_at" not in diag_cols:
            conn.execute("ALTER TABLE diagnostic_results ADD COLUMN confirmed_at TEXT NOT NULL DEFAULT ''")

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS training_samples (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                disease TEXT NOT NULL,
                source_ref TEXT NOT NULL DEFAULT '',
                features_json TEXT NOT NULL,
                label INTEGER NOT NULL CHECK (label IN (0, 1)),
                source TEXT NOT NULL DEFAULT 'clinical_feedback',
                added_by TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS idx_training_samples_source_ref
            ON training_samples(disease, source_ref)
            WHERE source_ref != ''
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS loop_config (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                enabled INTEGER NOT NULL DEFAULT 0,
                interval_minutes INTEGER NOT NULL DEFAULT 15,
                min_new_samples INTEGER NOT NULL DEFAULT 5,
                auto_promote INTEGER NOT NULL DEFAULT 1,
                target TEXT NOT NULL DEFAULT 'all',
                strategy TEXT NOT NULL DEFAULT 'auto',
                consumed_counts_json TEXT NOT NULL DEFAULT '{}',
                last_tick_at TEXT NOT NULL DEFAULT '',
                next_tick_at TEXT NOT NULL DEFAULT '',
                total_cycles INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            INSERT OR IGNORE INTO loop_config (id, enabled, interval_minutes, min_new_samples, auto_promote, target, strategy, updated_at)
            VALUES (1, 0, 15, 5, 1, 'all', 'auto', ?)
            """,
            (utc_now_iso(),),
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS training_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                disease TEXT NOT NULL,
                trigger TEXT NOT NULL DEFAULT 'manual',
                strategy TEXT NOT NULL,
                base_rows INTEGER NOT NULL DEFAULT 0,
                feedback_rows INTEGER NOT NULL DEFAULT 0,
                total_rows INTEGER NOT NULL DEFAULT 0,
                prev_auc REAL,
                new_auc REAL NOT NULL,
                new_accuracy REAL NOT NULL,
                delta_auc REAL NOT NULL DEFAULT 0.0,
                overfit_gap REAL NOT NULL DEFAULT 0.0,
                promoted INTEGER NOT NULL DEFAULT 1,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            )
            """
        )
        admin_pw = os.environ.get("NEUROMED_ADMIN_PASSWORD", "Admin@NeuroMed2026!")
        clinician_pw = os.environ.get("NEUROMED_CLINICIAN_PASSWORD", "Clinician@2026!")
        patient_pw = os.environ.get("NEUROMED_PATIENT_PASSWORD", "Patient@2026!")
        _seed_user(conn, "Administrateur NeuroMed", "admin@neuromed.local", admin_pw, "admin")
        _seed_user(conn, "Dr. Claire Martin", "clinician@neuromed.local", clinician_pw, "clinician")
        _seed_user(conn, "Yasmine Mansouri", "patient@neuromed.local", patient_pw, "patient")
        _seed_patient_samples(conn)


def validate_registration(full_name: str, email: str, password: str) -> tuple[str, str]:
    clean_name = " ".join((full_name or "").split()).strip()
    if len(clean_name) < 2 or len(clean_name) > 100:
        raise ValueError("Le nom complet doit contenir entre 2 et 100 caractères.")
    clean_email = (email or "").strip().lower()
    if not EMAIL_RE.match(clean_email) or len(clean_email) > 160:
        raise ValueError("Adresse e-mail invalide.")
    if not PASSWORD_RE.match(password or ""):
        raise ValueError(
            "Le mot de passe doit contenir au moins 8 caractères, une majuscule, une minuscule, un chiffre et un caractère spécial."
        )
    return clean_name, clean_email


def register_user(full_name: str, email: str, password: str, role: str = "patient") -> dict:
    clean_name, clean_email = validate_registration(full_name, email, password)
    safe_role = role if role in {"patient", "clinician"} else "patient"
    now = utc_now_iso()
    with get_conn() as conn:
        existing = conn.execute("SELECT id FROM users WHERE email = ?", (clean_email,)).fetchone()
        if existing:
            raise FileExistsError("Un compte existe déjà avec cette adresse e-mail.")
        cursor = conn.execute(
            """
            INSERT INTO users (full_name, email, password_hash, role, is_active, created_at, last_login_at)
            VALUES (?, ?, ?, ?, 1, ?, ?)
            """,
            (clean_name, clean_email, hash_password(password), safe_role, now, now),
        )
        new_id = int(cursor.lastrowid)
        if safe_role == "patient":
            conn.execute(
                "INSERT OR IGNORE INTO patient_profiles (user_id, updated_at) VALUES (?, ?)",
                (new_id, now),
            )
        row = conn.execute("SELECT * FROM users WHERE id = ?", (new_id,)).fetchone()
        return public_user(row)


def authenticate_user(email: str, password: str) -> dict | None:
    clean_email = (email or "").strip().lower()
    if not clean_email or not password:
        return None
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (clean_email,)).fetchone()
        if not row or not bool(row["is_active"]):
            return None
        if not verify_password(password, row["password_hash"]):
            return None
        now = utc_now_iso()
        conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (now, row["id"]))
        updated = conn.execute("SELECT * FROM users WHERE id = ?", (row["id"],)).fetchone()
        return public_user(updated)


def get_user_by_id(user_id: int) -> dict | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row or not bool(row["is_active"]):
            return None
        return public_user(row)


def list_users() -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM users ORDER BY id ASC").fetchall()
        return [public_user(row) for row in rows]


def update_user_account(target_id: int, actor_id: int, role: str | None = None, is_active: bool | None = None) -> dict:
    if target_id == actor_id and ((role is not None and role != "admin") or is_active is False):
        raise ValueError("Vous ne pouvez pas rétrograder ou désactiver votre propre compte administrateur.")
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (target_id,)).fetchone()
        if not row:
            raise LookupError("Utilisateur introuvable.")
        new_role = role if role in {"patient", "clinician", "admin"} else row["role"]
        new_active = int(is_active) if is_active is not None else int(row["is_active"])
        conn.execute(
            "UPDATE users SET role = ?, is_active = ? WHERE id = ?",
            (new_role, new_active, target_id),
        )
        if new_role == "patient":
            conn.execute(
                "INSERT OR IGNORE INTO patient_profiles (user_id, updated_at) VALUES (?, ?)",
                (target_id, utc_now_iso()),
            )
        updated = conn.execute("SELECT * FROM users WHERE id = ?", (target_id,)).fetchone()
        return public_user(updated)


def log_prediction(
    user: dict,
    disease: str,
    probability: float,
    prediction: int,
    risk_level: str,
    latency_ms: float,
) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO prediction_logs (user_id, user_email, disease, probability, prediction, risk_level, latency_ms, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                int(user["id"]),
                user["email"],
                disease,
                float(probability),
                int(prediction),
                risk_level,
                round(float(latency_ms), 2),
                utc_now_iso(),
            ),
        )


def get_telemetry_summary(limit: int = 12) -> dict:
    with get_conn() as conn:
        agg_rows = conn.execute(
            """
            SELECT disease,
                   COUNT(*) AS total_calls,
                   ROUND(AVG(latency_ms), 2) AS avg_latency_ms,
                   SUM(CASE WHEN risk_level = 'Élevé' THEN 1 ELSE 0 END) AS high_risk_calls,
                   MAX(created_at) AS last_called_at
            FROM prediction_logs
            GROUP BY disease
            """
        ).fetchall()
        by_disease = {
            row["disease"]: {
                "total_calls": int(row["total_calls"]),
                "avg_latency_ms": float(row["avg_latency_ms"] or 0.0),
                "high_risk_calls": int(row["high_risk_calls"] or 0),
                "last_called_at": row["last_called_at"],
            }
            for row in agg_rows
        }
        recent_rows = conn.execute(
            """
            SELECT id, user_email, disease, probability, prediction, risk_level, latency_ms, created_at
            FROM prediction_logs
            ORDER BY id DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
        recent = [dict(row) for row in recent_rows]
        return {"by_disease": by_disease, "recent": recent}


def save_model_verification(result: dict) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO model_verifications (
                disease, status, accuracy, precision, recall, f1_score,
                roc_auc, auprc, test_rows, latency_ms, matches_report, notes, verified_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(disease) DO UPDATE SET
                status = excluded.status,
                accuracy = excluded.accuracy,
                precision = excluded.precision,
                recall = excluded.recall,
                f1_score = excluded.f1_score,
                roc_auc = excluded.roc_auc,
                auprc = excluded.auprc,
                test_rows = excluded.test_rows,
                latency_ms = excluded.latency_ms,
                matches_report = excluded.matches_report,
                notes = excluded.notes,
                verified_at = excluded.verified_at
            """,
            (
                result["disease"],
                result["status"],
                float(result["accuracy"]),
                float(result["precision"]),
                float(result["recall"]),
                float(result["f1_score"]),
                float(result["roc_auc"]),
                float(result["auprc"]),
                int(result["test_rows"]),
                float(result["latency_ms"]),
                int(bool(result["matches_report"])),
                result["notes"],
                result["verified_at"],
            ),
        )


def get_model_verifications() -> dict[str, dict]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM model_verifications").fetchall()
        out = {}
        for row in rows:
            item = dict(row)
            item["matches_report"] = bool(item["matches_report"])
            out[item["disease"]] = item
        return out


def _serialize_result(row: sqlite3.Row) -> dict:
    item = dict(row)
    item["factors"] = json.loads(item.pop("factors_json", "[]") or "[]")
    item["inputs"] = json.loads(item.pop("inputs_json", "{}") or "{}")
    return item


def get_patient_profile(user: dict) -> dict:
    uid = int(user["id"])
    now = utc_now_iso()
    with get_conn() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO patient_profiles (user_id, updated_at) VALUES (?, ?)",
            (uid, now),
        )
        prof_row = conn.execute(
            "SELECT * FROM patient_profiles WHERE user_id = ?", (uid,)
        ).fetchone()
        result_rows = conn.execute(
            """
            SELECT * FROM diagnostic_results
            WHERE patient_user_id = ? OR LOWER(patient_email) = LOWER(?)
            ORDER BY created_at DESC, id DESC
            """,
            (uid, user["email"]),
        ).fetchall()
        return {
            "user": user,
            "profile": dict(prof_row),
            "results": [_serialize_result(r) for r in result_rows],
        }


def update_patient_profile(user_id: int, updates: dict) -> dict:
    now = utc_now_iso()
    with get_conn() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO patient_profiles (user_id, updated_at) VALUES (?, ?)",
            (user_id, now),
        )
        full_name = updates.get("full_name")
        if full_name is not None:
            clean_name = " ".join(str(full_name).split()).strip()
            if len(clean_name) < 2 or len(clean_name) > 100:
                raise ValueError("Le nom complet doit contenir entre 2 et 100 caractères.")
            conn.execute("UPDATE users SET full_name = ? WHERE id = ?", (clean_name, user_id))

        current = dict(conn.execute("SELECT * FROM patient_profiles WHERE user_id = ?", (user_id,)).fetchone())
        dob = str(updates["date_of_birth"]).strip()[:20] if updates.get("date_of_birth") is not None else current["date_of_birth"]
        phone = str(updates["phone"]).strip()[:40] if updates.get("phone") is not None else current["phone"]
        blood = str(updates["blood_group"]).strip()[:10] if updates.get("blood_group") is not None else current["blood_group"]
        allergies = str(updates["allergies"]).strip()[:300] if updates.get("allergies") is not None else current["allergies"]
        emergency = str(updates["emergency_contact"]).strip()[:160] if updates.get("emergency_contact") is not None else current["emergency_contact"]

        conn.execute(
            """
            UPDATE patient_profiles
            SET date_of_birth = ?, phone = ?, blood_group = ?, allergies = ?, emergency_contact = ?, updated_at = ?
            WHERE user_id = ?
            """,
            (dob, phone, blood, allergies, emergency, now, user_id),
        )
        user_row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        updated_user = public_user(user_row)
    return get_patient_profile(updated_user)


def list_patient_directory() -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT u.id, u.full_name, u.email, p.date_of_birth, p.blood_group
            FROM users u
            LEFT JOIN patient_profiles p ON p.user_id = u.id
            WHERE u.role = 'patient' AND u.is_active = 1
            ORDER BY u.full_name ASC
            """
        ).fetchall()
        return [dict(r) for r in rows]


def create_diagnostic_result(actor: dict, payload: dict) -> dict:
    now = utc_now_iso()
    with get_conn() as conn:
        patient_user_id = payload.get("patient_user_id")
        patient_email = str(payload.get("patient_email") or "").strip().lower()
        patient_name = str(payload.get("patient_name") or "").strip()

        if patient_user_id is not None:
            prow = conn.execute(
                "SELECT id, full_name, email FROM users WHERE id = ?", (int(patient_user_id),)
            ).fetchone()
            if prow:
                patient_user_id = int(prow["id"])
                patient_email = prow["email"]
                if not patient_name:
                    patient_name = prow["full_name"]

        if not patient_name:
            patient_name = "Patient Anonyme"

        record_code = str(payload.get("record_code") or f"NM-{now[:4]}-{secrets.randbelow(9000) + 1000}")
        cursor = conn.execute(
            """
            INSERT INTO diagnostic_results (
                record_code, patient_user_id, patient_email, patient_name,
                created_by_user_id, created_by_name, disease, disease_label,
                probability, prediction, risk_level, factors_json, inputs_json,
                clinical_note, source, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                record_code,
                patient_user_id,
                patient_email,
                patient_name,
                int(actor["id"]),
                actor["full_name"],
                str(payload["disease"]),
                str(payload["disease_label"]),
                float(payload["probability"]),
                int(payload["prediction"]),
                str(payload["risk_level"]),
                json.dumps(payload.get("factors") or [], ensure_ascii=False),
                json.dumps(payload.get("inputs") or {}, ensure_ascii=False),
                str(payload.get("clinical_note") or "").strip()[:600],
                str(payload.get("source") or "api"),
                now,
            ),
        )
        row = conn.execute("SELECT * FROM diagnostic_results WHERE id = ?", (cursor.lastrowid,)).fetchone()
        return _serialize_result(row)


def list_diagnostic_results(limit: int = 100) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM diagnostic_results ORDER BY created_at DESC, id DESC LIMIT ?",
            (limit,),
        ).fetchall()
        return [_serialize_result(r) for r in rows]


def confirm_diagnostic_feedback(
    record_id: int,
    confirmed_label: int,
    actor: dict,
    clinical_note: str | None = None,
) -> dict | None:
    if confirmed_label not in (0, 1):
        raise ValueError("confirmed_label doit être 0 (Négatif) ou 1 (Positif).")
    now = utc_now_iso()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM diagnostic_results WHERE id = ?", (int(record_id),)).fetchone()
        if not row:
            return None
        note = clinical_note.strip()[:600] if clinical_note is not None else row["clinical_note"]
        conn.execute(
            """
            UPDATE diagnostic_results
            SET confirmed_label = ?, confirmed_by = ?, confirmed_at = ?, clinical_note = ?
            WHERE id = ?
            """,
            (int(confirmed_label), actor["full_name"], now, note, int(record_id)),
        )
        inputs = json.loads(row["inputs_json"] or "{}")
        if inputs:
            source_ref = f"diagnostic:{int(record_id)}"
            conn.execute(
                """
                INSERT INTO training_samples (disease, source_ref, features_json, label, source, added_by, created_at)
                VALUES (?, ?, ?, ?, 'clinical_feedback', ?, ?)
                ON CONFLICT(disease, source_ref) WHERE source_ref != ''
                DO UPDATE SET label = excluded.label, features_json = excluded.features_json,
                              added_by = excluded.added_by, created_at = excluded.created_at
                """,
                (
                    row["disease"],
                    source_ref,
                    json.dumps(inputs, ensure_ascii=False),
                    int(confirmed_label),
                    actor["full_name"],
                    now,
                ),
            )
        updated = conn.execute("SELECT * FROM diagnostic_results WHERE id = ?", (int(record_id),)).fetchone()
        return _serialize_result(updated)


def ingest_training_samples(
    disease: str,
    samples: list[dict],
    *,
    source: str = "csv_upload",
    added_by: str = "",
) -> int:
    now = utc_now_iso()
    inserted = 0
    with get_conn() as conn:
        for item in samples:
            features = item.get("features") or {}
            label = item.get("label")
            if not features or label not in (0, 1):
                continue
            conn.execute(
                """
                INSERT INTO training_samples (disease, source_ref, features_json, label, source, added_by, created_at)
                VALUES (?, '', ?, ?, ?, ?, ?)
                """,
                (
                    disease,
                    json.dumps(features, ensure_ascii=False),
                    int(label),
                    source,
                    added_by,
                    now,
                ),
            )
            inserted += 1
    return inserted


def list_confirmed_samples(disease: str) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT features_json, label FROM training_samples WHERE disease = ? ORDER BY id ASC",
            (disease,),
        ).fetchall()
        out = []
        for r in rows:
            try:
                feats = json.loads(r["features_json"] or "{}")
                if isinstance(feats, dict) and feats:
                    out.append({"features": feats, "label": int(r["label"])})
            except Exception:
                continue
        return out


def get_feedback_counts() -> dict[str, int]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT disease, COUNT(*) AS cnt FROM training_samples GROUP BY disease"
        ).fetchall()
        return {str(r["disease"]): int(r["cnt"]) for r in rows}


def get_loop_config() -> dict:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM loop_config WHERE id = 1").fetchone()
        if not row:
            return {
                "enabled": False,
                "interval_minutes": 15,
                "min_new_samples": 5,
                "auto_promote": True,
                "target": "all",
                "strategy": "auto",
                "consumed_counts": {},
                "last_tick_at": "",
                "next_tick_at": "",
                "total_cycles": 0,
                "updated_at": utc_now_iso(),
            }
        data = dict(row)
        return {
            "enabled": bool(data["enabled"]),
            "interval_minutes": int(data["interval_minutes"]),
            "min_new_samples": int(data["min_new_samples"]),
            "auto_promote": bool(data["auto_promote"]),
            "target": str(data["target"]),
            "strategy": str(data["strategy"]),
            "consumed_counts": json.loads(data.get("consumed_counts_json") or "{}"),
            "last_tick_at": str(data.get("last_tick_at") or ""),
            "next_tick_at": str(data.get("next_tick_at") or ""),
            "total_cycles": int(data.get("total_cycles") or 0),
            "updated_at": str(data.get("updated_at") or ""),
        }


def update_loop_config(patch: dict) -> dict:
    current = get_loop_config()
    enabled = bool(patch["enabled"]) if "enabled" in patch else current["enabled"]
    interval_minutes = max(1, min(1440, int(patch.get("interval_minutes", current["interval_minutes"]))))
    min_new_samples = max(1, min(500, int(patch.get("min_new_samples", current["min_new_samples"]))))
    auto_promote = bool(patch["auto_promote"]) if "auto_promote" in patch else current["auto_promote"]
    target = str(patch.get("target", current["target"]))
    strategy = str(patch.get("strategy", current["strategy"]))
    consumed_counts = patch.get("consumed_counts", current["consumed_counts"])
    last_tick_at = str(patch.get("last_tick_at", current["last_tick_at"]))
    next_tick_at = str(patch.get("next_tick_at", current["next_tick_at"]))
    total_cycles = int(patch.get("total_cycles", current["total_cycles"]))
    now = utc_now_iso()

    with get_conn() as conn:
        conn.execute(
            """
            UPDATE loop_config
            SET enabled = ?, interval_minutes = ?, min_new_samples = ?, auto_promote = ?,
                target = ?, strategy = ?, consumed_counts_json = ?, last_tick_at = ?,
                next_tick_at = ?, total_cycles = ?, updated_at = ?
            WHERE id = 1
            """,
            (
                1 if enabled else 0,
                interval_minutes,
                min_new_samples,
                1 if auto_promote else 0,
                target,
                strategy,
                json.dumps(consumed_counts),
                last_tick_at,
                next_tick_at,
                total_cycles,
                now,
            ),
        )
    return get_loop_config()


def record_training_run(entry: dict) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO training_runs (
                disease, trigger, strategy, base_rows, feedback_rows, total_rows,
                prev_auc, new_auc, new_accuracy, delta_auc, overfit_gap, promoted, notes, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(entry["disease"]),
                str(entry.get("trigger") or "manual"),
                str(entry.get("strategy") or "auto"),
                int(entry.get("base_rows") or 0),
                int(entry.get("feedback_rows") or 0),
                int(entry.get("total_rows") or 0),
                entry.get("prev_auc"),
                float(entry["new_auc"]),
                float(entry["new_accuracy"]),
                float(entry.get("delta_auc") or 0.0),
                float(entry.get("overfit_gap") or 0.0),
                1 if entry.get("promoted", True) else 0,
                str(entry.get("notes") or "")[:500],
                str(entry.get("created_at") or utc_now_iso()),
            ),
        )


def list_training_runs(limit: int = 30) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM training_runs ORDER BY id DESC LIMIT ?",
            (int(limit),),
        ).fetchall()
        out = []
        for r in rows:
            item = dict(r)
            item["promoted"] = bool(item["promoted"])
            out.append(item)
        return out
