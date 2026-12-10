import { EquippedSlotKey, ParsedItem } from '../types/item';
import {
  AscendancyOverride,
  AscendancyOverrideMap,
  BuildProfile,
  BuildSetup,
  CharacterLoadout,
  DefenseStyle,
  FocusKey,
  LevelingPriorities,
  PoE2Class,
  SkillTag,
  StatWeights,
} from '../types/profile';
import { AppSettings, DisplayMode } from '../types/settings';
import { parsePoE2Item } from '../engine/parser';
import { ALL_WEAPON_CLASSES, POE2_CLASSES } from '../engine/classes';
import { BUILTIN_PROFILES, DEFAULT_PRIORITIES } from '../engine/profiles';
import {
  FOCUS_GROUPS,
  FOCUS_STATS,
  MAX_BUILD_FOCUS,
  STAT_WEIGHT_LABELS,
} from '../engine/ascendancies';
import { ALL_EQUIPPED_SLOTS } from '../engine/slots';
import { DAMAGE_STYLES, DAMAGE_TYPES, DELIVERIES } from '../engine/buildSetup';
import { DEFAULT_SETTINGS } from './bridge';

export const STORAGE_KEYS = {
  settings: 'poe2gm_settings_v1',
  characters: 'poe2gm_characters_v2',
  activeCharId: 'poe2gm_active_char_v2',
  customProfiles: 'poe2gm_custom_profiles_v1',
  ascendancyOverrides: 'poe2gm_ascendancy_overrides_v1',
};

export interface PersistedState {
  settings: AppSettings;
  customProfiles: BuildProfile[];
  ascendancyOverrides: AscendancyOverrideMap;
  characters: CharacterLoadout[];
  activeCharacterId: string;
}

export interface RawPersistedState {
  settings?: unknown;
  customProfiles?: unknown;
  ascendancyOverrides?: unknown;
  characters?: unknown;
  activeCharacterId?: unknown;
}

const DEFAULT_PROFILE_ID = 'playstyle_general';
const DISPLAY_MODES: DisplayMode[] = ['overlay', 'companion'];
const CLASS_IDS: PoE2Class[] = POE2_CLASSES.map((c) => c.id);
const DEFENSE_STYLES: DefenseStyle[] = ['armour', 'evasion', 'energy_shield', 'hybrid'];
const SKILL_TAGS: SkillTag[] = ['melee', 'projectile', 'spell', 'minion'];
const STAT_KEYS = Object.keys(STAT_WEIGHT_LABELS) as (keyof StatWeights)[];
const LEGACY_WEIGHT_FALLBACK: Partial<Record<keyof StatWeights, string>> = {
  strength: 'attributes',
  dexterity: 'attributes',
  intelligence: 'attributes',
  lifeRecovery: 'leechAndSustain',
  manaRecovery: 'leechAndSustain',
};
const OVERRIDE_FLAGS = [
  'bodyEsAsLife',
  'highlightNormalBody',
  'highlightChaosRes',
  'highlightMana',
  'highlightAttributes',
  'highlightSpirit',
] as const;
const FALLBACK_PROFILE = BUILTIN_PROFILES.find((p) => p.id === DEFAULT_PROFILE_ID) ?? BUILTIN_PROFILES[0];

type StoredRecord = Record<string, unknown>;

