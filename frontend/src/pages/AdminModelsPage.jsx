import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FlaskConical,
  Play,
  RefreshCw,
  ShieldCheck,
  Upload,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/authStore';
import {
  fetchAdminOverview,
  fetchAdminTrainingStatus,
  fetchPaperComparisonSummary,
  runLoopCycleNow,
  startAdminTraining,
  updateAdminUser,
  updateLoopConfig,
  uploadFeedbackCsv,
  verifyAdminModels,
} from '../services/api';

function pct(value) {
  if (value === null || value === undefined) return '—';
  return `${(Number(value) * 100).toFixed(1)}%`;
}

function num3(value) {
  if (value === null || value === undefined) return '—';
  return Number(value).toFixed(3);
}

function deltaLabel(value) {
  if (value === null || value === undefined) return '—';
  const signed = Number(value) * 100;
  return `${signed >= 0 ? '+' : ''}${signed.toFixed(1)} pts`;
}

export default function AdminModelsPage() {
  const { user: currentUser } = useAuth();
  const [overview, setOverview] = useState(null);
  const [rpiSummary, setRpiSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedStrategy, setSelectedStrategy] = useState('auto');
  const [benchmarkDisease, setBenchmarkDisease] = useState('heart');
  const [verifyingTarget, setVerifyingTarget] = useState(null);
  const [trainingStarting, setTrainingStarting] = useState(false);
  const [banner, setBanner] = useState(null);
  const [error, setError] = useState('');
  const [csvDisease, setCsvDisease] = useState('heart');
  const [csvUploading, setCsvUploading] = useState(false);
  const [loopSaving, setLoopSaving] = useState(false);
  const csvInputRef = useRef(null);
  const pollRef = useRef(null);

  const loadOverview = useCallback(async () => {
    try {
      const [data, summaryRes] = await Promise.all([
        fetchAdminOverview(),
        fetchPaperComparisonSummary(),
      ]);
      setOverview(data);
      if (summaryRes?.data) setRpiSummary(summaryRes.data);
      setError('');
      return data;
    } catch (err) {
      setError(err.message || "Impossible de charger le tableau d'administration.");
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([fetchAdminOverview(), fetchPaperComparisonSummary()])
      .then(([data, summaryRes]) => {
        if (!active) return;
        setOverview(data);
        if (summaryRes?.data) setRpiSummary(summaryRes.data);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || "Impossible de charger le tableau d'administration.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  const trainingStatus = overview?.training?.status;

  useEffect(() => {
    if (trainingStatus !== 'running') {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      return undefined;
    }

    if (!pollRef.current) {
      pollRef.current = setInterval(async () => {
        try {
          const state = await fetchAdminTrainingStatus();
          setOverview((prev) => (prev ? { ...prev, training: state } : prev));
          if (state.status !== 'running') {
            clearInterval(pollRef.current);
            pollRef.current = null;
            await loadOverview();
            setBanner(
              state.status === 'completed'
                ? 'Réentraînement et vérification des modèles terminés avec succès.'
                : `Échec du réentraînement : ${state.error || 'erreur inconnue'}`
            );
          }
        } catch {
          /* keep polling cleanly */
        }
      }, 1500);
    }

    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [trainingStatus, loadOverview]);

  const handleVerify = async (disease = null) => {
    setError('');
    setVerifyingTarget(disease || 'all');
    try {
      const results = await verifyAdminModels(disease);
      await loadOverview();
      const passedCount = results.filter((item) => item.status === 'passed').length;
      setBanner(
        `Vérification en direct terminée : ${passedCount}/${results.length} modèle(s) validé(s) sur les jeux de test.`
      );
    } catch (err) {
      setError(err.message || 'Échec de la vérification en direct.');
    } finally {
      setVerifyingTarget(null);
    }
  };

  const handleTrain = async (disease = 'all', strategyOverride = null) => {
    const strategyToUse = strategyOverride || selectedStrategy;
    setError('');
    setTrainingStarting(true);
    try {
      const state = await startAdminTraining(disease, strategyToUse);
      setOverview((prev) => (prev ? { ...prev, training: state } : prev));
      setBanner(
        disease === 'all'
          ? `Réentraînement complet (${strategyToUse}) des 4 modèles lancé en arrière-plan…`
          : `Réentraînement de ${disease} (${strategyToUse}) lancé…`
      );
    } catch (err) {
      setError(err.message || "Impossible de lancer l'entraînement.");
    } finally {
      setTrainingStarting(false);
    }
  };

  const handleRoleChange = async (targetUser, nextRole) => {
    setError('');
    try {
      await updateAdminUser(targetUser.id, { role: nextRole });
      await loadOverview();
      setBanner(`Rôle de ${targetUser.email} mis à jour (${nextRole}).`);
    } catch (err) {
      setError(err.message || 'Mise à jour impossible.');
    }
  };

  const handleToggleActive = async (targetUser) => {
    setError('');
    try {
      await updateAdminUser(targetUser.id, { is_active: !targetUser.is_active });
      await loadOverview();
      setBanner(
        `Compte ${targetUser.email} ${targetUser.is_active ? 'désactivé' : 'réactivé'}.`
      );
    } catch (err) {
      setError(err.message || 'Mise à jour impossible.');
    }
  };

  const handleLoopConfigPatch = async (patch) => {
    setError('');
    setLoopSaving(true);
    try {
      const nextLoop = await updateLoopConfig(patch);
      setOverview((prev) => (prev ? { ...prev, loop: nextLoop } : prev));
      setBanner('Configuration de la boucle continue enregistrée.');
    } catch (err) {
      setError(err.message || 'Impossible de mettre à jour la boucle continue.');
    } finally {
      setLoopSaving(false);
    }
  };

  const handleRunLoopNow = async () => {
    setError('');
    setTrainingStarting(true);
    try {
      const state = await runLoopCycleNow(loopConfig.target || 'all', loopConfig.strategy || 'auto');
      setOverview((prev) => (prev ? { ...prev, training: state } : prev));
      setBanner("Cycle d'apprentissage en boucle (Champion/Challenger) démarré en arrière-plan…");
    } catch (err) {
      setError(err.message || 'Impossible de démarrer un cycle en boucle.');
    } finally {
      setTrainingStarting(false);
    }
  };

  const handleCsvUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setCsvUploading(true);
    try {
      const res = await uploadFeedbackCsv(csvDisease, file);
      await loadOverview();
      setBanner(
        `CSV importé (${csvDisease}) : ${res.inserted} cas labellisé(s) ajouté(s) à la file de réentraînement (${res.rejected} ignoré(s)).`
      );
    } catch (err) {
      setError(err.message || "Échec de l'import CSV.");
    } finally {
      setCsvUploading(false);
      if (csvInputRef.current) csvInputRef.current.value = '';
    }
  };

  if (loading) {
    return <div className="nm-card">Chargement du panneau d&apos;administration IA…</div>;
  }

  const models = overview?.models || [];
  const strategies = overview?.strategies || [{ id: 'auto', label: 'Auto (Meilleure CV)' }];
  const training = overview?.training || { status: 'idle', completed: [], results: {} };
  const loopState = overview?.loop || {};
  const loopConfig = loopState.config || {
    enabled: false,
    interval_minutes: 15,
    min_new_samples: 5,
    auto_promote: true,
    target: 'all',
    strategy: 'auto',
    total_cycles: 0,
  };
  const pendingCounts = loopState.pending_counts || {};
  const feedbackCounts = loopState.feedback_counts || {};
  const loopRuns = loopState.runs || [];
  const recentLogs = overview?.telemetry?.recent || [];
  const users = overview?.users || [];
  const activeBenchmarkModel = models.find((m) => m.disease === benchmarkDisease) || models[0];
  const activeBenchmarks = activeBenchmarkModel?.strategy_benchmarks || [];

  const readyCount = models.filter((m) => m.artifacts?.model_ready).length;
  const healthyCount = models.filter((m) => m.health === 'healthy').length;
  const verifiedPassed = models.filter((m) => m.last_verification?.status === 'passed').length;
  const totalInferences = models.reduce((sum, m) => sum + (m.telemetry?.total_calls || 0), 0);
  const isTraining = training.status === 'running';

  return (
    <div className="nm-stack">
      <div className="nm-page-header">
        <div>
          <h1>Administration &amp; Performance des Modèles IA</h1>
          <p>
            Contrôlez la qualité de prédiction, comparez les stratégies ML et réentraînez les pipelines.
          </p>
        </div>
        <div className="nm-row" style={{ flexWrap: 'wrap' }}>
          <select
            className="nm-select"
            aria-label="Stratégie d'entraînement"
            style={{ width: 'auto', minWidth: 215 }}
            value={selectedStrategy}
            onChange={(e) => setSelectedStrategy(e.target.value)}
            disabled={isTraining}
          >
            {strategies.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="nm-btn nm-btn-outline"
            disabled={verifyingTarget !== null || isTraining}
            onClick={() => handleVerify(null)}
          >
            <FlaskConical size={16} />
            <span>{verifyingTarget === 'all' ? 'Vérification...' : `Vérifier les ${models.length || 5} modèles`}</span>
          </button>
          <button
            type="button"
            className="nm-btn nm-btn-primary"
            disabled={isTraining || trainingStarting}
            onClick={() => handleTrain('all')}
          >
            <Play size={16} />
            <span>{isTraining ? 'Entraînement en cours...' : 'Réentraîner tous les modèles'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="nm-alert nm-alert-danger" role="alert">
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {banner && (
        <div className="nm-alert nm-alert-info" role="status" aria-live="polite">
          <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{banner}</span>
        </div>
      )}

      {isTraining && (
        <div className="nm-alert nm-alert-warning" role="status" aria-live="polite">
          <RefreshCw size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Entraînement en cours ({training.target})</strong>
            <p style={{ fontSize: '0.84rem', marginTop: '0.2rem' }}>
              Étape active : <span className="nm-mono">{training.current_disease || 'finalisation'}</span> · Terminés :{' '}
              {training.completed?.length || 0}
            </p>
          </div>
        </div>
      )}

      <section className="nm-grid-4">
        <div className="nm-stat-card">
          <div className="nm-stat-top">
            <span className="nm-stat-label">Pipelines chargés</span>
            <div className="nm-stat-icon teal">
              <Cpu size={19} />
            </div>
          </div>
          <div className="nm-stat-value nm-mono">
            {readyCount} / {models.length}
          </div>
          <div className="nm-stat-foot">
            <span>Modèles .joblib disponibles</span>
          </div>
        </div>

        <div className="nm-stat-card">
          <div className="nm-stat-top">
            <span className="nm-stat-label">Modèles nominaux</span>
            <div className="nm-stat-icon amber">
              <ShieldCheck size={19} />
            </div>
          </div>
          <div className="nm-stat-value nm-mono">
            {healthyCount} / {models.length}
          </div>
          <div className="nm-stat-foot">
            <span>{models.length - healthyCount} modèle(s) avec alerte qualité</span>
          </div>
        </div>

        <div className="nm-stat-card">
          <div className="nm-stat-top">
            <span className="nm-stat-label">Tests live validés</span>
            <div className="nm-stat-icon emerald">
              <FlaskConical size={19} />
            </div>
          </div>
          <div className="nm-stat-value nm-mono">
            {verifiedPassed} / {models.length}
          </div>
          <div className="nm-stat-foot">
            <span>Vérification jeu de test stratifié</span>
          </div>
        </div>

        <div className="nm-stat-card">
          <div className="nm-stat-top">
            <span className="nm-stat-label">Inférences journalisées</span>
            <div className="nm-stat-icon blue">
              <Activity size={19} />
            </div>
          </div>
          <div className="nm-stat-value nm-mono">{totalInferences}</div>
          <div className="nm-stat-foot">
            <span>Appels API enregistrés en base</span>
          </div>
        </div>
      </section>

      <section className="nm-card nm-stack">
        <div className="nm-between">
          <div>
            <h2 className="nm-card-title">Diagnostic de Performance par Modèle</h2>
            <p className="nm-card-subtitle">
              Comparaison Stacking vs Random Forest, alertes de seuil/surapprentissage et actions d&apos;entraînement.
            </p>
          </div>
          <button type="button" className="nm-btn nm-btn-ghost nm-btn-sm" onClick={loadOverview}>
            <RefreshCw size={15} />
            <span>Actualiser</span>
          </button>
        </div>

        <div tabIndex={0} role="region" aria-labelledby="admin-models-caption" className="nm-responsive-table-wrap">
          <table className="nm-responsive-table nm-admin-models-table">
            <caption id="admin-models-caption" className="nm-table-caption">
              Performance, vérification en direct et statut d&apos;entraînement des modèles cliniques
            </caption>
            <thead>
              <tr>
                <th>Modèle &amp; Stratégie</th>
                <th>Santé &amp; Diagnostic</th>
                <th>Évaluation (Test)</th>
                <th>CV &amp; Généralisation</th>
                <th>Vérification Live</th>
                <th>Télémétrie API</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {models.map((item) => {
                const ver = item.last_verification;
                const badgeClass =
                  item.health === 'healthy'
                    ? 'nm-badge-success'
                    : item.health === 'warning'
                      ? 'nm-badge-warning'
                      : 'nm-badge-danger';
                const badgeLabel =
                  item.health === 'healthy' ? 'Optimal' : item.health === 'warning' ? 'À surveiller' : 'Erreur';

                return (
                  <tr key={item.disease}>
                    <th>
                      <div>{item.label}</div>
                      <div className="nm-mono" style={{ fontSize: '0.73rem', color: 'var(--nm-primary)' }}>
                        {item.selected_strategy_label || item.selected_strategy}
                      </div>
                      <div className="nm-mono" style={{ fontSize: '0.71rem', color: 'var(--nm-text-muted)' }}>
                        {item.disease} · {item.feature_count} var · {item.dataset_rows || 0} lignes
                      </div>
                    </th>
                    <td>
                      <span className={`nm-badge ${badgeClass}`}>{badgeLabel}</span>
                      <div style={{ fontSize: '0.78rem', color: 'var(--nm-text-secondary)', marginTop: '0.35rem', maxWidth: 280 }}>
                        {item.notes?.[0] || '—'}
                      </div>
                    </td>
                    <td className="nm-mono" style={{ fontSize: '0.8rem' }}>
                      <div>Acc: {pct(item.metrics?.accuracy)}</div>
                      <div>AUC: {num3(item.metrics?.roc_auc)}</div>
                      <div>F1: {pct(item.metrics?.f1_score)}</div>
                    </td>
                    <td className="nm-mono" style={{ fontSize: '0.8rem' }}>
                      <div>CV Acc: {pct(item.cv_accuracy)}</div>
                      <div>CV AUC: {num3(item.cv_roc_auc)}</div>
                      <div>Gap: {deltaLabel(item.overfit_gap)}</div>
                    </td>
                    <td>
                      {ver ? (
                        <div>
                          <span className={`nm-badge ${ver.status === 'passed' ? 'nm-badge-success' : 'nm-badge-warning'}`}>
                            {ver.status === 'passed' ? 'Validé' : 'Écart'}
                          </span>
                          <div className="nm-mono" style={{ fontSize: '0.75rem', marginTop: '0.3rem' }}>
                            AUC {num3(ver.roc_auc)} · {ver.latency_ms} ms
                          </div>
                        </div>
                      ) : (
                        <span className="nm-badge nm-badge-neutral">Non testé</span>
                      )}
                    </td>
                    <td className="nm-mono" style={{ fontSize: '0.8rem' }}>
                      <div>{item.telemetry?.total_calls || 0} appel(s)</div>
                      <div style={{ color: 'var(--nm-text-muted)' }}>{item.telemetry?.avg_latency_ms || 0} ms moy.</div>
                    </td>
                    <td>
                      <div className="nm-row" style={{ flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="nm-btn nm-btn-outline nm-btn-sm"
                          disabled={verifyingTarget !== null || isTraining}
                          onClick={() => handleVerify(item.disease)}
                        >
                          {verifyingTarget === item.disease ? 'Test...' : 'Tester'}
                        </button>
                        <button
                          type="button"
                          className="nm-btn nm-btn-primary nm-btn-sm"
                          disabled={isTraining || trainingStarting}
                          onClick={() => handleTrain(item.disease)}
                        >
                          Réentraîner
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="nm-card nm-stack">
        <div className="nm-between">
          <div>
            <h2 className="nm-card-title">Apprentissage Continu en Boucle (Closed-Loop ML)</h2>
            <p className="nm-card-subtitle">
              Réentraînement périodique ou sur seuil dès qu&apos;un lot de diagnostics confirmés (dossiers patients
              ou CSV labellisés) est collecté, avec contrôle qualité Champion/Challenger avant mise en production.
            </p>
          </div>
          <span className={`nm-badge ${loopConfig.enabled ? 'nm-badge-success' : 'nm-badge-neutral'}`}>
            {loopConfig.enabled ? `Boucle active · ${loopConfig.total_cycles || 0} cycle(s)` : `En pause · ${loopConfig.total_cycles || 0} cycle(s)`}
          </span>
        </div>

        <div className="nm-grid-3">
          <div className="nm-stat-pill nm-stack" style={{ gap: '0.5rem' }}>
            <div className="nm-between">
              <strong style={{ fontSize: '0.88rem' }}>Boucle automatique</strong>
              <label className="nm-switch" aria-label="Activer la boucle automatique">
                <input
                  type="checkbox"
                  checked={Boolean(loopConfig.enabled)}
                  disabled={loopSaving}
                  onChange={(e) => handleLoopConfigPatch({ enabled: e.target.checked })}
                />
                <span className="nm-switch-track" />
              </label>
            </div>
            <div className="nm-between">
              <span style={{ fontSize: '0.8rem', color: 'var(--nm-text-secondary)' }}>Auto-promotion Champion</span>
              <label className="nm-switch" aria-label="Activer l'auto-promotion Champion/Challenger">
                <input
                  type="checkbox"
                  checked={Boolean(loopConfig.auto_promote)}
                  disabled={loopSaving}
                  onChange={(e) => handleLoopConfigPatch({ auto_promote: e.target.checked })}
                />
                <span className="nm-switch-track" />
              </label>
            </div>
          </div>

          <div className="nm-stat-pill nm-stack" style={{ gap: '0.5rem' }}>
            <div className="nm-between">
              <label htmlFor="loop-interval-select" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                Fréquence de boucle
              </label>
              <select
                id="loop-interval-select"
                className="nm-input"
                style={{ width: 'auto', minHeight: 'auto', padding: '0.28rem 0.5rem', fontSize: '0.8rem' }}
                value={loopConfig.interval_minutes}
                disabled={loopSaving}
                onChange={(e) => handleLoopConfigPatch({ interval_minutes: Number(e.target.value) })}
              >
                <option value={1}>Toutes les 1 min (Démo)</option>
                <option value={5}>Toutes les 5 min</option>
                <option value={15}>Toutes les 15 min</option>
                <option value={60}>Toutes les 60 min</option>
                <option value={360}>Toutes les 6 heures</option>
              </select>
            </div>
            <div className="nm-between">
              <label htmlFor="loop-threshold-select" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                Seuil nouveaux cas
              </label>
              <select
                id="loop-threshold-select"
                className="nm-input"
                style={{ width: 'auto', minHeight: 'auto', padding: '0.28rem 0.5rem', fontSize: '0.8rem' }}
                value={loopConfig.min_new_samples}
                disabled={loopSaving}
                onChange={(e) => handleLoopConfigPatch({ min_new_samples: Number(e.target.value) })}
              >
                <option value={1}>1 nouveau cas</option>
                <option value={3}>3 nouveaux cas</option>
                <option value={5}>5 nouveaux cas</option>
                <option value={10}>10 nouveaux cas</option>
                <option value={25}>25 nouveaux cas</option>
              </select>
            </div>
          </div>

          <div className="nm-stat-pill nm-stack" style={{ gap: '0.55rem' }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 700 }}>Importer de nouvelles données (CSV labellisé)</div>
            <div className="nm-row" style={{ gap: '0.45rem', flexWrap: 'wrap' }}>
              <select
                aria-label="Pathologie CSV"
                className="nm-input"
                style={{ width: 'auto', minHeight: 'auto', padding: '0.3rem 0.5rem', fontSize: '0.8rem' }}
                value={csvDisease}
                onChange={(e) => setCsvDisease(e.target.value)}
              >
                {models.map((m) => (
                  <option key={m.disease} value={m.disease}>
                    {m.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="nm-btn nm-btn-outline nm-btn-sm"
                disabled={csvUploading}
                onClick={() => csvInputRef.current?.click()}
              >
                <Upload size={14} />
                <span>{csvUploading ? 'Import...' : 'Charger CSV'}</span>
              </button>
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvUpload}
                style={{ display: 'none' }}
              />
            </div>
            <button
              type="button"
              className="nm-btn nm-btn-primary nm-btn-sm"
              disabled={isTraining || trainingStarting}
              onClick={handleRunLoopNow}
            >
              <Play size={14} />
              <span>Exécuter un cycle en boucle maintenant</span>
            </button>
          </div>
        </div>

        <div className="nm-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
          {models.map((m) => {
            const pend = pendingCounts[m.disease] || 0;
            const tot = feedbackCounts[m.disease] || 0;
            return (
              <span key={m.disease} className={`nm-badge ${pend > 0 ? 'nm-badge-teal' : 'nm-badge-neutral'}`}>
                {m.label} : {pend} en attente ({tot} total)
              </span>
            );
          })}
        </div>

        {loopRuns.length > 0 && (
          <div tabIndex={0} role="region" aria-labelledby="admin-loop-runs-caption" className="nm-responsive-table-wrap">
            <table className="nm-responsive-table nm-admin-logs-table">
              <caption id="admin-loop-runs-caption" className="nm-table-caption">
                Historique récent des cycles de réentraînement Champion / Challenger
              </caption>
              <thead>
                <tr>
                  <th>Pathologie</th>
                  <th>Déclencheur</th>
                  <th>Cas ajoutés</th>
                  <th>ROC-AUC (Δ)</th>
                  <th>Test Acc</th>
                  <th>Overfit Gap</th>
                  <th>Décision</th>
                </tr>
              </thead>
              <tbody>
                {loopRuns.slice(0, 10).map((run) => (
                  <tr key={run.id}>
                    <th>{run.disease}</th>
                    <td>{run.trigger}</td>
                    <td className="nm-mono">+{run.feedback_rows} ({run.total_rows} tot.)</td>
                    <td className="nm-mono">
                      {num3(run.new_auc)}{' '}
                      <span style={{ opacity: 0.75 }}>
                        ({run.delta_auc >= 0 ? '+' : ''}{(Number(run.delta_auc || 0) * 100).toFixed(2)} pts)
                      </span>
                    </td>
                    <td className="nm-mono">{pct(run.new_accuracy)}</td>
                    <td className="nm-mono">{deltaLabel(run.overfit_gap)}</td>
                    <td>
                      <span className={`nm-badge ${run.promoted ? 'nm-badge-success' : 'nm-badge-warning'}`}>
                        {run.promoted ? 'Promu' : 'Champion conservé'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="nm-card nm-stack">
        <div className="nm-between">
          <div>
            <h2 className="nm-card-title">Comparatif des 15 Modèles (Bagging · Boosting · Stacking)</h2>
            <p className="nm-card-subtitle">
              14 méthodes d&apos;ensemble + Arbre de décision évaluées en validation croisée et jeu de test pour{' '}
              <strong>{activeBenchmarkModel?.label || benchmarkDisease}</strong>.
            </p>
          </div>
          <div className="nm-row" style={{ flexWrap: 'wrap' }}>
            {models.map((m) => (
              <button
                key={m.disease}
                type="button"
                className={`nm-btn nm-btn-sm ${benchmarkDisease === m.disease ? 'nm-btn-primary' : 'nm-btn-outline'}`}
                onClick={() => setBenchmarkDisease(m.disease)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div tabIndex={0} role="region" aria-labelledby="admin-benchmarks-caption" className="nm-responsive-table-wrap">
          <table className="nm-responsive-table nm-benchmarks-table">
            <caption id="admin-benchmarks-caption" className="nm-table-caption">
              Comparaison des stratégies d&apos;entraînement pour {activeBenchmarkModel?.label || benchmarkDisease}
            </caption>
            <thead>
              <tr>
                <th>Stratégie ML</th>
                <th>CV Accuracy</th>
                <th>CV ROC-AUC</th>
                <th>Test Accuracy</th>
                <th>Test ROC-AUC</th>
                <th>Écart Train/CV</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {activeBenchmarks.map((b) => {
                const isSelected = b.strategy === activeBenchmarkModel?.selected_strategy;
                return (
                  <tr key={b.strategy}>
                    <th>
                      <div>{b.label}</div>
                      <div className="nm-row" style={{ gap: '0.35rem', marginTop: '0.25rem', flexWrap: 'wrap' }}>
                        {b.family && <span className="nm-badge nm-badge-info">{b.family}</span>}
                        {isSelected && <span className="nm-badge nm-badge-teal">Modèle actif</span>}
                      </div>
                    </th>
                    <td className="nm-mono">{pct(b.cv_accuracy)}</td>
                    <td className="nm-mono">{num3(b.cv_roc_auc)}</td>
                    <td className="nm-mono" style={{ fontWeight: 700 }}>
                      {pct(b.accuracy)}
                    </td>
                    <td className="nm-mono">{num3(b.roc_auc)}</td>
                    <td className="nm-mono">
                      <span className={`nm-badge ${b.overfit_gap > 0.15 ? 'nm-badge-warning' : 'nm-badge-neutral'}`}>
                        {deltaLabel(b.overfit_gap)}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="nm-btn nm-btn-outline nm-btn-sm"
                        disabled={isTraining || trainingStarting || isSelected}
                        onClick={() => handleTrain(activeBenchmarkModel.disease, b.strategy)}
                      >
                        {isSelected ? 'Actif' : 'Activer'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="nm-grid-2">
      {Array.isArray(rpiSummary?.variants) && rpiSummary.variants.length > 0 && (
        <section className="nm-card nm-stack">
          <div>
            <h2 className="nm-card-title">Synthèse Cross-Pathologies — Indice RPI (Mahajan et al. 2024)</h2>
            <p className="nm-card-subtitle">
              Classement global des 15 variantes d&apos;ensemble sur {rpiSummary.diseases?.length || 0} pathologies
              ({(rpiSummary.diseases || []).join(', ')}) selon le Relative Performance Index (RPI).
            </p>
          </div>
          <div tabIndex={0} role="region" aria-labelledby="admin-rpi-caption" className="nm-responsive-table-wrap">
            <table className="nm-responsive-table nm-admin-logs-table">
              <caption id="admin-rpi-caption" className="nm-table-caption">
                Relative Performance Index (plus élevé = meilleur compromis multi-pathologies)
              </caption>
              <thead>
                <tr>
                  <th>Modèle / Variante</th>
                  <th>Famille</th>
                  <th>RPI ROC-AUC</th>
                  <th>RPI Accuracy</th>
                  <th>RPI F1-Score</th>
                  <th>RPI Précision</th>
                  <th>RPI Rappel</th>
                  <th>RPI AUPRC</th>
                </tr>
              </thead>
              <tbody>
                {rpiSummary.variants.map((v) => (
                  <tr key={v.strategy}>
                    <th>{v.label}</th>
                    <td>
                      <span className="nm-badge nm-badge-info">{v.family}</span>
                    </td>
                    <td className="nm-mono" style={{ fontWeight: 700 }}>+{Number(v.rpi_roc_auc).toFixed(2)}%</td>
                    <td className="nm-mono">+{Number(v.rpi_accuracy).toFixed(2)}%</td>
                    <td className="nm-mono">+{Number(v.rpi_f1_score).toFixed(2)}%</td>
                    <td className="nm-mono">+{Number(v.rpi_precision).toFixed(2)}%</td>
                    <td className="nm-mono">+{Number(v.rpi_recall).toFixed(2)}%</td>
                    <td className="nm-mono">+{Number(v.rpi_auprc).toFixed(2)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

        <section className="nm-card nm-stack">
          <div>
            <h2 className="nm-card-title">Journal des Prédictions API</h2>
            <p className="nm-card-subtitle">Dernières inférences exécutées par les modèles en production.</p>
          </div>
          <div tabIndex={0} role="region" aria-labelledby="admin-logs-caption" className="nm-responsive-table-wrap">
            <table className="nm-responsive-table nm-admin-logs-table">
              <caption id="admin-logs-caption" className="nm-table-caption">
                Dernières inférences enregistrées
              </caption>
              <thead>
                <tr>
                  <th>Modèle</th>
                  <th>Utilisateur</th>
                  <th>Risque</th>
                  <th>Latence</th>
                  <th>Date (UTC)</th>
                </tr>
              </thead>
              <tbody>
                {recentLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ color: 'var(--nm-text-muted)' }}>
                      Aucune inférence enregistrée pour le moment.
                    </td>
                  </tr>
                ) : (
                  recentLogs.map((log) => (
                    <tr key={log.id}>
                      <th className="nm-mono">{log.disease}</th>
                      <td>{log.user_email}</td>
                      <td>
                        <span
                          className={`nm-badge ${
                            log.risk_level === 'Élevé'
                              ? 'nm-badge-danger'
                              : log.risk_level === 'Modéré'
                                ? 'nm-badge-warning'
                                : 'nm-badge-success'
                          }`}
                        >
                          {pct(log.probability)} · {log.risk_level}
                        </span>
                      </td>
                      <td className="nm-mono">{log.latency_ms} ms</td>
                      <td className="nm-mono" style={{ fontSize: '0.76rem' }}>
                        {log.created_at}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="nm-card nm-stack">
          <div className="nm-row">
            <div className="nm-stat-icon teal">
              <Users size={18} />
            </div>
            <div>
              <h2 className="nm-card-title">Comptes &amp; Droits d&apos;Accès</h2>
              <p className="nm-card-subtitle">Utilisateurs enregistrés dans la base SQLite NeuroMed.</p>
            </div>
          </div>

          <div tabIndex={0} role="region" aria-labelledby="admin-users-caption" className="nm-responsive-table-wrap">
            <table className="nm-responsive-table nm-admin-users-table">
              <caption id="admin-users-caption" className="nm-table-caption">
                Liste des comptes utilisateurs et rôles
              </caption>
              <thead>
                <tr>
                  <th>Compte</th>
                  <th>Rôle</th>
                  <th>Statut</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const isSelf = currentUser?.id === u.id;
                  return (
                    <tr key={u.id}>
                      <th>
                        <div>{u.full_name}</div>
                        <div className="nm-mono" style={{ fontSize: '0.74rem', color: 'var(--nm-text-muted)' }}>
                          {u.email}
                        </div>
                      </th>
                      <td>
                        <span
                          className={`nm-badge ${
                            u.role === 'admin'
                              ? 'nm-badge-teal'
                              : u.role === 'patient'
                                ? 'nm-badge-info'
                                : 'nm-badge-neutral'
                          }`}
                        >
                          {u.role === 'admin' ? 'Admin' : u.role === 'patient' ? 'Patient' : 'Clinicien'}
                        </span>
                      </td>
                      <td>
                        <span className={`nm-badge ${u.is_active ? 'nm-badge-success' : 'nm-badge-danger'}`}>
                          {u.is_active ? 'Actif' : 'Désactivé'}
                        </span>
                      </td>
                      <td>
                        {isSelf ? (
                          <span style={{ fontSize: '0.76rem', color: 'var(--nm-text-muted)' }}>Session actuelle</span>
                        ) : (
                          <div className="nm-row" style={{ flexWrap: 'wrap' }}>
                            <select
                              className="nm-select"
                              aria-label={`Rôle pour ${u.email}`}
                              style={{ width: 'auto', padding: '0.35rem 0.65rem', fontSize: '0.8rem' }}
                              value={u.role}
                              onChange={(e) => handleRoleChange(u, e.target.value)}
                            >
                              <option value="patient">Patient</option>
                              <option value="clinician">Clinicien</option>
                              <option value="admin">Admin</option>
                            </select>
                            <button
                              type="button"
                              className="nm-btn nm-btn-danger-outline nm-btn-sm"
                              onClick={() => handleToggleActive(u)}
                            >
                              {u.is_active ? 'Désactiver' : 'Réactiver'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
