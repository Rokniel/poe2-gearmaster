import { EquippedSlotKey, ParsedItem } from '../types/item';
import {
  AscendancyOverride,
  AscendancyOverrideMap,
  BuildProfile,
  CharacterLoadout,
  DamageStyle,
  DefenseStyle,
  LevelingPriorities,
  PoE2Class,
  SkillTag,
  StatWeights,
} from '../types/profile';
import { AppSettings, DisplayMode } from '../types/settings';
import { refreshStoredItem } from '../engine/parser';
import { migrateAscendancyName, POE2_CLASSES } from '../engine/classes';
import { BUILTIN_PROFILES, DEFAULT_PRIORITIES, LEGACY_PROFILE_MIGRATION } from '../engine/profiles';
import { STAT_WEIGHT_LABELS } from '../engine/ascendancies';
import { ALL_EQUIPPED_SLOTS } from '../engine/slots';
import { DEFAULT_SETTINGS } from './bridge';

export const STORAGE_KEYS = {
  settings: 'poe2gm_settings_v1',
  characters: 'poe2gm_characters_v2',
  activeCharId: 'poe2gm_active_char_v2',
  customProfiles: 'poe2gm_custom_profiles_v1',
  ascendancyOverrides: 'poe2gm_ascendancy_overrides_v1',
  legacyPriorities: 'poe2gm_priorities_v1',
  legacyEquipped: 'poe2gm_equipped_v1',
};

export interface PersistedState {
  settings: AppSettings;
  customProfiles: BuildProfile[];
  ascendancyOverrides: AscendancyOverrideMap;
  characters: CharacterLoadout[];
  activeCharacterId: string;
}

const DEFAULT_PROFILE_ID = 'playstyle_general';
const DISPLAY_MODES: DisplayMode[] = ['overlay', 'companion'];
const CLASS_IDS: PoE2Class[] = POE2_CLASSES.map((c) => c.id);
const DAMAGE_STYLES: DamageStyle[] = [
  'physical_attack',
  'elemental_attack',
  'spell_caster',
  'minion',
  'dot_chaos',
  'hybrid_melee_ele',
];
const DEFENSE_STYLES: DefenseStyle[] = ['armour', 'evasion', 'energy_shield', 'hybrid'];
const SKILL_TAGS: SkillTag[] = ['melee', 'projectile', 'spell', 'minion'];
const STAT_KEYS = Object.keys(STAT_WEIGHT_LABELS) as (keyof StatWeights)[];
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
  const hotkeys = asRecord(raw.hotkeys);
  const defaults = DEFAULT_SETTINGS;
  return {
    displayMode: oneOf(raw.displayMode, DISPLAY_MODES) ?? defaults.displayMode,
    autoWatchClipboard: booleanOr(raw.autoWatchClipboard, defaults.autoWatchClipboard),
    overlayOpacity: numberOr(raw.overlayOpacity, defaults.overlayOpacity, 0.35, 1),
    overlayAutoHideSeconds: numberOr(raw.overlayAutoHideSeconds, defaults.overlayAutoHideSeconds, 0, Infinity),
    hotkeys: {
      inspectItem: stringOr(hotkeys.inspectItem, defaults.hotkeys.inspectItem),
      pinEquipped: stringOr(hotkeys.pinEquipped, defaults.hotkeys.pinEquipped),
      toggleMode: stringOr(hotkeys.toggleMode, defaults.hotkeys.toggleMode),
      toggleVisibility: stringOr(hotkeys.toggleVisibility, defaults.hotkeys.toggleVisibility),
    },
    activeProfileId: stringOr(raw.activeProfileId, defaults.activeProfileId),
    clientLogPath: stringOr(raw.clientLogPath, defaults.clientLogPath),
  };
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
  };
}