function isRecord(value: unknown): value is StoredRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): StoredRecord {
  return isRecord(value) ? value : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function numberOr(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : fallback;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return allowed.find((option) => option === value);
}

function readJson(storage: Pick<Storage, 'getItem'>, key: string): unknown {
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

function normalizeSettings(value: unknown): AppSettings {
  const raw = asRecord(value);
  const defaults = DEFAULT_SETTINGS;
  // Hotkeys live in Rust's hotkeys.json; any legacy `hotkeys` key in localStorage is dropped here.
  return {
    displayMode: oneOf(raw.displayMode, DISPLAY_MODES) ?? defaults.displayMode,
    autoWatchClipboard: booleanOr(raw.autoWatchClipboard, defaults.autoWatchClipboard),
    overlayOpacity: numberOr(raw.overlayOpacity, defaults.overlayOpacity, 0.35, 1),
    overlayAutoHideSeconds: numberOr(raw.overlayAutoHideSeconds, defaults.overlayAutoHideSeconds, 0, Infinity),
    activeProfileId: stringOr(raw.activeProfileId, defaults.activeProfileId),
    clientLogPath: stringOr(raw.clientLogPath, defaults.clientLogPath),
    checkUpdatesOnStart: booleanOr(raw.checkUpdatesOnStart, defaults.checkUpdatesOnStart),
    saveCopiedItems: booleanOr(raw.saveCopiedItems, defaults.saveCopiedItems),
  };
}

/** Unknown or wrongly typed settings fall back to the playstyle's own (left unset). */
function normalizeBuildSetup(value: unknown): BuildSetup {
  const raw = asRecord(value);
  const setup: BuildSetup = {};
  if (Array.isArray(raw.weapons)) {
    const weapons = [...new Set(raw.weapons.filter((w): w is string => ALL_WEAPON_CLASSES.includes(w)))];
    // An empty list means any weapon; a list of only unknown names means nothing usable was saved.
    if (weapons.length > 0 || raw.weapons.length === 0) setup.weapons = weapons;
  }
  const delivery = oneOf(raw.delivery, DELIVERIES);
  if (delivery) setup.delivery = delivery;
  const damageType = oneOf(raw.damageType, DAMAGE_TYPES);
  if (damageType) setup.damageType = damageType;
  return setup;
}

function normalizePriorities(value: unknown): LevelingPriorities {
  const raw = asRecord(value);
  const d = DEFAULT_PRIORITIES;
  return {
    characterLevel: numberOr(raw.characterLevel, d.characterLevel, 1, 100),
    needFireRes: booleanOr(raw.needFireRes, d.needFireRes),
    needColdRes: booleanOr(raw.needColdRes, d.needColdRes),
    needLightningRes: booleanOr(raw.needLightningRes, d.needLightningRes),
    needChaosRes: booleanOr(raw.needChaosRes, d.needChaosRes),
    prioritizeSurvivability: booleanOr(raw.prioritizeSurvivability, d.prioritizeSurvivability),
    prioritizeMovementSpeed: booleanOr(raw.prioritizeMovementSpeed, d.prioritizeMovementSpeed),
    buildFocus: Array.isArray(raw.buildFocus)
      ? [...new Set(raw.buildFocus.filter((k): k is FocusKey => FOCUS_STATS.includes(k)))].slice(0, MAX_BUILD_FOCUS)
      : d.buildFocus,
  };
}

/**
 * A stored item is rebuilt from its clipboard text, so it always has the current parser's fields.
 * The rest of the stored copy is never trusted: an item whose text no longer parses is dropped.
 */
function normalizeStoredItem(value: unknown): ParsedItem | undefined {
  if (!isRecord(value) || typeof value.rawText !== 'string') return undefined;
  return parsePoE2Item(value.rawText) ?? undefined;
}

function normalizeEquipped(value: unknown): Partial<Record<EquippedSlotKey, ParsedItem>> {
  const raw = asRecord(value);
  const equipped: Partial<Record<EquippedSlotKey, ParsedItem>> = {};
  for (const { key } of ALL_EQUIPPED_SLOTS) {
    const item = normalizeStoredItem(raw[key]);
    if (item) equipped[key] = item;
  }
  return equipped;
}

function normalizeCharacter(raw: StoredRecord, fallbackProfileId: string, fallbackId: string): CharacterLoadout {
  return {
    id: stringOr(raw.id, '') || fallbackId,
    name: stringOr(raw.name, '') || 'Main Character',
    poeClass: oneOf(raw.poeClass, CLASS_IDS) ?? 'Any',
    ascendancy: stringOr(raw.ascendancy, ''),
    profileId: stringOr(raw.profileId, '') || fallbackProfileId || DEFAULT_PROFILE_ID,
    buildSetup: normalizeBuildSetup(raw.buildSetup),
    priorities: normalizePriorities(raw.priorities),
    activeWeaponSet: raw.activeWeaponSet === 2 ? 2 : 1,
    equipped: normalizeEquipped(raw.equipped),
  };
}

/** First run: one character using the playstyle selected in settings. */
function createDefaultCharacter(settings: AppSettings): CharacterLoadout {
  return normalizeCharacter({ id: 'char-main', profileId: settings.activeProfileId }, DEFAULT_PROFILE_ID, 'char-main');
}

function normalizeWeights(value: unknown): StatWeights {
  const raw = asRecord(value);
  const weights = { ...FALLBACK_PROFILE.weights };
  for (const key of STAT_KEYS) {
    const legacyKey = LEGACY_WEIGHT_FALLBACK[key];
    const fallback = legacyKey ? numberOr(raw[legacyKey], weights[key], 0, 1) : weights[key];
    weights[key] = numberOr(raw[key], fallback, 0, 1);
  }
  return weights;
}

function normalizeCustomProfile(value: unknown): BuildProfile | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id) return undefined;
  const suggestedClass = oneOf(value.suggestedClass, CLASS_IDS);
  return {
    id: value.id,
    name: stringOr(value.name, '') || 'Custom Playstyle',
    description: stringOr(value.description, ''),
    damageStyle: oneOf(value.damageStyle, DAMAGE_STYLES) ?? FALLBACK_PROFILE.damageStyle,
    defenseStyle: oneOf(value.defenseStyle, DEFENSE_STYLES) ?? FALLBACK_PROFILE.defenseStyle,
    preferredWeapons: asArray(value.preferredWeapons).filter((w): w is string => typeof w === 'string'),
    skillTags: asArray(value.skillTags).flatMap((t) => oneOf(t, SKILL_TAGS) ?? []),
    weights: normalizeWeights(value.weights),
    ...(suggestedClass ? { suggestedClass } : {}),
    ...(typeof value.suggestedAscendancy === 'string'
      ? { suggestedAscendancy: value.suggestedAscendancy }
      : {}),
    ...(typeof value.disableAscendancyModifiers === 'boolean'
      ? { disableAscendancyModifiers: value.disableAscendancyModifiers }
      : {}),
    isCustom: true,
  };
}

