import {
  AscendancyOverride,
  AscendancyOverrideMap,
  BuildProfile,
  FocusKey,
  StatWeights,
} from '../types/profile';

export const STAT_WEIGHT_LABELS: Record<keyof StatWeights, string> = {
  pDps: 'Physical DPS',
  eDps: 'Elemental DPS',
  cDps: 'Chaos DPS',
  spellDamage: 'Spell / Ele %',
  castSpeed: 'Cast Speed',
  attackSpeed: 'Attack Speed',
  crit: 'Crit Chance / Bonus',
  plusSkillLevels: '+Skill Levels',
  minionDamage: 'Minion Damage',
  spirit: 'Spirit',
  life: 'Life',
  mana: 'Mana',
  armour: 'Armour',
  evasion: 'Evasion',
  energyShield: 'Energy Shield',
  elementalRes: 'Elemental Res',
  chaosRes: 'Chaos Res',
  movementSpeed: 'Movement Speed',
  strength: 'Strength',
  dexterity: 'Dexterity',
  intelligence: 'Intelligence',
  lifeRecovery: 'Life Recovery',
  manaRecovery: 'Mana Recovery',
};

/** Stat groups offered as build-focus picks (also used to migrate pre-split weights and nudges). */
export const FOCUS_GROUPS: Record<'attributes' | 'leechAndSustain', readonly (keyof StatWeights)[]> = {
  attributes: ['strength', 'dexterity', 'intelligence'],
  leechAndSustain: ['lifeRecovery', 'manaRecovery'],
};

const FOCUS_GROUP_LABELS: Record<keyof typeof FOCUS_GROUPS, string> = {
  attributes: 'All Attributes',
  leechAndSustain: 'All Recovery',
};

/** Stats every leveling build wants; the values line names them after the build-defining ones. */
const UNIVERSAL_STATS: (keyof StatWeights)[] = ['life', 'elementalRes', 'movementSpeed'];

/** A short name for a stat or focus group, as the values line and the build focus picker show it. */
export function statLabel(k: FocusKey): string {
  if (k in FOCUS_GROUP_LABELS) return FOCUS_GROUP_LABELS[k as keyof typeof FOCUS_GROUPS];
  return k === 'spellDamage' ? 'Spell Damage' : k === 'crit' ? 'Crit' : STAT_WEIGHT_LABELS[k as keyof StatWeights];
}

export const MAX_BUILD_FOCUS = 2;
/** Stats and stat groups a build can focus on. Resistances and Movement Speed have their own "Need right now" toggles. */
export const FOCUS_STATS: FocusKey[] = (Object.keys(STAT_WEIGHT_LABELS) as (keyof StatWeights)[])
  .filter((k) => k !== 'elementalRes' && k !== 'chaosRes' && k !== 'movementSpeed')
  .flatMap((k): FocusKey[] =>
    k === 'strength' ? ['attributes', k] : k === 'lifeRecovery' ? ['leechAndSustain', k] : [k]
  );

/**
 * Raises each build focus stat (or group's members) to the weight of the playstyle's strongest
 * build-defining stat, so a pick always matters: a stat the playstyle ignores becomes a main stat,
 * and a main stat stays one.
 */
export function applyBuildFocus(weights: StatWeights, focus: readonly FocusKey[] = []): StatWeights {
  const picks = focus.filter((k) => FOCUS_STATS.includes(k));
  if (picks.length === 0) return weights;
  const main = Math.max(
    ...(Object.entries(weights) as [keyof StatWeights, number][]).filter(([k]) => !UNIVERSAL_STATS.includes(k)).map(([, v]) => v)
  );
  const lifted = { ...weights };
  for (const k of picks) {
    const members = Object.hasOwn(FOCUS_GROUPS, k) ? FOCUS_GROUPS[k as keyof typeof FOCUS_GROUPS] : [k as keyof StatWeights];
    for (const m of members) lifted[m] = Math.max(lifted[m], main);
  }
  return lifted;
}

/**
 * Whether adding `pick` to the other build focus picks would change no weight: every stat it
 * covers is already a main stat, or already lifted by another pick. `weights` are before any focus.
 */
export function focusAddsNothing(weights: StatWeights, others: readonly FocusKey[], pick: FocusKey): boolean {
  const without = applyBuildFocus(weights, others);
  const withPick = applyBuildFocus(weights, [...others, pick]);
  return (Object.keys(withPick) as (keyof StatWeights)[]).every((k) => withPick[k] === without[k]);
}

/**
 * What a playstyle values most, strongest first: up to four build-defining stats, then the
 * universal ones it leans on (Life, Res, Movement Speed). Stats in `omit` (the build focus, shown
 * beside it) are left out.
 */
