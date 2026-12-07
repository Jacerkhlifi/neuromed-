const STORAGE_API_KEY = 'neuromed_api_url';
const STORAGE_HISTORY_KEY = 'neuromed_patient_history';

function getDefaultApiUrl() {
  if (typeof window !== 'undefined' && window.location?.hostname) {
    return `http://${window.location.hostname}:8000`;
  }
  return 'http://localhost:8000';
}

let inMemoryCsrfToken = '';

export function setCsrfToken(token) {
  inMemoryCsrfToken = token || '';
}

export function getApiBaseUrl() {
  return localStorage.getItem(STORAGE_API_KEY) || getDefaultApiUrl();
}

export function setApiBaseUrl(url) {
  const fallback = getDefaultApiUrl();
  const cleaned = (url || fallback).trim().replace(/\/+$/, '');
  localStorage.setItem(STORAGE_API_KEY, cleaned || fallback);
  return getApiBaseUrl();
}

async function apiFetch(path, options = {}, timeoutMs = 6000) {
  const baseUrl = getApiBaseUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && inMemoryCsrfToken) {
    headers.set('X-CSRF-Token', inMemoryCsrfToken);
  }
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  try {
    const res = await fetch(`${baseUrl}${path}`, {
      ...options,
      method,
      headers,
      credentials: 'include',
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 401 && !path.startsWith('/auth/')) {
      window.dispatchEvent(new CustomEvent('neuromed:unauthorized'));
    }
    return res;
  } catch (error) {
    clearTimeout(timer);
    throw error;
  }
}

export async function fetchCurrentUser() {
  try {
    const res = await apiFetch('/auth/me', { method: 'GET' }, 3500);
    if (!res.ok) {
      setCsrfToken('');
      return null;
    }
    const data = await res.json();
    setCsrfToken(data.csrf_token || '');
    return data.user || null;
  } catch {
    return null;
  }
}

export async function loginUser({ email, password }) {
  try {
    const res = await apiFetch(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      },
      5000
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, status: res.status, error: data.detail || 'Identifiants invalides.' };
    }
    setCsrfToken(data.csrf_token || '');
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, status: null, error: 'Serveur FastAPI inaccessible. Vérifiez que le backend est démarré.' };
  }
}

export async function registerUser({ full_name, email, password, role = 'patient' }) {
  try {
    const res = await apiFetch(
      '/auth/register',
      {
        method: 'POST',
        body: JSON.stringify({ full_name, email, password, role }),
      },
      5000
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, status: res.status, error: data.detail || 'Inscription impossible.' };
    }
    setCsrfToken(data.csrf_token || '');
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, status: null, error: 'Serveur FastAPI inaccessible. Vérifiez que le backend est démarré.' };
  }
}

export async function logoutUser() {
  try {
    await apiFetch('/auth/logout', { method: 'POST' }, 3500);
  } catch {
    /* session cleared locally regardless */
  }
  setCsrfToken('');
}

export async function checkApiHealth() {
  try {
    const res = await apiFetch('/health', { method: 'GET' }, 2500);
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      return { online: true, status: res.status, models_available: data.models_available || {} };
    }
    return { online: false, status: res.status };
  } catch {
    return { online: false, status: null };
  }
}

/**
 * Évaluation locale de secours (mode hors-ligne) basée sur les facteurs cliniques standards
 * lorsque l'API FastAPI n'est pas démarrée.
 */
