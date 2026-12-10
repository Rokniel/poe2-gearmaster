import { version as APP_VERSION } from '../../package.json';
import { HotkeyMap } from '../types/settings';
import { normalizePersistedState, PersistedState } from './storage';

export const BACKUP_APP_NAME = 'PoE2 GearMaster';
export const BACKUP_FORMAT_VERSION = 1;

export type BackupKind = 'backup' | 'before-import';

export interface BackupFile {
  app: typeof BACKUP_APP_NAME;
  formatVersion: typeof BACKUP_FORMAT_VERSION;
  appVersion: string;
  exportedAt: string;
  data: PersistedState & { hotkeys: HotkeyMap };
}

export interface ParsedBackup {
  state: PersistedState;
  hotkeys: Record<string, string>;
}

export type BackupParseResult =
  | { ok: true; backup: ParsedBackup }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function formatLocalDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function backupFileName(kind: BackupKind, date: string): string {
  const prefix =
    kind === 'before-import' ? 'poe2-gearmaster-before-import' : 'poe2-gearmaster-backup';
  return `${prefix}-${date}.json`;
}

export function serializeBackup(
  state: PersistedState,
  hotkeys: HotkeyMap,
  now = new Date(),
  appVersion = APP_VERSION
): string {
  const payload: BackupFile = {
    app: BACKUP_APP_NAME,
    formatVersion: BACKUP_FORMAT_VERSION,
    appVersion,
    exportedAt: now.toISOString(),
    data: {
      settings: state.settings,
      characters: state.characters,
      activeCharacterId: state.activeCharacterId,
      customProfiles: state.customProfiles,
      ascendancyOverrides: state.ascendancyOverrides,
      hotkeys,
    },
  };
  return JSON.stringify(payload, null, 2);
}

export function parseBackup(text: string): BackupParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return { ok: false, error: 'This file is not valid JSON.' };
  }

  if (!isRecord(parsed) || parsed.app !== BACKUP_APP_NAME) {
    return { ok: false, error: 'This file is not a PoE2 GearMaster backup.' };
  }

  const version = parsed.formatVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: 'This backup file has an invalid format version.' };
  }
  if (version > BACKUP_FORMAT_VERSION) {
    return {
      ok: false,
      error: 'This backup is from a newer version of GearMaster. Update first.',
    };
  }

  if (!isRecord(parsed.data)) {
    return { ok: false, error: 'This backup file is missing its data.' };
  }

  const state = normalizePersistedState({
    settings: parsed.data.settings,
    characters: parsed.data.characters,
    activeCharacterId: parsed.data.activeCharacterId,
    customProfiles: parsed.data.customProfiles,
    ascendancyOverrides: parsed.data.ascendancyOverrides,
  });

  const hotkeys: Record<string, string> = {};
  if (isRecord(parsed.data.hotkeys)) {
    for (const [action, combo] of Object.entries(parsed.data.hotkeys)) {
      if (typeof combo === 'string') {
        hotkeys[action] = combo;
      }
    }
  }

  return {
    ok: true,
    backup: {
      state,
      hotkeys,
    },
  };
}

export function formatBackupCounts(state: PersistedState): string {
  const n = state.characters.length;
  const gear = state.characters.reduce((sum, ch) => sum + Object.keys(ch.equipped).length, 0);
  const profiles = state.customProfiles.length;
  return [
    `${n} ${n === 1 ? 'character' : 'characters'}`,
    gear > 0 ? `${gear} equipped ${gear === 1 ? 'item' : 'items'}` : null,
    profiles > 0 ? `${profiles} custom ${profiles === 1 ? 'profile' : 'profiles'}` : null,
  ]
    .filter(Boolean)
    .join(', ');
}
