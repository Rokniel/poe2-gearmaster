import React, { Dispatch, SetStateAction, useCallback, useEffect, useRef, useState } from 'react';
import { Download, Layers, Monitor, RefreshCw, RotateCcw, X } from 'lucide-react';
import {
  AppSettings,
  GameContext,
  HotkeyActionId,
  HotkeyBindingInfo,
  UpdateState,
} from '../types/settings';
import {
  getHotkeys,
  hotkeyBindingsToMap,
  isTauriRuntime,
  replaceHotkeys,
  resetHotkeys,
  resumeHotkeys,
  revealBackupFile,
  revealCopiedItemsLog,
  saveBackupFile,
  setClientLogPath,
  setHotkey,
  suspendHotkeys,
} from '../lib/bridge';
import {
  BackupKind,
  formatBackupCounts,
  formatLocalDate,
  parseBackup,
  ParsedBackup,
  serializeBackup,
} from '../lib/backup';
import { captureKeyEvent } from '../lib/hotkeyCapture';
import { PersistedState, savePersistedState, STORAGE_KEYS } from '../lib/storage';
import { useModalFocus } from '../lib/useModalFocus';
import patchMeta from '../data/patchMeta.json';

const MAX_BACKUP_FILE_BYTES = 10 * 1024 * 1024;
const DATA_BTN_CLASS =
  'rounded bg-stone-800 hover:bg-stone-700 disabled:opacity-40 border border-stone-700 px-2.5 py-1 text-xs font-medium text-stone-200 transition';

type DataPanelState =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'confirm'; backup: ParsedBackup }
  | { kind: 'done'; message: string; filePath: string | null }
  | { kind: 'error'; message: string };

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

const HOTKEY_LABELS: Record<HotkeyActionId, string> = {
  inspectItem: 'Inspect item',
  pinEquipped: 'Pin as equipped',
  toggleMode: 'Toggle overlay / companion',
  toggleVisibility: 'Show / hide window',
};