export function describePlaystyleValues(weights: StatWeights, omit: readonly FocusKey[] = []): string {
  const omitted = new Set<keyof StatWeights>(
    omit.flatMap((k) => (Object.hasOwn(FOCUS_GROUPS, k) ? FOCUS_GROUPS[k as keyof typeof FOCUS_GROUPS] : [k as keyof StatWeights]))
  );
  const leading = (Object.entries(weights) as [keyof StatWeights, number][])
    .filter(([k, v]) => !UNIVERSAL_STATS.includes(k) && !omitted.has(k) && v >= 0.7)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([k]) => statLabel(k));
  const universal = [
    ...(weights.life >= 0.8 && !omitted.has('life') ? ['Life'] : []),
    ...(weights.elementalRes >= 0.8 ? ['Res'] : []),
    ...(weights.movementSpeed >= 0.8 ? ['Movement Speed'] : []),
  ];
  const tail =
    universal.length > 1 ? `${universal.slice(0, -1).join(', ')} & ${universal[universal.length - 1]}` : universal.join('');
  if (leading.length === 0) return tail;
  return tail ? `${leading.join(' · ')}, then ${tail}` : leading.join(' · ');
}

export interface WeightDelta {
  key: keyof StatWeights;
  delta: number; // added to base weight, clamped to [0, 1]
  label: string;
}

export interface AscendancyModifier {
  ascendancy: string;
  summary: string;
  weightDeltas: WeightDelta[];
  specialMechanics: string[];
  isCustomOverride?: boolean;
  // Special scoring flags consumed by evaluator.ts
  fireResMultiplier?: number;
  bodyEsAsLife?: boolean;
  highlightNormalBody?: boolean;
  highlightChaosRes?: boolean;
  highlightMana?: boolean;
  highlightAttributes?: boolean;
  highlightSpirit?: boolean;
}

