import { BuildProfile, StatWeights } from '../types/profile';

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
  // Special scoring flags consumed by evaluator.ts
  fireResMultiplier?: number;      // e.g. Smith of Kitava (Coal Stoker)
  bodyEsAsLife?: boolean;          // e.g. Blood Mage (Crimson Power)
  highlightNormalBody?: boolean;   // e.g. Smith of Kitava (Smith's Masterwork)
  highlightChaosRes?: boolean;     // e.g. Acolyte of Chayula
  highlightMana?: boolean;         // e.g. Stormweaver
  highlightAttributes?: boolean;   // e.g. Gemling Legionnaire
  highlightSpirit?: boolean;       // e.g. Infernalist / Spirit Walker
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
      'Fire Resistance counts 1.75× (Coal Stoker scales Cold & Lightning Res from Fire Res)',
      'Flags high-base Normal Body Armours as Smith’s Masterwork candidates',
    ],
    fireResMultiplier: 1.75,
    highlightNormalBody: true,
  },
  'Blood Mage': {
    ascendancy: 'Blood Mage',
    summary: 'Scales spellcasting & crit off Maximum Life; Crimson Power adds Body Armour ES to Life.',
    weightDeltas: [
      { key: 'life', delta: 0.2, label: 'Life +20%' },
      { key: 'crit', delta: 0.2, label: 'Crit +20%' },
      { key: 'energyShield', delta: 0.1, label: 'Energy Shield +10%' },
      { key: 'leechAndSustain', delta: 0.15, label: 'Sustain +15%' },
    ],
    specialMechanics: [
      'Body Armour Energy Shield adds bonus Life value (Crimson Power)',
    ],
    bodyEsAsLife: true,
  },
  'Acolyte of Chayula': {
    ascendancy: 'Acolyte of Chayula',
    summary: 'Chaos-focused martial artist; heavily scales Chaos Resistance, Chaos damage & ES.',
    weightDeltas: [
      { key: 'chaosRes', delta: 0.45, label: 'Chaos Res +45%' },
      { key: 'cDps', delta: 0.35, label: 'Chaos DPS +35%' },
      { key: 'energyShield', delta: 0.15, label: 'Energy Shield +15%' },
    ],
    specialMechanics: [
      'Highlights high Chaos Resistance rolls as premium defensive stats',
    ],
    highlightChaosRes: true,
  },
  Stormweaver: {
    ascendancy: 'Stormweaver',
    summary: 'Elemental caster scaling heavily with Mana, Mana Regeneration, and Energy Shield.',
    weightDeltas: [
      { key: 'mana', delta: 0.3, label: 'Mana +30%' },
      { key: 'energyShield', delta: 0.15, label: 'Energy Shield +15%' },
      { key: 'leechAndSustain', delta: 0.2, label: 'Mana Regen / Sustain +20%' },
    ],
    specialMechanics: [
      'Highlights strong Mana & Mana Regeneration rolls',
    ],
    highlightMana: true,
  },
  'Gemling Legionnaire': {
    ascendancy: 'Gemling Legionnaire',
    summary: 'Scales off Attributes and Gem Levels; Adaptive Capability relaxes single-stat reqs.',
    weightDeltas: [
      { key: 'attributes', delta: 0.45, label: 'Attributes +45%' },
      { key: 'plusSkillLevels', delta: 0.15, label: '+Skill Levels +15%' },
    ],
    specialMechanics: [
      'Highlights high total Attribute rolls as high-value scaling stats',
    ],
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
    specialMechanics: [
      'Extra priority on Spirit rolls to unlock more reservations & minions',
    ],
    highlightSpirit: true,
  },
  'Spirit Walker': {
    ascendancy: 'Spirit Walker',
    summary: 'Companion-focused Huntress scaling heavily with Spirit and Minion/Companion stats.',
    weightDeltas: [
      { key: 'spirit', delta: 0.4, label: 'Spirit +40%' },
      { key: 'minionDamage', delta: 0.35, label: 'Minion/Companion +35%' },
    ],
    specialMechanics: [
      'Extra priority on Spirit rolls for stronger companion setups',
    ],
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
    specialMechanics: [
      'Boosts Physical + Chaos weapon DPS for stronger Poison scaling',
    ],
  },
};

export function getAscendancyModifier(ascendancy?: string): AscendancyModifier | null {
  if (!ascendancy) return null;
  return ASCENDANCY_MODIFIERS[ascendancy.trim()] ?? null;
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
  ascendancy?: string
): ResolvedProfileWeights {
  const modifier = profile.disableAscendancyModifiers ? null : getAscendancyModifier(ascendancy);
  if (!modifier) {
    return { weights: profile.weights, modifier: null, appliedDeltas: [] };
  }

  const weights: StatWeights = { ...profile.weights };
  const appliedDeltas: { key: keyof StatWeights; base: number; effective: number; diff: number }[] = [];

  for (const wd of modifier.weightDeltas) {
    const base = profile.weights[wd.key];
    const effective = clamp01(base + wd.delta);
    const diff = Math.round((effective - base) * 100) / 100;
    weights[wd.key] = effective;
    if (Math.abs(diff) >= 0.005) {
      appliedDeltas.push({ key: wd.key, base, effective, diff });
    }
  }

  return { weights, modifier, appliedDeltas };
}
