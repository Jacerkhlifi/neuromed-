export default function RiskGauge({ probability, riskLevel }) {
  const pct = Math.round((probability || 0) * 100);
  const radius = 68;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (pct / 100) * circumference;

  let strokeColor = 'var(--nm-success)';
  let badgeClass = 'nm-badge nm-badge-success';
  if (riskLevel === 'Élevé' || pct >= 65) {
    strokeColor = 'var(--nm-danger)';
    badgeClass = 'nm-badge nm-badge-danger';
  } else if (riskLevel === 'Modéré' || pct >= 35) {
    strokeColor = 'var(--nm-warning)';
    badgeClass = 'nm-badge nm-badge-warning';
  }

  return (
    <div className="nm-gauge-wrap">
      <svg className="nm-gauge-svg" viewBox="0 0 176 176" aria-label={`Score de risque ${pct}%`}>
        <circle className="nm-gauge-bg" cx="88" cy="88" r={radius} />
        <circle
          className="nm-gauge-arc"
          cx="88"
          cy="88"
          r={radius}
          stroke={strokeColor}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="nm-gauge-center">
        <span className="nm-gauge-percent">{pct}%</span>
        <span className="nm-gauge-caption">Probabilité IA</span>
      </div>
      <span className={badgeClass}>Niveau de risque : {riskLevel}</span>
    </div>
  );
}
