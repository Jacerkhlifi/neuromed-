import { useEffect, useState } from 'react';
import { Cpu, GitBranch, Layers, Target } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchDiseaseReport, TRAINING_DISEASES } from '../services/api';

const STORAGE_KEY = 'neuromed_stats_disease';

const FEATURE_LABELS = {
  age: 'Âge',
  sex: 'Sexe',
  cp: 'Douleur thoracique',
  trestbps: 'Tension artérielle',
  chol: 'Cholestérol',
  fbs: 'Glycémie à jeun',
  restecg: 'ECG au repos',
  thalach: 'FC maximale',
  exang: 'Angine d’effort',
  oldpeak: 'Dépression ST',
  slope: 'Pente ST',
  ca: 'Vaisseaux colorés',
  thal: 'Scintigraphie',
  bmi: 'IMC',
  sleep: 'Sommeil',
  soundsleep: 'Sommeil profond',
  pregancies: 'Grossesses',
  gender: 'Sexe',
  family_diabetes: 'Antécédent familial',
  highbp: 'Hypertension',
  physicallyactive: 'Activité physique',
  smoking: 'Tabac',
  alcohol: 'Alcool',
  regularmedicine: 'Traitement régulier',
  junkfood: 'Alimentation',
  stress: 'Stress',
  bplevel: 'Niveau de tension',
  pdiabetes: 'Pré-diabète',
  uriationfreq: 'Fréquence urinaire',
  sg: 'Densité urinaire',
  al: 'Albumine',
  su: 'Sucre urinaire',
  bgr: 'Glycémie',
  bu: 'Urée',
  sc: 'Créatinine',
  sod: 'Sodium',
  pot: 'Potassium',
  hemo: 'Hémoglobine',
  pcv: 'Hématocrite',
  wc: 'Leucocytes',
  rc: 'Hématies',
  rbc: 'Globules rouges',
  pc: 'Cellules épithéliales',
  pcc: 'Amas cellulaires',
  ba: 'Bactéries',
  htn: 'Hypertension',
  dm: 'Diabète',
  cad: 'Coronaropathie',
  appet: 'Appétit',
  pe: 'Œdème',
  ane: 'Anémie',
  total_bilirubin: 'Bilirubine totale',
  direct_bilirubin: 'Bilirubine directe',
  alkaline_phosphotase: 'Phosphatase alcaline',
  alamine_aminotransferase: 'ALAT',
  aspartate_aminotransferase: 'ASAT',
  total_protiens: 'Protéines totales',
  albumin: 'Albumine',
  albumin_and_globulin_ratio: 'Ratio albumine / globuline',
};

function featureLabel(name) {
  return FEATURE_LABELS[name] || String(name).replaceAll('_', ' ');
}

function percent(value) {
  return `${(Number(value) * 100).toFixed(1)}%`;
}

