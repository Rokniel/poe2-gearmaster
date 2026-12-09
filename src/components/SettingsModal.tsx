import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  KeyRound,
  Layers,
  Loader2,
  LogIn,
  LogOut,
  Monitor,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AIProviderType, AppSettings, GameContext, SecretStatus } from '../types/settings';
import {
  getSecretStatus,
  isTauriRuntime,
  listLocalModels,
  saveApiKey,
  setClientLogPath,
  signInWithChatGPT,
  signOutChatGPT,
} from '../lib/bridge';

interface SettingsModalProps {
  settings: AppSettings;
  gameContext: GameContext;
  onUpdate: (next: AppSettings) => void;
  onGameContextChange: (ctx: GameContext) => void;
  onClose: () => void;
}

const AI_MODES: { id: AIProviderType; title: string; subtitle: string }[] = [
  { id: 'offline', title: 'Offline Only', subtitle: 'Instant local math & rules, 0 network calls' },
  { id: 'local_llm', title: 'Local LLM', subtitle: 'Free private models via Ollama or LM Studio' },
  {
    id: 'chatgpt_oauth',
    title: 'Sign in with ChatGPT',
    subtitle: 'Use your ChatGPT Plus/Pro/Team subscription via official OAuth',
  },
  { id: 'openai_api', title: 'OpenAI API Key', subtitle: 'Pay-as-you-go OpenAI API (BYOK)' },
  { id: 'gemini_api', title: 'Google Gemini API', subtitle: 'Fast & low-cost Gemini Flash (BYOK)' },
  { id: 'anthropic_api', title: 'Anthropic Claude API', subtitle: 'Claude Haiku / Sonnet (BYOK)' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  gameContext,
  onUpdate,
  onGameContextChange,
  onClose,
}) => {
  const [logPathDraft, setLogPathDraft] = useState(settings.clientLogPath || '');
  const [secrets, setSecrets] = useState<SecretStatus>({
    hasOpenAIKey: false,
    hasGeminiKey: false,
    hasAnthropicKey: false,
    hasChatGPTOAuth: false,
  });
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [localModels, setLocalModels] = useState<string[]>([]);

  const inDesktop = isTauriRuntime();

  useEffect(() => {
    getSecretStatus().then(setSecrets).catch(() => {});
  }, []);

  const updateAI = (patch: Partial<AppSettings['ai']>) => {
    onUpdate({
      ...settings,
      ai: { ...settings.ai, ...patch },
    });
  };

  const handleSaveKey = async (provider: 'openai_api' | 'gemini_api' | 'anthropic_api') => {
    if (!apiKeyDraft.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const nextStatus = await saveApiKey(provider, apiKeyDraft.trim());
      setSecrets(nextStatus);
      setApiKeyDraft('');
      setStatusMsg('Saved securely to your OS Credential Manager.');
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleClearKey = async (provider: 'openai_api' | 'gemini_api' | 'anthropic_api') => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const nextStatus = await saveApiKey(provider, '');
      setSecrets(nextStatus);
      setStatusMsg('Removed saved key.');
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleChatGPTSignIn = async () => {
    setBusy(true);
    setStatusMsg('Opening browser for official OpenAI Sign in with ChatGPT...');
    try {
      const nextStatus = await signInWithChatGPT(settings.ai.chatgptClientId);
      setSecrets(nextStatus);
      setStatusMsg('Connected your ChatGPT subscription!');
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleChatGPTSignOut = async () => {
    setBusy(true);
    try {
      const nextStatus = await signOutChatGPT();
      setSecrets(nextStatus);
      setStatusMsg('Signed out locally. You can also revoke access anytime in ChatGPT Settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleDetectLocalModels = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const models = await listLocalModels(settings.ai.localBaseUrl);
      setLocalModels(models);
      if (models.length > 0 && !models.includes(settings.ai.localModel)) {
        updateAI({ localModel: models[0] });
      }
      setStatusMsg(
        models.length > 0
          ? `Found ${models.length} local model(s).`
          : 'Server responded, but no models are installed yet (try `ollama pull llama3.2`).'
      );
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-3 ${
        settings.displayMode === 'overlay' ? 'bg-black/20' : 'bg-black/75 backdrop-blur-sm'
      }`}
    >
      <div
        style={
          settings.displayMode === 'overlay' ? { opacity: settings.overlayOpacity } : undefined
        }
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-stone-700 bg-stone-950 text-stone-100 shadow-2xl transition-opacity duration-75"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-stone-800 bg-stone-950/95 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-amber-300">PoE2 GearMaster Settings</h2>
            <p className="text-[11px] text-stone-400">Display mode, clipboard behavior, and Hybrid AI Coach</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-5">
          {/* Display Mode */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-400">
              Display Mode
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onUpdate({ ...settings, displayMode: 'overlay' })}
                className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-left transition ${
                  settings.displayMode === 'overlay'
                    ? 'border-amber-400/60 bg-amber-500/12'
                    : 'border-stone-800 bg-stone-900/60 hover:border-stone-700'
                }`}
              >
                <Layers className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-semibold">Single-Screen Overlay</div>
                  <div className="text-[11px] text-stone-400">
                    Compact translucent HUD over PoE 2 (Windowed Fullscreen)
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => onUpdate({ ...settings, displayMode: 'companion' })}
                className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-left transition ${
                  settings.displayMode === 'companion'
                    ? 'border-amber-400/60 bg-amber-500/12'
                    : 'border-stone-800 bg-stone-900/60 hover:border-stone-700'
                }`}
              >
                <Monitor className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-semibold">Dual-Monitor Companion</div>
                  <div className="text-[11px] text-stone-400">
                    Full dashboard with gear slots, mod breakdown & history
                  </div>
                </div>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex items-center justify-between rounded-lg border border-stone-800 bg-stone-900/60 px-3 py-2 text-xs">
                <div>
                  <div className="font-medium">Auto-Watch Clipboard (Ctrl+C)</div>
                  <div className="text-[10px] text-stone-400">Evaluate automatically on copy</div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autoWatchClipboard}
                  onChange={(e) => onUpdate({ ...settings, autoWatchClipboard: e.target.checked })}
                  className="accent-amber-500 h-4 w-4"
                />
              </label>

              <div className="rounded-lg border border-stone-800 bg-stone-900/60 px-3 py-2 text-xs">
                <div className="flex justify-between">
                  <span className="font-medium">Overlay Opacity</span>
                  <span className="text-amber-300">{Math.round(settings.overlayOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.35}
                  max={1}
                  step={0.05}
                  value={settings.overlayOpacity}
                  onChange={(e) => onUpdate({ ...settings, overlayOpacity: parseFloat(e.target.value) })}
                  className="w-full accent-amber-500 mt-1"
                />
              </div>
            </div>
          </section>

          {/* Global Hotkeys Summary */}
          <section className="rounded-lg border border-stone-800 bg-stone-900/50 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 mb-2">
              In-Game Hotkeys (Passive & ToS-Safe)
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="flex justify-between">
                <span className="text-stone-400">Inspect Clipboard</span>
                <kbd className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[11px] text-amber-300">
                  {settings.hotkeys.inspectItem}
                </kbd>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-400">Pin Equipped Slot</span>
                <kbd className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[11px] text-amber-300">
                  {settings.hotkeys.pinEquipped}
                </kbd>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-400">Ask AI Coach</span>
                <kbd className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[11px] text-amber-300">
                  {settings.hotkeys.askCoach}
                </kbd>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-400">Toggle Mode</span>
                <kbd className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[11px] text-amber-300">
                  {settings.hotkeys.toggleMode}
                </kbd>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-400">Show / Hide Overlay</span>
                <kbd className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[11px] text-amber-300">
                  {settings.hotkeys.toggleVisibility || 'Alt+G'}
                </kbd>
              </div>
            </div>
          </section>

          {/* Auto-Track Zone & Act (Client.txt) */}
          <section className="rounded-lg border border-stone-800 bg-stone-900/50 p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                Live Game Log (Act &amp; Zone Tracking)
              </span>
              {gameContext.logPath ? (
                <span className="text-[10px] text-emerald-400">Connected to Client.txt</span>
              ) : (
                <span className="text-[10px] text-stone-500">Auto-detecting...</span>
              )}
            </div>
            <p className="text-[11px] text-stone-400 leading-snug">
              Passively reads PoE 2&apos;s local <code className="text-stone-200">Client.txt</code> log
              to track your current act, zone, and area level (100% ToS-safe). Leave blank for
              auto-detection across Steam, Standalone, and Epic.
            </p>
            {gameContext.logPath && (
              <div className="text-[10px] font-mono text-stone-400 truncate">
                Detected: {gameContext.logPath}
              </div>
            )}
            <div className="flex gap-1.5">
              <input
                type="text"
                value={logPathDraft}
                onChange={(e) => setLogPathDraft(e.target.value)}
                placeholder="Optional custom path to ...\Path of Exile 2\logs\Client.txt"
                className="flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1 text-xs"
              />
              <button
                type="button"
                disabled={busy || !inDesktop}
                onClick={async () => {
                  setBusy(true);
                  setStatusMsg(null);
                  try {
                    const ctx = await setClientLogPath(logPathDraft.trim());
                    onUpdate({ ...settings, clientLogPath: logPathDraft.trim() });
                    onGameContextChange(ctx);
                    setStatusMsg(
                      ctx.logPath
                        ? `Linked Client.txt: ${ctx.logPath}`
                        : 'Could not auto-detect Client.txt — paste the exact file path above.'
                    );
                  } catch (e) {
                    setStatusMsg(e instanceof Error ? e.message : String(e));
                  } finally {
                    setBusy(false);
                  }
                }}
                className="rounded bg-stone-800 hover:bg-stone-700 disabled:opacity-40 border border-stone-700 px-2.5 py-1 text-xs font-medium text-stone-200"
              >
                Apply
              </button>
            </div>
          </section>

          {/* Hybrid AI Coach Provider */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                Hybrid AI Coach Provider
              </h3>
              <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" />
                Keys stored in OS Credential Manager
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {AI_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    updateAI({ provider: m.id });
                    setApiKeyDraft('');
                    setStatusMsg(null);
                  }}
                  className={`rounded-lg border p-2 text-left transition ${
                    settings.ai.provider === m.id
                      ? 'border-amber-400/60 bg-amber-500/12'
                      : 'border-stone-800 bg-stone-900/60 hover:border-stone-700'
                  }`}
                >
                  <div className="text-xs font-semibold text-stone-100">{m.title}</div>
                  <div className="text-[10px] text-stone-400 leading-tight mt-0.5">{m.subtitle}</div>
                </button>
              ))}
            </div>

            {/* Provider-specific config */}
            {settings.ai.provider === 'local_llm' && (
              <div className="rounded-lg border border-stone-800 bg-stone-900/70 p-3 space-y-2.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-stone-200">
                  <Cpu className="w-3.5 h-3.5 text-amber-400" />
                  Ollama / LM Studio (OpenAI-Compatible)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-stone-400 mb-1">Server Base URL</label>
                    <input
                      type="text"
                      value={settings.ai.localBaseUrl}
                      onChange={(e) => updateAI({ localBaseUrl: e.target.value })}
                      placeholder="http://127.0.0.1:11434/v1"
                      className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-stone-400 mb-1">Model Name</label>
                    {localModels.length > 0 ? (
                      <select
                        value={settings.ai.localModel}
                        onChange={(e) => updateAI({ localModel: e.target.value })}
                        className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 text-xs"
                      >
                        {localModels.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={settings.ai.localModel}
                        onChange={(e) => updateAI({ localModel: e.target.value })}
                        placeholder="llama3.2 / qwen2.5:7b"
                        className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 text-xs"
                      />
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDetectLocalModels}
                  className="inline-flex items-center gap-1.5 rounded bg-stone-800 hover:bg-stone-700 border border-stone-700 px-2.5 py-1 text-[11px] font-medium"
                >
                  {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  Detect Installed Local Models
                </button>
              </div>
            )}

            {settings.ai.provider === 'chatgpt_oauth' && (
              <div className="rounded-lg border border-stone-800 bg-stone-900/70 p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-stone-200">
                    Sign in with ChatGPT (Official OAuth 2.0 + PKCE)
                  </span>
                  {secrets.hasChatGPTOAuth && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Connected{secrets.chatGPTAccountEmail ? ` (${secrets.chatGPTAccountEmail})` : ''}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-stone-400 leading-snug">
                  Uses OpenAI&apos;s official &quot;Sign in with ChatGPT&quot; OAuth flow so eligible Plus/Pro/Team
                  subscribers can draw from their plan usage without pasting an API key.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-stone-400 mb-1">
                      OpenAI OAuth Client ID (from OpenAI Platform → OAuth Apps)
                    </label>
                    <input
                      type="text"
                      value={settings.ai.chatgptClientId}
                      onChange={(e) => updateAI({ chatgptClientId: e.target.value })}
                      placeholder="oaiapp_..."
                      className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-stone-400 mb-1">Model</label>
                    <input
                      type="text"
                      value={settings.ai.chatgptModel}
                      onChange={(e) => updateAI({ chatgptModel: e.target.value })}
                      className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 text-xs"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || !inDesktop}
                    onClick={handleChatGPTSignIn}
                    className="inline-flex items-center gap-1.5 rounded bg-emerald-600/80 hover:bg-emerald-500 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5" />}
                    Sign in with ChatGPT
                  </button>
                  {secrets.hasChatGPTOAuth && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleChatGPTSignOut}
                      className="inline-flex items-center gap-1 rounded border border-stone-700 bg-stone-800 hover:bg-stone-700 px-2.5 py-1.5 text-xs text-stone-300"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign Out
                    </button>
                  )}
                </div>
                {!inDesktop && (
                  <p className="text-[10px] text-amber-300/90">
                    Browser preview mode: run via the Tauri desktop app to complete OAuth loopback sign-in.
                  </p>
                )}
              </div>
            )}

            {(settings.ai.provider === 'openai_api' ||
              settings.ai.provider === 'gemini_api' ||
              settings.ai.provider === 'anthropic_api') && (
              <div className="rounded-lg border border-stone-800 bg-stone-900/70 p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-stone-200">
                    <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                    Bring Your Own API Key
                  </span>
                  {((settings.ai.provider === 'openai_api' && secrets.hasOpenAIKey) ||
                    (settings.ai.provider === 'gemini_api' && secrets.hasGeminiKey) ||
                    (settings.ai.provider === 'anthropic_api' && secrets.hasAnthropicKey)) && (
                    <span className="text-[11px] text-emerald-400">Key saved securely</span>
                  )}
                </div>

                <div>
                  <label className="block text-[10px] text-stone-400 mb-1">Model</label>
                  <input
                    type="text"
                    value={
                      settings.ai.provider === 'openai_api'
                        ? settings.ai.openaiModel
                        : settings.ai.provider === 'gemini_api'
                          ? settings.ai.geminiModel
                          : settings.ai.anthropicModel
                    }
                    onChange={(e) => {
                      if (settings.ai.provider === 'openai_api') updateAI({ openaiModel: e.target.value });
                      else if (settings.ai.provider === 'gemini_api') updateAI({ geminiModel: e.target.value });
                      else updateAI({ anthropicModel: e.target.value });
                    }}
                    className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 text-xs"
                  />
                </div>

                <div className="flex gap-1.5">
                  <input
                    type="password"
                    value={apiKeyDraft}
                    onChange={(e) => setApiKeyDraft(e.target.value)}
                    placeholder="Paste API key (stored encrypted in Windows Credential Manager)..."
                    className="flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy || !apiKeyDraft.trim() || !inDesktop}
                    onClick={() =>
                      handleSaveKey(
                        settings.ai.provider as 'openai_api' | 'gemini_api' | 'anthropic_api'
                      )
                    }
                    className="rounded bg-amber-500/80 hover:bg-amber-500 disabled:opacity-40 px-3 py-1 text-xs font-semibold text-stone-950"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    disabled={busy || !inDesktop}
                    onClick={() =>
                      handleClearKey(
                        settings.ai.provider as 'openai_api' | 'gemini_api' | 'anthropic_api'
                      )
                    }
                    className="rounded border border-stone-700 bg-stone-800 hover:bg-stone-700 disabled:opacity-40 px-2 py-1 text-xs text-stone-300"
                  >
                    Clear
                  </button>
                </div>
                {!inDesktop && (
                  <p className="text-[10px] text-amber-300/90">
                    Browser preview mode: API key encryption uses the native Tauri desktop app.
                  </p>
                )}
              </div>
            )}

            {statusMsg && (
              <div className="rounded border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-[11px] text-amber-200">
                {statusMsg}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
