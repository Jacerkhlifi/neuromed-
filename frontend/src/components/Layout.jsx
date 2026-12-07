import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  ChevronRight,
  FileHeart,
  FolderHeart,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PlusCircle,
  ScanEye,
  Settings,
  ShieldCheck,
  Stethoscope,
  Sun,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/authStore';
import { useTheme } from '../context/themeStore';
import { checkApiHealth } from '../services/api';
import ChatWidget from './ChatWidget';

const PAGE_META = {
  '/': { title: 'NeuroMed Dashboard', section: 'Vue Clinique IA' },
  '/dashboard': { title: 'Tableau de Bord Clinique', section: 'Pilotage' },
  '/diagnostic': { title: 'Diagnostic', section: 'Diagnostics IA' },
  '/predict/skin': { title: 'Dépistage Peau IA', section: 'Diagnostics IA' },
  '/predict/heart': { title: 'Diagnostic Cardiaque IA', section: 'Cardiologie' },
  '/predict/neuro': { title: 'Évaluation Neurologique & AVC', section: 'Neurologie' },
  '/patients': { title: 'Dossiers & Historique Patients', section: 'Suivi Clinique' },
  '/models': { title: 'Modèles Prédictifs & Métriques', section: 'Analytique ML' },
  '/admin': { title: 'Administration & Modèles IA', section: 'Administration' },
  '/profile': { title: 'Mon Profil & Mes Résultats', section: 'Espace Patient' },
  '/settings': { title: 'Paramètres & Système', section: 'Configuration' },
};

