import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, FileHeart, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ENROLL_DISEASES, getEnrollForm } from '../config/diseaseForms';
import { useAuth } from '../context/authStore';
import { checkApiHealth, fetchDiseaseReport, fetchRiskByAge, getPatientHistory } from '../services/api';

const DISEASE_COLORS = {
  heart: '#2dd4bf',
  diabetes: '#818cf8',
  kidney: '#f59e0b',
  liver: '#f472b6',
};

function percent(value) {
  return value === null || value === undefined ? '—' : `${(Number(value) * 100).toFixed(1)}%`;
}

export default function HomePage() {
  const { isAdmin } = useAuth();
  const [history] = useState(() => getPatientHistory());
  const [horizon, setHorizon] = useState('Cohorte');
  const [riskData, setRiskData] = useState(null);
  const [riskLive, setRiskLive] = useState(false);
  const [reports, setReports] = useState({});
  const [healthModels, setHealthModels] = useState({});

  useEffect(() => {
    let mounted = true;
    checkApiHealth().then((res) => {
      if (mounted && res.models_available) setHealthModels(res.models_available);
    });
    if (isAdmin) {
      ENROLL_DISEASES.forEach(({ id }) => {
        fetchDiseaseReport(id).then((res) => {
          if (!mounted) return;
          setReports((prev) => ({ ...prev, [id]: res }));
        });
      });
    }
    return () => {
      mounted = false;
    };
  }, [isAdmin]);

  useEffect(() => {
    let mounted = true;
    fetchRiskByAge().then((res) => {
      if (!mounted) return;
      setRiskData(res.data);
      setRiskLive(res.isLive);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const { chartData, diseaseIds } = useMemo(() => {
    if (!riskData?.diseases) return { chartData: [], diseaseIds: [] };
    const ids = Object.keys(riskData.diseases).filter(
      (id) => Array.isArray(riskData.diseases[id]?.points) && riskData.diseases[id].points.length > 0
    );
    const byDisease = {};
    for (const id of ids) {
      byDisease[id] = new Map(riskData.diseases[id].points.map((p) => [p.age, p.risk]));
    }
    const rows = riskData.ages.map((age) => {
      const row = { age: `${age}a` };
      for (const id of ids) {
        row[id] = byDisease[id].get(age) ?? null;
      }
      return row;
    });
    return { chartData: rows, diseaseIds: ids };
  }, [riskData]);

  const summary = useMemo(() => {
    const total = history.length;
    const highRisk = history.filter((item) => item.riskLevel === 'Élevé').length;
    const avgRiskPct =
      total > 0
        ? Math.round((history.reduce((acc, item) => acc + item.probability, 0) / total) * 100)
        : 20;
    const countFor = (label) =>
      history.filter((item) => (item.module || '').toLowerCase().includes(label.toLowerCase())).length;
    const diseaseCounts = Object.fromEntries(
      ENROLL_DISEASES.map(({ id, label }) => [id, countFor(label === 'Maladie rénale' ? 'rénale' : label)])
    );
    const neuroCount = history.filter((item) => item.module.includes('Neurologie')).length;

    return {
      total,
      highRisk,
      avgRiskPct,
      diseaseCounts,
      neuroCount,
      highRiskPct: total > 0 ? Math.round((highRisk / total) * 100) : 25,
    };
  }, [history]);

  const diseaseStats = useMemo(
    () =>
      ENROLL_DISEASES.map(({ id, label }) => {
        const metrics = reports[id]?.data?.metrics;
        return {
          id,
          label,
          fields: getEnrollForm(id).length,
          bilans: summary.diseaseCounts[id] || 0,
          accuracy: metrics?.accuracy ?? null,
          rocAuc: metrics?.roc_auc ?? null,
          trained: Boolean(metrics || healthModels[id]),
        };
      }),
    [reports, summary, healthModels]
  );

  const ringRadius = 38;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc - (summary.avgRiskPct / 100) * ringCirc;

  return (
    <div className="nm-stack">
      {/* Rangée supérieure fidèle à la maquette : Predictive Risk + AI Insights */}
      <section className="nm-mockup-top-grid">
        <article className="nm-card">
          <div className="nm-card-header">
            <div>
              <h1 className="nm-card-title" style={{ fontSize: '1.18rem' }}>
                Predictive Risk — Courbe Prédictive
              </h1>
              <p className="nm-card-subtitle">
                Risque prédictif par tranche d&apos;âge — {diseaseIds.length} modèle(s){' '}
                {riskLive ? 'entraînés' : 'en mode simulation'}
              </p>
            </div>
            <div className="nm-row">
              <button
                type="button"
                className="nm-btn nm-btn-outline nm-btn-pill"
                onClick={() => setHorizon((prev) => (prev === 'Cohorte' ? 'Temps réel' : 'Cohorte'))}
              >
                <SlidersHorizontal size={14} />
                <span>{horizon}</span>
              </button>
            </div>
          </div>

          <div className="nm-row" style={{ gap: '1.5rem', marginBottom: '0.65rem', flexWrap: 'wrap' }}>
            {diseaseIds.map((id) => (
              <div className="nm-row" key={id} style={{ gap: '0.45rem' }}>
                <span style={{ width: 10, height: 10, borderRadius: 99, background: DISEASE_COLORS[id] || '#2dd4bf' }} />
                <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                  {riskData?.diseases?.[id]?.label || id}
                </span>
              </div>
            ))}
            {!riskLive && (
              <span className="nm-badge nm-badge-warning">Simulation locale</span>
            )}
          </div>

          <div style={{ width: '100%', height: 245 }}>
            <ResponsiveContainer>
              <AreaChart data={chartData} margin={{ top: 12, right: 12, left: -18, bottom: 0 }}>
                <defs>
                  {diseaseIds.map((id) => (
                    <linearGradient key={id} id={`nmGrad-${id}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={DISEASE_COLORS[id]} stopOpacity={0.4} />
                      <stop offset="95%" stopColor={DISEASE_COLORS[id]} stopOpacity={0.02} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 184, 214, 0.12)" />
                <XAxis dataKey="age" stroke="var(--nm-text-muted)" fontSize={12} />
                <YAxis stroke="var(--nm-text-muted)" fontSize={12} unit="%" />
                <Tooltip
                  contentStyle={{
                    background: 'var(--nm-surface-solid)',
                    border: '1px solid var(--nm-border-strong)',
                    borderRadius: '12px',
                    color: 'var(--nm-text)',
                  }}
                />
                {diseaseIds.map((id) => (
                  <Area
                    key={id}
                    type="monotone"
                    dataKey={id}
                    name={riskData?.diseases?.[id]?.label || id}
                    stroke={DISEASE_COLORS[id] || '#2dd4bf'}
                    strokeWidth={id === diseaseIds[0] ? 2.8 : 2.2}
                    fill={`url(#nmGrad-${id})`}
                    connectNulls
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </article>

        <article className="nm-card nm-insights-card">
          <div>
            <div className="nm-between" style={{ marginBottom: '0.5rem' }}>
              <h2 className="nm-card-title" style={{ fontSize: '1.15rem' }}>
                AI Insights
              </h2>
              <span className="nm-badge nm-badge-teal">Stacking ML</span>
            </div>
            <p style={{ fontSize: '0.84rem' }}>
              Indice de risque moyen calculé sur les dossiers patients actifs avec explicabilité des
              variables cliniques.
            </p>
          </div>

          <div className="nm-insights-ring-row">
            <div className="nm-mini-ring">
              <svg viewBox="0 0 96 96">
                <circle
                  cx="48"
                  cy="48"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(148, 184, 214, 0.16)"
                  strokeWidth="9"
                />
                <circle
                  cx="48"
                  cy="48"
                  r={ringRadius}
                  fill="none"
                  stroke="#2dd4bf"
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <div className="nm-mini-ring-label">{summary.avgRiskPct}%</div>
            </div>

            <div>
              <div style={{ fontWeight: 700, fontSize: '0.94rem', marginBottom: '0.25rem' }}>
                Risque moyen cohorte
              </div>
              <p style={{ fontSize: '0.8rem' }}>
                {summary.highRisk} alerte(s) prioritaire(s) détectée(s) sur {summary.total} dossier(s)
                analysé(s).
              </p>
            </div>
          </div>

          <Link to="/diagnostic" className="nm-btn nm-btn-primary nm-btn-pill" style={{ width: '100%' }}>
            <FileHeart size={16} />
            <span>Lancer un diagnostic</span>
            <ArrowRight size={15} />
          </Link>
        </article>
      </section>

      {/* Rangée inférieure inspirée de "Patient Summary" : 4 cartes Teal Glass */}
      <section>
        <div className="nm-between" style={{ marginBottom: '0.75rem' }}>
          <h2 className="nm-section-heading" style={{ margin: 0 }}>
            Patient Summary — Vue Clinique Rapide
          </h2>
          <div className="nm-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
            <Link to="/predict/skin" className="nm-btn nm-btn-outline nm-btn-sm">
              <span>Dépistage Peau (Caméra / Photo)</span>
            </Link>
            <Link to="/dashboard" className="nm-btn nm-btn-ghost nm-btn-sm">
              <span>Tableau complet</span>
              <ArrowRight size={14} />
            </Link>
          </div>
        </div>

        <div className="nm-grid-4">
          {diseaseStats.map((item) => (
            <article className="nm-glass-teal-card" key={item.id}>
              <div>
                <h3>{item.label}</h3>
                <div className="nm-glass-teal-sub">
                  {item.fields} variables cliniques
                </div>
              </div>
              <div className="nm-glass-teal-metric">{item.bilans} bilans</div>
              <div>
                <div className="nm-glass-teal-sub" style={{ marginBottom: '0.65rem' }}>
                  {isAdmin
                    ? item.trained
                      ? `Accuracy ${percent(item.accuracy)} · ROC-AUC ${Number(item.rocAuc || 0).toFixed(3)}`
                      : 'Modèle non entraîné'
                    : item.trained
                      ? 'Module clinique IA actif'
                      : 'Module en préparation'}
                </div>
                <Link to="/diagnostic" className="nm-btn nm-btn-primary nm-btn-pill">
                  <span>Diagnostiquer</span>
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="nm-alert nm-alert-info">
        <ShieldCheck size={19} style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong>Aide à la décision médicale transparente</strong>
          <p style={{ fontSize: '0.84rem', marginTop: '0.15rem' }}>
            Chaque score est accompagné des paramètres cliniques les plus contributifs. Tant que
            l&apos;API FastAPI (`http://localhost:8000`) n&apos;est pas démarrée, l&apos;interface
            fonctionne en mode Simulation Locale.
          </p>
        </div>
      </section>
    </div>
  );
}