/** A stored item is re-parsed from its text; the stored copy is kept only if it still looks like an item. */
function normalizeStoredItem(value: unknown): ParsedItem | undefined {
  if (!isRecord(value) || typeof value.rawText !== 'string') return undefined;
  const item = refreshStoredItem(value as unknown as ParsedItem);
  const looksLikeItem =
    typeof item.name === 'string' &&
    typeof item.itemClass === 'string' &&
    typeof item.slot === 'string' &&
    Array.isArray(item.mods) &&
    isRecord(item.properties) &&
    isRecord(item.requirements);
  return looksLikeItem ? item : undefined;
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
  const rawProfileId = stringOr(raw.profileId, '') || fallbackProfileId || DEFAULT_PROFILE_ID;
  const legacyMap = Object.hasOwn(LEGACY_PROFILE_MIGRATION, rawProfileId)
    ? LEGACY_PROFILE_MIGRATION[rawProfileId]
    : undefined;

  return {
    id: stringOr(raw.id, '') || fallbackId,
    name: stringOr(raw.name, '') || 'Main Character',
    poeClass: oneOf(raw.poeClass, CLASS_IDS) ?? legacyMap?.poeClass ?? 'Any',
    ascendancy: migrateAscendancyName(stringOr(raw.ascendancy, '')),
    profileId: legacyMap ? legacyMap.profileId : rawProfileId,
    priorities: normalizePriorities(raw.priorities),
    activeWeaponSet: raw.activeWeaponSet === 2 ? 2 : 1,
    equipped: normalizeEquipped(raw.equipped),
  };
}

/** First run: one character, carrying over gear and priorities saved before characters existed. */
function createDefaultCharacter(storage: Pick<Storage, 'getItem'>, settings: AppSettings): CharacterLoadout {
  const legacy = asRecord(readJson(storage, STORAGE_KEYS.legacyEquipped));
  const equipped: StoredRecord = {
    weapon1: legacy.weapon,
    offhand1: legacy.offhand,
    ring1: legacy.ring,
  };
  for (const key of ['helmet', 'body', 'gloves', 'boots', 'amulet', 'belt']) {
    equipped[key] = legacy[key];
  }

  return normalizeCharacter(
    {
      id: 'char-main',
      profileId: settings.activeProfileId,
      priorities: readJson(storage, STORAGE_KEYS.legacyPriorities),
      equipped,
    },
    DEFAULT_PROFILE_ID,
    'char-main'
  );
}

function normalizeWeights(value: unknown): StatWeights {
  const raw = asRecord(value);
  const weights = { ...FALLBACK_PROFILE.weights };
  for (const key of STAT_KEYS) {
    weights[key] = numberOr(raw[key], weights[key], 0, 1);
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
      ? { suggestedAscendancy: migrateAscendancyName(value.suggestedAscendancy) }
      : {}),
    ...(typeof value.disableAscendancyModifiers === 'boolean'
      ? { disableAscendancyModifiers: value.disableAscendancyModifiers }
      : {}),
    isCustom: true,
  };
}

function normalizeOverride(value: unknown): AscendancyOverride | undefined {
  if (!isRecord(value)) return undefined;
  const override: AscendancyOverride = {
    weightDeltas: asArray(value.weightDeltas).flatMap((nudge) => {
      const raw = asRecord(nudge);
      const key = oneOf(raw.key, STAT_KEYS);
      return key && typeof raw.delta === 'number' && Number.isFinite(raw.delta)
        ? [{ key, delta: raw.delta }]
        : [];
    }),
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
    if (override) overrides[migrateAscendancyName(name)] = override;
  }
  return overrides;
}

/**
 * Everything the app saved locally, checked field by field: a missing or wrongly typed field
 * falls back to its default, and a record that cannot be used is dropped.
 */
export function loadPersistedState(storage: Pick<Storage, 'getItem'>): PersistedState {
  const settings = normalizeSettings(readJson(storage, STORAGE_KEYS.settings));
  const loadedAt = Date.now();
  const characters = asArray(readJson(storage, STORAGE_KEYS.characters))
    .filter(isRecord)
    .map((raw, i) => normalizeCharacter(raw, settings.activeProfileId, `char-${loadedAt}-${i}`));

  return {
    settings,
    customProfiles: asArray(readJson(storage, STORAGE_KEYS.customProfiles)).flatMap(
      (raw) => normalizeCustomProfile(raw) ?? []
    ),
    ascendancyOverrides: normalizeOverrideMap(readJson(storage, STORAGE_KEYS.ascendancyOverrides)),
    characters: characters.length > 0 ? characters : [createDefaultCharacter(storage, settings)],
    activeCharacterId: storage.getItem(STORAGE_KEYS.activeCharId) || 'char-main',
  };
}
