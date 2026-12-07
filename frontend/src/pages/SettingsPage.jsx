import { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, RefreshCw, Server, ShieldAlert, Trash2 } from 'lucide-react';
import { useAuth } from '../context/authStore';
import { clearGeminiConfig, fetchChatStatus, saveGeminiConfig } from '../services/api';
import { useTheme } from '../context/themeStore';
import {
  checkApiHealth,
  clearPatientHistory,
  getApiBaseUrl,
  setApiBaseUrl,
} from '../services/api';

export default function SettingsPage() {
  const { isAdmin } = useAuth();
  const [geminiStatus, setGeminiStatus] = useState(null);
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [geminiMsg, setGeminiMsg] = useState('');

  useEffect(() => {
    let mounted = true;
    fetchChatStatus().then((res) => {
      if (mounted) setGeminiStatus(res);
    });
    return () => {
      mounted = false;
    };
  }, []);

  async function handleSaveGeminiKey() {
    setGeminiMsg('');
    try {
      const updated = await saveGeminiConfig(geminiKeyInput.trim());
      setGeminiStatus(updated);
      setGeminiKeyInput('');
      setGeminiMsg(`Clé API Gemini enregistrée (${updated.key_hint || 'OK'}).`);
    } catch (err) {
      setGeminiMsg(err.message || 'Clé API invalide.');
    }
  }

  async function handleClearGeminiKey() {
    const updated = await clearGeminiConfig();
    setGeminiStatus(updated);
    setGeminiMsg('Clé API enregistrée supprimée.');
  }
  const { theme, toggleTheme } = useTheme();
  const [apiUrl, setApiUrl] = useState(() => getApiBaseUrl());
  const [statusMsg, setStatusMsg] = useState(null);
  const [testing, setTesting] = useState(false);

  const handleSaveApi = async (e) => {
    e.preventDefault();
    const saved = setApiBaseUrl(apiUrl);
    setApiUrl(saved);
    setTesting(true);
    const res = await checkApiHealth();
    setTesting(false);
    setStatusMsg(
      res.online
        ? `Connexion réussie à ${saved} (HTTP ${res.status}).`
        : `Adresse enregistrée (${saved}), mais le serveur FastAPI ne répond pas encore. Le mode simulation locale reste actif.`
    );
  };

  const handleResetHistory = () => {
    clearPatientHistory();
    setStatusMsg('L’historique local des dossiers patients a été vidé.');
  };

  return (
    <div className="nm-stack">
      <div className="nm-page-header">
        <div>
          <h1>Paramètres &amp; Configuration Clinique</h1>
          <p>Gérez la connexion au backend FastAPI, l&apos;apparence et les données locales.</p>
        </div>
      </div>

      {statusMsg && (
        <div className="nm-alert nm-alert-info">
          <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{statusMsg}</span>
        </div>
      )}

      <div className="nm-grid-2">
        <form className="nm-card nm-stack" onSubmit={handleSaveApi}>
          <div className="nm-row">
            <div className="nm-stat-icon blue">
              <Server size={19} />
            </div>
            <div>
              <h2 className="nm-card-title">Serveur d&apos;Inférence FastAPI</h2>
              <p className="nm-card-subtitle">Endpoint utilisé pour `/health`, `/predict/heart` et `/predict/neuro`</p>
            </div>
          </div>

          <div className="nm-field">
            <label className="nm-label" htmlFor="api-base-url">
              URL de base de l&apos;API
            </label>
            <input
              id="api-base-url"
              className="nm-input nm-mono"
              type="url"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              placeholder="http://localhost:8000"
            />
          </div>

          <div className="nm-row" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="nm-btn nm-btn-primary" disabled={testing}>
              <RefreshCw size={16} />
              <span>{testing ? 'Test en cours...' : 'Enregistrer et tester la connexion'}</span>
            </button>
          </div>
        </form>

        <div className="nm-card nm-stack">
          <div>
            <h2 className="nm-card-title">Apparence &amp; Données Locales</h2>
            <p className="nm-card-subtitle">Préférences d&apos;affichage du poste clinique</p>
          </div>

          <div className="nm-between" style={{ padding: '0.75rem 0', borderBottom: '1px solid var(--nm-border)' }}>
            <div>
              <strong style={{ fontSize: '0.92rem' }}>Mode Midnight Glass (Nuit de Garde)</strong>
              <p style={{ fontSize: '0.82rem' }}>Sidebar claire glacée avec espace clinique sombre vitré</p>
            </div>
            <label className="nm-switch">
              <input type="checkbox" checked={theme === 'midnight'} onChange={toggleTheme} />
              <span className="nm-switch-track" />
            </label>
          </div>

          <div className="nm-between" style={{ paddingTop: '0.25rem' }}>
            <div>
              <strong style={{ fontSize: '0.92rem' }}>Historique navigateur (`localStorage`)</strong>
              <p style={{ fontSize: '0.82rem' }}>Supprimer tous les dossiers sauvegardés localement</p>
            </div>
            <button type="button" className="nm-btn nm-btn-danger-outline nm-btn-sm" onClick={handleResetHistory}>
              <Trash2 size={15} />
              <span>Effacer</span>
            </button>
          </div>
        </div>
      </div>

      <section className="nm-card nm-stack" style={{ marginBottom: '1rem' }}>
        <div className="nm-between">
          <div className="nm-row" style={{ gap: '0.55rem' }}>
            <KeyRound size={18} style={{ color: 'var(--nm-primary)' }} />
            <h2 className="nm-card-title" style={{ margin: 0 }}>
              Assistant Gemini Pro (Clé API)
            </h2>
          </div>
          <span className={`nm-badge ${geminiStatus?.configured ? 'nm-badge-success' : 'nm-badge-warning'}`}>
            {geminiStatus?.configured ? `Configuré (${geminiStatus.key_hint || 'env'})` : 'Non configuré'}
          </span>
        </div>
        <p style={{ fontSize: '0.86rem', color: 'var(--nm-text-secondary)' }}>
          Modèle par défaut : <strong>gemini-3.5-flash-lite</strong> (bascule Gemini 3.5 / 3.8 / 3.6). Le chatbot médical en bas à droite utilise
          votre variable d&apos;environnement <code>GEMINI_API_KEY</code> ou la clé enregistrée ici côté serveur.
        </p>
        {isAdmin ? (
          <div className="nm-row" style={{ gap: '0.6rem', flexWrap: 'wrap' }}>
            <input
              type="password"
              aria-label="Clé API Google Gemini Pro"
              className="nm-input"
              style={{ flex: 1, minWidth: 240 }}
              placeholder="Collez votre clé Google Gemini Pro (AIza...)"
              value={geminiKeyInput}
              onChange={(e) => setGeminiKeyInput(e.target.value)}
            />
            <button
              type="button"
              className="nm-btn nm-btn-primary"
              onClick={handleSaveGeminiKey}
              disabled={!geminiKeyInput.trim()}
            >
              Enregistrer la clé
            </button>
            {geminiStatus?.source === 'saved_file' && (
              <button type="button" className="nm-btn nm-btn-outline" onClick={handleClearGeminiKey}>
                Effacer
              </button>
            )}
          </div>
        ) : (
          <div className="nm-alert nm-alert-info">
            L&apos;administrateur configure la clé serveur ; vous pouvez aussi saisir une clé temporaire
            directement dans le panneau du chatbot en bas à droite.
          </div>
        )}
        {geminiMsg && (
          <div className="nm-alert nm-alert-success">
            <CheckCircle2 size={16} />
            <span>{geminiMsg}</span>
          </div>
        )}
      </section>

      <section className="nm-alert nm-alert-warning">
        <ShieldAlert size={20} style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong>Avertissement Médical &amp; Réglementaire</strong>
          <p style={{ fontSize: '0.85rem', marginTop: '0.2rem' }}>
            NeuroMed est un prototype logiciel d&apos;aide à la décision clinique et d&apos;analyse
            statistique. Les probabilités affichées ne constituent pas un diagnostic médical certifié
            et doivent impérativement être interprétées par un professionnel de santé qualifié.
          </p>
        </div>
      </section>
    </div>
  );
}
