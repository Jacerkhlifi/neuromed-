import { ShieldAlert } from 'lucide-react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/authStore';

export default function ProtectedRoute({ children, allowedRoles = null, redirectPatientTo = null }) {
  const { user, isAuthenticated, isPatient, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="nm-auth-loading">
        <div className="nm-card" style={{ maxWidth: 420, textAlign: 'center' }}>
          <h1 className="nm-card-title">Vérification de session…</h1>
          <p className="nm-card-subtitle">Chargement de votre espace clinique NeuroMed.</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (redirectPatientTo && isPatient) {
    return <Navigate to={redirectPatientTo} replace />;
  }

  if (Array.isArray(allowedRoles) && !allowedRoles.includes(user?.role)) {
    const homeTarget = isPatient ? '/profile' : '/';
    return (
      <div className="nm-card nm-stack" style={{ maxWidth: 620, margin: '2rem auto' }}>
        <div className="nm-row">
          <div className="nm-stat-icon rose">
            <ShieldAlert size={20} />
          </div>
          <div>
            <h1 className="nm-card-title">Accès restreint</h1>
            <p className="nm-card-subtitle">
              {isPatient
                ? 'Cet espace est réservé au personnel clinique. Consultez vos résultats dans votre profil patient.'
                : 'Votre compte ne dispose pas des droits requis pour accéder à cette page.'}
            </p>
          </div>
        </div>
        <div>
          <Link to={homeTarget} className="nm-btn nm-btn-primary">
            {isPatient ? 'Aller à mon profil patient' : "Retour à l'accueil"}
          </Link>
        </div>
      </div>
    );
  }

  return children;
}
