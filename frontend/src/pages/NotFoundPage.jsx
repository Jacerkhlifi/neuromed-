import { Link } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';

export default function NotFoundPage() {
  return (
    <div className="nm-card" style={{ maxWidth: 520, margin: '3rem auto', textAlign: 'center', padding: '2.5rem' }}>
      <div className="nm-stat-icon teal" style={{ width: 56, height: 56, margin: '0 auto 1rem', borderRadius: 16 }}>
        <Compass size={28} />
      </div>
      <h1 style={{ fontSize: '1.75rem', marginBottom: '0.5rem' }}>Page introuvable (404)</h1>
      <p style={{ marginBottom: '1.5rem' }}>
        La route demandée n&apos;existe pas dans l&apos;interface clinique NeuroMed.
      </p>
      <Link to="/" className="nm-btn nm-btn-primary">
        <ArrowLeft size={16} />
        <span>Retour à l&apos;accueil</span>
      </Link>
    </div>
  );
}
