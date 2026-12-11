import { BuildProfile, LevelingPriorities, StatWeights } from '../types/profile';
import { damageTypeOf, scalesAttacks, scalesSpells } from './buildSetup';
import { statLabel } from './ascendancies';
import { resolveSkillLevels } from './calculator';
import { getSkillFocus } from './evaluator';
import { SkillLevelScope } from '../types/item';

/**
 * A search string for the game's vendor and stash search box that highlights items with the
 * build's most important stats. The box matches each pattern against the item's text one line at a
 * time, ignoring case, so `a|b` highlights an item with either.
 */
export interface VendorSearch {
  /** The string to paste, quotes included. */
  search: string;
  /** What it looks for, most important first. */
  stats: string[];
}

/** The game's search box holds this many characters. */
export const SEARCH_BOX_LIMIT = 250;
/** More stats than this and nearly every item lights up, which helps no one. */
const MAX_STATS = 7;
/** A stat counts as important at this weight; the values line uses the same bar. */
const MIN_WEIGHT = 0.7;

type Stat = keyof StatWeights;
const ELEMENTS = ['fire', 'cold', 'lightning'] as const;

/**
 * Fragments of the game's mod wording, chosen so they match the mod and not the lines every item
 * has: "Physical Damage: 10-20" on every weapon must not match the physical damage fragment. The box
 * searches the advanced text, so a roll can read "Adds 2(2-3) to 6(4-6) Physical Damage".
 */
function fragmentFor(stat: Stat, profile: BuildProfile): string | null {
  const attacks = scalesAttacks(profile);
  const spells = scalesSpells(profile);
  switch (stat) {
    case 'life':
      return 'maximum life';
    case 'mana':
      return 'maximum mana';
    case 'movementSpeed':
      return 'movement sp';
    case 'chaosRes':
      return '(to|and) chaos res';
    case 'armour':
      return '(to|increased) (global )?armour';
    // Also "% increased Armour, Evasion and Energy Shield".
    case 'evasion':
      return '(to|increased|and|,) (global )?evasion';
    case 'energyShield':
      return '(maximum|increased|and|,) energy';
    case 'pDps':
      return attacks ? 'adds.* phys|increased (global )?phys' : null;
    case 'eDps':
      return attacks ? 'adds.* (fire|cold|lightning) da|(increased|as extra) (fire|cold|lightning|elemental) da' : null;
    case 'cDps':
      return attacks ? 'adds.* chaos da|(increased|as extra) chaos da' : null;
    // 1.0 turned the caster typed "increased" prefixes into "more" damage. The line must end there,
    // so "increased Elemental Damage with Attacks" stays out; " (" allows a "(rune)" note.
    case 'spellDamage': {
      const type = damageTypeOf(profile);
      const physical = type === 'physical' || type === 'physical_elemental' ? '|spell phys' : '';
      return spells ? `spell da${physical}|(increased|more|as extra) ${SPELL_TYPES[type]} damage($| \\()` : null;
    }
    case 'castSpeed':
      return spells ? 'cast sp|skill sp' : null;
    case 'attackSpeed':
      return attacks ? 'attack sp|skill sp' : null;
    // "+1.5% to Critical Hit Chance", "30% increased Critical Damage Bonus"; every weapon also lists its
    // base crit chance. Attack builds leave out "Critical Spell Damage Bonus".
    case 'crit':
      return spells ? '(to|increased) (spell )?crit' : '(to|increased) critical (hit|damage)';
    case 'plusSkillLevels':
      return skillLevelPattern(profile);
    // Not bare "minion": every minion mod's advanced header carries that tag.
    case 'minionDamage':
      return 'minions deal|minion da|presence deal';
    case 'spirit':
      return '(to|increased) spirit';
    // Regeneration and on-kill gains; leech and on-hit gains only for attacks, as the scoring counts
    // them. Not a flask's "Recovers 70 Life".
    case 'lifeRecovery':
      return attacks ? 'life per|life regen|as life' : 'life per (s|enemy k)|life regen';
    case 'manaRecovery':
      return attacks ? 'mana per|mana regen|as mana' : 'mana per enemy k|mana regen';
    // Attributes and resistances are joined into one pattern each below.
    case 'strength':
    case 'dexterity':
    case 'intelligence':
    case 'elementalRes':
      return null;
  }
}

const SPELL_TYPES = {
  elemental: '(fire|cold|lightning|elemental)',
  chaos: 'chaos',
  physical: 'phys',
  physical_elemental: '(phys|fire|cold|lightning|elemental)',
} as const;

