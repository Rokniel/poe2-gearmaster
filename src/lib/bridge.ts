import { AppSettings, DisplayMode, GameContext } from '../types/settings';

export const DEFAULT_SETTINGS: AppSettings = {
  displayMode: 'overlay',
  autoWatchClipboard: true,
  overlayOpacity: 0.9,
  overlayAutoHideSeconds: 0,
  hotkeys: {
    inspectItem: 'Alt+D',
    pinEquipped: 'Alt+E',
    toggleMode: 'Alt+Shift+M',
    toggleVisibility: 'Alt+G',
  },
  activeProfileId: 'playstyle_general',
  clientLogPath: '',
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

export async function getGameContext(): Promise<GameContext> {
  if (isTauriRuntime()) {
    return tauriInvoke<GameContext>('get_game_context');
  }
  return {};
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
      return await navigator.clipboard.readText();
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

/** Global hotkeys (e.g. "Alt+D") that could not be registered, usually because another app holds them. */
export async function getHotkeyFailures(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  try {
    return await tauriInvoke<string[]>('get_hotkey_failures');
  } catch {
    return [];
  }
}

export async function openReferenceUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke('open_reference_url', { url });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
