/**
 * A playstyle fills in three settings a character can change: the weapons it uses, how it delivers
 * damage (attacks, spells, minions or both attacks and spells) and the damage type. The engine
 * reads delivery and damage type through this module, never through damageStyle directly, so a
 * changed setting reaches every scorer.
 */
import { DerivedStats, SkillElement } from '../types/item';
import { BuildProfile, BuildSetup, CharacterLoadout, DamageStyle, DamageType, Delivery, SkillTag, StatWeights } from '../types/profile';
import { ALL_WEAPON_CLASSES } from './classes';
import { BUILTIN_PROFILES } from './profiles';

export const DELIVERIES: Delivery[] = ['attack', 'spell', 'minion', 'hybrid'];
export const DAMAGE_TYPES: DamageType[] = ['physical', 'elemental', 'physical_elemental', 'chaos'];

export const DELIVERY_LABELS: Record<Delivery, string> = {
  attack: 'Attacks',
  spell: 'Spells',
  minion: 'Minions',
  hybrid: 'Attacks + Spells',
};

export const DAMAGE_TYPE_LABELS: Record<DamageType, string> = {
  physical: 'Physical',
  elemental: 'Elemental',
  physical_elemental: 'Phys + Ele',
  chaos: 'Chaos / DoT',
};

const STYLE_AXES: Record<DamageStyle, readonly [Delivery, DamageType]> = {
  physical_attack: ['attack', 'physical'],
  elemental_attack: ['attack', 'elemental'],
  hybrid_melee_ele: ['attack', 'physical_elemental'],
  spell_caster: ['spell', 'elemental'],
  dot_chaos: ['spell', 'chaos'],
  minion: ['minion', 'physical'],
  hybrid_attack_spell: ['hybrid', 'physical_elemental'],
};

/** Every damage style a playstyle can be saved with. */
export const DAMAGE_STYLES = Object.keys(STYLE_AXES) as DamageStyle[];

export function deliveryOf(profile: BuildProfile): Delivery {
  return profile.delivery ?? STYLE_AXES[profile.damageStyle][0];
}

export function damageTypeOf(profile: BuildProfile): DamageType {
  return profile.damageType ?? STYLE_AXES[profile.damageStyle][1];
}

/** Increased spell damage of the build's own type: chaos, physical, elemental, or phys+ele. */
export function typedSpellDamagePct(stats: DerivedStats, profile: BuildProfile): number {
  const phys = stats.physicalDamagePct + stats.spellPhysicalDamagePct;
  switch (damageTypeOf(profile)) {
    case 'chaos':
      return stats.chaosDamagePct;
    case 'physical':
      return phys;
    case 'physical_elemental':
      return stats.elementalDamagePct + phys;
    default:
      return stats.elementalDamagePct;
  }
}

/** Attack stats on gear count: attack and hybrid builds. */
export function scalesAttacks(profile: BuildProfile): boolean {
  const d = deliveryOf(profile);
  return d === 'attack' || d === 'hybrid';
}

/** Spell stats on gear count: spell and hybrid builds. */
export function scalesSpells(profile: BuildProfile): boolean {
  const d = deliveryOf(profile);
  return d === 'spell' || d === 'hybrid';
}

export function isMinionBuild(profile: BuildProfile): boolean {
  return deliveryOf(profile) === 'minion';
}

/** The elements whose "+N to Level of all X Skills" mods the build's skills receive. */
export function skillElementsOf(profile: BuildProfile): SkillElement[] {
  if (isMinionBuild(profile)) return [];
  switch (damageTypeOf(profile)) {
    case 'physical':
      return ['physical'];
    case 'chaos':
      return ['chaos'];
    case 'physical_elemental':
      return ['physical', 'fire', 'cold', 'lightning'];
    default:
      return ['fire', 'cold', 'lightning'];
  }
}