export const ASCENDANCY_MODIFIERS: Record<string, AscendancyModifier> = {
  'Smith of Kitava': {
    ascendancy: 'Smith of Kitava',
    summary: 'Coal Stoker scales Cold/Light Res from Fire Res; favors Armour, Life & Fire Res.',
    weightDeltas: [
      { key: 'armour', delta: 0.15, label: 'Armour +15%' },
      { key: 'life', delta: 0.1, label: 'Life +10%' },
      { key: 'elementalRes', delta: 0.1, label: 'Ele Res +10%' },
    ],
    specialMechanics: [
      'Fire Resistance counts 2× (Coal Stoker: Fire Res modifiers also grant Cold & Lightning Res at 50%)',
      'Flags high-base Normal Body Armours as Smith’s Masterwork candidates',
    ],
    fireResMultiplier: 2,
    highlightNormalBody: true,
  },
  'Blood Mage': {
    ascendancy: 'Blood Mage',
    summary: 'Scales spellcasting & crit off Maximum Life; Crimson Power adds Body Armour ES to Life.',
    weightDeltas: [
      { key: 'life', delta: 0.2, label: 'Life +20%' },
      { key: 'crit', delta: 0.2, label: 'Crit +20%' },
      { key: 'energyShield', delta: 0.1, label: 'Energy Shield +10%' },
      { key: 'lifeRecovery', delta: 0.15, label: 'Life Recovery +15%' },
    ],
    specialMechanics: ['Body Armour Energy Shield adds bonus Life value (Crimson Power)'],
    bodyEsAsLife: true,
  },
  Invoker: {
    ascendancy: 'Invoker',
    summary: 'Cannot gain Spirit from equipment; gets Spirit from Body Armour Energy Shield and Evasion instead.',
    weightDeltas: [
      { key: 'spirit', delta: -1, label: 'Spirit from gear ignored' },
      { key: 'energyShield', delta: 0.1, label: 'Energy Shield +10%' },
      { key: 'evasion', delta: 0.1, label: 'Evasion +10%' },
    ],
    specialMechanics: [
      'Lead me through Grace...: +1 Spirit per 8 Body Armour ES / 20 Body Armour Evasion; Cannot gain Spirit from Equipment',
    ],
  },
  'Acolyte of Chayula': {
    ascendancy: 'Acolyte of Chayula',
    summary: 'Chaos-focused martial artist; heavily scales Chaos Resistance, Chaos damage & ES.',
    weightDeltas: [
      { key: 'chaosRes', delta: 0.45, label: 'Chaos Res +45%' },
      { key: 'cDps', delta: 0.35, label: 'Chaos DPS +35%' },
      { key: 'energyShield', delta: 0.15, label: 'Energy Shield +15%' },
    ],
    specialMechanics: ['Highlights high Chaos Resistance rolls as premium defensive stats'],
    highlightChaosRes: true,
  },
  Stormweaver: {
    ascendancy: 'Stormweaver',
    summary: 'Elemental caster scaling heavily with Mana, Mana Regeneration, and Energy Shield.',
    weightDeltas: [
      { key: 'mana', delta: 0.3, label: 'Mana +30%' },
      { key: 'energyShield', delta: 0.15, label: 'Energy Shield +15%' },
      { key: 'manaRecovery', delta: 0.2, label: 'Mana Recovery +20%' },
    ],
    specialMechanics: ['Highlights strong Mana & Mana Regeneration rolls'],
    highlightMana: true,
  },
  'Gemling Legionnaire': {
    ascendancy: 'Gemling Legionnaire',
    summary: 'Scales off Attributes and Gem Levels; Adaptive Capability relaxes single-stat reqs.',
    weightDeltas: [
      { key: 'strength', delta: 0.45, label: 'Strength +45%' },
      { key: 'dexterity', delta: 0.45, label: 'Dexterity +45%' },
      { key: 'intelligence', delta: 0.45, label: 'Intelligence +45%' },
      { key: 'plusSkillLevels', delta: 0.15, label: '+Skill Levels +15%' },
    ],
    specialMechanics: ['Highlights high total Attribute rolls as high-value scaling stats'],
    highlightAttributes: true,
  },
  Infernalist: {
    ascendancy: 'Infernalist',
    summary: 'Demon/minion occultist scaling strongly with Spirit, Life, and Minion/Fire stats.',
    weightDeltas: [
      { key: 'spirit', delta: 0.3, label: 'Spirit +30%' },
      { key: 'life', delta: 0.15, label: 'Life +15%' },
      { key: 'minionDamage', delta: 0.2, label: 'Minion Damage +20%' },
    ],
    specialMechanics: ['Extra priority on Spirit rolls to unlock more reservations & minions'],
    highlightSpirit: true,
  },
  'Spirit Walker': {
    ascendancy: 'Spirit Walker',
    summary: 'Companion-focused Huntress scaling heavily with Spirit and Minion/Companion stats.',
    weightDeltas: [
      { key: 'spirit', delta: 0.4, label: 'Spirit +40%' },
      { key: 'minionDamage', delta: 0.35, label: 'Minion/Companion +35%' },
    ],
    specialMechanics: ['Extra priority on Spirit rolls for stronger companion setups'],
    highlightSpirit: true,
  },
  Pathfinder: {
    ascendancy: 'Pathfinder',
    summary: 'Poison & Chaos DoT specialist favoring Physical/Chaos weapons, Evasion & Move Speed.',
    weightDeltas: [
      { key: 'cDps', delta: 0.35, label: 'Chaos DPS +35%' },
      { key: 'pDps', delta: 0.15, label: 'Physical DPS +15%' },
      { key: 'evasion', delta: 0.1, label: 'Evasion +10%' },
      { key: 'movementSpeed', delta: 0.1, label: 'Move Speed +10%' },
    ],
    specialMechanics: ['Boosts Physical + Chaos weapon DPS for stronger Poison scaling'],
  },
  Assassin: {
    ascendancy: 'Assassin',
    summary: 'Shadow crit & poison executioner; rewards local weapon Crit, Chaos/Poison DPS & Evasion.',
    weightDeltas: [
      { key: 'crit', delta: 0.25, label: 'Crit +25%' },
      { key: 'cDps', delta: 0.3, label: 'Chaos DPS +30%' },
      { key: 'evasion', delta: 0.1, label: 'Evasion +10%' },
    ],
    specialMechanics: ['Extra priority on local weapon Critical Hit Chance and Poison/Chaos scaling'],
  },
  Infiltrator: {
    ascendancy: 'Infiltrator',
    summary: 'Shadow trap & hazard specialist valuing Cooldown Recovery, Evasion/ES, and Skill Levels.',
    weightDeltas: [
      { key: 'plusSkillLevels', delta: 0.1, label: '+Skill Levels +10%' },
      { key: 'evasion', delta: 0.15, label: 'Evasion +15%' },
      { key: 'energyShield', delta: 0.15, label: 'Energy Shield +15%' },
    ],
    specialMechanics: ['Prioritizes Trap Speed, Cooldown Recovery, and hybrid Evasion/ES defenses'],
  },
};

export function formatNudgeLabel(key: keyof StatWeights, delta: number): string {
  const pct = Math.round(delta * 100);
  const sign = pct >= 0 ? '+' : '';
  return `${STAT_WEIGHT_LABELS[key]} ${sign}${pct}%`;
}

