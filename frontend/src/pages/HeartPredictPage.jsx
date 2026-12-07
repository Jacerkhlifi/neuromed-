import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  HeartPulse,
  Info,
  RotateCcw,
  Save,
  Sparkles,
} from 'lucide-react';
import RiskGauge from '../components/RiskGauge';
import { addPatientRecord, predictHeartDisease } from '../services/api';

const PRESETS = {
  healthy: {
    patientName: 'Cas Témoin — Profil Sain',
    age: 41,
    sex: 0,
    cp: 0,
    trestbps: 118,
    chol: 188,
    fbs: 0,
    restecg: 0,
    thalach: 172,
    exang: 0,
    oldpeak: 0.2,
    slope: 2,
    ca: 0,
    thal: 2,
  },
  moderate: {
    patientName: 'Cas Clinique — Risque Modéré',
    age: 56,
    sex: 1,
    cp: 2,
    trestbps: 138,
    chol: 242,
    fbs: 0,
    restecg: 1,
    thalach: 146,
    exang: 0,
    oldpeak: 1.2,
    slope: 1,
    ca: 1,
    thal: 2,
  },
  high: {
    patientName: 'Cas Clinique — Risque Élevé',
    age: 64,
    sex: 1,
    cp: 3,
    trestbps: 156,
    chol: 286,
    fbs: 1,
    restecg: 2,
    thalach: 114,
    exang: 1,
    oldpeak: 2.8,
    slope: 0,
    ca: 2,
    thal: 3,
  },
};