function computeLocalHeartFallback(payload) {
  let score = -2.2;
  const factors = [];

  const ageFactor = Math.max(0, (Number(payload.age) - 45) * 0.035);
  score += ageFactor;
  factors.push({
    name: 'Âge du patient',
    impact: Math.round(ageFactor * 28),
    value: `${payload.age} ans`,
  });

  const cpWeights = { 0: 0.1, 1: 0.45, 2: 0.8, 3: 1.15 };
  const cpWeight = cpWeights[Number(payload.cp)] ?? 0.2;
  score += cpWeight;
  factors.push({
    name: 'Douleur thoracique (cp)',
    impact: Math.round(cpWeight * 28),
    value: `Type ${payload.cp}`,
  });

  const oldpeakImpact = Number(payload.oldpeak) * 0.42;
  score += oldpeakImpact;
  factors.push({
    name: 'Dépression ST (oldpeak)',
    impact: Math.round(oldpeakImpact * 28),
    value: `${payload.oldpeak}`,
  });

  const caImpact = Number(payload.ca) * 0.55;
  score += caImpact;
  factors.push({
    name: 'Vaisseaux colorés (ca)',
    impact: Math.round(caImpact * 28),
    value: `${payload.ca}`,
  });

  if (Number(payload.exang) === 1) {
    score += 0.75;
    factors.push({ name: "Angine à l'effort", impact: 21, value: 'Oui' });
  }

  if (Number(payload.thalach) < 135) {
    const hrPenalty = (135 - Number(payload.thalach)) * 0.018;
    score += hrPenalty;
    factors.push({
      name: 'FC max limitée',
      impact: Math.round(hrPenalty * 25),
      value: `${payload.thalach} bpm`,
    });
  } else {
    factors.push({
      name: 'Réserve chronotrope',
      impact: 6,
      value: `${payload.thalach} bpm`,
    });
  }

  if (Number(payload.trestbps) >= 140) {
    score += 0.38;
    factors.push({
      name: 'Tension artérielle',
      impact: 12,
      value: `${payload.trestbps} mmHg`,
    });
  }

  if (Number(payload.chol) >= 240) {
    score += 0.3;
    factors.push({
      name: 'Cholestérol sérique',
      impact: 10,
      value: `${payload.chol} mg/dl`,
    });
  }

  if (Number(payload.thal) === 2 || Number(payload.thal) === 3) {
    score += 0.55;
    factors.push({
      name: 'Test Thalassémie',
      impact: 16,
      value: `Code ${payload.thal}`,
    });
  }

  const probability = 1 / (1 + Math.exp(-score));
  const clampedProb = Math.min(0.97, Math.max(0.04, probability));
  const prediction = clampedProb >= 0.5 ? 1 : 0;

  return {
    prediction,
    probability: Number(clampedProb.toFixed(4)),
    risk_level: clampedProb >= 0.68 ? 'Élevé' : clampedProb >= 0.35 ? 'Modéré' : 'Faible',
    factors: factors.sort((a, b) => b.impact - a.impact).slice(0, 5),
    source: 'simulation',
  };
}

export async function predictHeartDisease(payload) {
  try {
    const res = await apiFetch(
      '/predict/heart',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      5000
    );
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const prob = Number(data.probability ?? data.risk_score ?? 0);
    return {
      prediction: data.prediction ?? (prob >= 0.5 ? 1 : 0),
      probability: prob,
      risk_level: prob >= 0.68 ? 'Élevé' : prob >= 0.35 ? 'Modéré' : 'Faible',
      factors: data.factors || computeLocalHeartFallback(payload).factors,
      source: 'api',
    };
  } catch {
    return computeLocalHeartFallback(payload);
  }
}

