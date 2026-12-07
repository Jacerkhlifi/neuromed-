import { useState } from 'react';
import { AlertCircle, CheckCircle2, Info, Save, Sparkles } from 'lucide-react';
import RiskGauge from '../components/RiskGauge';
import { addPatientRecord, predictNeuroRisk } from '../services/api';

const INITIAL_FORM = {
  patientName: '',
  age: 58,
  hypertension: 0,
  heart_disease: 0,
  avg_glucose_level: 118,
  bmi: 26,
  systolic_bp: 128,
  smoking_status: 'never',
  fast_face: false,
  fast_arm: false,
  fast_speech: false,
};

const FAST_SIGNS = [
  { field: 'fast_face', label: 'F — Visage', description: 'Asymétrie ou faiblesse faciale' },
  { field: 'fast_arm', label: 'A — Bras', description: 'Faiblesse ou engourdissement d’un bras' },
  { field: 'fast_speech', label: 'S — Parole', description: 'Difficulté à parler ou comprendre' },
];

export default function NeuroPredictPage() {
  const [form, setForm] = useState(INITIAL_FORM);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const update = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setSavedNotice(false);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setSavedNotice(false);
    const inputs = {
      ...form,
      age: Number(form.age),
      hypertension: Number(form.hypertension),
      heart_disease: Number(form.heart_disease),
      avg_glucose_level: Number(form.avg_glucose_level),
      bmi: Number(form.bmi),
      systolic_bp: Number(form.systolic_bp),
    };
    const prediction = await predictNeuroRisk(inputs);
    setResult({ ...prediction, inputs });
    setLoading(false);
  };

  const saveResult = () => {
    if (!result) return;
    const now = new Date();
    const pad = (value) => String(value).padStart(2, '0');
    addPatientRecord({
      id: `NM-${now.getFullYear()}-${String(now.getTime()).slice(-4)}`,
      patientName: form.patientName.trim() || 'Patient Anonyme (Neurologie)',
      module: 'Neurologie (AVC)',
      date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
      age: Number(form.age),
      probability: result.probability,
      riskLevel: result.risk_level,
      source: result.source,
      summary: `FAST ${result.urgent_fast ? 'positif' : 'négatif'}, TA ${form.systolic_bp} mmHg, glycémie ${form.avg_glucose_level} mg/dl`,
      inputs: result.inputs,
    });
    setSavedNotice(true);
  };

  const hasFastSigns = form.fast_face || form.fast_arm || form.fast_speech;

  return (
    <div className="nm-stack">
      <div className="nm-page-header">
        <div>
          <h1>Évaluation Neurologique &amp; AVC</h1>
          <p>Évaluation des facteurs de risque et repérage rapide des signes neurologiques FAST.</p>
        </div>
      </div>

      <div className="nm-diagnostic-layout">
        <form className="nm-card" onSubmit={handleSubmit}>
          <div className="nm-form-section">
            <div className="nm-form-section-title">1. Identification &amp; Profil Patient</div>
            <div className="nm-form-grid">
              <div className="nm-field" style={{ gridColumn: '1 / -1' }}>
                <label className="nm-label" htmlFor="neuro-patient-name">Référence / Nom du dossier</label>
                <input id="neuro-patient-name" className="nm-input" value={form.patientName} onChange={(event) => update('patientName', event.target.value)} />
              </div>
              <div className="nm-field">
                <label className="nm-label" htmlFor="neuro-age">Âge (ans)</label>
                <input id="neuro-age" className="nm-input" type="number" min={18} max={110} required value={form.age} onChange={(event) => update('age', event.target.value)} />
              </div>
              <div className="nm-field">
                <label className="nm-label" htmlFor="neuro-smoking">Tabagisme</label>
                <select id="neuro-smoking" className="nm-select" value={form.smoking_status} onChange={(event) => update('smoking_status', event.target.value)}>
                  <option value="never">Jamais</option>
                  <option value="formerly">Ancien fumeur</option>
                  <option value="smokes">Fumeur actuel</option>
                  <option value="Unknown">Inconnu</option>
                </select>
              </div>
            </div>
          </div>

          <div className="nm-form-section">
            <div className="nm-form-section-title">2. Facteurs de Risque &amp; Constantes</div>
            <div className="nm-form-grid">
              <div className="nm-field">
                <label className="nm-label" htmlFor="neuro-hypertension">Hypertension artérielle</label>
                <select id="neuro-hypertension" className="nm-select" value={form.hypertension} onChange={(event) => update('hypertension', event.target.value)}>
                  <option value={0}>Non</option><option value={1}>Oui</option>
                </select>
              </div>
              <div className="nm-field">
                <label className="nm-label" htmlFor="neuro-heart-disease">Antécédent cardiaque</label>
                <select id="neuro-heart-disease" className="nm-select" value={form.heart_disease} onChange={(event) => update('heart_disease', event.target.value)}>
                  <option value={0}>Non</option><option value={1}>Oui</option>
                </select>
              </div>
              <div className="nm-field">
                <label className="nm-label" htmlFor="neuro-glucose">Glycémie moyenne (mg/dl)</label>
                <input id="neuro-glucose" className="nm-input" type="number" min={40} max={500} step="0.1" required value={form.avg_glucose_level} onChange={(event) => update('avg_glucose_level', event.target.value)} />
              </div>
              <div className="nm-field">
                <label className="nm-label" htmlFor="neuro-bmi">IMC (kg/m²)</label>
                <input id="neuro-bmi" className="nm-input" type="number" min={10} max={80} step="0.1" required value={form.bmi} onChange={(event) => update('bmi', event.target.value)} />
              </div>
              <div className="nm-field">
                <label className="nm-label" htmlFor="neuro-bp">Pression systolique (mmHg)</label>
                <input id="neuro-bp" className="nm-input" type="number" min={60} max={280} required value={form.systolic_bp} onChange={(event) => update('systolic_bp', event.target.value)} />
              </div>
            </div>
          </div>

          <div className="nm-form-section">
            <div className="nm-form-section-title">3. Repérage rapide des signes FAST</div>
            <div className="nm-fast-grid">
              {FAST_SIGNS.map((sign) => (
                <button
                  key={sign.field}
                  type="button"
                  className={`nm-fast-tile${form[sign.field] ? ' selected' : ''}`}
                  aria-pressed={form[sign.field]}
                  onClick={() => update(sign.field, !form[sign.field])}
                >
                  <strong>{sign.label}</strong><span>{sign.description}</span>
                </button>
              ))}
            </div>
            {hasFastSigns && (
              <div className="nm-alert nm-alert-danger" role="alert" style={{ marginTop: '0.85rem' }}>
                <AlertCircle size={19} />
                <span>En cas de symptômes soudains, appelez immédiatement les urgences.</span>
              </div>
            )}
          </div>

          <div className="nm-between" style={{ marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px solid var(--nm-border)' }}>
            <button type="button" className="nm-btn nm-btn-ghost" onClick={() => { setForm(INITIAL_FORM); setResult(null); setSavedNotice(false); }}>
              Réinitialiser
            </button>
            <button type="submit" className="nm-btn nm-btn-primary nm-btn-lg" disabled={loading}>
              <Sparkles size={18} />
              <span>{loading ? 'Analyse en cours...' : 'Évaluer le Risque Neurologique'}</span>
            </button>
          </div>
        </form>

        <aside className="nm-card nm-result-sticky">
          <div className="nm-card-header">
            <div><h2 className="nm-card-title">Résultat &amp; Explicabilité</h2><p className="nm-card-subtitle">Synthèse du risque neurovasculaire</p></div>
            {result && <span className={`nm-badge ${result.source === 'api' ? 'nm-badge-teal' : 'nm-badge-warning'}`}>{result.source === 'api' ? 'Modèle API' : 'Simulation locale'}</span>}
          </div>
          {!result ? (
            <div style={{ textAlign: 'center', padding: '2.25rem 1rem' }}>
              <div className="nm-stat-icon teal" style={{ width: 54, height: 54, margin: '0 auto 1rem', borderRadius: 16 }}><Sparkles size={26} /></div>
              <h3 style={{ fontSize: '1.05rem', marginBottom: '0.4rem' }}>Prêt pour l&apos;analyse</h3>
              <p style={{ fontSize: '0.86rem' }}>Renseignez les facteurs de risque et vérifiez les signes FAST.</p>
            </div>
          ) : (
            <div className="nm-stack">
              <RiskGauge probability={result.probability} riskLevel={result.risk_level} />
              <div className={`nm-alert ${result.urgent_fast || result.prediction === 1 ? 'nm-alert-danger' : 'nm-alert-success'}`}>
                {result.urgent_fast || result.prediction === 1 ? <AlertCircle size={19} /> : <CheckCircle2 size={19} />}
                <div>
                  <strong>{result.urgent_fast ? 'Signe(s) FAST détecté(s)' : result.prediction === 1 ? 'Facteurs de risque à surveiller' : 'Aucun signe FAST sélectionné'}</strong>
                  <p style={{ fontSize: '0.82rem', marginTop: '0.2rem' }}>
                    {result.urgent_fast ? 'En cas d’apparition soudaine, contactez immédiatement les services d’urgence. Ne retardez pas la prise en charge pour cette évaluation.' : 'Cette estimation ne remplace pas un diagnostic médical.'}
                  </p>
                </div>
              </div>
              {result.factors.length > 0 && (
                <div>
                  <h3 style={{ fontSize: '0.88rem', marginBottom: '0.65rem' }}>Facteurs les plus contributifs</h3>
                  <div className="nm-stack" style={{ gap: '0.65rem' }}>
                    {result.factors.map((factor) => (
                      <div key={factor.name}>
                        <div className="nm-between" style={{ fontSize: '0.8rem', marginBottom: '0.25rem' }}>
                          <span style={{ fontWeight: 600 }}>{factor.name}</span><span className="nm-mono">{factor.value}</span>
                        </div>
                        <div className="nm-progress-track"><div className={`nm-progress-fill ${factor.impact >= 20 ? 'danger' : factor.impact >= 12 ? 'warning' : 'success'}`} style={{ width: `${Math.min(100, Math.max(12, factor.impact * 2.5))}%` }} /></div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="nm-alert nm-alert-info" style={{ fontSize: '0.78rem' }}><Info size={16} /><span>Cet outil est une aide à la décision et ne remplace pas l&apos;avis d&apos;un professionnel de santé.</span></div>
              <button type="button" className="nm-btn nm-btn-outline" onClick={saveResult} disabled={savedNotice}>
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