function normalizeOverride(value: unknown): AscendancyOverride | undefined {
  if (!isRecord(value)) return undefined;
  const byKey = new Map<keyof StatWeights, { delta: number; explicit: boolean }>();
  for (const nudge of asArray(value.weightDeltas)) {
    const raw = asRecord(nudge);
    if (typeof raw.delta !== 'number' || !Number.isFinite(raw.delta)) continue;
    const explicitKey = oneOf(raw.key, STAT_KEYS);
    if (explicitKey) {
      byKey.set(explicitKey, { delta: raw.delta, explicit: true });
    } else if (typeof raw.key === 'string' && Object.hasOwn(FOCUS_GROUPS, raw.key)) {
      for (const k of FOCUS_GROUPS[raw.key as keyof typeof FOCUS_GROUPS]) {
        if (!byKey.get(k)?.explicit) {
          byKey.set(k, { delta: raw.delta, explicit: false });
        }
      }
    }
  }
  const override: AscendancyOverride = {
    weightDeltas: [...byKey.entries()].map(([key, { delta }]) => ({ key, delta })),
  };
  if (typeof value.fireResMultiplier === 'number' && Number.isFinite(value.fireResMultiplier)) {
    override.fireResMultiplier = value.fireResMultiplier;
  }
  for (const flag of OVERRIDE_FLAGS) {
    if (value[flag] === true) override[flag] = true;
  }
  return override;
}

function normalizeOverrideMap(value: unknown): AscendancyOverrideMap {
  const overrides: AscendancyOverrideMap = {};
  for (const [name, raw] of Object.entries(asRecord(value))) {
    const override = normalizeOverride(raw);
    if (override) overrides[name] = override;
  }
  return overrides;
}

/**
 * Checks persisted app data field by field: a missing or wrongly typed field falls back
 * to its default, and a record that cannot be used is dropped. Shared by localStorage load
 * and backup import so both apply identical rules.
 */
export function normalizePersistedState(raw: RawPersistedState): PersistedState {
  const settings = normalizeSettings(raw.settings);
  const loadedAt = Date.now();
  const characters = asArray(raw.characters)
    .filter(isRecord)
    .map((entry, i) => normalizeCharacter(entry, settings.activeProfileId, `char-${loadedAt}-${i}`));

  return {
    settings,
    customProfiles: asArray(raw.customProfiles).flatMap(
      (entry) => normalizeCustomProfile(entry) ?? []
    ),
    ascendancyOverrides: normalizeOverrideMap(raw.ascendancyOverrides),
    characters: characters.length > 0 ? characters : [createDefaultCharacter(settings)],
    activeCharacterId: stringOr(raw.activeCharacterId, '') || 'char-main',
  };
}

export function loadPersistedState(storage: Pick<Storage, 'getItem'>): PersistedState {
  return normalizePersistedState({
    settings: readJson(storage, STORAGE_KEYS.settings),
    characters: readJson(storage, STORAGE_KEYS.characters),
    activeCharacterId: storage.getItem(STORAGE_KEYS.activeCharId),
    customProfiles: readJson(storage, STORAGE_KEYS.customProfiles),
    ascendancyOverrides: readJson(storage, STORAGE_KEYS.ascendancyOverrides),
  });
}

export function savePersistedState(
  storage: Pick<Storage, 'setItem'>,
  state: PersistedState
): void {
  storage.setItem(STORAGE_KEYS.settings, JSON.stringify(state.settings));
  storage.setItem(STORAGE_KEYS.customProfiles, JSON.stringify(state.customProfiles));
  storage.setItem(STORAGE_KEYS.ascendancyOverrides, JSON.stringify(state.ascendancyOverrides));
  storage.setItem(STORAGE_KEYS.characters, JSON.stringify(state.characters));
  storage.setItem(STORAGE_KEYS.activeCharId, state.activeCharacterId);
}