const CLINICAL_NAV_GROUPS = [
  {
    label: 'Diagnostics IA',
    shortLabel: 'IA',
    items: [
      { to: '/', label: 'Accueil IA', icon: Home, end: true },
      { to: '/diagnostic', label: 'Diagnostic', icon: Stethoscope },
      { to: '/predict/skin', label: 'Dépistage Peau', icon: ScanEye },
    ],
  },
  {
    label: 'Modèles & Suivi',
    shortLabel: 'Suivi',
    items: [
      { to: '/dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
      { to: '/patients', label: 'Dossiers Patients', icon: FolderHeart },
      { to: '/settings', label: 'Paramètres', icon: Settings },
    ],
  },
];

const PATIENT_NAV_GROUPS = [
  {
    label: 'Espace Patient',
    shortLabel: 'Patient',
    items: [
      { to: '/profile', label: 'Profil & Résultats', icon: FileHeart },
      { to: '/settings', label: 'Paramètres', icon: Settings },
    ],
  },
];

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('neuromed_sidebar_collapsed') === '1');
  const [apiOnline, setApiOnline] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const { user, isAdmin, isPatient, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const meta = PAGE_META[location.pathname] || {
    title: 'NeuroMed',
    section: 'Plateforme Clinique',
  };

  let navGroups = CLINICAL_NAV_GROUPS;
  if (isPatient) {
    navGroups = PATIENT_NAV_GROUPS;
  } else if (isAdmin) {
    navGroups = [
      ...CLINICAL_NAV_GROUPS,
      {
        label: 'Administration',
        shortLabel: 'Admin',
        items: [
          { to: '/models', label: 'Modèles Prédictifs', icon: BarChart3 },
          { to: '/admin', label: 'Console Admin IA', icon: ShieldCheck },
        ],
      },
    ];
  }

  useEffect(() => {
    let mounted = true;
    checkApiHealth().then((res) => {
      if (mounted) setApiOnline(res.online);
    });
    return () => {
      mounted = false;
    };
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('neuromed_sidebar_collapsed', next ? '1' : '0');
      return next;
    });
  };

  const closeSidebar = () => setSidebarOpen(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const roleBadgeClass = isAdmin ? 'nm-badge-teal' : isPatient ? 'nm-badge-info' : 'nm-badge-neutral';
  const roleLabel = isAdmin ? 'Admin' : isPatient ? 'Patient' : 'Clinicien';

  return (
    <div className={`nm-shell ${collapsed ? 'is-collapsed' : ''}`}>
      <div
        className={`nm-backdrop ${sidebarOpen ? 'open' : ''}`}
        onClick={closeSidebar}
        aria-hidden="true"
      />

      <aside className={`nm-sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Navigation principale">
        <div className="nm-sidebar-header">
          <NavLink
            to={isPatient ? '/profile' : '/'}
            className="nm-brand"
            onClick={closeSidebar}
            title="NeuroMed Accueil"
          >
            <div className="nm-brand-mark">
              <Activity size={20} strokeWidth={2.5} />
            </div>
            <div className="nm-brand-text">
              <div className="nm-brand-name">NeuroMed</div>
              <div className="nm-brand-sub">AI Clinical Suite</div>
            </div>
          </NavLink>

          <button
            type="button"
            className="nm-collapse-btn"
            onClick={toggleCollapse}
            aria-label="Réduire la barre latérale"
            title="Réduire la barre latérale"
          >
            <PanelLeftClose size={17} />
          </button>

          <button
            type="button"
            className="nm-sidebar-close"
            onClick={closeSidebar}
            aria-label="Fermer le menu"
          >
            <X size={20} />
          </button>
        </div>

        <nav
          className="nm-sidebar-nav"
          onClick={(e) => {
            if (e.target.closest('a')) closeSidebar();
          }}
        >
          {navGroups.map((group) => (
            <div className="nm-nav-group" key={group.label}>
              <div className="nm-nav-group-label">
                {collapsed ? group.shortLabel : group.label}
              </div>
              <div className="nm-nav-list">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      title={item.label}
                      className={({ isActive }) => `nm-nav-link ${isActive ? 'active' : ''}`}
                    >
                      <Icon size={18} />
                      <span className="nm-nav-label">{item.label}</span>
                      <ChevronRight size={16} className="nm-nav-chevron" />
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="nm-sidebar-footer">
          {user && !collapsed && (
            <div className="nm-user-card">
              <div className="nm-user-meta">
                <div className="nm-user-name">{user.full_name}</div>
                <div className="nm-user-email nm-mono">{user.email}</div>
              </div>
              <span className={`nm-badge ${roleBadgeClass}`}>{roleLabel}</span>
            </div>
          )}

          <div
            className="nm-api-pill"
            title={apiOnline ? 'API FastAPI connectée' : 'Mode Simulation Locale (Backend hors-ligne)'}
          >
            <span className={`nm-status-dot ${apiOnline ? 'online' : 'offline'}`} />
            <div className="nm-api-text">
              <div style={{ fontWeight: 700, fontSize: '0.78rem' }}>
                {apiOnline ? 'API FastAPI connectée' : 'Mode Simulation Locale'}
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--nm-text-muted)' }}>
                {apiOnline ? 'Inférence temps réel' : 'Backend hors-ligne'}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="nm-btn nm-btn-ghost nm-btn-sm nm-logout-btn"
            onClick={handleLogout}
            title="Se déconnecter"
            aria-label="Se déconnecter"
          >
            <LogOut size={16} />
            {!collapsed && <span>Déconnexion</span>}
          </button>
        </div>
      </aside>

      <div className="nm-main-wrap">
        <header className="nm-topbar">
          <div className="nm-topbar-left">
            <button
              type="button"
              className="nm-menu-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Ouvrir le menu"
            >
              <Menu size={20} />
            </button>

            {collapsed && (
              <button
                type="button"
                className="nm-desktop-expand-btn"
                onClick={toggleCollapse}
                aria-label="Déplier la barre latérale"
                title="Déplier la barre latérale"
              >
                <PanelLeftOpen size={17} />
              </button>
            )}

            <div className="nm-page-heading">
              <span className="nm-breadcrumb">{meta.section}</span>
              <span className="nm-topbar-title">{meta.title}</span>
            </div>
          </div>

          <div className="nm-topbar-actions">
            {isAdmin && (
              <button
                type="button"
                className="nm-btn nm-btn-outline nm-btn-sm"
                onClick={() => navigate('/admin')}
                title="Console Admin IA"
              >
                <ShieldCheck size={15} />
                <span className="nm-topbar-cta-text">Admin IA</span>
              </button>
            )}

            {!isPatient && (
              <button
                type="button"
                className="nm-icon-btn nm-notif-wrap"
                onClick={() => navigate('/patients')}
                aria-label="Alertes dossiers patients"
                title="Voir les dossiers récents"
              >
                <Bell size={17} />
                <span className="nm-notif-dot" />
              </button>
            )}

            <button
              type="button"
              className="nm-icon-btn nm-notif-wrap"
              onClick={() => navigate(isPatient ? '/profile' : '/settings')}
              aria-label={isPatient ? 'Mon profil patient' : 'Profil clinicien et paramètres'}
              title={user ? `${user.full_name} (${roleLabel})` : 'Paramètres système'}
            >
              <UserCheck size={17} />
            </button>

            <button
              type="button"
              className="nm-icon-btn"
              onClick={toggleTheme}
              aria-label="Basculer le thème"
              title={theme === 'midnight' ? 'Passer au thème clair' : 'Passer au thème Midnight'}
            >
              {theme === 'midnight' ? <Sun size={17} /> : <Moon size={17} />}
            </button>

            {!isPatient && (
              <button
                type="button"
                className="nm-btn nm-btn-primary nm-btn-pill"
                onClick={() => navigate('/diagnostic')}
              >
                <PlusCircle size={16} />
                <span className="nm-topbar-cta-text">Nouveau Diagnostic</span>
              </button>
            )}
          </div>
        </header>

        <main className="nm-content nm-animate-in" key={location.pathname}>
          <Outlet />
        </main>
      </div>
      <ChatWidget />
    </div>
  );
}