function computeLocalNeuroFallback(payload) {
  let score = -2.6;
  const factors = [];

  const ageWeight = Math.max(0, (Number(payload.age) - 50) * 0.042);
  score += ageWeight;
  factors.push({
    name: 'Âge chronologique',
    impact: Math.round(ageWeight * 26),
    value: `${payload.age} ans`,
  });

  if (Number(payload.hypertension) === 1) {
    score += 0.85;
    factors.push({ name: 'Hypertension artérielle', impact: 24, value: 'Présente' });
  }

  if (Number(payload.heart_disease) === 1) {
    score += 0.72;
    factors.push({ name: 'Antécédent cardiaque', impact: 20, value: 'Oui' });
  }

  const glucose = Number(payload.avg_glucose_level);
  if (glucose > 140) {
    const gImpact = Math.min(1.2, (glucose - 140) * 0.009);
    score += gImpact;
    factors.push({
      name: 'Glycémie moyenne',
      impact: Math.round(gImpact * 25),
      value: `${glucose} mg/dl`,
    });
  }

  const sbp = Number(payload.systolic_bp);
  if (sbp >= 145) {
    const sbpImpact = Math.min(1.0, (sbp - 140) * 0.02);
    score += sbpImpact;
    factors.push({
      name: 'Pression systolique',
      impact: Math.round(sbpImpact * 26),
      value: `${sbp} mmHg`,
    });
  }

  const fastCount = (payload.fast_face ? 1 : 0) + (payload.fast_arm ? 1 : 0) + (payload.fast_speech ? 1 : 0);
  if (fastCount > 0) {
    score += fastCount * 1.15;
    factors.push({
      name: 'Signes neurologiques FAST',
      impact: fastCount * 28,
      value: `${fastCount}/3 signe(s)`,
    });
  }

  if (payload.smoking_status === 'smokes') {
    score += 0.45;
    factors.push({ name: 'Tabagisme actif', impact: 14, value: 'Actif' });
  }

  const probability = 1 / (1 + Math.exp(-score));
  const clampedProb = Math.min(0.98, Math.max(0.03, probability));

  return {
    prediction: clampedProb >= 0.5 ? 1 : 0,
    probability: Number(clampedProb.toFixed(4)),
    risk_level: clampedProb >= 0.65 ? 'Élevé' : clampedProb >= 0.32 ? 'Modéré' : 'Faible',
    urgent_fast: fastCount > 0,
    factors: factors.sort((a, b) => b.impact - a.impact).slice(0, 5),
    source: 'simulation',
  };
}

export async function predictNeuroRisk(payload) {
  try {
    const res = await apiFetch(
      '/predict/neuro',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      4500
    );
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const prob = Number(data.probability ?? 0);
    return {
      prediction: data.prediction ?? (prob >= 0.5 ? 1 : 0),
      probability: prob,
      risk_level: prob >= 0.65 ? 'Élevé' : prob >= 0.32 ? 'Modéré' : 'Faible',
      urgent_fast: Boolean(payload.fast_face || payload.fast_arm || payload.fast_speech),
      factors: data.factors || computeLocalNeuroFallback(payload).factors,
      source: 'api',
    };
  } catch {
    return computeLocalNeuroFallback(payload);
  }
}

const INITIAL_HISTORY = [
  {
    id: 'NM-2026-0418',
    patientName: 'Dossier #0418 — M. Benali K.',
    module: 'Cardiologie',
    date: '2026-11-24 16:40',
    age: 61,
    probability: 0.81,
    riskLevel: 'Élevé',
    source: 'simulation',
    summary: 'TA 152 mmHg, oldpeak 2.4, angine effort positive',
    inputs: { age: 61, sex: 1, cp: 3, trestbps: 152, chol: 268, fbs: 1, restecg: 1, thalach: 121, exang: 1, oldpeak: 2.4, slope: 2, ca: 2, thal: 3 },
  },
  {
    id: 'NM-2026-0417',
    patientName: 'Dossier #0417 — Mme Lefèvre S.',
    module: 'Neurologie (AVC)',
    date: '2026-11-24 15:15',
    age: 54,
    probability: 0.22,
    riskLevel: 'Faible',
    source: 'simulation',
    summary: 'Bilan préventif, FAST négatif, glycémie 96 mg/dl',
    inputs: { age: 54, hypertension: 0, heart_disease: 0, avg_glucose_level: 96, bmi: 24.1, systolic_bp: 122, smoking_status: 'never' },
  },
  {
    id: 'NM-2026-0416',
    patientName: 'Dossier #0416 — M. Moreau T.',
    module: 'Cardiologie',
    date: '2026-11-24 11:05',
    age: 57,
    probability: 0.49,
    riskLevel: 'Modéré',
    source: 'simulation',
    summary: 'Cholestérol 242 mg/dl, FC max 146 bpm, suivi conseillé',
    inputs: { age: 57, sex: 1, cp: 2, trestbps: 138, chol: 242, fbs: 0, restecg: 0, thalach: 146, exang: 0, oldpeak: 1.1, slope: 1, ca: 1, thal: 2 },
  },
  {
    id: 'NM-2026-0415',
    patientName: 'Dossier #0415 — Mme Haddad N.',
    module: 'Neurologie (AVC)',
    date: '2026-11-23 18:22',
    age: 69,
    probability: 0.74,
    riskLevel: 'Élevé',
    source: 'simulation',
    summary: 'HTA 162 mmHg, glycémie 178 mg/dl, antécédent cardiaque',
    inputs: { age: 69, hypertension: 1, heart_disease: 1, avg_glucose_level: 178, bmi: 29.4, systolic_bp: 162, smoking_status: 'formerly' },
  },
];

