import React, { Dispatch, SetStateAction, useState } from 'react';
import { Download, Layers, Monitor, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { AppSettings, GameContext, UpdateState } from '../types/settings';
import { isTauriRuntime, setClientLogPath } from '../lib/bridge';
import { useModalFocus } from '../lib/useModalFocus';
import patchMeta from '../data/patchMeta.json';

interface SettingsModalProps {
  settings: AppSettings;
  gameContext: GameContext;
  updateState: UpdateState;
  onUpdate: Dispatch<SetStateAction<AppSettings>>;
  onGameContextChange: (ctx: GameContext) => void;
  onCheckForUpdate: () => void;
  onInstallUpdate: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  gameContext,
  updateState,
  onUpdate,
  onGameContextChange,
  onCheckForUpdate,
  onInstallUpdate,
  onClose,
}) => {
  const [logPathDraft, setLogPathDraft] = useState(settings.clientLogPath || '');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const inDesktop = isTauriRuntime();
  const dialogRef = useModalFocus<HTMLDivElement>();

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-3 ${
        settings.displayMode === 'overlay' ? 'bg-black/20' : 'bg-black/75 backdrop-blur-sm'
      }`}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        tabIndex={-1}
        style={
          settings.displayMode === 'overlay' ? { opacity: settings.overlayOpacity } : undefined
        }
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-stone-700 bg-stone-950 text-stone-100 shadow-2xl transition-opacity duration-75 outline-none"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-stone-800 bg-stone-950/95 px-4 py-3">
          <div>
            <h2 id="settings-modal-title" className="text-sm font-bold text-amber-300">
              PoE2 GearMaster Settings
            </h2>
            <p className="text-[11px] text-stone-400">
              Offline Data: PoE2 v{patchMeta.gameVersion} ({patchMeta.league}) • Synced{' '}
              {patchMeta.lastSyncedAt}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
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
                    Full dashboard with gear slots, mod breakdown &amp; history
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
                  <span className="text-amber-300">
                    {Math.round(settings.overlayOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.35}
                  max={1}
                  step={0.05}
                  value={settings.overlayOpacity}
                  onChange={(e) =>
                    onUpdate({ ...settings, overlayOpacity: parseFloat(e.target.value) })
                  }
                  className="w-full accent-amber-500 mt-1"
                />
              </div>
            </div>
          </section>

          {/* Global Hotkeys Summary */}
          <section className="rounded-lg border border-stone-800 bg-stone-900/50 p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                In-Game Hotkeys
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" />
                Local Engine
              </span>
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
              Reads PoE 2&apos;s local <code className="text-stone-200">Client.txt</code> log to
              track your current act, zone, and area level. Leave blank for auto-detection across
              Steam, Standalone, and Epic.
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
                    const clientLogPath = logPathDraft.trim();
                    const ctx = await setClientLogPath(clientLogPath);
                    onUpdate((latest) => ({ ...latest, clientLogPath }));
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
            {statusMsg && (
              <div className="rounded border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-[11px] text-amber-200">
                {statusMsg}
              </div>
            )}
          </section>

          {/* App Updates (opt-in) */}
          <section className="rounded-lg border border-stone-800 bg-stone-900/50 p-3 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                Updates
              </span>
              {updateState.available ? (
                <span className="text-[10px] font-medium text-amber-300">
                  v{updateState.available.version} available
                </span>
              ) : updateState.status === 'up_to_date' && updateState.currentVersion ? (
                <span className="text-[10px] text-emerald-400">
                  Up to date (v{updateState.currentVersion})
                </span>
              ) : null}
            </div>

            <label className="flex items-center justify-between rounded-lg border border-stone-800 bg-stone-950/60 px-3 py-2 text-xs">
              <div>
                <div className="font-medium">Check for updates on start</div>
                <div className="text-[10px] text-stone-400">
                  Contacts github.com on launch; off by default
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.checkUpdatesOnStart}
                onChange={(e) =>
                  onUpdate((latest) => ({ ...latest, checkUpdatesOnStart: e.target.checked }))
                }
                className="accent-amber-500 h-4 w-4"
              />
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={
                  !inDesktop ||
                  updateState.status === 'checking' ||
                  updateState.status === 'installing'
                }
                onClick={onCheckForUpdate}
                className="inline-flex items-center gap-1.5 rounded bg-stone-800 hover:bg-stone-700 disabled:opacity-40 border border-stone-700 px-2.5 py-1.5 text-xs font-medium text-stone-200 transition"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    updateState.status === 'checking' ? 'animate-spin' : ''
                  }`}
                />
                {updateState.status === 'checking' ? 'Checking...' : 'Check for updates'}
              </button>
              {!inDesktop && (
                <span className="text-[10px] text-stone-500">Desktop app only</span>
              )}
            </div>

            {updateState.available && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-amber-200">
                    Version {updateState.available.version}
                  </span>
                  {updateState.currentVersion && (
                    <span className="text-[10px] text-stone-400">
                      Current: v{updateState.currentVersion}
                    </span>
                  )}
                </div>
                {updateState.available.notes && (
                  <p className="whitespace-pre-wrap break-words text-[11px] text-stone-300 leading-snug max-h-36 overflow-y-auto">
                    {updateState.available.notes}
                  </p>
                )}
                <button
                  type="button"
                  disabled={!inDesktop || updateState.status === 'installing'}
                  onClick={onInstallUpdate}
                  className="inline-flex items-center gap-1.5 rounded bg-amber-500/25 hover:bg-amber-500/35 disabled:opacity-40 border border-amber-400/50 px-3 py-1.5 text-xs font-semibold text-amber-100 transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  {updateState.status === 'installing'
                    ? 'Downloading & verifying...'
                    : 'Update and restart'}
                </button>
              </div>
            )}

            {updateState.error && (
              <div className="rounded border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200 leading-snug">
                {updateState.error}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
