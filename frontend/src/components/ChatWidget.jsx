import { useEffect, useId, useRef, useState } from 'react';
import { KeyRound, Loader2, MessageCircle, Send, Sparkles, X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/authStore';
import { fetchChatStatus, saveGeminiConfig, sendChatMessage } from '../services/api';

const QUICK_PROMPTS = [
  'Comment lire les critères ABCDE ?',
  'Quels facteurs pèsent sur le risque cardiaque ?',
  'Que signifie une créatinine sérique élevée ?',
];

export default function ChatWidget() {
  const { user, isAdmin } = useAuth();
  const location = useLocation();
  const inputId = useId();
  const keyInputId = useId();
  const scrollEndRef = useRef(null);

  const [open, setOpen] = useState(false);
  const [model, setModel] = useState('gemini-3.5-flash-lite');
  const [status, setStatus] = useState({ configured: false, key_hint: '', available_models: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-3.6-flash'] });
  const [sessionApiKey, setSessionApiKey] = useState('');
  const [keyDraft, setKeyDraft] = useState('');
  const [showKeySetup, setShowKeySetup] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [keyMsg, setKeyMsg] = useState('');

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Bonjour ! Je suis l’assistant clinique NeuroMed propulsé par Gemini Pro. Posez-moi vos questions sur les bilans cardiovasculaires, métaboliques, rénaux ou dermatologiques.',
    },
  ]);

  useEffect(() => {
    if (!user) return undefined;
    let mounted = true;
    fetchChatStatus().then((res) => {
      if (!mounted) return;
      setStatus(res);
      if (res.default_model) setModel(res.default_model);
    });
    return () => {
      mounted = false;
    };
  }, [user]);

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, messages]);

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!user) return null;

  const isReady = status.configured || Boolean(sessionApiKey.trim());

  async function handleSaveKey(e) {
    e.preventDefault();
    const cleaned = keyDraft.trim();
    if (!cleaned) return;
    setKeyMsg('');
    setError('');
    if (isAdmin) {
      setSavingKey(true);
      try {
        const updated = await saveGeminiConfig(cleaned);
        setStatus(updated);
        setKeyDraft('');
        setShowKeySetup(false);
        setKeyMsg(`Clé Gemini Pro enregistrée (${updated.key_hint}).`);
      } catch (err) {
        setError(err.message || 'Impossible d’enregistrer la clé Gemini.');
      } finally {
        setSavingKey(false);
      }
    } else {
      setSessionApiKey(cleaned);
      setKeyDraft('');
      setShowKeySetup(false);
      setKeyMsg('Clé Gemini active pour cette session.');
    }
  }

  async function submitPrompt(promptText) {
    const clean = promptText.trim();
    if (!clean || sending) return;

    const userMsg = { id: `u-${Date.now()}`, role: 'user', content: clean };
    const nextHistory = [...messages.filter((m) => m.id !== 'welcome'), userMsg].map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setDraft('');
    setSending(true);
    setError('');

    try {
      const res = await sendChatMessage({
        message: clean,
        history: nextHistory.slice(0, -1),
        model,
        apiKey: sessionApiKey.trim(),
        context: `Route active: ${location.pathname} · Rôle: ${user.role}`,
      });
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'assistant', content: res.reply, modelUsed: res.model },
      ]);
    } catch (err) {
      setError(err.message || 'Erreur lors de la réponse Gemini Pro.');
      if (err.status === 503 || err.status === 401) {
        setShowKeySetup(true);
      }
    } finally {
      setSending(false);
    }
  }

  function handleFormSubmit(e) {
    e.preventDefault();
    submitPrompt(draft);
  }

  // IME-safe enter-to-submit per Modern Web Guidance (Safari keyCode === 229 fallback included)
  function handleTextareaKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (event.nativeEvent?.isComposing || event.isComposing || event.keyCode === 229) {
        return;
      }
      event.currentTarget.form?.requestSubmit();
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        right: '1.25rem',
        bottom: '1.25rem',
        zIndex: 80,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
        gap: '0.75rem',
      }}
    >
      {open && (
        <section
          aria-label="Assistant Médical Gemini Pro"
          style={{
            width: 'min(390px, calc(100vw - 2rem))',
            maxHeight: 'min(560px, calc(100vh - 6.5rem))',
            display: 'flex',
            flexDirection: 'column',
            borderRadius: '18px',
            background: 'var(--nm-surface-solid, #0f172a)',
            border: '1px solid var(--nm-border-strong, rgba(45,212,191,0.3))',
            boxShadow: '0 22px 48px rgba(2, 6, 23, 0.45)',
            overflow: 'hidden',
          }}
        >
          <header
            style={{
              padding: '0.85rem 1rem',
              borderBottom: '1px solid var(--nm-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              background: 'linear-gradient(135deg, rgba(13,148,136,0.18), rgba(37,99,235,0.12))',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
              <Sparkles size={18} style={{ color: '#2dd4bf' }} />
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>Assistant Gemini Pro</div>
                <div style={{ fontSize: '0.73rem', color: 'var(--nm-text-secondary)' }}>
                  {isReady ? 'API configurée · Prêt' : 'Clé API Gemini requise'}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <select
                aria-label="Modèle Gemini"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="nm-input"
                style={{ fontSize: '0.74rem', padding: '0.22rem 0.45rem', minHeight: 'auto' }}
              >
                {(status.available_models || ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-3.6-flash']).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="nm-btn nm-btn-ghost nm-btn-sm"
                aria-label="Configurer la clé API Gemini"
                title="Configurer la clé API Gemini"
                onClick={() => setShowKeySetup((prev) => !prev)}
              >
                <KeyRound size={15} />
              </button>
              <button
                type="button"
                className="nm-btn nm-btn-ghost nm-btn-sm"
                aria-label="Fermer l’assistant"
                onClick={() => setOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
          </header>

          {(showKeySetup || !isReady) && (
            <form
              onSubmit={handleSaveKey}
              style={{
                padding: '0.75rem 1rem',
                borderBottom: '1px solid var(--nm-border)',
                background: 'rgba(245, 158, 11, 0.08)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem',
              }}
            >
              <label htmlFor={keyInputId} style={{ fontSize: '0.76rem', fontWeight: 700 }}>
                {isAdmin
                  ? 'Clé API Google Gemini Pro (enregistrée côté serveur)'
                  : 'Votre clé API Google Gemini Pro (session locale)'}
              </label>
              <div style={{ display: 'flex', gap: '0.45rem' }}>
                <input
                  id={keyInputId}
                  type="password"
                  className="nm-input"
                  placeholder="AIza..."
                  value={keyDraft}
                  onChange={(e) => setKeyDraft(e.target.value)}
                  style={{ fontSize: '0.8rem', padding: '0.4rem 0.6rem' }}
                />
                <button type="submit" className="nm-btn nm-btn-primary nm-btn-sm" disabled={savingKey}>
                  {savingKey ? '...' : 'Activer'}
                </button>
              </div>
              {keyMsg && (
                <span style={{ fontSize: '0.74rem', color: 'var(--nm-success)' }}>{keyMsg}</span>
              )}
            </form>
          )}

          <div
            aria-live="polite"
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '0.85rem 1rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.7rem',
            }}
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                style={{
                  alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                  maxWidth: '88%',
                  padding: '0.6rem 0.85rem',
                  borderRadius: '14px',
                  fontSize: '0.84rem',
                  lineHeight: 1.45,
                  whiteSpace: 'pre-wrap',
                  background:
                    msg.role === 'user'
                      ? 'linear-gradient(135deg, #0d9488, #0f766e)'
                      : 'rgba(148, 163, 184, 0.14)',
                  color: msg.role === 'user' ? '#ffffff' : 'var(--nm-text)',
                }}
              >
                {msg.content}
              </div>
            ))}

            {messages.length === 1 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.25rem' }}>
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    className="nm-btn nm-btn-ghost nm-btn-sm"
                    style={{ fontSize: '0.74rem', padding: '0.28rem 0.55rem' }}
                    onClick={() => submitPrompt(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}

            {sending && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', opacity: 0.8 }}>
                <Loader2 size={14} className="nm-spin" />
                <span>Gemini Pro analyse votre question...</span>
              </div>
            )}

            {error && (
              <div className="nm-alert nm-alert-danger" style={{ fontSize: '0.78rem', padding: '0.5rem 0.7rem' }}>
                {error}
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>

          <form
            id="nm-chat-form"
            onSubmit={handleFormSubmit}
            style={{
              padding: '0.7rem 0.85rem',
              borderTop: '1px solid var(--nm-border)',
              display: 'flex',
              alignItems: 'flex-end',
              gap: '0.5rem',
            }}
          >
            <label htmlFor={inputId} className="nm-sr-only">
              Message pour l’assistant Gemini Pro
            </label>
            <textarea
              id={inputId}
              rows={2}
              className="nm-input"
              placeholder="Posez une question médicale... (Entrée pour envoyer)"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              disabled={sending}
              style={{
                resize: 'none',
                fontSize: '0.84rem',
                padding: '0.5rem 0.65rem',
                flex: 1,
                minHeight: '42px',
              }}
            />
            <button
              type="submit"
              className="nm-btn nm-btn-primary"
              aria-label="Envoyer le message"
              disabled={sending || !draft.trim()}
              style={{ padding: '0.65rem 0.8rem' }}
            >
              <Send size={16} />
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        className="nm-btn nm-btn-primary nm-btn-pill"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={open ? 'Réduire le chatbot Gemini Pro' : 'Ouvrir le chatbot Gemini Pro'}
        style={{
          boxShadow: '0 12px 28px rgba(13, 148, 136, 0.35)',
          padding: '0.75rem 1.15rem',
        }}
      >
        <MessageCircle size={18} />
        <span>Gemini Pro IA</span>
      </button>
    </div>
  );
}
