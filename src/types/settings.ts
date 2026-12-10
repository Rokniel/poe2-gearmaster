export type DisplayMode = 'overlay' | 'companion';

export interface GameContext {
  logPath?: string | null;
  currentZone?: string | null;
  areaLevel?: number | null;
  actLabel?: string | null;
}

export type HotkeyActionId =
  | 'inspectItem'
  | 'pinEquipped'
  | 'toggleMode'
  | 'toggleVisibility';

export interface HotkeyBindingInfo {
  action: HotkeyActionId;
  combo: string;
  defaultCombo: string;
}

export type HotkeyMap = Record<HotkeyActionId, string>;

export interface SetHotkeyResult {
  applied: boolean;
  error: string | null;
  bindings: HotkeyBindingInfo[];
}

export interface ResetHotkeysResult {
  bindings: HotkeyBindingInfo[];
  failed: string[];
}

export interface AppSettings {
  displayMode: DisplayMode;
  autoWatchClipboard: boolean;
  overlayOpacity: number;         // 0.35 - 1.0
  overlayAutoHideSeconds: number; // 0 = manual dismiss
  activeProfileId: string;
  clientLogPath: string; // empty = auto-detect Steam/Standalone/Epic Client.txt
  checkUpdatesOnStart: boolean;
  saveCopiedItems: boolean; // append each copied item's raw text to copied-items.txt
}

export interface AvailableUpdate {
  version: string;
  notes: string;
  pubDate?: string | null;
}

export interface UpdateCheckResult {
  currentVersion: string;
  update: AvailableUpdate | null;
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'up_to_date' | 'available' | 'installing';
  currentVersion: string | null;
  available: AvailableUpdate | null;
  error: string | null;
}