export default function HeartPredictPage() {
  const [form, setForm] = useState(PRESETS.moderate);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setSavedNotice(false);
  };

  const applyPreset = (key) => {
    setForm(PRESETS[key]);
    setResult(null);
    setSavedNotice(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setSavedNotice(false);

    const payload = {
      age: Number(form.age),
      sex: Number(form.sex),
      cp: Number(form.cp),
      trestbps: Number(form.trestbps),
      chol: Number(form.chol),
      fbs: Number(form.fbs),
      restecg: Number(form.restecg),
      thalach: Number(form.thalach),
      exang: Number(form.exang),
      oldpeak: Number(form.oldpeak),
      slope: Number(form.slope),
      ca: Number(form.ca),
      thal: Number(form.thal),
    };

    const prediction = await predictHeartDisease(payload);
    setResult({ ...prediction, inputs: payload });
    setLoading(false);
  };

  const handleSaveRecord = () => {
    if (!result) return;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(
      now.getHours()
    )}:${pad(now.getMinutes())}`;

    addPatientRecord({
      id: `NM-${now.getFullYear()}-${String(now.getTime()).slice(-4)}`,
      patientName: form.patientName?.trim() || 'Patient Anonyme (Cardio)',
      module: 'Cardiologie',
      date: dateStr,
      age: Number(form.age),
      probability: result.probability,
      riskLevel: result.risk_level,
      source: result.source,
      summary: `TA ${form.trestbps} mmHg, chol ${form.chol} mg/dl, oldpeak ${form.oldpeak}`,
      inputs: result.inputs,
    });
    setSavedNotice(true);
  };

  return (
    <div className="nm-stack">
      <div className="nm-page-header">
        <div>
          <h1>Diagnostic Cardiaque IA</h1>
          <p>
            Modèle basé sur les 13 variables cliniques UCI (`training/train_heart.py`) — Stacking
            Classifier.
          </p>
        </div>

        <div className="nm-row" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="nm-btn nm-btn-outline nm-btn-sm" onClick={() => applyPreset('healthy')}>
            Profil Sain
          </button>
          <button type="button" className="nm-btn nm-btn-outline nm-btn-sm" onClick={() => applyPreset('moderate')}>
            Risque Modéré
          </button>
          <button type="button" className="nm-btn nm-btn-outline nm-btn-sm" onClick={() => applyPreset('high')}>
            Risque Élevé
          </button>
        </div>
      </div>

      <div className="nm-diagnostic-layout">
        <form className="nm-card" onSubmit={handleSubmit}>
          <div className="nm-form-section">
            <div className="nm-form-section-title">1. Identification &amp; Profil Patient</div>
            <div className="nm-form-grid">
              <div className="nm-field" style={{ gridColumn: '1 / -1' }}>
                <label className="nm-label" htmlFor="heart-patient-name">
                  Référence / Nom du dossier
                </label>
                <input
                  id="heart-patient-name"
                  className="nm-input"
                  type="text"
                  value={form.patientName}
                  onChange={(e) => handleChange('patientName', e.target.value)}
                  placeholder="Ex: Dossier #0421 — Patient X"
                />
              </div>

              <div className="nm-field">
                <div className="nm-label-row">
                  <label className="nm-label" htmlFor="heart-age">
                    Âge (`age`)
                  </label>
                  <span className="nm-unit">ans</span>
                </div>
                <input
                  id="heart-age"
                  className="nm-input"
                  type="number"
                  min={18}
                  max={110}
                  required
                  value={form.age}
                  onChange={(e) => handleChange('age', e.target.value)}
                />
              </div>

              <div className="nm-field">
                <label className="nm-label" htmlFor="heart-sex">
                  Sexe biologique (`sex`)
                </label>
                <select
                  id="heart-sex"
                  className="nm-select"
                  value={form.sex}
                  onChange={(e) => handleChange('sex', e.target.value)}
                >
                  <option value={1}>1 — Masculin</option>
                  <option value={0}>0 — Féminin</option>
                </select>
              </div>
            </div>
          </div>

          <div className="nm-form-section">
            <div className="nm-form-section-title">2. Paramètres Hémodynamiques &amp; Biologiques</div>
            <div className="nm-form-grid">
              <div className="nm-field">
                <div className="nm-label-row">
                  <label className="nm-label" htmlFor="heart-trestbps">
                    Tension au repos (`trestbps`)
                  </label>
                  <span className="nm-unit">mmHg</span>
                </div>
                <input
                  id="heart-trestbps"
                  className="nm-input"
                  type="number"
                  min={70}
                  max={250}
                  required
                  value={form.trestbps}
                  onChange={(e) => handleChange('trestbps', e.target.value)}
                />
                <span className="nm-hint">Valeur normale : 90 – 120 mmHg</span>
              </div>

              <div className="nm-field">
                <div className="nm-label-row">
                  <label className="nm-label" htmlFor="heart-chol">
                    Cholestérol sérique (`chol`)
                  </label>
                  <span className="nm-unit">mg/dl</span>
                </div>
                <input
                  id="heart-chol"
                  className="nm-input"
                  type="number"
                  min={100}
                  max={600}
                  required
                  value={form.chol}
                  onChange={(e) => handleChange('chol', e.target.value)}
                />
                <span className="nm-hint">Seuil souhaitable : &lt; 200 mg/dl</span>
              </div>

              <div className="nm-field">
                <label className="nm-label" htmlFor="heart-fbs">
                  Glycémie à jeun &gt; 120 mg/dl (`fbs`)
                </label>
                <select
                  id="heart-fbs"
                  className="nm-select"
                  value={form.fbs}
                  onChange={(e) => handleChange('fbs', e.target.value)}
                >
                  <option value={0}>0 — Non (&le; 120 mg/dl)</option>
                  <option value={1}>1 — Oui (&gt; 120 mg/dl)</option>
                </select>
              </div>

              <div className="nm-field">
                <div className="nm-label-row">
                  <label className="nm-label" htmlFor="heart-thalach">
                    Fréquence cardiaque max (`thalach`)
                  </label>
                  <span className="nm-unit">bpm</span>
                </div>
                <input
                  id="heart-thalach"
                  className="nm-input"
                  type="number"
                  min={50}
                  max={230}
                  required
                  value={form.thalach}
                  onChange={(e) => handleChange('thalach', e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="nm-form-section">
            <div className="nm-form-section-title">3. Symptomatologie, ECG &amp; Imagerie</div>
            <div className="nm-form-grid">
              <div className="nm-field">
                <label className="nm-label" htmlFor="heart-cp">
                  Douleur thoracique (`cp`)
                </label>
                <select
                  id="heart-cp"
                  className="nm-select"
                  value={form.cp}
                  onChange={(e) => handleChange('cp', e.target.value)}
                >
                  <option value={0}>0 — Angine typique</option>
                  <option value={1}>1 — Angine atypique</option>
                  <option value={2}>2 — Douleur non angineuse</option>
                  <option value={3}>3 — Asymptomatique</option>
                </select>
              </div>

              <div className="nm-field">
                <label className="nm-label" htmlFor="heart-restecg">
                  ECG au repos (`restecg`)
                </label>
                <select
                  id="heart-restecg"
                  className="nm-select"
                  value={form.restecg}
                  onChange={(e) => handleChange('restecg', e.target.value)}
                >
                  <option value={0}>0 — Normal</option>
                  <option value={1}>1 — Anomalie onde ST-T</option>
                  <option value={2}>2 — Hypertrophie ventriculaire gauche</option>
                </select>
              </div>

              <div className="nm-field">
                <label className="nm-label" htmlFor="heart-exang">
                  Angine induite par l&apos;exercice (`exang`)
                </label>
                <select
                  id="heart-exang"
                  className="nm-select"
                  value={form.exang}
                  onChange={(e) => handleChange('exang', e.target.value)}
                >
                  <option value={0}>0 — Non</option>
                  <option value={1}>1 — Oui</option>
                </select>
              </div>

              <div className="nm-field">
                <div className="nm-label-row">
                  <label className="nm-label" htmlFor="heart-oldpeak">
                    Dépression ST (`oldpeak`)
                  </label>
                  <span className="nm-unit">mm</span>
                </div>
                <input
                  id="heart-oldpeak"
                  className="nm-input"
                  type="number"
                  step="0.1"
                  min={0}
                  max={8}
                  required
                  value={form.oldpeak}
                  onChange={(e) => handleChange('oldpeak', e.target.value)}
                />
              </div>

              <div className="nm-field">
                <label className="nm-label" htmlFor="heart-slope">
                  Pente du segment ST (`slope`)
                </label>
                <select
                  id="heart-slope"
                  className="nm-select"
                  value={form.slope}
                  onChange={(e) => handleChange('slope', e.target.value)}
                >
                  <option value={0}>0 — Ascendante</option>
                  <option value={1}>1 — Plate</option>
                  <option value={2}>2 — Descendante</option>
                </select>
              </div>

              <div className="nm-field">
                <label className="nm-label" htmlFor="heart-ca">
                  Vaisseaux colorés fluoroscopie (`ca`)
                </label>
                <select
                  id="heart-ca"
                  className="nm-select"
                  value={form.ca}
                  onChange={(e) => handleChange('ca', e.target.value)}
                >
                  <option value={0}>0 vaisseau</option>
                  <option value={1}>1 vaisseau</option>
                  <option value={2}>2 vaisseaux</option>
                  <option value={3}>3 vaisseaux</option>
                  <option value={4}>4 vaisseaux</option>
                </select>
              </div>

              <div className="nm-field" style={{ gridColumn: '1 / -1' }}>
                <label className="nm-label" htmlFor="heart-thal">
                  Scintigraphie / Thalassémie (`thal`)
                </label>
                <select
                  id="heart-thal"
                  className="nm-select"
                  value={form.thal}
                  onChange={(e) => handleChange('thal', e.target.value)}
                >
                  <option value={1}>1 — Défaut fixe</option>
                  <option value={2}>2 — Flux normal</option>
                  <option value={3}>3 — Défaut réversible</option>
                </select>
              </div>
            </div>
          </div>

          <div className="nm-between" style={{ marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px solid var(--nm-border)' }}>
            <button type="button" className="nm-btn nm-btn-ghost" onClick={() => applyPreset('healthy')}>
              <RotateCcw size={16} />
              <span>Réinitialiser</span>
            </button>
            <button type="submit" className="nm-btn nm-btn-primary nm-btn-lg" disabled={loading}>
              <HeartPulse size={18} />
              <span>{loading ? 'Analyse en cours...' : 'Calculer le Risque Cardiaque'}</span>
            </button>
          </div>
        </form>

        <aside className="nm-card nm-result-sticky">
          <div className="nm-card-header">
            <div>
              <h2 className="nm-card-title">Résultat &amp; Explicabilité</h2>
              <p className="nm-card-subtitle">Synthèse du score cardiovasculaire</p>
            </div>
            {result && (
              <span className={`nm-badge ${result.source === 'api' ? 'nm-badge-teal' : 'nm-badge-warning'}`}>
                {result.source === 'api' ? 'Modèle API' : 'Simulation locale'}
              </span>
            )}
          </div>

          {!result ? (
            <div style={{ textAlign: 'center', padding: '2.25rem 1rem' }}>
              <div
                className="nm-stat-icon teal"
                style={{ width: 54, height: 54, margin: '0 auto 1rem', borderRadius: 16 }}
              >
                <Sparkles size={26} />
              </div>
              <h3 style={{ fontSize: '1.05rem', marginBottom: '0.4rem' }}>Prêt pour l&apos;analyse</h3>
              <p style={{ fontSize: '0.86rem' }}>
                Complétez les 13 paramètres cliniques ou sélectionnez un profil prédéfini puis lancez
                le calcul IA.
              </p>
            </div>
          ) : (
            <div className="nm-stack">
              <RiskGauge probability={result.probability} riskLevel={result.risk_level} />

              <div className={`nm-alert ${result.prediction === 1 ? 'nm-alert-danger' : 'nm-alert-success'}`}>
                {result.prediction === 1 ? (
                  <AlertCircle size={19} style={{ flexShrink: 0, marginTop: 2 }} />
                ) : (
                  <CheckCircle2 size={19} style={{ flexShrink: 0, marginTop: 2 }} />
                )}
                <div>
                  <strong>
                    {result.prediction === 1
                      ? 'Suspicion d’atteinte cardiovasculaire détectée'
                      : 'Profil cardiovasculaire rassurant'}
                  </strong>
                  <p style={{ fontSize: '0.82rem', marginTop: '0.2rem' }}>
                    {result.prediction === 1
                      ? 'Orientation recommandée vers un bilan cardiologique approfondi (ECG d’effort, échocardiographie).'
                      : 'Poursuivre la surveillance préventive habituelle et le contrôle des facteurs métaboliques.'}
                  </p>
                </div>
              </div>

              <div>
                <h3 style={{ fontSize: '0.88rem', marginBottom: '0.65rem' }}>
                  Facteurs les plus contributifs
                </h3>
                <div className="nm-stack" style={{ gap: '0.65rem' }}>
                  {result.factors.map((f) => (
                    <div key={f.name}>
                      <div className="nm-between" style={{ fontSize: '0.8rem', marginBottom: '0.25rem' }}>
                        <span style={{ fontWeight: 600 }}>{f.name}</span>
                        <span className="nm-mono" style={{ color: 'var(--nm-text-muted)' }}>
                          {f.value}
                        </span>
                      </div>
                      <div className="nm-progress-track">
                        <div
                          className={`nm-progress-fill ${
                            f.impact >= 20 ? 'danger' : f.impact >= 12 ? 'warning' : 'success'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(12, f.impact * 2.5))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="nm-alert nm-alert-info" style={{ fontSize: '0.78rem' }}>
                <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  Cet outil constitue une aide à la décision clinique et ne se substitue pas au
                  diagnostic d&apos;un médecin cardiologue.
                </span>
              </div>

              <button
                type="button"
                className="nm-btn nm-btn-outline"
                onClick={handleSaveRecord}
                disabled={savedNotice}
              >
                {savedNotice ? <CheckCircle2 size={16} /> : <Save size={16} />}
                <span>{savedNotice ? 'Enregistré dans les dossiers' : 'Sauvegarder au dossier patient'}</span>
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