const RANGED_WEAPONS = ['Bows', 'Crossbows', 'Spears', 'Traps'];
const CASTER_WEAPONS = ['Wands', 'Staves', 'Sceptres'];
const MELEE_WEAPONS = ALL_WEAPON_CLASSES.filter((w) => !CASTER_WEAPONS.includes(w) && w !== 'Bows' && w !== 'Crossbows' && w !== 'Traps');

function attackTagsFor(weapons: readonly string[]): SkillTag[] {
  const melee = weapons.some((w) => MELEE_WEAPONS.includes(w));
  const ranged = weapons.some((w) => RANGED_WEAPONS.includes(w));
  if (!melee && !ranged) return ['melee', 'projectile'];
  return [...(melee ? (['melee'] as const) : []), ...(ranged ? (['projectile'] as const) : [])];
}

function skillTagsFor(delivery: Delivery, weapons: readonly string[]): SkillTag[] {
  switch (delivery) {
    case 'spell':
      return ['spell'];
    case 'minion':
      return ['minion'];
    case 'hybrid':
      return ['spell', ...attackTagsFor(weapons)];
    default:
      return attackTagsFor(weapons);
  }
}

type OffenceKey = 'pDps' | 'eDps' | 'cDps' | 'attackSpeed' | 'spellDamage' | 'castSpeed' | 'minionDamage' | 'spirit';
const ATTACK_KEYS: OffenceKey[] = ['pDps', 'eDps', 'cDps', 'attackSpeed'];
const SPELL_KEYS: OffenceKey[] = ['spellDamage', 'castSpeed'];

/** The built-in playstyle whose calibrated offence weights a changed setting borrows. */
const ATTACK_SOURCE: Record<DamageType, string> = {
  physical: 'playstyle_phys_melee',
  elemental: 'playstyle_ele_bow',
  physical_elemental: 'playstyle_ele_melee',
  chaos: 'playstyle_phys_poison_ranged',
};
const SPELL_SOURCE: Record<DamageType, string> = {
  physical: 'playstyle_ele_caster',
  elemental: 'playstyle_ele_caster',
  physical_elemental: 'playstyle_ele_caster',
  chaos: 'playstyle_chaos_dot',
};
const MINION_SOURCE = 'playstyle_minion_army';
const HYBRID_SOURCE = 'playstyle_hybrid_caster';

function builtinWeights(id: string): StatWeights {
  const profile = BUILTIN_PROFILES.find((p) => p.id === id);
  if (!profile) throw new Error(`Missing built-in playstyle ${id}`);
  return profile.weights;
}

function pick(weights: StatWeights, keys: OffenceKey[], scale = 1): Partial<StatWeights> {
  return Object.fromEntries(keys.map((k) => [k, Math.round(weights[k] * scale * 100) / 100]));
}

/** Offence weights for a delivery and damage type, from the built-in playstyle that has them. */
function offenceWeights(delivery: Delivery, damageType: DamageType, wasMinion: boolean): Partial<StatWeights> {
  // Spirit follows the offence only to or from a minion build; otherwise it stays the playstyle's.
  const extra: OffenceKey[] = delivery === 'minion' || wasMinion ? ['minionDamage', 'spirit'] : ['minionDamage'];
  const all = [...ATTACK_KEYS, ...SPELL_KEYS, ...extra];
  switch (delivery) {
    case 'attack':
      return pick(builtinWeights(ATTACK_SOURCE[damageType]), all);
    case 'spell':
      return pick(builtinWeights(SPELL_SOURCE[damageType]), all);
    case 'minion':
      return pick(builtinWeights(MINION_SOURCE), all);
    case 'hybrid':
      return {
        ...pick(builtinWeights(HYBRID_SOURCE), [...SPELL_KEYS, ...extra]),
        ...pick(builtinWeights(ATTACK_SOURCE[damageType]), ATTACK_KEYS, 0.9),
      };
  }
}

/**
 * Raise-only attribute weight floors for a character's explicitly picked weapon class(es), keyed by
 * the weapon class names in classes.ts. Primary >= 0.6, secondary >= 0.45, symmetric two-attribute
 * weapons >= 0.55 on both; Talismans carry no floor.
 */