export function getPatientHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(INITIAL_HISTORY));
      return INITIAL_HISTORY;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : INITIAL_HISTORY;
  } catch {
    return INITIAL_HISTORY;
  }
}

export function addPatientRecord(record) {
  const current = getPatientHistory();
  const next = [record, ...current];
  localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(next));
  return next;
}

export function clearPatientHistory() {
  localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify([]));
  return [];
}

export const TRAINING_DISEASES = [
  { id: 'heart', label: 'Cardiologie' },
  { id: 'diabetes', label: 'Diabète' },
  { id: 'kidney', label: 'Maladie rénale' },
  { id: 'liver', label: 'Foie' },
  { id: 'skin', label: 'Dermatologie (Peau)' },
];

export async function fetchDiseaseReport(disease) {
  try {
    const res = await apiFetch(`/reports/${disease}`, { method: 'GET' }, 3500);
    if (res.status === 401 || res.status === 403) {
      return { isLive: false, forbidden: true, data: null };
    }
    if (res.ok) {
      return { isLive: true, data: await res.json() };
    }
  } catch {
    /* fallback to static report */
  }

  try {
    const local = await fetch(`/model-reports/${disease}.json`);
    if (local.ok) {
      const raw = await local.json();
      return {
        isLive: false,
        data: {
          disease: raw.disease,
          label: raw.label,
          selected_strategy: raw.selected_strategy,
          selected_strategy_label: raw.selected_strategy_label,
          dataset_rows: raw.dataset_rows_after_cleaning,
          train_rows: raw.train_rows,
          test_rows: raw.test_rows,
          class_balance: raw.class_balance,
          best_parameters: raw.best_parameters,
          cv_accuracy: raw.cv_accuracy,
          cv_roc_auc: raw.cv_roc_auc,
          train_accuracy: raw.train_accuracy,
          overfit_gap: raw.overfit_gap,
          metrics: raw.metrics_stacking,
          baseline_random_forest_metrics: raw.metrics_random_forest_baseline,
          strategy_benchmarks: raw.strategy_benchmarks || [],
          feature_importance: raw.feature_importance || [],
        },
      };
    }
  } catch {
    /* rapport local absent */
  }

  return { isLive: false, data: null };
}

export async function predictDisease(disease, payload) {
  try {
    const res = await apiFetch(
      `/predict/${disease}`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      6000
    );
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const prob = Number(data.probability ?? 0);
    return {
      prediction: data.prediction ?? (prob >= 0.5 ? 1 : 0),
      probability: prob,
      risk_level: data.risk_level || (prob >= 0.68 ? 'Élevé' : prob >= 0.35 ? 'Modéré' : 'Faible'),
      factors: data.factors || [],
      source: 'api',
    };
  } catch {
    return computeLocalDiseaseFallback(disease, payload);
  }
}

