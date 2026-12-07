import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  FolderHeart,
  ImageUp,
  Loader2,
  ScanEye,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react';
import RiskGauge from '../components/RiskGauge';
import {
  addPatientRecord,
  fetchPatientDirectory,
  predictSkinImage,
  saveDiagnosticResult,
} from '../services/api';

const DEMO_SAMPLES = [
  {
    id: 'mel',
    label: 'Mélanome (HAM10000)',
    url: '/skin-samples/melanoma_sample.png',
    fileName: 'melanoma_sample.png',
  },
  {
    id: 'bcc',
    label: 'Carcinome basocellulaire',
    url: '/skin-samples/bcc_sample.png',
    fileName: 'bcc_sample.png',
  },
  {
    id: 'nv',
    label: 'Naevus bénin',
    url: '/skin-samples/nevus_sample.png',
    fileName: 'nevus_sample.png',
  },
];

export default function SkinPredictPage() {
  const fileInputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const [patientsDir, setPatientsDir] = useState([]);
  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [patientLabel, setPatientLabel] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    let mounted = true;
    fetchPatientDirectory().then((list) => {
      if (mounted) setPatientsDir(list || []);
    });
    return () => {
      mounted = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }

  async function startCamera() {
    setCameraError('');
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("La capture caméra n'est pas prise en charge par ce navigateur.");
      return;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      setCameraError(
        "Impossible d'accéder à la caméra (permission refusée ou aucun périphérique détecté). Vous pouvez importer une image ci-dessous."
      );
      setCameraActive(false);
    }
  }

  function captureFromCamera() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      setCameraError('Flux vidéo non prêt. Réessayez dans un instant.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `camera-lesion-${Date.now()}.png`, { type: 'image/png' });
        applySelectedFile(file);
        stopCamera();
      },
      'image/png',
      0.95
    );
  }

  function applySelectedFile(file) {
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setResult(null);
    setSavedMsg('');
    setError('');
  }

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (file) {
      stopCamera();
      applySelectedFile(file);
    }
  }

  async function handleLoadSample(sample) {
    stopCamera();
    setError('');
    try {
      const res = await fetch(sample.url);
      if (!res.ok) throw new Error('Échantillon introuvable');
      const blob = await res.blob();
      const file = new File([blob], sample.fileName, { type: blob.type || 'image/png' });
      applySelectedFile(file);
    } catch (err) {
      setError(err.message || "Impossible de charger l'image exemple.");
    }
  }

  async function handleAnalyze(e) {
    e.preventDefault();
    if (!selectedFile) {
      setError('Sélectionnez une photo cutanée ou capturez une image via la caméra.');
      return;
    }
    setLoading(true);
    setError('');
    setSavedMsg('');
    try {
      const res = await predictSkinImage(selectedFile);
      const data = res.data;
      setResult(data);

      const linkedPatient = patientsDir.find((p) => String(p.id) === String(selectedPatientId));
      const displayName = linkedPatient?.full_name || patientLabel.trim() || 'Patient Dermatologie';

      addPatientRecord({
        patientName: displayName,
        module: 'Dermatologie (Peau)',
        probability: data.probability,
        riskLevel: data.risk_level,
        summary: data.summary,
        payload: {
          predicted_subtype: data.predicted_subtype,
          subtype_name: data.predicted_subtype_name,
          ...data.image_summary,
        },
      });

      try {
        await saveDiagnosticResult({
          record_code: `NM-SKIN-${Date.now().toString().slice(-6)}`,
          patient_user_id: selectedPatientId ? Number(selectedPatientId) : null,
          patient_email: linkedPatient?.email || '',
          patient_name: displayName,
          disease: 'skin',
          disease_label: 'Dermatologie (Cancer cutané)',
          probability: data.probability,
          prediction: data.prediction,
          risk_level: data.risk_level,
          factors: data.top_factors || [],
          inputs: {
            subtype: data.predicted_subtype,
            subtype_name: data.predicted_subtype_name,
            ...(data.image_summary || {}),
            ...(data.extracted_features || {}),
          },
          clinical_note: data.summary,
          source: 'api-image',
        });
        setSavedMsg('Analyse dermatoscopique enregistrée dans le dossier clinique.');
      } catch {
        setSavedMsg('Analyse effectuée (historique local mis à jour).');
      }
    } catch (err) {
      setError(err.message || "Erreur pendant l'analyse dermatoscopique.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="nm-stack-lg">
      <div className="nm-page-header">
        <div>
          <span className="nm-badge nm-badge-teal" style={{ marginBottom: '0.5rem' }}>
            <ScanEye size={13} />
            Dermatoscopie IA · HAM10000 (10 015 lésions)
          </span>
          <h1 className="nm-page-title">Dépistage Cancer Cutané par Image & Caméra</h1>
          <p className="nm-page-subtitle">
            Importez une photo de lésion cutanée ou capturez directement avec la caméra pour analyser les
            critères pigmentaires ABCDE (asymétrie, bordures, polychromie) et le profil de risque.
          </p>
        </div>
      </div>

      <div className="nm-grid-main">
        <form className="nm-card nm-stack" onSubmit={handleAnalyze}>
          <div className="nm-grid-2">
            <div className="nm-field">
              <label className="nm-label" htmlFor="skin-patient-select">
                Compte patient lié (optionnel)
              </label>
              <select
                id="skin-patient-select"
                className="nm-input"
                value={selectedPatientId}
                onChange={(e) => setSelectedPatientId(e.target.value)}
              >
                <option value="">Saisie manuelle libre</option>
                {patientsDir.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name} ({p.email})
                  </option>
                ))}
              </select>
            </div>
            <div className="nm-field">
              <label className="nm-label" htmlFor="skin-patient-label">
                Nom / référence dossier
              </label>
              <input
                id="skin-patient-label"
                className="nm-input"
                type="text"
                placeholder="Ex. Mme Dupont — Avant-bras gauche"
                value={patientLabel}
                onChange={(e) => setPatientLabel(e.target.value)}
              />
            </div>
          </div>

          <div className="nm-row" style={{ gap: '0.6rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="nm-btn nm-btn-outline"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={16} />
              <span>Importer une photo</span>
            </button>

            {!cameraActive ? (
              <button type="button" className="nm-btn nm-btn-outline" onClick={startCamera}>
                <Camera size={16} />
                <span>Utiliser la caméra</span>
              </button>
            ) : (
              <>
                <button type="button" className="nm-btn nm-btn-primary" onClick={captureFromCamera}>
                  <Camera size={16} />
                  <span>Capturer l&apos;image</span>
                </button>
                <button type="button" className="nm-btn nm-btn-ghost" onClick={stopCamera}>
                  <Square size={15} />
                  <span>Arrêter caméra</span>
                </button>
              </>
            )}

            <input
              ref={fileInputRef}
              id="skin-file-upload"
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              style={{ display: 'none' }}
            />
          </div>

          {cameraError && <div className="nm-alert nm-alert-info">{cameraError}</div>}

          {cameraActive && (
            <div
              style={{
                borderRadius: '14px',
                overflow: 'hidden',
                border: '1px solid var(--nm-border-strong)',
                background: '#08101c',
                position: 'relative',
              }}
            >
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                style={{ width: '100%', maxHeight: 300, objectFit: 'cover', display: 'block' }}
              />
            </div>
          )}

          <div
            style={{
              border: '1px dashed var(--nm-border-strong)',
              borderRadius: '14px',
              padding: '1rem',
              textAlign: 'center',
              background: 'rgba(13, 148, 136, 0.04)',
            }}
          >
            {previewUrl ? (
              <div className="nm-stack" style={{ alignItems: 'center' }}>
                <img
                  src={previewUrl}
                  alt="Aperçu de la lésion cutanée sélectionnée"
                  style={{
                    width: 220,
                    height: 220,
                    objectFit: 'cover',
                    borderRadius: '12px',
                    border: '2px solid var(--nm-primary)',
                  }}
                />
                <span style={{ fontSize: '0.82rem', color: 'var(--nm-text-secondary)' }}>
                  {selectedFile?.name}
                </span>
              </div>
            ) : (
              <div className="nm-stack" style={{ alignItems: 'center', padding: '1rem 0' }}>
                <ImageUp size={32} style={{ color: 'var(--nm-primary)' }} />
                <p style={{ fontSize: '0.88rem', color: 'var(--nm-text-secondary)' }}>
                  Aucune image sélectionnée. Chargez un cliché (JPG, PNG, WEBP) ou capturez avec votre
                  webcam.
                </p>
              </div>
            )}
          </div>

          <div className="nm-stack" style={{ gap: '0.45rem' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--nm-text-secondary)' }}>
              Ou tester sur une image dermatoscopique réelle (HAM10000) :
            </span>
            <div className="nm-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
              {DEMO_SAMPLES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  className="nm-btn nm-btn-ghost nm-btn-sm"
                  onClick={() => handleLoadSample(sample)}
                >
                  <Sparkles size={13} />
                  <span>{sample.label}</span>
                </button>
              ))}
            </div>
          </div>

          {error && <div className="nm-alert nm-alert-danger">{error}</div>}
          {savedMsg && (
            <div className="nm-alert nm-alert-success">
              <CheckCircle2 size={16} />
              <span>{savedMsg}</span>
            </div>
          )}

          <button type="submit" className="nm-btn nm-btn-primary" disabled={loading || !selectedFile}>
            {loading ? <Loader2 size={16} className="nm-spin" /> : <ScanEye size={16} />}
            <span>{loading ? 'Analyse dermatoscopique...' : 'Analyser la lésion cutanée'}</span>
          </button>
        </form>

        <div className="nm-card nm-stack">
          <div className="nm-card-header">
            <div>
              <h2 className="nm-card-title">Résultat Dermatologique IA</h2>
              <p className="nm-card-subtitle">Score de suspicion tumorale & profil visuel ABCDE</p>
            </div>
          </div>

          {!result ? (
            <div className="nm-empty-state">
              <FolderHeart size={34} style={{ color: 'var(--nm-primary)', opacity: 0.7 }} />
              <p>
                Importez une image cutanée ou capturez avec la caméra pour obtenir une estimation
                dermatoscopique détaillée.
              </p>
            </div>
          ) : (
            <div className="nm-stack">
              <RiskGauge probability={result.probability} riskLevel={result.risk_level} />

              <div className="nm-stat-pill">
                <div style={{ fontSize: '0.78rem', color: 'var(--nm-text-muted)' }}>
                  Profil lésionnel le plus proche
                </div>
                <div style={{ fontWeight: 700, fontSize: '1.05rem', marginTop: '0.15rem' }}>
                  {result.predicted_subtype_name}{' '}
                  <span className="nm-mono" style={{ fontSize: '0.82rem', opacity: 0.75 }}>
                    ({result.predicted_subtype?.toUpperCase()})
                  </span>
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--nm-text-secondary)', marginTop: '0.2rem' }}>
                  Classification : <strong>{result.severity}</strong>
                </div>
              </div>

              {Array.isArray(result.top_subtypes) && result.top_subtypes.length > 0 && (
                <div className="nm-stack" style={{ gap: '0.45rem' }}>
                  <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                    Classes dermatoscopiques probables
                  </div>
                  {result.top_subtypes.map((sub) => (
                    <div key={sub.code} className="nm-stack" style={{ gap: '0.2rem' }}>
                      <div className="nm-between" style={{ fontSize: '0.82rem' }}>
                        <span>
                          {sub.name} ({sub.code.toUpperCase()})
                        </span>
                        <strong className="nm-mono">{Math.round(sub.probability * 100)}%</strong>
                      </div>
                      <div className="nm-progress">
                        <div
                          className="nm-progress-fill"
                          style={{
                            width: `${Math.max(4, Math.round(sub.probability * 100))}%`,
                            background: sub.malignant ? 'var(--nm-danger)' : 'var(--nm-primary)',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {Array.isArray(result.top_factors) && result.top_factors.length > 0 && (
                <div className="nm-stack" style={{ gap: '0.45rem' }}>
                  <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                    Descripteurs visuels contributifs
                  </div>
                  {result.top_factors.map((f) => (
                    <div key={f.name} className="nm-between" style={{ fontSize: '0.8rem' }}>
                      <span>{f.name}</span>
                      <span className="nm-badge nm-badge-teal nm-mono">{f.value}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