const SKILL_SCOPES: Exclude<SkillLevelScope, 'all' | 'other'>[] = ['spell', 'attack', 'melee', 'projectile', 'minion', 'trap'];

/**
 * "+# to Level of all [Element] [Kind] Skills" lines the scoring counts for this build: the kinds of
 * skill it uses, its elements, and unrestricted levels ("all Skills", "all Elemental Skills").
 */
function skillLevelPattern(profile: BuildProfile): string {
  const { capabilities, elements } = getSkillFocus(profile);
  const kinds = SKILL_SCOPES.filter((scope) => resolveSkillLevels([{ levels: 1, scope }], capabilities, []) > 0);
  const kindPart = kinds.length > 0 ? `((${kinds.join('|')}) )?` : '';
  return `level of all ((${[...elements, 'elemental'].join('|')}) )?${kindPart}sk`;
}

/** The build's most important stats as one vendor search, within the search box's limit. */
export function buildVendorSearch(
  profile: BuildProfile,
  weights: StatWeights,
  priorities: Pick<
    LevelingPriorities,
    'needFireRes' | 'needColdRes' | 'needLightningRes' | 'needChaosRes' | 'prioritizeMovementSpeed' | 'prioritizeSurvivability'
  >
): VendorSearch {
  // A "Need right now" toggle puts its stat first, whatever the playstyle weighs it.
  const need = (on: boolean, w: number) => (on ? 10 : w);
  const needs = { fire: priorities.needFireRes, cold: priorities.needColdRes, lightning: priorities.needLightningRes };
  const neededElements = ELEMENTS.filter((e) => needs[e]);

  const candidates: { label: string; pattern: string; weight: number }[] = [];
  for (const [stat, w] of Object.entries(weights) as [Stat, number][]) {
    const pattern = fragmentFor(stat, profile);
    if (pattern) {
      const weight =
        stat === 'chaosRes'
          ? need(priorities.needChaosRes, w)
          : stat === 'movementSpeed'
            ? need(priorities.prioritizeMovementSpeed, w)
            : stat === 'life'
              ? need(priorities.prioritizeSurvivability, w)
              : w;
      candidates.push({ label: statLabel(stat), pattern, weight });
    }
  }
  const attributes = (['strength', 'dexterity', 'intelligence'] as const).filter((a) => weights[a] >= MIN_WEIGHT);
  if (attributes.length > 0) {
    candidates.push({
      label: attributes.length === 3 ? 'Attributes' : attributes.map(statLabel).join(', '),
      // "+# to Strength and Dexterity" counts for Dexterity too.
      pattern: `(to|and) (${[...attributes, 'all attr'].join('|')})`,
      weight: Math.max(...attributes.map((a) => weights[a])),
    });
  }
  const resElements = weights.elementalRes >= MIN_WEIGHT ? ELEMENTS : neededElements;
  if (resElements.length > 0) {
    candidates.push({
      label: resElements.length === 3 ? 'Elemental Res' : resElements.map((e) => `${e[0].toUpperCase()}${e.slice(1)} Res`).join(', '),
      // "+20% to Fire Resistance", "+10% to Fire and Cold Resistances", "+8% to all Elemental Resistances".
      pattern:
        resElements.length === 3 ? '(fire|cold|lightning|elemental) res' : `(to|and) (${[...resElements, 'all ele'].join('|')}).* res`,
      weight: neededElements.length > 0 ? 10 : weights.elementalRes,
    });
  }

  const chosen = candidates
    .filter((c) => c.weight >= MIN_WEIGHT)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, MAX_STATS);
  while (chosen.length > 1 && joined(chosen).length > SEARCH_BOX_LIMIT) chosen.pop();
  return { search: chosen.length > 0 ? joined(chosen) : '', stats: chosen.map((c) => c.label) };
}

/** One pattern, each alternative once: Cast Speed and Attack Speed both look for Skill Speed. */
function joined(parts: { pattern: string }[]): string {
  const alternatives = parts.flatMap((p) => splitTopLevel(p.pattern));
  return `"${[...new Set(alternatives)].join('|')}"`;
}

function splitTopLevel(pattern: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  [...pattern].forEach((ch, i) => {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === '|' && depth === 0) {
      out.push(pattern.slice(start, i));
      start = i + 1;
    }
  });
  return [...out, pattern.slice(start)];
}