function computeLocalDiseaseFallback(disease, payload) {
  let score = -1.4;
  const factors = [];
  const age = Number(payload.age) || 45;
  const ageImpact = Math.max(0, (age - 45) * 0.03);
  score += ageImpact;
  factors.push({ name: 'Âge', impact: Math.round(ageImpact * 30), value: `${age} ans` });

  const numericKeys = Object.keys(payload).filter((k) => typeof payload[k] === 'number');
  for (const key of numericKeys.slice(0, 4)) {
    const value = Number(payload[key]);
    if (!Number.isFinite(value)) continue;
    const impact = Math.min(20, Math.round(Math.abs(value) * 0.4));
    score += impact / 100;
    factors.push({ name: key, impact, value: String(value) });
  }

  const probability = 1 / (1 + Math.exp(-score));
  const clamped = Math.min(0.97, Math.max(0.04, probability));
  return {
    prediction: clamped >= 0.5 ? 1 : 0,
    probability: Number(clamped.toFixed(4)),
    risk_level: clamped >= 0.68 ? 'Élevé' : clamped >= 0.35 ? 'Modéré' : 'Faible',
    factors: factors.sort((a, b) => b.impact - a.impact).slice(0, 5),
    source: 'simulation',
  };
}

export async function fetchRiskByAge() {
  try {
    const res = await apiFetch('/risk-by-age', { method: 'GET' }, 15000);
    if (res.ok) {
      const data = await res.json();
      if (data && data.diseases && Object.keys(data.diseases).length > 0) {
        return { isLive: true, data };
      }
    }
  } catch {
    /* fallback */
  }
  return { isLive: false, data: localRiskByAge() };
}

function localRiskByAge() {
  const ages = [];
  for (let age = 30; age <= 80; age += 5) ages.push(age);
  const profiles = {
    heart: { base: -3.2, slope: 0.055, amp: 1.4 },
    diabetes: { base: -3.6, slope: 0.05, amp: 0.4, bands: { 35: 18, 45: 30, 55: 48, 65: 62 } },
    kidney: { base: -3.4, slope: 0.06, amp: 1.1 },
    liver: { base: -3.0, slope: 0.045, amp: 0.9 },
  };
  const diseases = {};
  for (const [id, p] of Object.entries(profiles)) {
    const points = ages.map((age) => {
      let logit;
      if (p.bands) {
        logit = p.bands[age] !== undefined ? Math.log(p.bands[age] / (100 - p.bands[age])) : null;
      } else {
        logit = p.base + p.slope * (age - 30) + p.amp * Math.sin((age - 30) / 9);
      }
      const risk = logit === null ? null : Math.round((100 / (1 + Math.exp(-logit))) * 10) / 10;
      return { age, risk };
    });
    diseases[id] = {
      label: { heart: 'Cardiologie', diabetes: 'Diabète', kidney: 'Maladie rénale', liver: 'Foie' }[id],
      points,
    };
  }
  return { ages, diseases };
}

export async function fetchHeartModelMetrics() {
  return fetchDiseaseReport('heart');
}

export async function fetchAdminOverview() {
  const res = await apiFetch('/admin/overview', { method: 'GET' }, 10000);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data;
}

