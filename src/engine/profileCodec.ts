import {
  AscendancyOverride,
  AscendancyWeightNudge,
  BuildProfile,
  DamageStyle,
  DefenseStyle,
  NUDGE_RANGE,
  PoE2Class,
  SkillTag,
  StatWeights,
} from '../types/profile';
import { DAMAGE_STYLES } from './buildSetup';
import { FOCUS_GROUPS } from './ascendancies';

export const PROFILE_CODE_PREFIX = 'POE2GM1:';
const CURRENT_CODEC_VERSION = 2;
const SUPPORTED_CODEC_VERSIONS = new Set([1, 2]);


const VALID_DEFENSE_STYLES: DefenseStyle[] = [
  'armour',
  'evasion',
  'energy_shield',
  'hybrid',
];

const VALID_SKILL_TAGS: SkillTag[] = ['melee', 'projectile', 'spell', 'minion'];

const VALID_CLASSES: PoE2Class[] = [
  'Any',
  'Warrior',
  'Ranger',
  'Huntress',
  'Mercenary',
  'Witch',
  'Sorceress',
  'Monk',
  'Druid',
  'Shadow',
  'Duelist',
];

const DEFAULT_WEIGHTS: StatWeights = {
  pDps: 0.5,
  eDps: 0.5,
  cDps: 0.3,
  spellDamage: 0.5,
  castSpeed: 0.5,
  attackSpeed: 0.5,
  crit: 0.5,
  plusSkillLevels: 0.9,
  minionDamage: 0.0,
  spirit: 0.4,
  life: 0.9,
  mana: 0.3,
  armour: 0.5,
  evasion: 0.5,
  energyShield: 0.5,
  elementalRes: 0.9,
  chaosRes: 0.5,
  movementSpeed: 0.9,
  strength: 0.4,
  dexterity: 0.4,
  intelligence: 0.4,
  lifeRecovery: 0.5,
  manaRecovery: 0.5,
};

interface EncodedProfile {
  v: 1 | 2;
  n: string;
  d: string;
  ds: DamageStyle;
  df: DefenseStyle;
  pw: string[];
  st: SkillTag[];
  w: StatWeights;
  sc?: PoE2Class;
  sa?: string;
  dam?: boolean; // disableAscendancyModifiers
  ao?: AscendancyOverride; // optional custom AscendancyOverride for `sa`
}

const VALID_WEIGHT_KEYS = new Set<keyof StatWeights>(
  Object.keys(DEFAULT_WEIGHTS) as (keyof StatWeights)[]
);

function clampNudge(n: unknown): number {
  const num = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  return Math.round(Math.max(NUDGE_RANGE.min, Math.min(NUDGE_RANGE.max, num)) * 100) / 100;
}

function sanitizeAscendancyOverride(raw: unknown): AscendancyOverride | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<AscendancyOverride>;
  const byKey = new Map<keyof StatWeights, { delta: number; explicit: boolean }>();
  if (Array.isArray(obj.weightDeltas)) {
    for (const item of obj.weightDeltas) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as { key?: unknown; delta?: unknown };
      const delta = clampNudge(entry.delta);
      if (typeof entry.key === 'string' && VALID_WEIGHT_KEYS.has(entry.key as keyof StatWeights)) {
        byKey.set(entry.key as keyof StatWeights, { delta, explicit: true });
      } else if (typeof entry.key === 'string' && Object.hasOwn(FOCUS_GROUPS, entry.key)) {
        for (const k of FOCUS_GROUPS[entry.key as keyof typeof FOCUS_GROUPS]) {
          if (!byKey.get(k)?.explicit) {
            byKey.set(k, { delta, explicit: false });
          }
        }
      }
    }
  }
  // Zero nudges are dropped only after explicit keys have overridden their group's nudge.
  const weightDeltas: AscendancyWeightNudge[] = [...byKey.entries()]
    .filter(([, { delta }]) => Math.abs(delta) >= 0.005)
    .map(([key, { delta }]) => ({ key, delta }));

  return {
    weightDeltas,
    ...(typeof obj.fireResMultiplier === 'number' && obj.fireResMultiplier > 1
      ? { fireResMultiplier: Math.min(2.5, Math.round(obj.fireResMultiplier * 100) / 100) }
      : {}),
    ...(obj.bodyEsAsLife === true ? { bodyEsAsLife: true } : {}),
    ...(obj.highlightNormalBody === true ? { highlightNormalBody: true } : {}),
    ...(obj.highlightChaosRes === true ? { highlightChaosRes: true } : {}),
    ...(obj.highlightMana === true ? { highlightMana: true } : {}),
    ...(obj.highlightAttributes === true ? { highlightAttributes: true } : {}),
    ...(obj.highlightSpirit === true ? { highlightSpirit: true } : {}),
  };
}

