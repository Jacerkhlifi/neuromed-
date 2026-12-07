import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Brain,
  FileHeart,
  FolderHeart,
  ShieldAlert,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import DiseaseTrainingPanel from '../components/DiseaseTrainingPanel';
import { useAuth } from '../context/authStore';
import { getPatientHistory } from '../services/api';

const WEEKLY_ACTIVITY = [
  { jour: 'Lun', cardio: 8, neuro: 5 },
  { jour: 'Mar', cardio: 12, neuro: 7 },
  { jour: 'Mer', cardio: 10, neuro: 9 },
  { jour: 'Jeu', cardio: 15, neuro: 8 },
  { jour: 'Ven', cardio: 14, neuro: 11 },
  { jour: 'Sam', cardio: 7, neuro: 4 },
  { jour: 'Dim', cardio: 5, neuro: 3 },
];

export default function DashboardPage() {
  const { isAdmin } = useAuth();
  const [history] = useState(() => getPatientHistory());

  const stats = useMemo(() => {
    const total = history.length;
    const highRisk = history.filter((item) => item.riskLevel === 'Élevé').length;
    const moderateRisk = history.filter((item) => item.riskLevel === 'Modéré').length;
    const lowRisk = history.filter((item) => item.riskLevel === 'Faible').length;
    const avgProb =
      total > 0
        ? Math.round((history.reduce((acc, item) => acc + item.probability, 0) / total) * 100)
        : 0;

    return {
      total,
      highRisk,
      moderateRisk,
      lowRisk,
      avgProb,
      riskDistribution: [
        { name: 'Faible', count: lowRisk, color: '#059669' },
        { name: 'Modéré', count: moderateRisk, color: '#d97706' },
        { name: 'Élevé', count: highRisk, color: '#e11d48' },
      ],
    };
  }, [history]);

  return (
    <div className="nm-stack">
      <div className="nm-page-header">
        <div>
          <h1>Tableau de Bord Clinique</h1>
          <p>Synthèse en temps réel des dépistages cardiaques et neurologiques enregistrés.</p>
        </div>
        <div className="nm-row">
          <Link to="/predict/neuro" className="nm-btn nm-btn-outline">
            <Brain size={16} />
            <span>Test Neurologie</span>
          </Link>
          <Link to="/predict/heart" className="nm-btn nm-btn-primary">
            <FileHeart size={16} />
            <span>Test Cardiaque</span>
          </Link>
        </div>
      </div>

      {isAdmin && <DiseaseTrainingPanel variant="compact" />}

      <section className="nm-grid-4">
        <div className="nm-stat-card">
          <div className="nm-stat-top">
            <span className="nm-stat-label">Bilans enregistrés</span>
            <div className="nm-stat-icon teal">
              <FolderHeart size={19} />
            </div>
          </div>
          <div className="nm-stat-value">{stats.total}</div>
          <div className="nm-stat-foot">
            <span>Stockés dans la session locale</span>
          </div>
        </div>

        <div className="nm-stat-card">
          <div className="nm-stat-top">
            <span className="nm-stat-label">Alertes Risque Élevé</span>
            <div className="nm-stat-icon rose">
              <ShieldAlert size={19} />
            </div>
          </div>
          <div className="nm-stat-value">{stats.highRisk}</div>
          <div className="nm-stat-foot">
            <span>Priorité de consultation recommandée</span>
          </div>
        </div>

        <div className="nm-stat-card">
          <div className="nm-stat-top">
            <span className="nm-stat-label">Score moyen de risque</span>
            <div className="nm-stat-icon amber">
              <AlertTriangle size={19} />
            </div>
          </div>
          <div className="nm-stat-value">{stats.avgProb}%</div>
          <div className="nm-stat-foot">
            <span>Moyenne sur {stats.total} dossier(s)</span>
          </div>
        </div>

        <div className="nm-stat-card">
          <div className="nm-stat-top">
            <span className="nm-stat-label">Modules actifs</span>
            <div className="nm-stat-icon blue">
              <Activity size={19} />
            </div>
          </div>
          <div className="nm-stat-value">2 / 2</div>
          <div className="nm-stat-foot">
            <span>Cardiologie &amp; Neurologie opérationnels</span>
          </div>
        </div>
      </section>

      <section className="nm-grid-2">
        <div className="nm-card">
          <div className="nm-card-header">
            <div>
              <h2 className="nm-card-title">Activité de Dépistage Hebdomadaire</h2>
              <p className="nm-card-subtitle">Volume comparatif Cardiologie vs Neurologie (exemple service)</p>
            </div>
            <span className="nm-badge nm-badge-neutral">7 derniers jours</span>
          </div>
          <div style={{ width: '100%', height: 270 }}>
            <ResponsiveContainer>
              <AreaChart data={WEEKLY_ACTIVITY} margin={{ top: 10, right: 10, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="cardioGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0d9488" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#0d9488" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="neuroGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--nm-border)" />
                <XAxis dataKey="jour" stroke="var(--nm-text-muted)" fontSize={12} />
                <YAxis stroke="var(--nm-text-muted)" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--nm-surface)',
                    border: '1px solid var(--nm-border)',
                    borderRadius: '10px',
                    color: 'var(--nm-text)',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cardio"
                  name="Cardiologie"
                  stroke="#0d9488"
                  strokeWidth={2.5}
                  fill="url(#cardioGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="neuro"
                  name="Neurologie"
                  stroke="#2563eb"
                  strokeWidth={2.5}
                  fill="url(#neuroGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="nm-card">
          <div className="nm-card-header">
            <div>
              <h2 className="nm-card-title">Répartition par Niveau de Risque</h2>
              <p className="nm-card-subtitle">Distribution calculée sur les dossiers patients actuels</p>
            </div>
            <Link to="/patients" className="nm-btn nm-btn-ghost nm-btn-sm">
              <span>Voir tout</span>
              <ArrowUpRight size={15} />
            </Link>
          </div>
          <div style={{ width: '100%', height: 270 }}>
            <ResponsiveContainer>
              <BarChart data={stats.riskDistribution} margin={{ top: 10, right: 16, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--nm-border)" />
                <XAxis dataKey="name" stroke="var(--nm-text-muted)" fontSize={12} />
                <YAxis allowDecimals={false} stroke="var(--nm-text-muted)" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--nm-surface)',
                    border: '1px solid var(--nm-border)',
                    borderRadius: '10px',
                    color: 'var(--nm-text)',
                  }}
                />
                <Bar dataKey="count" name="Dossiers" radius={[8, 8, 0, 0]} barSize={54}>
                  {stats.riskDistribution.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      <section className="nm-card">
        <div className="nm-card-header">
          <div>
            <h2 className="nm-card-title">Derniers Bilans Cliniques</h2>
            <p className="nm-card-subtitle">Accès rapide aux évaluations récentes</p>
          </div>
          <Link to="/patients" className="nm-btn nm-btn-outline nm-btn-sm">
            <span>Gérer les dossiers</span>
          </Link>
        </div>

        <div className="nm-table-wrap">
          <table className="nm-table">
            <thead>
              <tr>
                <th>ID / Patient</th>
                <th>Module</th>
                <th>Date</th>
                <th>Probabilité</th>
                <th>Niveau</th>
                <th>Observations clés</th>
              </tr>
            </thead>
            <tbody>
              {history.slice(0, 5).map((item) => {
                const badgeCls =
                  item.riskLevel === 'Élevé'
                    ? 'nm-badge nm-badge-danger'
                    : item.riskLevel === 'Modéré'
                      ? 'nm-badge nm-badge-warning'
                      : 'nm-badge nm-badge-success';
                return (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.patientName}</strong>
                      <div className="nm-mono" style={{ fontSize: '0.74rem', color: 'var(--nm-text-muted)' }}>
                        {item.id}
                      </div>
                    </td>
                    <td>{item.module}</td>
                    <td className="nm-mono" style={{ fontSize: '0.8rem' }}>
                      {item.date}
                    </td>
                    <td className="nm-mono" style={{ fontWeight: 700 }}>
                      {Math.round(item.probability * 100)}%
                    </td>
                    <td>
                      <span className={badgeCls}>{item.riskLevel}</span>
                    </td>
                    <td style={{ color: 'var(--nm-text-secondary)', fontSize: '0.84rem' }}>
                      {item.summary}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