export async function verifyAdminModels(disease = null) {
  const res = await apiFetch(
    '/admin/models/verify',
    {
      method: 'POST',
      body: JSON.stringify({ disease }),
    },
    30000
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data.results || [];
}

export async function startAdminTraining(disease = 'all', strategy = 'auto') {
  const res = await apiFetch(
    '/admin/train',
    {
      method: 'POST',
      body: JSON.stringify({ disease, strategy }),
    },
    10000
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data.training;
}

export async function fetchAdminTrainingStatus() {
  const res = await apiFetch('/admin/train/status', { method: 'GET' }, 5000);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data.training;
}

export async function updateAdminUser(userId, payload) {
  const res = await apiFetch(
    `/admin/users/${userId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    6000
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data.user;
}

export async function fetchPatientProfile() {
  const res = await apiFetch('/patient/profile', { method: 'GET' }, 6000);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data;
}

export async function updatePatientProfile(payload) {
  const res = await apiFetch(
    '/patient/profile',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    6000
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data;
}

export async function fetchPatientDirectory() {
  try {
    const res = await apiFetch('/patients/directory', { method: 'GET' }, 4000);
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    return data.patients || [];
  } catch {
    return [];
  }
}

export async function saveDiagnosticResult(payload) {
  const res = await apiFetch(
    '/results',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    6000
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data.result;
}

export async function fetchDiagnosticResults() {
  try {
    const res = await apiFetch('/results', { method: 'GET' }, 5000);
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    return data.results || [];
  } catch {
    return [];
  }
}

export async function fetchPaperComparisonSummary() {
  try {
    const res = await apiFetch('/reports/summary', { method: 'GET' }, 5000);
    if (!res.ok) return { isLive: false, data: null };
    return { isLive: true, data: await res.json() };
  } catch {
    return { isLive: false, data: null };
  }
}

export async function predictSkinImage(fileBlobOrFile) {
  const formData = new FormData();
  formData.append('file', fileBlobOrFile, fileBlobOrFile.name || 'lesion-capture.png');
  const headers = new Headers();
  if (inMemoryCsrfToken) {
    headers.set('X-CSRF-Token', inMemoryCsrfToken);
  }
  const res = await fetch(`${getApiBaseUrl()}/skin/predict-image`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: formData,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `Erreur serveur HTTP ${res.status}`);
  }
  return { isLive: true, data };
}

export async function fetchChatStatus() {
  try {
    const res = await apiFetch('/chat/status', { method: 'GET' }, 4000);
    if (!res.ok) return { configured: false, default_model: 'gemini-3.5-flash-lite', available_models: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-3.6-flash'] };
    return await res.json();
  } catch {
    return { configured: false, default_model: 'gemini-3.5-flash-lite', available_models: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-3.6-flash'] };
  }
}

export async function saveGeminiConfig(apiKey) {
  const res = await apiFetch(
    '/chat/config',
    {
      method: 'POST',
      body: JSON.stringify({ api_key: apiKey }),
    },
    5000
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data;
}

export async function clearGeminiConfig() {
  const res = await apiFetch('/chat/config', { method: 'DELETE' }, 5000);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data;
}

export async function sendChatMessage({ message, history = [], model = 'gemini-3.5-flash-lite', apiKey = '', context = '' }) {
  const res = await apiFetch(
    '/chat',
    {
      method: 'POST',
      body: JSON.stringify({
        message,
        history,
        model,
        api_key: apiKey || undefined,
        context: context || undefined,
      }),
    },
    45000
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.detail || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function confirmDiagnosticFeedback(resultId, confirmedLabel, clinicalNote = undefined) {
  const res = await apiFetch(
    `/results/${resultId}/feedback`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        confirmed_label: confirmedLabel,
        clinical_note: clinicalNote,
      }),
    },
    5000
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data;
}

export async function fetchLoopStatus() {
  const res = await apiFetch('/admin/loop', { method: 'GET' }, 5000);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data;
}

export async function updateLoopConfig(patch) {
  const res = await apiFetch(
    '/admin/loop/config',
    {
      method: 'POST',
      body: JSON.stringify(patch),
    },
    5000
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data;
}

export async function runLoopCycleNow(target = 'all', strategy = 'auto') {
  const res = await apiFetch(
    '/admin/loop/run',
    {
      method: 'POST',
      body: JSON.stringify({ target, strategy }),
    },
    6000
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data.training;
}

export async function uploadFeedbackCsv(disease, file) {
  const formData = new FormData();
  formData.append('disease', disease);
  formData.append('file', file, file.name || 'feedback.csv');
  const headers = new Headers();
  if (inMemoryCsrfToken) {
    headers.set('X-CSRF-Token', inMemoryCsrfToken);
  }
  const res = await fetch(`${getApiBaseUrl()}/admin/feedback/upload-csv`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: formData,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `Erreur serveur HTTP ${res.status}`);
  }
  return data;
}
