export type DisplayMode = 'overlay' | 'companion';

export interface GameContext {
  logPath?: string | null;
  currentZone?: string | null;
  areaLevel?: number | null;
  actLabel?: string | null;
}

export interface HotkeyConfig {
  inspectItem: string;      // Default: Alt+D
  pinEquipped: string;      // Default: Alt+E
  toggleMode: string;       // Default: Alt+Shift+M
  toggleVisibility: string; // Default: Alt+G
}

export interface AppSettings {
  displayMode: DisplayMode;
  autoWatchClipboard: boolean;
  overlayOpacity: number;         // 0.35 - 1.0
  overlayAutoHideSeconds: number; // 0 = manual dismiss (Esc/Alt+G)
  hotkeys: HotkeyConfig;
  activeProfileId: string;
  clientLogPath: string; // empty = auto-detect Steam/Standalone/Epic Client.txt
}