const WEAPON_WEIGHT_FLOORS: Record<string, Partial<StatWeights>> = {
  'One Hand Maces': { strength: 0.6 },
  'Two Hand Maces': { strength: 0.6 },
  'One Hand Swords': { strength: 0.55, dexterity: 0.55 },
  'Two Hand Swords': { strength: 0.55, dexterity: 0.55 },
  'One Hand Axes': { strength: 0.6, dexterity: 0.45 },
  'Two Hand Axes': { strength: 0.6, dexterity: 0.45 },
  Flails: { strength: 0.6, intelligence: 0.45 },
  Spears: { dexterity: 0.6, strength: 0.45 },
  Quarterstaves: { dexterity: 0.6, intelligence: 0.45 },
  Warstaves: { dexterity: 0.6, intelligence: 0.45 },
  Claws: { dexterity: 0.6 },
  Daggers: { dexterity: 0.55, intelligence: 0.55 },
  Bows: { dexterity: 0.6 },
  Crossbows: { strength: 0.55, dexterity: 0.55 },
  Wands: { intelligence: 0.6 },
  Staves: { intelligence: 0.6 },
  Sceptres: { intelligence: 0.6, strength: 0.45 },
  Traps: { dexterity: 0.55, intelligence: 0.55 },
  Talismans: {},
};

/** Raise-only floors applied when the character changes delivery away from the playstyle's own. */
const DELIVERY_WEIGHT_FLOORS: Partial<Record<Delivery, Partial<StatWeights>>> = {
  spell: { intelligence: 0.55, mana: 0.6, manaRecovery: 0.6 },
  minion: { intelligence: 0.55 },
};

function applyFloors(weights: StatWeights, floors: Partial<StatWeights>): StatWeights {
  let next = weights;
  for (const [k, floor] of Object.entries(floors) as [keyof StatWeights, number][]) {
    if (floor > next[k]) {
      if (next === weights) next = { ...weights };
      next[k] = floor;
    }
  }
  return next;
}

export function sameWeapons(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((w) => b.includes(w));
}

/** The character switched to another playstyle, whose settings start from that playstyle's own. */
export function withPlaystyle(character: CharacterLoadout, profileId: string): CharacterLoadout {
  return character.profileId === profileId ? character : { ...character, profileId, buildSetup: {} };
}

/**
 * The playstyle with a character's build setup applied. Settings the character left unset, or set
 * to the playstyle's own value, change nothing, so an unchanged playstyle keeps its calibration.
 */
export function applyBuildSetup(profile: BuildProfile, setup: BuildSetup = {}): BuildProfile {
  const ownDelivery = deliveryOf(profile);
  const ownDamageType = damageTypeOf(profile);
  const delivery = setup.delivery ?? ownDelivery;
  const damageType = setup.damageType ?? ownDamageType;
  const weapons = setup.weapons ?? profile.preferredWeapons;
  const deliveryChanged = delivery !== ownDelivery;
  const offenceChanged = deliveryChanged || damageType !== ownDamageType;
  const weaponsChanged = setup.weapons !== undefined && !sameWeapons(setup.weapons, profile.preferredWeapons);
  if (!offenceChanged && !weaponsChanged) return profile;

  let weights: StatWeights = offenceChanged
    ? { ...profile.weights, ...offenceWeights(delivery, damageType, ownDelivery === 'minion') }
    : profile.weights;
  if (weaponsChanged) {
    for (const w of weapons) {
      const floors = WEAPON_WEIGHT_FLOORS[w];
      if (floors) weights = applyFloors(weights, floors);
    }
  }
  if (deliveryChanged) {
    const floors = DELIVERY_WEIGHT_FLOORS[delivery];
    if (floors) weights = applyFloors(weights, floors);
  }

  return {
    ...profile,
    delivery,
    damageType,
    preferredWeapons: [...weapons],
    skillTags: deliveryChanged || weaponsChanged ? skillTagsFor(delivery, weapons) : profile.skillTags,
    weights,
  };
}
