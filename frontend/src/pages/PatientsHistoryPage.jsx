import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Download,
  Eye,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearPatientHistory,
  confirmDiagnosticFeedback,
  fetchDiagnosticResults,
  getPatientHistory,
} from '../services/api';

export default function PatientsHistoryPage() {
  const [localRecords, setLocalRecords] = useState(() => getPatientHistory());
  const [serverRecords, setServerRecords] = useState([]);
  const [query, setQuery] = useState('');
  const [moduleFilter, setModuleFilter] = useState('Tous');
  const [riskFilter, setRiskFilter] = useState('Tous');
  const [selected, setSelected] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState('');

  useEffect(() => {
    let active = true;
    fetchDiagnosticResults().then((list) => {
      if (!active) return;
      setServerRecords(
        list.map((item) => ({
          id: item.record_code,
          serverId: item.id,
          patientName: item.patient_name,
          module: item.disease_label,
          date: item.created_at?.slice(0, 16).replace('T', ' ') || '',
          age: item.inputs?.age ?? null,
          probability: item.probability,
          riskLevel: item.risk_level,
          source: item.source,
          summary: item.clinical_note || `Enregistré par ${item.created_by_name}`,
          inputs: item.inputs || {},
          confirmedLabel: item.confirmed_label,
          confirmedBy: item.confirmed_by || '',
        }))
      );
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleConfirmOutcome(record, label) {
    if (!record?.serverId) return;
    setConfirming(true);
    setFeedbackBanner('');
    try {
      const res = await confirmDiagnosticFeedback(record.serverId, label);
      const updated = res.result;
      setServerRecords((prev) =>
        prev.map((item) =>
          item.serverId === record.serverId
            ? {
                ...item,
                confirmedLabel: updated.confirmed_label,
                confirmedBy: updated.confirmed_by || '',
              }
            : item
        )
      );
      setSelected((prev) =>
        prev
          ? {
              ...prev,
              confirmedLabel: updated.confirmed_label,
              confirmedBy: updated.confirmed_by || '',
            }
          : null
      );
      setFeedbackBanner(
        `Diagnostic réel confirmé (${label === 1 ? 'Positif' : 'Négatif'}) et ajouté à la boucle d'apprentissage.`
      );
    } finally {
      setConfirming(false);
    }
  }

  const records = useMemo(() => {
    const seen = new Set(serverRecords.map((r) => r.id));
    return [...serverRecords, ...localRecords.filter((r) => !seen.has(r.id))];
  }, [serverRecords, localRecords]);

  const filtered = useMemo(() => {
    return records.filter((item) => {
      const matchesQuery =
        item.patientName.toLowerCase().includes(query.toLowerCase()) ||
        item.id.toLowerCase().includes(query.toLowerCase()) ||
        item.summary.toLowerCase().includes(query.toLowerCase());
      const matchesModule = moduleFilter === 'Tous' || item.module.includes(moduleFilter);
      const matchesRisk = riskFilter === 'Tous' || item.riskLevel === riskFilter;
      return matchesQuery && matchesModule && matchesRisk;
    });
  }, [records, query, moduleFilter, riskFilter]);

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(filtered, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'neuromed_dossiers_patients.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleClear = () => {
    setLocalRecords(clearPatientHistory());
    setSelected(null);
  };

  return (
    <div className="nm-stack">
      <div className="nm-page-header">
        <div>
          <h1>Historique &amp; Dossiers Patients</h1>
          <p>Consultez, filtrez et exportez les évaluations cliniques enregistrées.</p>
        </div>
        <div className="nm-row">
          <button type="button" className="nm-btn nm-btn-outline" onClick={handleExportJson} disabled={filtered.length === 0}>
            <Download size={16} />
            <span>Exporter JSON</span>
          </button>
          <button type="button" className="nm-btn nm-btn-danger-outline" onClick={handleClear} disabled={records.length === 0}>
            <Trash2 size={16} />
            <span>Vider</span>
          </button>
        </div>
      </div>

      <section className="nm-card">
        <div className="nm-between" style={{ marginBottom: '1.15rem' }}>
          <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: 420 }}>
            <Search
              size={16}
              style={{
                position: 'absolute',
                left: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--nm-text-muted)',
              }}
            />
            <input
              type="search"
              className="nm-input"
              style={{ paddingLeft: '2.35rem' }}
              placeholder="Rechercher par nom, ID ou observation..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="nm-row" style={{ flexWrap: 'wrap' }}>
            <select
              className="nm-select"
              style={{ width: 'auto' }}
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              aria-label="Filtrer par spécialité"
            >
              <option value="Tous">Toutes spécialités</option>
              <option value="Cardiologie">Cardiologie</option>
              <option value="Neurologie">Neurologie</option>
            </select>

            <select
              className="nm-select"
              style={{ width: 'auto' }}
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value)}
              aria-label="Filtrer par niveau de risque"
            >
              <option value="Tous">Tous risques</option>
              <option value="Élevé">Risque Élevé</option>
              <option value="Modéré">Risque Modéré</option>
              <option value="Faible">Risque Faible</option>
            </select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2.5rem 1rem' }}>
            <p style={{ marginBottom: '1rem' }}>Aucun dossier ne correspond aux critères sélectionnés.</p>
            <Link to="/predict/heart" className="nm-btn nm-btn-primary">
              Créer un premier diagnostic
            </Link>
          </div>
        ) : (
          <div className="nm-table-wrap">
            <table className="nm-table">
              <thead>
                <tr>
                  <th>Dossier</th>
                  <th>Module</th>
                  <th>Âge</th>
                  <th>Date</th>
                  <th>Score IA</th>
                  <th>Risque</th>
                  <th>Observations</th>
                  <th style={{ textAlign: 'right' }}>Détail</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item, idx) => {
                  const badgeCls =
                    item.riskLevel === 'Élevé'
                      ? 'nm-badge nm-badge-danger'
                      : item.riskLevel === 'Modéré'
                        ? 'nm-badge nm-badge-warning'
                        : 'nm-badge nm-badge-success';
                  return (
                    <tr key={`${item.serverId ? `srv-${item.serverId}` : (item.id || 'rec')}-${idx}`}>
                      <td>
                        <strong>{item.patientName}</strong>
                        <div className="nm-mono" style={{ fontSize: '0.73rem', color: 'var(--nm-text-muted)' }}>
                          {item.id}
                        </div>
                      </td>
                      <td>{item.module}</td>
                      <td>{item.age} ans</td>
                      <td className="nm-mono" style={{ fontSize: '0.8rem' }}>
                        {item.date}
                      </td>
                      <td className="nm-mono" style={{ fontWeight: 700 }}>
                        {Math.round(item.probability * 100)}%
                      </td>
                      <td>
                        <span className={badgeCls}>{item.riskLevel}</span>
                      </td>
                      <td style={{ fontSize: '0.83rem', color: 'var(--nm-text-secondary)' }}>
                        <div>{item.summary}</div>
                        {item.confirmedLabel !== null && item.confirmedLabel !== undefined && (
                          <span
                            className={`nm-badge ${item.confirmedLabel === 1 ? 'nm-badge-danger' : 'nm-badge-success'}`}
                            style={{ marginTop: '0.25rem' }}
                          >
                            Confirmé : {item.confirmedLabel === 1 ? 'Positif' : 'Négatif'}
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="nm-btn nm-btn-outline nm-btn-sm"
                          onClick={() => setSelected(item)}
                        >
                          <Eye size={14} />
                          <span>Ouvrir</span>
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

      {selected && (
        <div className="nm-modal-overlay" role="dialog" aria-modal="true" onClick={() => setSelected(null)}>
          <div className="nm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="nm-between" style={{ marginBottom: '1rem' }}>
              <div>
                <span className="nm-mono" style={{ fontSize: '0.75rem', color: 'var(--nm-text-muted)' }}>
                  {selected.id}
                </span>
                <h2 style={{ fontSize: '1.25rem' }}>{selected.patientName}</h2>
              </div>
              <button
                type="button"
                className="nm-icon-btn"
                onClick={() => setSelected(null)}
                aria-label="Fermer la fiche"
              >
                <X size={18} />
              </button>
            </div>

            <div className="nm-grid-3" style={{ marginBottom: '1.1rem' }}>
              <div className="nm-card" style={{ padding: '0.85rem' }}>
                <div className="nm-stat-label">Module</div>
                <strong style={{ fontSize: '0.98rem' }}>{selected.module}</strong>
              </div>
              <div className="nm-card" style={{ padding: '0.85rem' }}>
                <div className="nm-stat-label">Probabilité IA</div>
                <strong className="nm-mono" style={{ fontSize: '1.15rem' }}>
                  {Math.round(selected.probability * 100)}%
                </strong>
              </div>
              <div className="nm-card" style={{ padding: '0.85rem' }}>
                <div className="nm-stat-label">Risque</div>
                <strong style={{ fontSize: '0.98rem' }}>{selected.riskLevel}</strong>
              </div>
            </div>

            <div style={{ marginBottom: '1rem' }}>
              <div className="nm-label" style={{ marginBottom: '0.4rem' }}>
                Paramètres cliniques enregistrés
              </div>
              <pre
                style={{
                  background: 'var(--nm-bg-subtle)',
                  border: '1px solid var(--nm-border)',
                  borderRadius: 'var(--nm-radius-md)',
                  padding: '0.9rem',
                  fontSize: '0.78rem',
                  overflowX: 'auto',
                  margin: 0,
                }}
              >
                {JSON.stringify(selected.inputs, null, 2)}
              </pre>
            </div>

            {selected.serverId && (
              <div
                className="nm-stat-pill"
                style={{ marginBottom: '1rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}
              >
                <div className="nm-between">
                  <strong style={{ fontSize: '0.86rem' }}>
                    Validation Clinique (Apprentissage Continu en Boucle)
                  </strong>
                  {selected.confirmedLabel !== null && selected.confirmedLabel !== undefined && (
                    <span
                      className={`nm-badge ${selected.confirmedLabel === 1 ? 'nm-badge-danger' : 'nm-badge-success'}`}
                    >
                      <CheckCircle2 size={13} />
                      <span>
                        Issue réelle : {selected.confirmedLabel === 1 ? 'Positif (1)' : 'Négatif (0)'}
                      </span>
                    </span>
                  )}
                </div>
                <p style={{ fontSize: '0.78rem', color: 'var(--nm-text-secondary)', margin: 0 }}>
                  Confirmez le diagnostic réel constaté pour injecter ce cas anonymisé dans la prochaine
                  boucle de réentraînement IA.
                </p>
                <div className="nm-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="nm-btn nm-btn-outline nm-btn-sm"
                    disabled={confirming}
                    onClick={() => handleConfirmOutcome(selected, 1)}
                  >
                    Confirmer Cas Positif (1)
                  </button>
                  <button
                    type="button"
                    className="nm-btn nm-btn-outline nm-btn-sm"
                    disabled={confirming}
                    onClick={() => handleConfirmOutcome(selected, 0)}
                  >
                    Confirmer Cas Négatif (0)
                  </button>
                </div>
                {feedbackBanner && (
                  <div className="nm-alert nm-alert-success" style={{ padding: '0.45rem 0.65rem', fontSize: '0.8rem' }}>
                    {feedbackBanner}
                  </div>
                )}
              </div>
            )}

            <div className="nm-between">
              <span style={{ fontSize: '0.78rem', color: 'var(--nm-text-muted)' }}>
                Source : {selected.source === 'api' ? 'Serveur API FastAPI' : 'Simulation locale'}
              </span>
              <div className="nm-row">
                <button type="button" className="nm-btn nm-btn-outline nm-no-print" onClick={() => window.print()}>
                  <Printer size={15} />
                  <span>Imprimer</span>
                </button>
                <button type="button" className="nm-btn nm-btn-primary" onClick={() => setSelected(null)}>
                  Fermer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