export default function DiseaseTrainingPanel({ variant = 'full' }) {
  const [disease, setDisease] = useState(() => localStorage.getItem(STORAGE_KEY) || 'heart');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchDiseaseReport(disease).then((res) => {
      if (!active) return;
      setReport(res);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [disease]);

  const choose = (value) => {
    localStorage.setItem(STORAGE_KEY, value);
    setLoading(true);
    setDisease(value);
  };

  const selected = TRAINING_DISEASES.find((item) => item.id === disease) || TRAINING_DISEASES[0];
  const data = report?.data;
  const metrics = data?.metrics;
  const matrix = metrics?.confusion_matrix;

  const metricCards = metrics
    ? [
        { label: 'Accuracy', value: percent(metrics.accuracy) },
        { label: 'Précision', value: percent(metrics.precision) },
        { label: 'Rappel (Recall)', value: percent(metrics.recall) },
        { label: 'F1-Score', value: percent(metrics.f1_score) },
        { label: 'ROC-AUC', value: Number(metrics.roc_auc).toFixed(3) },
        { label: 'AUPRC', value: Number(metrics.auprc).toFixed(3) },
      ]
    : [];

  const importance = (data?.feature_importance || [])
    .filter((item) => item.weight > 0)
    .slice(0, 8)
    .map((item) => ({ feature: featureLabel(item.feature), weight: item.weight }));

  return (
    <div className="nm-stack">
      <div className="nm-page-header">
        <div>
          {variant === 'full' ? (
            <h1>Performances d’entraînement</h1>
          ) : (
            <h2 className="nm-card-title">Valeurs d’entraînement</h2>
          )}
          <p>
            Métriques mesurées sur le jeu de test de {selected.label.toLowerCase()} après
            entraînement du dataset correspondant.
          </p>
        </div>
        <label className="nm-field" style={{ minWidth: 240 }}>
          <span className="nm-label">Choisir la maladie</span>
          <select
            className="nm-select"
            value={disease}
            onChange={(event) => choose(event.target.value)}
            aria-label="Choisir la maladie"
          >
            {TRAINING_DISEASES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {loading && <div className="nm-card">Chargement des valeurs d’entraînement...</div>}

      {!loading && !metrics && (
        <div className="nm-card">
          Aucun rapport pour {selected.label}. Lancez <span className="nm-mono">python training/train_all.py</span>.
        </div>
      )}

      {!loading && metrics && (
        <>
          <section className="nm-grid-3">
            {metricCards.map((item) => (
              <div className="nm-stat-card" key={item.label}>
                <div className="nm-stat-top">
                  <span className="nm-stat-label">{item.label}</span>
                  <div className="nm-stat-icon teal">
                    <Target size={18} />
                  </div>
                </div>
                <div className="nm-stat-value nm-mono">{item.value}</div>
              </div>
            ))}
          </section>

          <section className="nm-grid-3">
            <div className="nm-stat-card">
              <span className="nm-stat-label">Lignes du dataset</span>
              <div className="nm-stat-value">{data.dataset_rows}</div>
            </div>
            <div className="nm-stat-card">
              <span className="nm-stat-label">Lignes d’entraînement</span>
              <div className="nm-stat-value">{data.train_rows}</div>
            </div>
            <div className="nm-stat-card">
              <span className="nm-stat-label">Lignes de test</span>
              <div className="nm-stat-value">{data.test_rows}</div>
              <div className="nm-stat-foot">
                <span>
                  ROC-AUC validation croisée {Number(data.cv_roc_auc || 0).toFixed(3)}
                </span>
              </div>
            </div>
          </section>

          {variant === 'full' && matrix && (
            <section className="nm-grid-2">
              <div className="nm-card">
                <div className="nm-card-header">
                  <div>
                    <h2 className="nm-card-title">Matrice de confusion</h2>
                    <p className="nm-card-subtitle">
                      Test : {data.test_rows} patients sur {data.dataset_rows} lignes nettoyées
                    </p>
                  </div>
                </div>
                <div className="nm-cm-grid">
                  <div />
                  <div className="nm-cm-axis">Prédit : Sain (0)</div>
                  <div className="nm-cm-axis">Prédit : Malade (1)</div>
                  <div className="nm-cm-axis">Réel : Sain (0)</div>
                  <div className="nm-cm-cell nm-cm-tn">
                    <strong>{matrix[0][0]}</strong>
                    <span>Vrais négatifs</span>
                  </div>
                  <div className="nm-cm-cell nm-cm-fp">
                    <strong>{matrix[0][1]}</strong>
                    <span>Faux positifs</span>
                  </div>
                  <div className="nm-cm-axis">Réel : Malade (1)</div>
                  <div className="nm-cm-cell nm-cm-fn">
                    <strong>{matrix[1][0]}</strong>
                    <span>Faux négatifs</span>
                  </div>
                  <div className="nm-cm-cell nm-cm-tp">
                    <strong>{matrix[1][1]}</strong>
                    <span>Vrais positifs</span>
                  </div>
                </div>
              </div>

              <div className="nm-card">
                <div className="nm-card-header">
                  <div>
                    <h2 className="nm-card-title">Poids des variables</h2>
                    <p className="nm-card-subtitle">Importance mesurée sur le jeu de test</p>
                  </div>
                </div>
                <div style={{ width: '100%', height: 280 }}>
                  <ResponsiveContainer>
                    <BarChart data={importance} layout="vertical" margin={{ top: 5, right: 20, left: 20, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--nm-border)" />
                      <XAxis type="number" stroke="var(--nm-text-muted)" fontSize={12} unit="%" />
                      <YAxis type="category" dataKey="feature" width={150} stroke="var(--nm-text-muted)" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          background: 'var(--nm-surface)',
                          border: '1px solid var(--nm-border)',
                          borderRadius: '10px',
                          color: 'var(--nm-text)',
                        }}
                      />
                      <Bar dataKey="weight" name="Importance" fill="#0d9488" radius={[0, 6, 6, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </section>
          )}

          {variant === 'full' && (
            <>
              {Array.isArray(data.strategy_benchmarks) && data.strategy_benchmarks.length > 0 && (
                <section className="nm-card nm-stack">
                  <div className="nm-between">
                    <div>
                      <h2 className="nm-card-title">Évaluation multi-stratégies ({selected.label})</h2>
                      <p className="nm-card-subtitle">
                        Comparaison validation croisée 5-fold et jeu de test — stratégie retenue :{' '}
                        <strong>{data.selected_strategy_label || data.selected_strategy}</strong>
                      </p>
                    </div>
                    <span className="nm-badge nm-badge-teal">
                      CV Accuracy {percent(data.cv_accuracy || 0)}
                    </span>
                  </div>

                  <div tabIndex={0} role="region" aria-labelledby="models-benchmarks-caption" className="nm-responsive-table-wrap">
                    <table className="nm-responsive-table nm-benchmarks-table">
                      <caption id="models-benchmarks-caption" className="nm-table-caption">
                        Performances comparées des algorithmes entraînés pour {selected.label}
                      </caption>
                      <thead>
                        <tr>
                          <th>Stratégie ML</th>
                          <th>CV Accuracy</th>
                          <th>CV ROC-AUC</th>
                          <th>Test Accuracy</th>
                          <th>Test ROC-AUC</th>
                          <th>F1-Score</th>
                          <th>Écart Train/CV</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.strategy_benchmarks.map((b) => {
                          const isWinner = b.strategy === data.selected_strategy;
                          return (
                            <tr key={b.strategy}>
                              <th>
                                <div>{b.label}</div>
                                <div className="nm-row" style={{ gap: '0.35rem', marginTop: '0.25rem', flexWrap: 'wrap' }}>
                                  {b.family && <span className="nm-badge nm-badge-info">{b.family}</span>}
                                  {isWinner && <span className="nm-badge nm-badge-teal">Retenu</span>}
                                </div>
                              </th>
                              <td className="nm-mono">{percent(b.cv_accuracy)}</td>
                              <td className="nm-mono">{Number(b.cv_roc_auc).toFixed(3)}</td>
                              <td className="nm-mono" style={{ fontWeight: 700 }}>
                                {percent(b.accuracy)}
                              </td>
                              <td className="nm-mono">{Number(b.roc_auc).toFixed(3)}</td>
                              <td className="nm-mono">{percent(b.f1_score)}</td>
                              <td className="nm-mono">
                                {(Number(b.overfit_gap) * 100 >= 0 ? '+' : '') + (Number(b.overfit_gap) * 100).toFixed(1)} pts
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              <section className="nm-card">
                <div className="nm-card-header">
                  <div>
                    <h2 className="nm-card-title">Pipeline d’entraînement</h2>
                    <p className="nm-card-subtitle">Même procédure pour chaque dataset de data/</p>
                  </div>
                  <span className={`nm-badge ${report.isLive ? 'nm-badge-success' : 'nm-badge-neutral'}`}>
                    {report.isLive ? 'API connectée' : 'Rapport local'}
                  </span>
                </div>
                <div className="nm-grid-3">
                  <div className="nm-row" style={{ alignItems: 'flex-start' }}>
                    <Layers size={20} color="var(--nm-primary)" style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong>Prétraitement</strong>
                      <p style={{ fontSize: '0.83rem', marginTop: '0.2rem' }}>
                        Numériques : médiane puis normalisation (Standard / Yeo-Johnson). Catégories : mode puis encodage one-hot.
                      </p>
                    </div>
                  </div>
                  <div className="nm-row" style={{ alignItems: 'flex-start' }}>
                    <GitBranch size={20} color="var(--nm-secondary)" style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong>Stratégie active</strong>
                      <p style={{ fontSize: '0.83rem', marginTop: '0.2rem' }}>
                        {data.selected_strategy_label || 'Stacking Ensemble'}. Split stratifié 80 / 20 et validation croisée 5-fold.
                      </p>
                    </div>
                  </div>
                  <div className="nm-row" style={{ alignItems: 'flex-start' }}>
                    <Cpu size={20} color="var(--nm-indigo)" style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong>Référence</strong>
                      <p style={{ fontSize: '0.83rem', marginTop: '0.2rem' }}>
                        Forêt aléatoire seule : accuracy {percent(data.baseline_random_forest_metrics?.accuracy || 0)}, ROC-AUC{' '}
                        {Number(data.baseline_random_forest_metrics?.roc_auc || 0).toFixed(3)}.
                      </p>
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
