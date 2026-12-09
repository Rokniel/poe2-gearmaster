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

export const PROFILE_CODE_PREFIX = 'POE2GM1:';

const VALID_DAMAGE_STYLES: DamageStyle[] = [
  'physical_attack',
  'elemental_attack',
  'spell_caster',
  'minion',
  'dot_chaos',
  'hybrid_melee_ele',
];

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
  attributes: 0.4,
  leechAndSustain: 0.5,
};

interface EncodedProfileV1 {
  v: 1;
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
  const weightDeltas: AscendancyWeightNudge[] = Array.isArray(obj.weightDeltas)
    ? obj.weightDeltas
        .filter(
          (item): item is AscendancyWeightNudge =>
            Boolean(item) &&
            typeof item === 'object' &&
            VALID_WEIGHT_KEYS.has((item as AscendancyWeightNudge).key)
        )
        .map((item) => ({
          key: item.key,
          delta: clampNudge(item.delta),
        }))
        .filter((item) => Math.abs(item.delta) >= 0.005)
    : [];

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

  const payload: EncodedProfileV1 = {
    v: 1,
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

  let parsed: Partial<EncodedProfileV1>;
  try {
    const jsonStr = fromBase64Url(trimmed.slice(PROFILE_CODE_PREFIX.length));
    parsed = JSON.parse(jsonStr) as Partial<EncodedProfileV1>;
  } catch {
    return {
      ok: false,
      error: 'Could not decode profile string — make sure you copied the full text.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || parsed.v !== 1) {
    return { ok: false, error: 'Unsupported or corrupted profile version.' };
  }

  const name = typeof parsed.n === 'string' ? parsed.n.trim().slice(0, 80) : '';
  if (!name) {
    return { ok: false, error: 'Profile is missing a valid name.' };
  }

  const damageStyle: DamageStyle = VALID_DAMAGE_STYLES.includes(parsed.ds as DamageStyle)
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

  const rawW = (parsed.w && typeof parsed.w === 'object' ? parsed.w : {}) as Partial<StatWeights>;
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
    attributes: clampWeight(rawW.attributes, DEFAULT_WEIGHTS.attributes),
    leechAndSustain: clampWeight(rawW.leechAndSustain, DEFAULT_WEIGHTS.leechAndSustain),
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