interface SettingsModalProps {
  settings: AppSettings;
  persistedState: PersistedState;
  hotkeyBindings: HotkeyBindingInfo[];
  gameContext: GameContext;
  updateState: UpdateState;
  onUpdate: Dispatch<SetStateAction<AppSettings>>;
  onHotkeyBindingsChange: (bindings: HotkeyBindingInfo[]) => void;
  onGameContextChange: (ctx: GameContext) => void;
  onCheckForUpdate: () => void;
  onInstallUpdate: () => void;
  onRestoreData: (state: PersistedState, hotkeys: HotkeyBindingInfo[] | null) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  persistedState,
  hotkeyBindings,
  gameContext,
  updateState,
  onUpdate,
  onHotkeyBindingsChange,
  onGameContextChange,
  onCheckForUpdate,
  onInstallUpdate,
  onRestoreData,
  onClose,
}) => {
  const [logPathDraft, setLogPathDraft] = useState(settings.clientLogPath || '');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [dataPanel, setDataPanel] = useState<DataPanelState>({ kind: 'idle' });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [capturingAction, setCapturingAction] = useState<HotkeyActionId | null>(null);
  const [hotkeyBusy, setHotkeyBusy] = useState(false);
  const [hotkeyError, setHotkeyError] = useState<{
    action?: HotkeyActionId;
    message: string;
  } | null>(null);

  const inDesktop = isTauriRuntime();
  const dialogRef = useModalFocus<HTMLDivElement>();
  const isCapturing = capturingAction !== null;

  const stopCapture = useCallback(() => {
    setCapturingAction(null);
    setHotkeyError(null);
  }, []);

  // Suspend OS hotkeys while capturing; cleanup resumes on cancel, blur, finish, or unmount.
  useEffect(() => {
    if (!isCapturing || !inDesktop) return;
    suspendHotkeys().catch(() => {});
    return () => {
      resumeHotkeys().catch(() => {});
    };
  }, [isCapturing, inDesktop]);

  useEffect(() => {
    if (!capturingAction) return;
    const action = capturingAction;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (e.repeat) return;

      const captured = captureKeyEvent(e);
      if (captured.kind === 'ignore') return;
      if (captured.kind === 'cancel') {
        stopCapture();
        return;
      }
      if (captured.kind === 'error') {
        setHotkeyError({ action, message: captured.message });
        return;
      }

      setHotkeyBusy(true);
      setHotkeyError(null);
      // Issue set_hotkey before ending capture so it arrives ahead of cleanup's resume_hotkeys.
      setHotkey(action, captured.combo)
        .then((res) => {
          if (res.bindings.length > 0) onHotkeyBindingsChange(res.bindings);
          if (!res.applied && res.error) setHotkeyError({ action, message: res.error });
        })
        .catch((err) => {
          setHotkeyError({ action, message: err instanceof Error ? err.message : String(err) });
        })
        .finally(() => setHotkeyBusy(false));
      setCapturingAction(null);
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', stopCapture);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', stopCapture);
    };
  }, [capturingAction, onHotkeyBindingsChange, stopCapture]);

  const startCapture = (action: HotkeyActionId) => {
    if (!inDesktop || hotkeyBusy) return;
    setHotkeyError(null);
    setCapturingAction(action);
  };

  const handleResetHotkeys = async () => {
    if (!inDesktop || hotkeyBusy || isCapturing) return;
    setHotkeyBusy(true);
    setHotkeyError(null);
    try {
      const res = await resetHotkeys();
      onHotkeyBindingsChange(res.bindings);
      if (res.failed.length > 0) {
        setHotkeyError({
          message: `Reset to defaults, but ${res.failed.join(', ')} could not be registered (already used by another program).`,
        });
      }
    } catch (err) {
      setHotkeyError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setHotkeyBusy(false);
    }
  };

  const hasCustomHotkeys = hotkeyBindings.some((b) => b.combo !== b.defaultCombo);

  const dataBusy = dataPanel.kind === 'busy';

  const writeCurrentBackup = async (kind: BackupKind) => {
    const now = new Date();
    const hotkeys = hotkeyBindingsToMap(inDesktop ? await getHotkeys() : hotkeyBindings);
    return saveBackupFile(kind, formatLocalDate(now), serializeBackup(persistedState, hotkeys, now));
  };

  const handleExportData = async () => {
    if (dataBusy) return;
    setDataPanel({ kind: 'busy' });
    try {
      const savedPath = await writeCurrentBackup('backup');
      setDataPanel({
        kind: 'done',
        message: savedPath ? `Saved to ${savedPath}` : 'Backup downloaded.',
        filePath: savedPath,
      });
    } catch (err) {
      setDataPanel({ kind: 'error', message: errorMessage(err) });
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setDataPanel({ kind: 'error', message: 'This file is too large to be a GearMaster backup.' });
      return;
    }
    try {
      const result = parseBackup(await file.text());
      setDataPanel(
        result.ok
          ? { kind: 'confirm', backup: result.backup }
          : { kind: 'error', message: result.error }
      );
    } catch (err) {
      setDataPanel({ kind: 'error', message: errorMessage(err) });
    }
  };

  const handleConfirmImport = async () => {
    if (dataPanel.kind !== 'confirm') return;
    const { backup } = dataPanel;
    setDataPanel({ kind: 'busy' });
    try {
      const backupPath = await writeCurrentBackup('before-import').catch((err) => {
        throw new Error(
          `Could not save automatic backup before import: ${errorMessage(err)}. Nothing was changed.`
        );
      });
      // Write the data, then the hotkeys; if either fails, put the stored data back as it was.
      const snapshot = Object.values(STORAGE_KEYS).map((key) => [key, localStorage.getItem(key)] as const);
      let appliedBindings = null;
      try {
        savePersistedState(localStorage, backup.state);
        if (inDesktop) appliedBindings = await replaceHotkeys(backup.hotkeys);
      } catch (err) {
        // Remove the imported values first so the old ones fit back in.
        for (const [key] of snapshot) localStorage.removeItem(key);
        for (const [key, value] of snapshot) if (value !== null) localStorage.setItem(key, value);
        throw new Error(`Could not restore the backup: ${errorMessage(err)}. Nothing was changed.`);
      }
      onRestoreData(backup.state, appliedBindings);
      setLogPathDraft(backup.state.settings.clientLogPath || '');
      const backupNote = backupPath
        ? `Previous data backed up to ${backupPath}.`
        : 'Previous data backup downloaded.';
      setDataPanel({
        kind: 'done',
        message: `Restored ${formatBackupCounts(backup.state)}. ${backupNote}`,
        filePath: backupPath,
      });
    } catch (err) {
      setDataPanel({ kind: 'error', message: errorMessage(err) });
    }
  };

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
            <p className="text-[10px] text-stone-500">
              This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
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

          {/* Global Hotkeys */}
          <section className="rounded-lg border border-stone-800 bg-stone-900/50 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                In-Game Hotkeys
              </span>
              <div className="flex items-center gap-2">
                {!inDesktop && (
                  <span className="text-[10px] text-stone-500">Desktop app only</span>
                )}
                <button
                  type="button"
                  disabled={!inDesktop || hotkeyBusy || capturingAction !== null || !hasCustomHotkeys}
                  onClick={handleResetHotkeys}
                  className="inline-flex items-center gap-1 rounded bg-stone-800 hover:bg-stone-700 disabled:opacity-40 border border-stone-700 px-2 py-0.5 text-[11px] font-medium text-stone-200 transition"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset to defaults
                </button>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              {hotkeyBindings.map((binding) => {
                const isCapturing = capturingAction === binding.action;
                const rowError =
                  hotkeyError?.action === binding.action ? hotkeyError.message : null;
                return (
                  <div key={binding.action} className="space-y-1">
                    <div
                      className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 transition ${
                        isCapturing
                          ? 'border-amber-400/60 bg-amber-500/12'
                          : 'border-stone-800 bg-stone-950/60'
                      }`}
                    >
                      <span className="text-stone-300 font-medium">
                        {HOTKEY_LABELS[binding.action]}
                      </span>
                      {isCapturing ? (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-amber-200">
                            Press the new key combination… Esc to cancel
                          </span>
                          <button
                            type="button"
                            onClick={stopCapture}
                            className="rounded bg-stone-800 hover:bg-stone-700 border border-stone-700 px-2 py-0.5 text-[11px] font-medium text-stone-300 transition"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <kbd className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[11px] text-amber-300">
                            {binding.combo}
                          </kbd>
                          <button
                            type="button"
                            disabled={!inDesktop || hotkeyBusy}
                            onClick={() => startCapture(binding.action)}
                            className="rounded bg-stone-800 hover:bg-stone-700 disabled:opacity-40 border border-stone-700 px-2 py-0.5 text-[11px] font-medium text-stone-200 transition"
                          >
                            Change
                          </button>
                        </div>
                      )}
                    </div>
                    {rowError && (
                      <div className="rounded border border-rose-500/40 bg-rose-950/40 px-2.5 py-1 text-[11px] text-rose-200 leading-snug">
                        {rowError}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {hotkeyError && !hotkeyError.action && (
              <div className="rounded border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200 leading-snug">
                {hotkeyError.message}
              </div>
            )}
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
              <span className="font-medium">Check for updates on start</span>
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

          {/* Backup & Restore */}
          <section className="rounded-lg border border-stone-800 bg-stone-900/50 p-3 space-y-2 text-xs">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
              Your data
            </span>
            <p className="text-[11px] text-stone-400 leading-snug">
              Back up your characters, gear, profiles and settings, or restore them from a backup.
            </p>
            <div className="flex items-center gap-2">
              <button type="button" disabled={dataBusy} onClick={handleExportData} className={DATA_BTN_CLASS}>
                Export
              </button>
              <button
                type="button"
                disabled={dataBusy}
                onClick={() => fileInputRef.current?.click()}
                className={DATA_BTN_CLASS}
              >
                Import
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileSelected}
                className="hidden"
              />
            </div>

            <div className="rounded-lg border border-stone-800 bg-stone-950/60 px-3 py-2 space-y-1.5">
              <label className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium">Save copied items to a file</div>
                  <div className="text-[10px] text-stone-400 leading-snug">
                    Keeps the text of each item you copy, for reporting items GearMaster reads
                    wrong. Nothing leaves your PC.
                  </div>
                </div>
                <input
                  type="checkbox"
                  disabled={!inDesktop}
                  checked={settings.saveCopiedItems}
                  onChange={(e) =>
                    onUpdate((latest) => ({ ...latest, saveCopiedItems: e.target.checked }))
                  }
                  className="accent-amber-500 h-4 w-4 shrink-0"
                />
              </label>
              {settings.saveCopiedItems && inDesktop && (
                <button
                  type="button"
                  onClick={() =>
                    revealCopiedItemsLog().catch((err) =>
                      setDataPanel({ kind: 'error', message: errorMessage(err) })
                    )
                  }
                  className="rounded bg-stone-800 hover:bg-stone-700 border border-stone-700 px-2 py-0.5 text-[11px] font-medium text-stone-200 transition"
                >
                  Show in folder
                </button>
              )}
            </div>

            {dataPanel.kind === 'confirm' && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-2">
                <p className="text-[11px] text-stone-200 leading-snug">
                  Replace your current data with this backup? It has{' '}
                  {formatBackupCounts(dataPanel.backup.state)}. Your current data will be backed up
                  first.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={dataBusy}
                    onClick={handleConfirmImport}
                    className="rounded bg-amber-500/25 hover:bg-amber-500/35 disabled:opacity-40 border border-amber-400/50 px-2.5 py-1 text-xs font-medium text-amber-100 transition"
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    disabled={dataBusy}
                    onClick={() => setDataPanel({ kind: 'idle' })}
                    className={DATA_BTN_CLASS}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {dataPanel.kind === 'done' && (
              <div className="rounded border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-[11px] text-stone-200 space-y-1.5 leading-snug">
                <div className="break-all">{dataPanel.message}</div>
                {dataPanel.filePath && inDesktop && (
                  <button
                    type="button"
                    onClick={() =>
                      revealBackupFile(dataPanel.filePath!).catch((err) =>
                        setDataPanel({ kind: 'error', message: errorMessage(err) })
                      )
                    }
                    className="rounded bg-stone-800 hover:bg-stone-700 border border-stone-700 px-2 py-0.5 text-[11px] font-medium text-stone-200 transition"
                  >
                    Show in folder
                  </button>
                )}
              </div>
            )}

            {dataPanel.kind === 'error' && (
              <div className="rounded border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200 leading-snug">
                {dataPanel.message}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
