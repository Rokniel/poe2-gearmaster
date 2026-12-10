import {
  AppSettings,
  DisplayMode,
  GameContext,
  HotkeyActionId,
  HotkeyBindingInfo,
  HotkeyMap,
  ResetHotkeysResult,
  SetHotkeyResult,
  UpdateCheckResult,
} from '../types/settings';
import { looksLikeOtherLanguagePoE2Item, looksLikePoE2Item } from '../engine/parser';
import { PROFILE_CODE_PREFIX } from '../engine/profileCodec';
import { backupFileName, BackupKind } from './backup';

export const DEFAULT_HOTKEY_BINDINGS: HotkeyBindingInfo[] = [
  { action: 'inspectItem', combo: 'Alt+D', defaultCombo: 'Alt+D' },
  { action: 'pinEquipped', combo: 'Alt+E', defaultCombo: 'Alt+E' },
  { action: 'toggleMode', combo: 'Alt+Shift+M', defaultCombo: 'Alt+Shift+M' },
  { action: 'toggleVisibility', combo: 'Alt+G', defaultCombo: 'Alt+G' },
];

export function hotkeyBindingsToMap(bindings: HotkeyBindingInfo[]): HotkeyMap {
  const entries = [...DEFAULT_HOTKEY_BINDINGS, ...bindings].map((b) => [b.action, b.combo]);
  return Object.fromEntries(entries) as HotkeyMap;
}

export const DEFAULT_SETTINGS: AppSettings = {
  displayMode: 'overlay',
  autoWatchClipboard: true,
  overlayOpacity: 0.9,
  overlayAutoHideSeconds: 0,
  activeProfileId: 'playstyle_general',
  clientLogPath: '',
  checkUpdatesOnStart: false,
  saveCopiedItems: false,
};

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function listenDesktopEvent(
  eventName: string,
  handler: (payload: string | null) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen<string | null>(eventName, (evt) => {
    handler(evt.payload ?? null);
  });
  return unlisten;
}

export async function listenGameContext(
  handler: (ctx: GameContext) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen<GameContext>('poe2-game-context', (evt) => {
    if (evt.payload) handler(evt.payload);
  });
  return unlisten;
}

export async function setClientLogPath(path: string): Promise<GameContext> {
  if (isTauriRuntime()) {
    return tauriInvoke<GameContext>('set_client_log_path', { path });
  }
  return {};
}

export async function readClipboardText(): Promise<string | null> {
  if (isTauriRuntime()) {
    return tauriInvoke<string | null>('read_clipboard_item');
  }
  try {
    if (navigator.clipboard?.readText) {
      const text = await navigator.clipboard.readText();
      return looksLikePoE2Item(text) || looksLikeOtherLanguagePoE2Item(text) ? text : null;
    }
  } catch {
    // Browser permission denied
  }
  return null;
}

export async function readClipboardProfileCode(): Promise<string | null> {
  if (isTauriRuntime()) {
    return tauriInvoke<string | null>('read_clipboard_profile_code');
  }
  try {
    if (navigator.clipboard?.readText) {
      const text = await navigator.clipboard.readText();
      return text.trim().startsWith(PROFILE_CODE_PREFIX) ? text : null;
    }
  } catch {
    // Browser permission denied
  }
  return null;
}

export async function setNativeAutoWatch(enabled: boolean): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke('set_auto_watch_clipboard', { enabled });
  }
}

export async function setNativeDisplayMode(mode: DisplayMode): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke('set_display_mode', { mode });
  }
}

export async function hideNativeWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke('hide_window');
  }
}

/** Hotkeys (e.g. "Alt+D") that could not be registered, usually because another app holds them. */
export async function getHotkeyFailures(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  try {
    return await tauriInvoke<string[]>('get_hotkey_failures');
  } catch {
    return [];
  }
}

export async function getHotkeys(): Promise<HotkeyBindingInfo[]> {
  if (!isTauriRuntime()) return DEFAULT_HOTKEY_BINDINGS;
  return tauriInvoke<HotkeyBindingInfo[]>('get_hotkeys');
}

export async function setHotkey(
  action: HotkeyActionId,
  combo: string
): Promise<SetHotkeyResult> {
  return tauriInvoke<SetHotkeyResult>('set_hotkey', { action, combo });
}

export async function resetHotkeys(): Promise<ResetHotkeysResult> {
  return tauriInvoke<ResetHotkeysResult>('reset_hotkeys');
}

export async function replaceHotkeys(
  hotkeys: Record<string, string>
): Promise<HotkeyBindingInfo[] | null> {
  if (!isTauriRuntime()) return null;
  return tauriInvoke<HotkeyBindingInfo[]>('replace_hotkeys', { hotkeys });
}

export async function saveBackupFile(
  kind: BackupKind,
  date: string,
  contents: string
): Promise<string | null> {
  if (isTauriRuntime()) {
    return tauriInvoke<string>('save_backup_file', { kind, date, contents });
  }
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: backupFileName(kind, date) }).click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return null;
}

export async function revealBackupFile(path: string): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke<void>('reveal_backup_file', { path });
  }
}

/** Appends a copied item's raw text to the copied item log; failures are left to the caller. */
export async function appendCopiedItem(text: string): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke<void>('append_copied_item', { text });
  }
}

export async function revealCopiedItemsLog(): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke<void>('reveal_copied_items_log');
  }
}

export async function suspendHotkeys(): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke<void>('suspend_hotkeys');
  }
}

export async function resumeHotkeys(): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke<void>('resume_hotkeys');
  }
}

export async function listenHotkeyFailures(
  handler: (combos: string[]) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen<string[]>('hotkey-failures', (evt) => {
    if (Array.isArray(evt.payload) && evt.payload.length > 0) {
      handler(evt.payload);
    }
  });
  return unlisten;
}

export async function openReferenceUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke('open_reference_url', { url });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function checkForUpdate(): Promise<UpdateCheckResult> {
  if (!isTauriRuntime()) {
    throw new Error('Update checks are only available in the Windows desktop app.');
  }
  return tauriInvoke<UpdateCheckResult>('check_for_update');
}

export async function installUpdate(): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Updates can only be installed in the Windows desktop app.');
  }
  await tauriInvoke<void>('install_update');
}