export function buildSpecialMechanicsList(ov: AscendancyOverride): string[] {
  const list: string[] = [];
  if (ov.fireResMultiplier && ov.fireResMultiplier > 1) {
    list.push(`Fire Resistance counts ${ov.fireResMultiplier}× (Coal Stoker synergy)`);
  }
  if (ov.bodyEsAsLife) {
    list.push('Body Armour Energy Shield adds bonus Life value (Crimson Power)');
  }
  if (ov.highlightNormalBody) {
    list.push('Flags Normal Body Armours as Masterwork crafting bases');
  }
  if (ov.highlightChaosRes) {
    list.push('Highlights high Chaos Resistance rolls');
  }
  if (ov.highlightMana) {
    list.push('Highlights strong Mana & Mana Regeneration rolls');
  }
  if (ov.highlightAttributes) {
    list.push('Highlights high total Attribute rolls');
  }
  if (ov.highlightSpirit) {
    list.push('Extra priority on Spirit rolls');
  }
  return list;
}

export function overrideToModifier(
  ascendancy: string,
  ov: AscendancyOverride
): AscendancyModifier {
  const baseSummary = ASCENDANCY_MODIFIERS[ascendancy]?.summary;
  const weightDeltas: WeightDelta[] = ov.weightDeltas
    .filter((d) => Math.abs(d.delta) >= 0.005)
    .map((d) => ({
      key: d.key,
      delta: d.delta,
      label: formatNudgeLabel(d.key, d.delta),
    }));

  return {
    ascendancy,
    summary: baseSummary
      ? `Customized ${ascendancy} modifiers (${baseSummary})`
      : `Custom gear modifiers for ${ascendancy}.`,
    weightDeltas,
    specialMechanics: buildSpecialMechanicsList(ov),
    isCustomOverride: true,
    fireResMultiplier: ov.fireResMultiplier,
    bodyEsAsLife: ov.bodyEsAsLife,
    highlightNormalBody: ov.highlightNormalBody,
    highlightChaosRes: ov.highlightChaosRes,
    highlightMana: ov.highlightMana,
    highlightAttributes: ov.highlightAttributes,
    highlightSpirit: ov.highlightSpirit,
  };
}

export function getDefaultOverrideForAscendancy(ascendancy: string): AscendancyOverride {
  const builtin = ASCENDANCY_MODIFIERS[ascendancy.trim()];
  if (!builtin) {
    return { weightDeltas: [] };
  }
  return {
    weightDeltas: builtin.weightDeltas.map((d) => ({ key: d.key, delta: d.delta })),
    fireResMultiplier: builtin.fireResMultiplier,
    bodyEsAsLife: builtin.bodyEsAsLife,
    highlightNormalBody: builtin.highlightNormalBody,
    highlightChaosRes: builtin.highlightChaosRes,
    highlightMana: builtin.highlightMana,
    highlightAttributes: builtin.highlightAttributes,
    highlightSpirit: builtin.highlightSpirit,
  };
}

export function getAscendancyModifier(
  ascendancy?: string,
  customOverrides?: AscendancyOverrideMap
): AscendancyModifier | null {
  const clean = ascendancy?.trim();
  if (!clean) return null;

  const custom = customOverrides?.[clean];
  if (custom) {
    return overrideToModifier(clean, custom);
  }
  return ASCENDANCY_MODIFIERS[clean] ?? null;
}

function clamp01(v: number): number {
  return Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
}

export interface ResolvedProfileWeights {
  weights: StatWeights;
  modifier: AscendancyModifier | null;
  appliedDeltas: { key: keyof StatWeights; base: number; effective: number; diff: number }[];
}

export function resolveEffectiveWeights(
  profile: BuildProfile,
  ascendancy?: string,
  customOverrides?: AscendancyOverrideMap,
  buildFocus?: readonly FocusKey[]
): ResolvedProfileWeights {
  const modifier = profile.disableAscendancyModifiers
    ? null
    : getAscendancyModifier(ascendancy, customOverrides);

  if (!modifier) {
    return { weights: applyBuildFocus(profile.weights, buildFocus), modifier: null, appliedDeltas: [] };
  }

  const weights: StatWeights = { ...profile.weights };
  const appliedDeltas: { key: keyof StatWeights; base: number; effective: number; diff: number }[] =
    [];

  for (const wd of modifier.weightDeltas) {
    const base = profile.weights[wd.key];
    const effective = clamp01(base + wd.delta);
    const diff = Math.round((effective - base) * 100) / 100;
    weights[wd.key] = effective;
    if (Math.abs(diff) >= 0.005) {
      appliedDeltas.push({ key: wd.key, base, effective, diff });
    }
  }

  return { weights: applyBuildFocus(weights, buildFocus), modifier, appliedDeltas };
}
