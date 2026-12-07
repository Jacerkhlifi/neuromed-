import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  FileHeart,
  HeartPulse,
  Phone,
  Printer,
  Save,
  Search,
  ShieldAlert,
  UserRound,
  X,
} from 'lucide-react';
import RiskGauge from '../components/RiskGauge';
import { fetchPatientProfile, updatePatientProfile } from '../services/api';
import { attachFormAriaSync } from '../utils/formAriaSync';

const BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

function formatDate(value) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function PatientProfilePage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [formError, setFormError] = useState('');

  const [fullName, setFullName] = useState('');
  const [dob, setDob] = useState('');
  const [phone, setPhone] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [allergies, setAllergies] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');

  const [query, setQuery] = useState('');
  const [diseaseFilter, setDiseaseFilter] = useState('Tous');
  const [selectedResult, setSelectedResult] = useState(null);

  const profileFormRef = useRef(null);
  const dialogRef = useRef(null);

  const syncFormState = (payload) => {
    setFullName(payload?.user?.full_name || '');
    setDob(payload?.profile?.date_of_birth || '');
    setPhone(payload?.profile?.phone || '');
    setBloodGroup(payload?.profile?.blood_group || '');
    setAllergies(payload?.profile?.allergies || '');
    setEmergencyContact(payload?.profile?.emergency_contact || '');
  };

  useEffect(() => {
    let active = true;
    fetchPatientProfile()
      .then((res) => {
        if (!active) return;
        setData(res);
        syncFormState(res);
        setLoadError('');
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err.message || 'Impossible de charger le profil patient.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!editing) return undefined;
    return attachFormAriaSync(profileFormRef.current);
  }, [editing]);

  // Light-dismiss fallback when <dialog closedby="any"> is unsupported
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return undefined;

    const isOutside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onPointerDown = (e) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, [selectedResult]);

  const openResultDialog = (item) => {
    setSelectedResult(item);
    setTimeout(() => {
      if (dialogRef.current && !dialogRef.current.open) {
        dialogRef.current.showModal();
      }
    }, 0);
  };

  const handleDialogClose = () => {
    if (dialogRef.current) {
      dialogRef.current.returnValue = '';
    }
    setSelectedResult(null);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setFormError('');
    setStatusMessage('');
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector(':invalid');
      firstInvalid?.focus();
      return;
    }

    setSaving(true);
    try {
      const updated = await updatePatientProfile({
        full_name: fullName.trim(),
        date_of_birth: dob.trim(),
        phone: phone.trim(),
        blood_group: bloodGroup.trim(),
        allergies: allergies.trim(),
        emergency_contact: emergencyContact.trim(),
      });
      setData(updated);
      syncFormState(updated);
      setEditing(false);
      setStatusMessage('Profil patient mis à jour.');
    } catch (err) {
      setFormError(err.message || 'Échec de mise à jour du profil.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="nm-card">Chargement de votre profil patient et de vos résultats…</div>;
  }

  if (loadError) {
    return (
      <div className="nm-alert nm-alert-danger" role="alert">
        <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <span>{loadError}</span>
      </div>
    );
  }

  const user = data?.user || {};
  const profile = data?.profile || {};
  const results = data?.results || [];

  const filtered = results.filter((item) => {
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      item.disease_label.toLowerCase().includes(q) ||
      item.record_code.toLowerCase().includes(q) ||
      (item.clinical_note || '').toLowerCase().includes(q) ||
      (item.created_by_name || '').toLowerCase().includes(q);
    const matchesDisease = diseaseFilter === 'Tous' || item.disease_label === diseaseFilter;
    return matchesQuery && matchesDisease;
  });

  const latest = results[0] || null;
  const highRiskCount = results.filter((r) => r.risk_level === 'Élevé').length;
  const distinctDiseases = new Set(results.map((r) => r.disease)).size;
  const diseaseOptions = ['Tous', ...new Set(results.map((r) => r.disease_label))];

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify({ user, profile, results: filtered }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'neuromed_mes_resultats.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="nm-stack">
      <div className="nm-page-header">
        <div>
          <h1>Mon Profil Patient &amp; Mes Résultats</h1>
          <p>
            Consultez vos bilans cliniques NeuroMed, suivez vos facteurs de risque et gardez vos coordonnées médicales à jour.
          </p>
        </div>
        <div className="nm-row" style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className="nm-btn nm-btn-outline"
            onClick={handleExportJson}
            disabled={filtered.length === 0}
          >
            <Download size={16} />
            <span>Exporter mes résultats</span>
          </button>
          <button
            type="button"
            className="nm-btn nm-btn-primary"
            onClick={() => {
              setEditing((prev) => !prev);
              setFormError('');
              setStatusMessage('');
            }}
          >
            <UserRound size={16} />
            <span>{editing ? 'Annuler la modification' : 'Modifier mon profil'}</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="nm-alert nm-alert-success" role="status" aria-live="polite">
          <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{statusMessage}</span>
        </div>
      )}

      {formError && (
        <div className="nm-alert nm-alert-danger" role="alert">
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{formError}</span>
        </div>
      )}

      <section className="nm-grid-4">
        <div className="nm-stat-card">
          <div className="nm-stat-top">
            <span className="nm-stat-label">Bilans disponibles</span>
            <div className="nm-stat-icon teal">
              <FileHeart size={19} />
            </div>
          </div>
          <div className="nm-stat-value nm-mono">{results.length}</div>
          <div className="nm-stat-foot">
            <span>Résultats enregistrés dans votre dossier</span>
          </div>
        </div>

        <div className="nm-stat-card">
          <div className="nm-stat-top">
            <span className="nm-stat-label">Dernier score IA</span>
            <div className="nm-stat-icon blue">
              <Activity size={19} />
            </div>
          </div>
          <div className="nm-stat-value nm-mono">
            {latest ? `${Math.round(latest.probability * 100)}%` : '—'}
          </div>
          <div className="nm-stat-foot">
            <span>{latest ? `${latest.disease_label} (${latest.risk_level})` : 'Aucun examen'}</span>
          </div>
        </div>

        <div className="nm-stat-card">
          <div className="nm-stat-top">
            <span className="nm-stat-label">Spécialités suivies</span>
            <div className="nm-stat-icon emerald">
              <HeartPulse size={19} />
            </div>
          </div>
          <div className="nm-stat-value nm-mono">{distinctDiseases}</div>
          <div className="nm-stat-foot">
            <span>Modules cliniques évalués</span>
          </div>
        </div>

        <div className="nm-stat-card">
          <div className="nm-stat-top">
            <span className="nm-stat-label">Alertes prioritaires</span>
            <div className="nm-stat-icon rose">
              <ShieldAlert size={19} />
            </div>
          </div>
          <div className="nm-stat-value nm-mono">{highRiskCount}</div>
          <div className="nm-stat-foot">
            <span>Résultat(s) à risque élevé</span>
          </div>
        </div>
      </section>

      <section className="nm-card nm-stack">
        <div className="nm-between">
          <div className="nm-row">
            <div className="nm-stat-icon teal">
              <UserRound size={19} />
            </div>
            <div>
              <h2 className="nm-card-title">{user.full_name}</h2>
              <p className="nm-card-subtitle nm-mono">{user.email}</p>
            </div>
          </div>
          <span className="nm-badge nm-badge-info">Dossier Patient</span>
        </div>

        {!editing ? (
          <dl className="nm-profile-dl">
            <div className="nm-profile-dl-item">
              <dt>Date de naissance</dt>
              <dd className="nm-mono">{profile.date_of_birth || 'Non renseignée'}</dd>
            </div>
            <div className="nm-profile-dl-item">
              <dt>Téléphone</dt>
              <dd className="nm-mono">{profile.phone || 'Non renseigné'}</dd>
            </div>
            <div className="nm-profile-dl-item">
              <dt>Groupe sanguin</dt>
              <dd className="nm-mono">{profile.blood_group || 'Non renseigné'}</dd>
            </div>
            <div className="nm-profile-dl-item">
              <dt>Allergies connues</dt>
              <dd>{profile.allergies || 'Aucune déclarée'}</dd>
            </div>
            <div className="nm-profile-dl-item" style={{ gridColumn: '1 / -1' }}>
              <dt>Contact d&apos;urgence</dt>
              <dd className="nm-row">
                <Phone size={14} color="var(--nm-primary)" />
                <span>{profile.emergency_contact || 'Non renseigné'}</span>
              </dd>
            </div>
          </dl>
        ) : (
          <form
            ref={profileFormRef}
            onSubmit={handleSaveProfile}
            className="nm-stack"
            aria-label="Modifier les informations du profil patient"
          >
            <div className="nm-form-grid">
              <div className="nm-field nm-auth-field">
                <label className="nm-label" htmlFor="profile-full-name">
                  Nom complet <span aria-hidden="true">*</span>
                </label>
                <input
                  id="profile-full-name"
                  name="full_name"
                  type="text"
                  className="nm-input nm-auth-input"
                  autoComplete="name"
                  required
                  minLength={2}
                  maxLength={100}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  data-error="profile-name-error"
                />
                <div id="profile-name-error" className="nm-field-error">
                  Le nom doit contenir au moins 2 caractères.
                </div>
              </div>

              <div className="nm-field nm-auth-field">
                <label className="nm-label" htmlFor="profile-dob">
                  Date de naissance
                </label>
                <input
                  id="profile-dob"
                  name="date_of_birth"
                  type="date"
                  className="nm-input nm-auth-input"
                  autoComplete="bday"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                />
              </div>

              <div className="nm-field nm-auth-field">
                <label className="nm-label" htmlFor="profile-phone">
                  Téléphone
                </label>
                <input
                  id="profile-phone"
                  name="phone"
                  type="tel"
                  className="nm-input nm-auth-input"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+33 6 00 00 00 00"
                />
              </div>

              <div className="nm-field nm-auth-field">
                <label className="nm-label" htmlFor="profile-blood">
                  Groupe sanguin
                </label>
                <select
                  id="profile-blood"
                  name="blood_group"
                  className="nm-select nm-auth-input"
                  value={bloodGroup}
                  onChange={(e) => setBloodGroup(e.target.value)}
                >
                  {BLOOD_GROUPS.map((bg) => (
                    <option key={bg || 'empty'} value={bg}>
                      {bg || 'Non renseigné'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="nm-field nm-auth-field">
                <label className="nm-label" htmlFor="profile-allergies">
                  Allergies connues
                </label>
                <input
                  id="profile-allergies"
                  name="allergies"
                  type="text"
                  className="nm-input nm-auth-input"
                  value={allergies}
                  onChange={(e) => setAllergies(e.target.value)}
                  placeholder="Ex: Pénicilline, Arachides..."
                />
              </div>

              <div className="nm-field nm-auth-field">
                <label className="nm-label" htmlFor="profile-emergency">
                  Contact d&apos;urgence
                </label>
                <input
                  id="profile-emergency"
                  name="emergency_contact"
                  type="text"
                  className="nm-input nm-auth-input"
                  value={emergencyContact}
                  onChange={(e) => setEmergencyContact(e.target.value)}
                  placeholder="Nom et téléphone du proche"
                />
              </div>
            </div>

            <div className="nm-row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="nm-btn nm-btn-ghost"
                onClick={() => {
                  syncFormState(data);
                  setEditing(false);
                }}
              >
                Annuler
              </button>
              <button type="submit" className="nm-btn nm-btn-primary" disabled={saving}>
                <Save size={16} />
                <span>{saving ? 'Enregistrement...' : 'Enregistrer les modifications'}</span>
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="nm-card nm-stack">
        <div className="nm-between">
          <div>
            <h2 className="nm-card-title">Mes Résultats d&apos;Analyses IA</h2>
            <p className="nm-card-subtitle">
              Historique complet de vos évaluations médicales réalisées par votre équipe soignante.
            </p>
          </div>
          <search>
            <div className="nm-row" style={{ flexWrap: 'wrap' }}>
              <div style={{ position: 'relative', minWidth: 220 }}>
                <Search
                  size={15}
                  style={{
                    position: 'absolute',
                    left: 11,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--nm-text-muted)',
                  }}
                />
                <input
                  type="search"
                  className="nm-input"
                  style={{ paddingLeft: '2.2rem' }}
                  placeholder="Rechercher un résultat..."
                  aria-label="Rechercher dans mes résultats"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <select
                className="nm-select"
                style={{ width: 'auto' }}
                aria-label="Filtrer par spécialité"
                value={diseaseFilter}
                onChange={(e) => setDiseaseFilter(e.target.value)}
              >
                {diseaseOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt === 'Tous' ? 'Toutes spécialités' : opt}
                  </option>
                ))}
              </select>
            </div>
          </search>
        </div>

        {filtered.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2rem 1rem', color: 'var(--nm-text-muted)' }}>
            Aucun résultat clinique disponible pour ces critères.
          </div>
        ) : (
          <div tabIndex={0} role="region" aria-labelledby="patient-results-caption" className="nm-responsive-table-wrap">
            <table className="nm-responsive-table nm-patient-results-table">
              <caption id="patient-results-caption" className="nm-table-caption">
                Résultats des évaluations médicales de {user.full_name}
              </caption>
              <thead>
                <tr>
                  <th>Examen</th>
                  <th>Médecin</th>
                  <th>Score IA</th>
                  <th>Risque</th>
                  <th>Date</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => {
                  const badgeCls =
                    item.risk_level === 'Élevé'
                      ? 'nm-badge nm-badge-danger'
                      : item.risk_level === 'Modéré'
                        ? 'nm-badge nm-badge-warning'
                        : 'nm-badge nm-badge-success';
                  return (
                    <tr key={item.id}>
                      <th>
                        <div>{item.disease_label}</div>
                        <div className="nm-mono" style={{ fontSize: '0.73rem', color: 'var(--nm-text-muted)' }}>
                          {item.record_code}
                        </div>
                      </th>
                      <td>{item.created_by_name}</td>
                      <td className="nm-mono" style={{ fontWeight: 700 }}>
                        {Math.round(item.probability * 100)}%
                      </td>
                      <td>
                        <span className={badgeCls}>{item.risk_level}</span>
                      </td>
                      <td className="nm-mono" style={{ fontSize: '0.78rem' }}>
                        {formatDate(item.created_at)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="nm-btn nm-btn-outline nm-btn-sm"
                          onClick={() => openResultDialog(item)}
                        >
                          <Eye size={14} />
                          <span>Consulter</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <dialog
        ref={dialogRef}
        closedby="any"
        aria-labelledby="patient-result-dialog-title"
        className="nm-native-dialog"
        onClose={handleDialogClose}
      >
        {selectedResult && (
          <div className="nm-stack">
            <div className="nm-between">
              <div>
                <span className="nm-mono" style={{ fontSize: '0.75rem', color: 'var(--nm-text-muted)' }}>
                  {selectedResult.record_code} · {formatDate(selectedResult.created_at)}
                </span>
                <h1 id="patient-result-dialog-title" style={{ fontSize: '1.3rem', marginTop: '0.15rem' }}>
                  Bilan {selectedResult.disease_label}
                </h1>
                <p className="nm-card-subtitle">Réalisé par {selectedResult.created_by_name}</p>
              </div>
              <button
                type="button"
                className="nm-icon-btn"
                aria-label="Fermer la fenêtre de résultat"
                onClick={() => dialogRef.current?.close()}
              >
                <X size={18} />
              </button>
            </div>

            <RiskGauge probability={selectedResult.probability} riskLevel={selectedResult.risk_level} />

            {selectedResult.clinical_note && (
              <div className="nm-alert nm-alert-info">
                <div>
                  <strong>Observation médicale</strong>
                  <p style={{ fontSize: '0.85rem', marginTop: '0.2rem' }}>{selectedResult.clinical_note}</p>
                </div>
              </div>
            )}

            {Array.isArray(selectedResult.factors) && selectedResult.factors.length > 0 && (
              <div>
                <h2 style={{ fontSize: '0.94rem', marginBottom: '0.6rem' }}>Principaux facteurs analysés</h2>
                <div className="nm-stack" style={{ gap: '0.55rem' }}>
                  {selectedResult.factors.map((factor) => (
                    <div key={factor.name}>
                      <div className="nm-between" style={{ fontSize: '0.82rem', marginBottom: '0.2rem' }}>
                        <span style={{ fontWeight: 600 }}>{factor.name}</span>
                        <span className="nm-mono" style={{ color: 'var(--nm-text-muted)' }}>
                          {factor.value}
                        </span>
                      </div>
                      <div className="nm-progress-track">
                        <div
                          className={`nm-progress-fill ${
                            factor.impact >= 20 ? 'danger' : factor.impact >= 12 ? 'warning' : 'success'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(12, factor.impact * 2.5))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedResult.inputs && Object.keys(selectedResult.inputs).length > 0 && (
              <div>
                <h2 style={{ fontSize: '0.94rem', marginBottom: '0.5rem' }}>Paramètres enregistrés</h2>
                <div className="nm-dialog-inputs-grid">
                  {Object.entries(selectedResult.inputs).map(([key, val]) => (
                    <div key={key} className="nm-dialog-input-chip">
                      <span className="nm-mono" style={{ color: 'var(--nm-text-muted)', fontSize: '0.73rem' }}>
                        {key}
                      </span>
                      <strong className="nm-mono" style={{ fontSize: '0.84rem' }}>
                        {String(val)}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form method="dialog" className="nm-between" style={{ paddingTop: '0.75rem', borderTop: '1px solid var(--nm-border)' }}>
              <button
                type="button"
                className="nm-btn nm-btn-outline"
                onClick={() => window.print()}
              >
                <Printer size={16} />
                <span>Imprimer</span>
              </button>
              <button type="submit" className="nm-btn nm-btn-primary" autoFocus>
                Fermer
              </button>
            </form>
          </div>
        )}
      </dialog>
    </div>
  );
}
