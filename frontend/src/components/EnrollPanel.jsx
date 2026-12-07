import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardPlus, Info, RotateCcw, Save, Sparkles } from 'lucide-react';
import RiskGauge from './RiskGauge';
import { ENROLL_DISEASES, buildEnrollPayload, defaultEnrollValues, getEnrollForm } from '../config/diseaseForms';
import { addPatientRecord, fetchPatientDirectory, predictDisease, saveDiagnosticResult } from '../services/api';

export default function EnrollPanel() {
  const [disease, setDisease] = useState('heart');
  const [values, setValues] = useState(() => defaultEnrollValues('heart'));
  const [patientName, setPatientName] = useState('');
  const [patientUserId, setPatientUserId] = useState('');
  const [clinicalNote, setClinicalNote] = useState('');
  const [patientsDirectory, setPatientsDirectory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    let active = true;
    fetchPatientDirectory().then((list) => {
      if (!active) return;
      setPatientsDirectory(list);
    });
    return () => {
      active = false;
    };
  }, []);

  const fields = useMemo(() => getEnrollForm(disease), [disease]);
  const selected = ENROLL_DISEASES.find((item) => item.id === disease);

  const chooseDisease = (id) => {
    setDisease(id);
    setValues(defaultEnrollValues(id));
    setResult(null);
    setSavedNotice(false);
    setSaveError('');
  };

  const handleChange = (name, value) => {
    setValues((prev) => ({ ...prev, [name]: value }));
    setSavedNotice(false);
  };

  const handlePatientSelect = (idValue) => {
    setPatientUserId(idValue);
    setSavedNotice(false);
    const match = patientsDirectory.find((p) => String(p.id) === String(idValue));
    if (match) {
      setPatientName(match.full_name);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setSavedNotice(false);
    setSaveError('');
    const payload = buildEnrollPayload(disease, values);
    const prediction = await predictDisease(disease, payload);
    setResult({ ...prediction, inputs: payload });
    setLoading(false);
  };

  const handleSaveRecord = async () => {
    if (!result || saving) return;
    setSaving(true);
    setSaveError('');
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const recordCode = `NM-${now.getFullYear()}-${String(now.getTime()).slice(-4)}`;
    const matchedPatient = patientsDirectory.find((p) => String(p.id) === String(patientUserId));
    const finalName = patientName.trim() || matchedPatient?.full_name || `Patient Anonyme (${selected?.label || disease})`;

    addPatientRecord({
      id: recordCode,
      patientName: finalName,
      module: `Enroll — ${selected?.label || disease}`,
      date: dateStr,
      age: Number(values.age) || null,
      probability: result.probability,
      riskLevel: result.risk_level,
      source: result.source,
      summary: clinicalNote.trim() || `${selected?.label || disease} — ${fields.length} variables saisies`,
      inputs: result.inputs,
    });

    try {
      await saveDiagnosticResult({
        record_code: recordCode,
        patient_user_id: matchedPatient ? matchedPatient.id : null,
        patient_email: matchedPatient?.email || '',
        patient_name: finalName,
        disease,
        disease_label: selected?.label || disease,
        probability: result.probability,
        prediction: result.prediction,
        risk_level: result.risk_level,
        factors: result.factors || [],
        inputs: result.inputs || {},
        clinical_note: clinicalNote.trim(),
        source: result.source,
      });
      setSavedNotice(true);
    } catch (err) {
      setSaveError(err.message || 'Sauvegarde serveur indisponible (enregistré localement).');
      setSavedNotice(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="nm-stack">
      <div className="nm-page-header">
        <div>
          <h2 className="nm-card-title">Diagnostic</h2>
          <p>Choisissez la maladie puis renseignez les variables cliniques de son formulaire.</p>
        </div>
        <div className="nm-row" style={{ flexWrap: 'wrap' }}>
          {ENROLL_DISEASES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nm-btn nm-btn-sm ${disease === item.id ? 'nm-btn-primary' : 'nm-btn-outline'}`}
              onClick={() => chooseDisease(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="nm-diagnostic-layout">
        <form className="nm-card" onSubmit={handleSubmit}>
          <div className="nm-form-section">
            <div className="nm-form-section-title">Identification du dossier</div>
            <div className="nm-form-grid">
              <div className="nm-field">
                <label className="nm-label" htmlFor="enroll-patient-account">
                  Compte Patient associé (optionnel)
                </label>
                <select
                  id="enroll-patient-account"
                  className="nm-select"
                  value={patientUserId}
                  onChange={(e) => handlePatientSelect(e.target.value)}
                >
                  <option value="">Dossier libre / non lié à un compte</option>
                  {patientsDirectory.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name} ({p.email})
                    </option>
                  ))}
                </select>
              </div>

              <div className="nm-field">
                <label className="nm-label" htmlFor="enroll-patient-name">
                  Référence / Nom du dossier
                </label>
                <input
                  id="enroll-patient-name"
                  className="nm-input"
                  type="text"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder={`Ex: Dossier #0430 — ${selected?.label || ''}`}
                />
              </div>

              <div className="nm-field" style={{ gridColumn: '1 / -1' }}>
                <label className="nm-label" htmlFor="enroll-clinical-note">
                  Observation médicale (visible dans le profil patient)
                </label>
                <input
                  id="enroll-clinical-note"
                  className="nm-input"
                  type="text"
                  value={clinicalNote}
                  onChange={(e) => setClinicalNote(e.target.value)}
                  placeholder="Ex: Bilan de suivi annuel, contrôle recommandé sous 3 mois..."
                />
              </div>
            </div>
          </div>

          <div className="nm-form-section">
            <div className="nm-form-section-title">
              Variables — {selected?.label} ({fields.length} champs)
            </div>
            <div className="nm-form-grid">
              {fields.map((field) => (
                <div className="nm-field" key={field.name}>
                  <label className="nm-label" htmlFor={`enroll-${field.name}`}>
                    {field.label}
                  </label>
                  {field.kind === 'number' ? (
                    <input
                      id={`enroll-${field.name}`}
                      className="nm-input"
                      type="number"
                      min={field.min}
                      max={field.max}
                      step={field.step}
                      required
                      value={values[field.name]}
                      onChange={(e) => handleChange(field.name, e.target.value)}
                    />
                  ) : (
                    <select
                      id={`enroll-${field.name}`}
                      className="nm-select"
                      value={values[field.name]}
                      onChange={(e) => handleChange(field.name, e.target.value)}
                    >
                      {field.options.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="nm-between" style={{ marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px solid var(--nm-border)' }}>
            <button
              type="button"
              className="nm-btn nm-btn-ghost"
              onClick={() => {
                setValues(defaultEnrollValues(disease));
                setResult(null);
                setSavedNotice(false);
                setSaveError('');
              }}
            >
              <RotateCcw size={16} />
              <span>Réinitialiser</span>
            </button>
            <button type="submit" className="nm-btn nm-btn-primary nm-btn-lg" disabled={loading}>
              <ClipboardPlus size={18} />
              <span>{loading ? 'Analyse en cours...' : `Analyser — ${selected?.label || ''}`}</span>
            </button>
          </div>
        </form>

        <aside className="nm-card nm-result-sticky">
          <div className="nm-card-header">
            <div>
              <h2 className="nm-card-title">Résultat</h2>
              <p className="nm-card-subtitle">Prédiction du modèle {selected?.label}</p>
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
              <h3 style={{ fontSize: '1.05rem', marginBottom: '0.4rem' }}>Prêt pour l&apos;enrôlement</h3>
              <p style={{ fontSize: '0.86rem' }}>
                Choisissez une maladie, complétez les variables puis lancez l&apos;analyse.
              </p>
            </div>
          ) : (
            <div className="nm-stack">
              <RiskGauge probability={result.probability} riskLevel={result.risk_level} />

              <div className="nm-alert nm-alert-info" style={{ fontSize: '0.78rem' }}>
                <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  Maladie analysée : <strong>{selected?.label}</strong> —{' '}
                  {result.prediction === 1 ? 'risque détecté' : 'aucun risque détecté'} (
                  {(result.probability * 100).toFixed(1)}%).
                </span>
              </div>

              {result.factors.length > 0 && (
                <div>
                  <h3 style={{ fontSize: '0.88rem', marginBottom: '0.65rem' }}>Facteurs contributifs</h3>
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
              )}

              {saveError && (
                <div className="nm-alert nm-alert-warning" style={{ fontSize: '0.78rem' }}>
                  <span>{saveError}</span>
                </div>
              )}

              <button
                type="button"
                className="nm-btn nm-btn-outline"
                onClick={handleSaveRecord}
                disabled={savedNotice || saving}
              >
                {savedNotice ? <CheckCircle2 size={16} /> : <Save size={16} />}
                <span>
                  {saving
                    ? 'Enregistrement...'
                    : savedNotice
                      ? 'Enregistré au dossier patient'
                      : 'Sauvegarder au dossier patient'}
                </span>
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