function clampWeight(n: unknown, fallback: number): number {
  const num = typeof n === 'number' && Number.isFinite(n) ? n : fallback;
  return Math.round(Math.max(0, Math.min(1, num)) * 100) / 100;
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url: string): string {
  const clean = b64url.trim().replace(/\s+/g, '');
  const padded = clean.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (clean.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function exportProfileToString(
  profile: BuildProfile,
  ascendancyOverride?: AscendancyOverride | null
): string {
  const sanitizedAo =
    profile.suggestedAscendancy?.trim() && ascendancyOverride
      ? sanitizeAscendancyOverride(ascendancyOverride)
      : undefined;

  const payload: EncodedProfile = {
    v: CURRENT_CODEC_VERSION,
    n: profile.name.trim().slice(0, 80) || 'Custom Profile',
    d: profile.description.trim().slice(0, 220),
    ds: profile.damageStyle,
    df: profile.defenseStyle,
    pw: [...new Set(profile.preferredWeapons.map((s) => s.trim()).filter(Boolean))],
    st: [...new Set(profile.skillTags.filter((t) => VALID_SKILL_TAGS.includes(t)))],
    w: profile.weights,
    ...(profile.suggestedClass && profile.suggestedClass !== 'Any'
      ? { sc: profile.suggestedClass }
      : {}),
    ...(profile.suggestedAscendancy?.trim()
      ? { sa: profile.suggestedAscendancy.trim().slice(0, 40) }
      : {}),
    ...(profile.disableAscendancyModifiers ? { dam: true } : {}),
    ...(sanitizedAo ? { ao: sanitizedAo } : {}),
  };

  return PROFILE_CODE_PREFIX + toBase64Url(JSON.stringify(payload));
}

export type DecodeProfileResult =
  | { ok: true; profile: BuildProfile; ascendancyOverride?: AscendancyOverride }
  | { ok: false; error: string };

export function importProfileFromString(rawCode: string): DecodeProfileResult {
  const trimmed = rawCode.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste a POE2GM1:... profile string first.' };
  }
  if (!trimmed.startsWith(PROFILE_CODE_PREFIX)) {
    return {
      ok: false,
      error: `Invalid format — profile strings must start with "${PROFILE_CODE_PREFIX}".`,
    };
  }

  let parsed: Partial<EncodedProfile>;
  try {
    const jsonStr = fromBase64Url(trimmed.slice(PROFILE_CODE_PREFIX.length));
    parsed = JSON.parse(jsonStr) as Partial<EncodedProfile>;
  } catch {
    return {
      ok: false,
      error: 'Could not decode profile string — make sure you copied the full text.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || !SUPPORTED_CODEC_VERSIONS.has(parsed.v as number)) {
    return { ok: false, error: 'Unsupported or corrupted profile version.' };
  }

  const name = typeof parsed.n === 'string' ? parsed.n.trim().slice(0, 80) : '';
  if (!name) {
    return { ok: false, error: 'Profile is missing a valid name.' };
  }

  const damageStyle: DamageStyle = DAMAGE_STYLES.includes(parsed.ds as DamageStyle)
    ? (parsed.ds as DamageStyle)
    : 'hybrid_melee_ele';

  const defenseStyle: DefenseStyle = VALID_DEFENSE_STYLES.includes(parsed.df as DefenseStyle)
    ? (parsed.df as DefenseStyle)
    : 'hybrid';

  const preferredWeapons = Array.isArray(parsed.pw)
    ? [...new Set(parsed.pw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim()))]
    : [];

  const skillTags = Array.isArray(parsed.st)
    ? [...new Set(parsed.st.filter((x): x is SkillTag => VALID_SKILL_TAGS.includes(x as SkillTag)))]
    : [];

  const rawW = (parsed.w && typeof parsed.w === 'object' ? parsed.w : {}) as Record<string, unknown>;
  const legacyAttr = clampWeight(rawW.attributes, DEFAULT_WEIGHTS.strength);
  const legacySustain = clampWeight(rawW.leechAndSustain, DEFAULT_WEIGHTS.lifeRecovery);
  const weights: StatWeights = {
    pDps: clampWeight(rawW.pDps, DEFAULT_WEIGHTS.pDps),
    eDps: clampWeight(rawW.eDps, DEFAULT_WEIGHTS.eDps),
    cDps: clampWeight(rawW.cDps, DEFAULT_WEIGHTS.cDps),
    spellDamage: clampWeight(rawW.spellDamage, DEFAULT_WEIGHTS.spellDamage),
    castSpeed: clampWeight(rawW.castSpeed, DEFAULT_WEIGHTS.castSpeed),
    attackSpeed: clampWeight(rawW.attackSpeed, DEFAULT_WEIGHTS.attackSpeed),
    crit: clampWeight(rawW.crit, DEFAULT_WEIGHTS.crit),
    plusSkillLevels: clampWeight(rawW.plusSkillLevels, DEFAULT_WEIGHTS.plusSkillLevels),
    minionDamage: clampWeight(rawW.minionDamage, DEFAULT_WEIGHTS.minionDamage),
    spirit: clampWeight(rawW.spirit, DEFAULT_WEIGHTS.spirit),
    life: clampWeight(rawW.life, DEFAULT_WEIGHTS.life),
    mana: clampWeight(rawW.mana, DEFAULT_WEIGHTS.mana),
    armour: clampWeight(rawW.armour, DEFAULT_WEIGHTS.armour),
    evasion: clampWeight(rawW.evasion, DEFAULT_WEIGHTS.evasion),
    energyShield: clampWeight(rawW.energyShield, DEFAULT_WEIGHTS.energyShield),
    elementalRes: clampWeight(rawW.elementalRes, DEFAULT_WEIGHTS.elementalRes),
    chaosRes: clampWeight(rawW.chaosRes, DEFAULT_WEIGHTS.chaosRes),
    movementSpeed: clampWeight(rawW.movementSpeed, DEFAULT_WEIGHTS.movementSpeed),
    strength: clampWeight(rawW.strength, legacyAttr),
    dexterity: clampWeight(rawW.dexterity, legacyAttr),
    intelligence: clampWeight(rawW.intelligence, legacyAttr),
    lifeRecovery: clampWeight(rawW.lifeRecovery, legacySustain),
    manaRecovery: clampWeight(rawW.manaRecovery, legacySustain),
  };

  const suggestedClass: PoE2Class | undefined =
    parsed.sc && VALID_CLASSES.includes(parsed.sc) ? parsed.sc : undefined;
  const suggestedAscendancy =
    typeof parsed.sa === 'string' && parsed.sa.trim() ? parsed.sa.trim().slice(0, 40) : undefined;

  const ascendancyOverride = suggestedAscendancy
    ? sanitizeAscendancyOverride(parsed.ao)
    : undefined;

  return {
    ok: true,
    profile: {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      description: typeof parsed.d === 'string' ? parsed.d.trim().slice(0, 220) : '',
      damageStyle,
      defenseStyle,
      preferredWeapons,
      skillTags,
      weights,
      suggestedClass,
      suggestedAscendancy,
      ...(parsed.dam === true ? { disableAscendancyModifiers: true } : {}),
      isCustom: true,
    },
    ...(ascendancyOverride ? { ascendancyOverride } : {}),
  };
}
