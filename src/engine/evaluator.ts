import {
  DerivedStats,
  EvalCallout,
  Grade,
  ItemEvaluation,
  ModContribution,
  ParsedItem,
  ScoreParts,
  SkillElement,
} from '../types/item';
import { AscendancyOverrideMap, BuildProfile, LevelingPriorities, StatWeights } from '../types/profile';
import {
  calculateDerivedStats,
  parseLeechMod,
  parseSkillLevelMod,
  resolveSkillLevels,
  SkillCapability,
} from './calculator';
import { isShieldClass, isTwoHandedClass, offhandsKeptByTwoHand } from './parser';
import { resolveEffectiveWeights } from './ascendancies';
import { damageTypeOf, isMinionBuild, scalesAttacks, scalesSpells, skillElementsOf, typedSpellDamagePct } from './buildSetup';
import { scoreToGrade } from './grade';
import { evaluateCharm, evaluateFlask, evaluateJewel } from './specialEvaluators';
import { enhanceUniqueEvaluation } from './uniqueEvaluator';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/** Piecewise-linear lookup; holds the end values outside the anchor range. */
function interpolate(level: number, anchors: ReadonlyArray<readonly [number, number]>): number {
  if (level <= anchors[0][0]) return anchors[0][1];
  for (let i = 1; i < anchors.length; i++) {
    const [l1, v1] = anchors[i];
    if (level <= l1) {
      const [l0, v0] = anchors[i - 1];
      return v0 + ((v1 - v0) * (level - l0)) / (l1 - l0);
    }
  }
  return anchors[anchors.length - 1][1];
}

/** Normalises 1.0's singular class names to the plural used in profiles. */
function normalizeClass(itemClass: string): string {
  const c = itemClass.trim().toLowerCase();
  return c === 'quarterstaff' ? 'quarterstaves' : c;
}

export interface CompatibilityCheck {
  compatible: boolean;
  shortTitle?: string;
  reason?: string;
}

/**
 * Whether a weapon or offhand can be used by the playstyle's skills. Legality comes from the
 * profile's preferred weapons (a profile with none accepts every weapon) and, for an offhand beside
 * a two-handed weapon, the ascendancy.
 */
export function isItemCompatibleWithProfile(
  item: ParsedItem,
  profile: BuildProfile,
  ascendancy?: string
): CompatibilityCheck {
  const icl = normalizeClass(item.itemClass);
  const preferred = profile.preferredWeapons.map((pw) => normalizeClass(pw));
  if (preferred.length === 0) return { compatible: true };

  if (item.isWeapon) {
    const matchesPreferred = preferred.some(
      (pw) =>
        pw === icl ||
        (pw === 'quarterstaves' && icl === 'warstaves') ||
        (pw === 'warstaves' && icl === 'quarterstaves')
    );
    if (!matchesPreferred) {
      return {
        compatible: false,
        shortTitle: 'Wrong Weapon Type for This Playstyle',
        reason: `${item.itemClass} don't fit ${profile.name}, which uses ${profile.preferredWeapons.join(' / ')}.`,
      };
    }
  }

  if (item.slot === 'offhand') {
    if (icl === 'quivers' && !preferred.includes('bows')) {
      return {
        compatible: false,
        shortTitle: 'Wrong Offhand for This Playstyle',
        reason: `Quivers only work with Bows, which ${profile.name} doesn't use.`,
      };
    }
    const isShieldOrFocus = isShieldClass(icl) || icl === 'focuses' || icl === 'foci';
    const fitsBeside = (pw: string) => !isTwoHandedClass(pw) || offhandsKeptByTwoHand(pw, ascendancy).includes(icl);
    if (isShieldOrFocus && !preferred.some(fitsBeside)) {
      return {
        compatible: false,
        shortTitle: 'Wrong Offhand for This Playstyle',
        reason: `${item.itemClass} can't be used beside ${profile.name}'s two-handed weapons.`,
      };
    }
  }

  return { compatible: true };
}

export function getUnmetAttributeLabels(req: ParsedItem['requirements']): string[] {
  const unmet = req.unmet;
  if (!unmet) return [];
  const out: string[] = [];
  if (unmet.str && req.str > 0) out.push(`${req.str} Str`);
  if (unmet.dex && req.dex > 0) out.push(`${req.dex} Dex`);
  if (unmet.int && req.int > 0) out.push(`${req.int} Int`);
  return out;
}

export function getUnmetRequirementLabels(req: ParsedItem['requirements']): string[] {
  const unmet = req.unmet;
  if (!unmet) return [];
  const out: string[] = [];
  if (unmet.level && req.level > 1) out.push(`Lv.${req.level}`);
  return out.concat(getUnmetAttributeLabels(req));
}

// ---------------------------------------------------------------------------------------------
// Level benchmarks. Provisional for 1.0: calibrated on 0.x base tables until 1.0 tables are published.
// ---------------------------------------------------------------------------------------------

type WeaponFamily = 'one_hand' | 'dagger' | 'spear' | 'two_hand' | 'quarterstaff' | 'bow' | 'crossbow';

/** Gear budgets (life, resistances, caster references, ...) stop rising at this level. */
const GEAR_LEVEL_CAP = 80;
/**
 * Weapons keep improving through endgame: crafted weapons with quality, runes and the top
 * item-level tiers far outgrow what drops while levelling, so a level-90 character is judged
 * against endgame weapons.
 */
const WEAPON_LEVEL_CAP = 90;

const BENCH_LEVELS = [1, 10, 25, 40, 55, 70, 80, WEAPON_LEVEL_CAP] as const;
// Typical DPS of a weapon a player is happy to find at each level. Calibrated on 0.4-0.5
// levelling and endgame examples so that, at their level, weak weapons grade C-D, a solid
// upgrade A and an excellent one S. One-handers sit at about 70% of two-handers. The
// level-90 column is provisional (two-handers ~750-950 DPS with +4 levels grade A, mirror-tier
// ones S): recalibrate both against real 1.0 items.
const DPS_ANCHORS: Record<WeaponFamily, readonly number[]> = {
  one_hand: [16, 44, 85, 156, 240, 342, 420, 600],
  dagger: [15, 36, 73, 140, 211, 284, 357, 520],
  // Spears level like other one-handers but reach two-hander DPS in endgame.
  spear: [16, 44, 85, 156, 240, 342, 420, 850],
  two_hand: [21, 52, 102, 204, 340, 490, 585, 1000],
  quarterstaff: [18, 45, 116, 218, 350, 482, 560, 1100],
  bow: [12, 30, 75, 147, 236, 327, 398, 460],
  crossbow: [20, 57, 96, 213, 322, 483, 578, 1000], // burst DPS: reload is not modelled
};

function weaponFamily(item: ParsedItem): WeaponFamily {
  const c = normalizeClass(item.itemClass);
  if (c === 'daggers') return 'dagger';
  if (c === 'spears') return 'spear';
  if (c === 'quarterstaves' || c === 'warstaves') return 'quarterstaff';
  if (c === 'bows') return 'bow';
  if (c === 'crossbows') return 'crossbow';
  return item.isTwoHanded ? 'two_hand' : 'one_hand';
}

/** Displayed DPS of a typical good weapon of this family at this level. */
export function expectedWeaponDps(level: number, family: WeaponFamily): number {
  const values = DPS_ANCHORS[family];
  return interpolate(clamp(level, 1, WEAPON_LEVEL_CAP), BENCH_LEVELS.map((l, i) => [l, values[i]] as const));
}

const LIFE_BUDGET: ReadonlyArray<readonly [number, number]> = [
  [1, 15], [10, 24], [25, 48], [40, 75], [55, 105], [70, 130], [80, 145],
];
const SINGLE_RES_BUDGET: ReadonlyArray<readonly [number, number]> = [
  [1, 8], [10, 10], [25, 18], [40, 23], [55, 28], [70, 33], [80, 38],
];
/**
 * How much elemental resistance counts while levelling. In 1.0 each finished act lowers it by 10%
 * (to -60% in endgame). Act 1 (to about level 16) has no penalty yet, so Life and recovery keep a
 * character alive more often; from early Act 2 resistances count in full.
 */
const RES_IMPORTANCE: ReadonlyArray<readonly [number, number]> = [
  [1, 0.4], [16, 0.7], [20, 1],
];
/**
 * A typical character's Life at each level (28 + 12 a level, plus Strength and gear), to judge
 * regeneration against: 1.5 Life a second is a lot at level 5 and little at level 70.
 */
const EXPECTED_LIFE_POOL: ReadonlyArray<readonly [number, number]> = [
  [1, 50], [10, 190], [25, 420], [40, 700], [55, 950], [70, 1250], [80, 1500],
];
/**
 * Regeneration counts double in Act 1, easing to normal by early Act 2: with few other defences,
 * healing through every hit keeps a new character alive more than anything else on the item.
 */
const EARLY_REGEN_BOOST: ReadonlyArray<readonly [number, number]> = [
  [1, 2], [16, 1.4], [20, 1],
];
const QUIVER_FLAT: ReadonlyArray<readonly [number, number]> = [
  [10, 6], [25, 9], [40, 12], [55, 16], [70, 20],
];
const QUIVER_BOW_DMG: ReadonlyArray<readonly [number, number]> = [
  [10, 17], [25, 23], [40, 32], [55, 35], [70, 40],
];
const BOOT_SPEED_POINTS: ReadonlyArray<readonly [number, number]> = [
  [0, 0], [10, 14], [15, 18], [20, 22], [25, 40], [30, 52],
];
/**
 * Item level each "+N to Level of all ... Skills" tier unlocks at, from poe2db (0.5): the better of
 * the element-specific and all-spell tiers on wands and staves, minion tiers on sceptres. Staves
 * roll +3-4 and +5-6 in one tier.
 */
const SKILL_LEVEL_TIERS: Record<'wand' | 'staff' | 'sceptre', ReadonlyArray<readonly [number, number]>> = {
  wand: [[2, 1], [18, 2], [36, 3], [55, 4], [81, 5]],
  staff: [[2, 1], [5, 2], [25, 3], [36, 3.5], [55, 5.5], [81, 7]],
  sceptre: [[2, 1], [25, 2], [55, 3], [78, 4]],
};
/** Skill levels a good caster weapon carries at this level: a tier is typical 5 levels after it unlocks. */
function typicalSkillLevels(level: number, tiers: ReadonlyArray<readonly [number, number]>): number {
  const anchors = tiers.flatMap(([unlock, levels], i): Array<readonly [number, number]> =>
    i === 0 ? [[1, levels]] : [[unlock, tiers[i - 1][1]], [unlock + 5, levels]]
  );
  return interpolate(level, anchors);
}
/** Typical "% increased Spirit" on a good sceptre (poe2db tiers, one below the best for the level). */
const SPIRIT_BONUS_REF: ReadonlyArray<readonly [number, number]> = [
  [1, 20], [30, 35], [60, 48], [90, 60],
];
/** Boots without Movement Speed never grade above B. */
const NO_SPEED_BOOTS_CAP = 67;

function expectedDefenseForLevel(level: number, slot: ParsedItem['slot']): number {
  const lvl = clamp(level, 1, 80);
  const bodyRef = 55 + lvl * 7.5 + Math.pow(lvl, 1.35) * 1.2;
  if (slot === 'body') return bodyRef;
  if (slot === 'offhand') return bodyRef * 0.7;
  if (slot === 'helmet') return bodyRef * 0.5;
  return bodyRef * 0.4;
}

// ---------------------------------------------------------------------------------------------
// Skill focus
// ---------------------------------------------------------------------------------------------

/** The kinds of skill a playstyle uses, and the elements its skills deal. */
export function getSkillFocus(profile: BuildProfile): {
  capabilities: SkillCapability[];
  elements: SkillElement[];
} {
  const tags = profile.skillTags ?? [];
  const usesTraps = profile.preferredWeapons.includes('Traps');
  if (tags.length === 0) {
    return {
      capabilities: [
        { delivery: 'spell' },
        { delivery: 'attack', melee: true },
        { delivery: 'attack', projectile: true },
        { delivery: 'minion' },
        { delivery: 'trap', trap: true },
      ],
      // A character who chose a damage type gets only its elements; otherwise every element counts.
      elements: profile.damageType ? skillElementsOf(profile) : ['fire', 'cold', 'lightning', 'chaos', 'physical'],
    };
  }
  const capabilities: SkillCapability[] = [];
  if (tags.includes('spell')) capabilities.push({ delivery: 'spell' });
  if (tags.includes('melee')) capabilities.push({ delivery: 'attack', melee: true });
  if (tags.includes('projectile')) capabilities.push({ delivery: 'attack', projectile: true });
  if (tags.includes('minion')) capabilities.push({ delivery: 'minion' });
  if (usesTraps) capabilities.push({ delivery: 'trap', trap: true });

  return { capabilities, elements: skillElementsOf(profile) };
}

/** Levels the build's best-served skill gains from this item. */
export function getRelevantSkillLevels(stats: DerivedStats, profile: BuildProfile): number {
  const { capabilities, elements } = getSkillFocus(profile);
  return resolveSkillLevels(stats.skillLevelMods, capabilities, elements);
}

function modMatchesSkillTags(modText: string, profile: BuildProfile): boolean {
  const mod = parseSkillLevelMod(modText);
  if (!mod) return false;
  const { capabilities, elements } = getSkillFocus(profile);
  return resolveSkillLevels([mod], capabilities, elements) > 0;
}

function usesProjectiles(profile: BuildProfile): boolean {
  return profile.skillTags.length === 0 || profile.skillTags.includes('projectile');
}

function sumMods(item: ParsedItem, pattern: RegExp): number {
  let total = 0;
  for (const mod of item.mods) {
    const m = mod.text.match(pattern);
    if (m) total += Number(m[1]);
  }
  return total;
}

// ---------------------------------------------------------------------------------------------
// Grades and verdicts
// ---------------------------------------------------------------------------------------------

type CraftUpside = 'none' | 'socket' | 'magic' | 'affixes';

function gradeToVerdict(grade: Grade, upside: CraftUpside): string {
  const hasUpside = upside !== 'none';
  switch (grade) {
    case 'S':
      return hasUpside ? 'Exceptional — Equip, Then Finish It' : 'Exceptional — Equip and Keep';
    case 'A':
      return hasUpside ? 'Strong — Worth Finishing' : 'Strong — Likely Upgrade';
    case 'B':
      if (upside === 'socket') return 'Solid — Fill the Socket';
      return hasUpside ? 'Solid — Worth a Cheap Craft' : 'Solid — Usable Now';
    case 'C':
      return hasUpside ? 'Middling — Cheap Crafts Only' : 'Stopgap — Replace When You Can';
    default:
      return hasUpside ? 'Weak As-Is — Cheap Gamble Only' : 'Weak for This Build — Vendor';
  }
}

/**
 * The level an item is judged against: the character's, or the item's requirement if higher. Up to
 * 90 so endgame weapons keep separating; everything else holds its level-80 budgets.
 */
export function benchmarkLevelFor(item: ParsedItem, characterLevel: number): number {
  return clamp(Math.max(characterLevel, item.requirements.level || 1), 1, WEAPON_LEVEL_CAP);
}

/**
 * One level for both sides of a comparison, so identical stats compare equal even when one item
 * needs a higher level.
 */
export function comparisonLevel(a: ParsedItem, b: ParsedItem, characterLevel: number): number {
  return Math.max(benchmarkLevelFor(a, characterLevel), benchmarkLevelFor(b, characterLevel));
}

export interface EvaluateOptions {
  /** Benchmark at this level instead of benchmarkLevelFor(item, characterLevel). */
  benchmarkLevel?: number;
}

/** Unidentified items and non-gear get no grade, verdict, craft plan or keep advice. */
function ungradedEvaluation(
  item: ParsedItem,
  stats: DerivedStats,
  profile: BuildProfile,
  assessment: 'unidentified' | 'unsupported'
): ItemEvaluation {
  const unidentified = assessment === 'unidentified';
  return {
    item,
    stats,
    profileId: profile.id,
    profileName: profile.name,
    score: 0,
    grade: '—',
    assessment,
    verdict: unidentified ? 'Unidentified — Identify First' : 'Not Gear — Nothing to Grade',
    summary: unidentified
      ? 'Identify it, then copy it again.'
      : `${item.itemClass} isn't scored. GearMaster grades weapons, armour, jewellery, flasks, charms and jewels.`,
    levelBenchmarkLabel: '',
    benchmarkLevel: 0,
    callouts: [],
    modContributions: [],
    craftingAdvice: [],
  };
}

// ---------------------------------------------------------------------------------------------
// Scorers
// ---------------------------------------------------------------------------------------------

interface ScorerContext {
  item: ParsedItem;
  stats: DerivedStats;
  profile: BuildProfile;
  priorities: LevelingPriorities;
  w: StatWeights;
  /** Benchmark level for gear budgets, at most GEAR_LEVEL_CAP. */
  level: number;
  /** Benchmark level for weapons, at most WEAPON_LEVEL_CAP. */
  weaponLevel: number;
  relevantLevels: number;
  callouts: EvalCallout[];
}

interface ScorerResult {
  score: number;
  /** The score split by factor; the parts add up to the score. */
  parts: ScoreParts;
  benchmarkLabel: string;
}

/** Critical Damage Bonus matching the build's skill deliveries (unrestricted plus matching attack/spell-only). */
function relevantCritBonusPct(stats: DerivedStats, profile: BuildProfile): number {
  return (
    stats.critBonusPct +
    (scalesSpells(profile) ? stats.spellCritBonusPct : 0) +
    (scalesAttacks(profile) ? stats.attackCritBonusPct : 0)
  );
}

/** Wands, staves and sceptres: skill levels, spell or minion damage, cast speed, Spirit. */
function scoreCasterWeapon(ctx: ScorerContext): ScorerResult {
  const { item, stats, profile, w, relevantLevels } = ctx;
  // Caster weapons, like attack weapons, keep improving through endgame.
  const level = ctx.weaponLevel;
  const isStaff = item.isTwoHanded;
  const minionBuild = isMinionBuild(profile);
  const levelRef = typicalSkillLevels(level, SKILL_LEVEL_TIERS[minionBuild ? 'sceptre' : isStaff ? 'staff' : 'wand']);

  let score: number;
  let parts: ScoreParts;
  if (minionBuild) {
    // Spirit above a sceptre's base 100 pays for more minions: judged against the increased
    // Spirit a good sceptre rolls at this level, up to 1.5 times that.
    const spiritBonusRef = interpolate(level, SPIRIT_BONUS_REF);
    const spiritPts =
      stats.flatSpirit > 0
        ? (12 + Math.min(18, (12 * Math.max(0, stats.flatSpirit - 100)) / spiritBonusRef)) * w.spirit
        : stats.effectiveSpirit > 0
          ? Math.min(12, (stats.effectiveSpirit / 35) * 10) * w.spirit
          : 0;
    const levelPts = Math.min(32, (28 * relevantLevels) / levelRef) * w.plusSkillLevels;
    const minionRef = 40 + level * 0.9;
    const dmgPts = Math.min(24, (24 * stats.minionDamagePct) / minionRef) * w.minionDamage;
    const extraPts = Math.min(8, stats.minionSpeedPct * 0.4 + stats.minionLifePct * 0.2);
    score = spiritPts + levelPts + dmgPts + extraPts;
    parts = { spirit: spiritPts, skillLevels: levelPts, minions: dmgPts + extraPts };
  } else {
    // Weights are normalised so the playstyle's strongest caster stat counts in full.
    const norm = Math.max(w.spellDamage, w.plusSkillLevels, w.castSpeed, 0.01);
    // Typical increased spell damage of a good weapon at this level: about one prefix of the best
    // tier for the level. Staves roll about twice a wand's values.
    const dmgRef = (isStaff ? 2 : 1) * (25 + level * 1.2);
    const incDmg = stats.spellDamagePct + typedSpellDamagePct(stats, profile) * 0.75;
    // 1.0 "more" prefix values are not final: provisional reference, kept separate from increased.
    const moreRef = (isStaff ? 20 : 12) + level * 0.25;
    const dmgPts =
      Math.min(46, (34 * incDmg) / dmgRef + (34 * stats.moreSpellDamagePct) / moreRef) * (w.spellDamage / norm);
    // Staves roll the most skill levels (1.0: up to +4 to all spells, +5 to one spell tag, as prefixes),
    // so their cap leaves room for a +5 roll to score above a +4 at every level.
    const levelPts = Math.min(isStaff ? 48 : 32, (24 * relevantLevels) / levelRef) * (w.plusSkillLevels / norm);
    const castPts = Math.min(16, (12 * stats.castSpeedPct) / 22) * (w.castSpeed / norm);
    const critPts = Math.min(8, ((stats.critChancePct + relevantCritBonusPct(stats, profile)) / 60) * 8 * w.crit);
    const manaPts = Math.min(6, (stats.totalMana / (40 + level * 1.5)) * 6 * w.mana);
    // On-kill recovery applies to spells; attack leech and on-hit-with-attacks do not.
    const sustainPts = Math.min(
      4,
      stats.lifeOnKill * 0.15 * w.lifeRecovery + stats.manaOnKill * 0.15 * w.manaRecovery
    );
    const spiritPts = stats.effectiveSpirit > 0 ? Math.min(10, (stats.effectiveSpirit / 100) * 10 * w.spirit) : 0;
    score = dmgPts + levelPts + castPts + critPts + manaPts + sustainPts + spiritPts;
    parts = {
      damage: dmgPts,
      skillLevels: levelPts,
      speed: castPts,
      crit: critPts,
      utility: manaPts + sustainPts,
      spirit: spiritPts,
    };
  }

  return { score, parts, benchmarkLabel: `Caster/minion weapon at Lv.${level}` };
}

/** Throw-only traps have no DPS line: cooldown recovery, trap levels, speed and crit. */
function scoreTrap(ctx: ScorerContext): ScorerResult {
  const { item, w, relevantLevels } = ctx;
  const cdr = sumMods(item, /(\d+)%\s+increased Cooldown Recovery Rate/i);
  const speed = sumMods(item, /(\d+)%\s+increased (?:Trap Throwing|Attack) Speed/i);
  const critBase = item.properties.critChance ?? 0;
  const parts: ScoreParts = {
    damage: 25 + Math.min(20, cdr),
    skillLevels: Math.min(32, 16 * relevantLevels),
    speed: Math.min(15, speed * 0.75),
    crit: Math.min(10, Math.max(0, critBase - 5) * 1.6 * w.crit),
  };
  const score =
    25 +
    Math.min(20, cdr) +
    Math.min(32, 16 * relevantLevels) +
    Math.min(15, speed * 0.75) +
    Math.min(10, Math.max(0, critBase - 5) * 1.6 * w.crit);
  return { score, parts, benchmarkLabel: `Trap utility at Lv.${ctx.level}` };
}

function scoreAttackWeapon(ctx: ScorerContext): ScorerResult & { dpsRatio: number; expectedDps: number } {
  const { item, stats, profile, w, level, weaponLevel, relevantLevels } = ctx;
  const family = weaponFamily(item);
  const expectedDps = expectedWeaponDps(weaponLevel, family);
  const weightedDps =
    stats.pDps * Math.max(0.2, w.pDps) + stats.eDps * Math.max(0.2, w.eDps) + stats.cDps * Math.max(0.15, w.cDps);
  // Normalise against the primary weight so pure phys and hybrid builds score fairly.
  const effectiveDps = weightedDps / Math.max(w.pDps, w.eDps, 0.8);
  const dpsRatio = effectiveDps / expectedDps;

  // 1.0x the benchmark is 64 points, capped at 82.
  const dpsScore = clamp(dpsRatio * 64, 0, 82);
  const lvlBonus = Math.min(24, relevantLevels * 7.5 * w.plusSkillLevels);
  const speedBonus = Math.min(7, (stats.attackSpeedPct / 20) * 6 * w.attackSpeed);
  // Displayed weapon crit counts once (DPS above does not include crit).
  const displayedCrit = item.properties.critChance ?? 0;
  const critBonus =
    Math.min(10, Math.max(0, displayedCrit - 5) * 1.6 * w.crit) +
    Math.min(6, (stats.critChancePct + relevantCritBonusPct(stats, profile)) * 0.1 * w.crit);
  // Attack-weapon sustain: attack leech/on-hit only when the build scales attacks; on-kill always applies.
  const attackLifeSustain = scalesAttacks(profile) ? stats.lifeLeechPct * 1.2 + stats.lifeOnHit * 0.5 : 0;
  const attackManaSustain = scalesAttacks(profile) ? stats.manaLeechPct * 0.9 + stats.manaOnHit * 0.4 : 0;
  const sustainBonus = Math.min(
    5,
    (attackLifeSustain + stats.lifeOnKill * 0.15) * w.lifeRecovery +
      (attackManaSustain + stats.manaOnKill * 0.12) * w.manaRecovery
  );
  // Same flat accuracy scaling used on non-weapon attack gear.
  const accuracyBonus = Math.min(6, (stats.accuracy / (80 + level * 6)) * 5);
  // Non-local increased / gain-as-extra damage on attack weapons (local phys % is already in pDPS).
  const globalDmgBonus = Math.min(
    12,
    (stats.physicalDamagePct * w.pDps + stats.elementalDamagePct * w.eDps + stats.chaosDamagePct * w.cDps) * 0.18
  );
  const arrowBonus = family === 'bow' && usesProjectiles(profile) ? Math.min(14, stats.extraArrows * 11) : 0;
  const ailmentBonus = Math.min(10, stats.ailmentDamagePct * 0.18 * Math.max(w.pDps, w.cDps));
  const trapBonus = Math.min(14, stats.trapAndCooldownPct * 0.25);
  // Minion damage on an attack weapon (e.g. a talisman implicit), on the caster-weapon scale.
  const minionBonus = Math.min(24, (24 * stats.minionDamagePct) / (40 + level * 0.9)) * w.minionDamage;

  const score =
    dpsScore +
    lvlBonus +
    speedBonus +
    critBonus +
    arrowBonus +
    ailmentBonus +
    trapBonus +
    accuracyBonus +
    globalDmgBonus +
    sustainBonus +
    minionBonus;
  const parts: ScoreParts = {
    damage: dpsScore + arrowBonus + ailmentBonus + trapBonus + accuracyBonus + globalDmgBonus,
    skillLevels: lvlBonus,
    speed: speedBonus,
    crit: critBonus,
    minions: minionBonus,
    utility: sustainBonus,
  };

  if (arrowBonus >= 10) {
    ctx.callouts.push({
      severity: 'good',
      title: `Extra Arrows (+${Math.round(stats.extraArrows * 100) / 100} per attack)`,
      detail: 'Extra arrows multiply clear speed and single-target overlap on Bow builds.',
    });
  }
  if (displayedCrit >= 9 && w.crit >= 0.5 && item.rarity !== 'Unique') {
    ctx.callouts.push({
      severity: 'good',
      title: `High Crit Weapon (${displayedCrit.toFixed(1)}%)`,
      detail: 'High base weapon crit is valuable now that the passive tree offers less crit.',
    });
  }
  if (dpsRatio >= 1.25) {
    ctx.callouts.push({
      severity: 'gem',
      title: `High DPS for Lv.${weaponLevel}`,
      detail: `${stats.totalDps} DPS vs ~${Math.round(expectedDps)} typical at this level.`,
    });
  } else if (dpsRatio < 0.65 && item.rarity === 'Rare') {
    ctx.callouts.push({
      severity: 'trap',
      title: 'Lots of Mods, Low Weapon DPS',
      detail: `Only ${stats.totalDps} DPS vs ~${Math.round(expectedDps)} typical at Lv.${weaponLevel}.`,
    });
  }

  const burst = family === 'crossbow' ? ' burst' : '';
  return {
    score,
    parts,
    dpsRatio,
    expectedDps,
    benchmarkLabel: `${stats.totalDps}${burst} DPS vs ~${Math.round(expectedDps)} typical (Lv.${weaponLevel})`,
  };
}

/** Armour, jewellery and offhands: life, resistances, defences, slot specials, offence. */
function scoreDefensive(
  ctx: ScorerContext,
  ascMod: ReturnType<typeof resolveEffectiveWeights>['modifier'],
  isCasterProfile: boolean
): ScorerResult & { noSpeedBoots: boolean } {
  const { item, stats, profile, priorities, w, level, relevantLevels, callouts } = ctx;
  const isQuiver = normalizeClass(item.itemClass) === 'quivers';
  const isBoots = item.slot === 'boots';
  const survMult = priorities.prioritizeSurvivability ? 1.2 : 1.0;

  // Life and resistances against per-level budgets; boots weigh them at 0.72.
  const lifeBudget = interpolate(level, LIFE_BUDGET) * (item.slot === 'ring' || item.slot === 'amulet' ? 0.8 : 1);
  const resBudget = interpolate(level, SINGLE_RES_BUDGET);
  const effectiveLife =
    stats.totalLife + (ascMod?.bodyEsAsLife && item.slot === 'body' ? item.properties.energyShield : 0);

  // A "Need right now" resistance counts in full at any level.
  const resNow = interpolate(level, RES_IMPORTANCE);
  const fireW = (priorities.needFireRes ? 1.65 : resNow) * (ascMod?.fireResMultiplier ?? 1.0);
  const coldW = priorities.needColdRes ? 1.65 : resNow;
  const lightW = priorities.needLightningRes ? 1.65 : resNow;
  const chaosW = (priorities.needChaosRes ? 1.8 : ascMod?.highlightChaosRes ? 1.5 : 0.8) * w.chaosRes;
  const weightedRes =
    stats.fireRes * fireW + stats.coldRes * coldW + stats.lightningRes * lightW + stats.chaosRes * chaosW;

  const neutralMult = isBoots ? 0.72 : 1.0;
  const lifeScore = Math.min(32, (29 * effectiveLife) / lifeBudget) * w.life * survMult * neutralMult;
  const resScore = Math.min(45, (20 * weightedRes) / resBudget) * w.elementalRes * survMult * neutralMult;

  // Base defences on armour, or global flat/% defences on non-armour items (never double-counted).
  let defScore = 0;
  const maxDefWeight = Math.max(w.armour, w.evasion, w.energyShield, 0.5);
  if (item.isArmour) {
    const weightedDef =
      item.properties.armour * w.armour +
      item.properties.evasion * w.evasion +
      item.properties.energyShield * 2.2 * w.energyShield;
    defScore = Math.min(16, (weightedDef / maxDefWeight / expectedDefenseForLevel(level, item.slot)) * 12);
    if (stats.blockChance >= 20) defScore += Math.min(12, (stats.blockChance / 35) * 10);
  } else {
    const weightedFlatDef =
      stats.flatArmour * w.armour +
      stats.flatEvasion * w.evasion +
      stats.flatEnergyShield * 2.2 * w.energyShield;
    const flatDefPts =
      weightedFlatDef > 0
        ? Math.min(12, (weightedFlatDef / maxDefWeight / expectedDefenseForLevel(level, item.slot)) * 12)
        : 0;
    // Global % defences on jewellery scale worn armour; modest cap of 8 (~50% T1 roll).
    const weightedPctDef =
      stats.armourPct * w.armour + stats.evasionPct * w.evasion + stats.energyShieldPct * w.energyShield;
    const pctDefPts = weightedPctDef > 0 ? Math.min(8, (weightedPctDef / maxDefWeight) * 0.16) : 0;
    defScore = Math.min(16, flatDefPts + pctDefPts);
  }

  let slotBonus = 0;
  let speedPts = 0;
  let slotLevelPts = 0;
  let spiritPts = 0;
  const noSpeedBoots = isBoots && stats.movementSpeed <= 0;
  if (isBoots) {
    const msMult = w.movementSpeed * (priorities.prioritizeMovementSpeed ? 1.2 : 1.0);
    speedPts = interpolate(stats.movementSpeed, BOOT_SPEED_POINTS) * msMult;
    slotBonus += speedPts;
    if (stats.movementSpeed >= 25) {
      callouts.push({
        severity: 'gem',
        title: `Fast Boots (${stats.movementSpeed}% Movement Speed)`,
        detail: 'High movement speed dramatically speeds up campaign clearing and dodging.',
      });
    } else if (noSpeedBoots) {
      callouts.push({
        severity: 'trap',
        title: 'No Movement Speed on Boots',
        detail: 'Boots without Movement Speed feel sluggish — wear them only if you badly need the life or resistances.',
      });
    }
  }

  if ((item.slot === 'amulet' || item.slot === 'helmet' || item.slot === 'offhand') && !isQuiver) {
    if (relevantLevels > 0) {
      slotLevelPts = Math.min(28, relevantLevels * 15 * w.plusSkillLevels);
      slotBonus += slotLevelPts;
      callouts.push({
        severity: 'gem',
        title: `+${relevantLevels} Skill Levels on ${item.itemClass}`,
        detail: 'Skill levels outside your main weapon are rare and a big damage boost.',
      });
    }
  }

  if (stats.effectiveSpirit > 0) {
    spiritPts = Math.min(22, (stats.effectiveSpirit / 35) * 14 * w.spirit);
    slotBonus += spiritPts;
    if (stats.flatSpirit >= 30) {
      callouts.push({
        severity: 'good',
        title: `+${stats.flatSpirit} Spirit`,
        detail: 'Extra Spirit unlocks another aura, minion or persistent buff.',
      });
    }
  }

  if (item.slot === 'belt' && (item.properties.charmSlots ?? 0) > 1) {
    slotBonus += Math.min(6, ((item.properties.charmSlots ?? 1) - 1) * 3);
  }

  const attackWeight = Math.max(w.pDps, w.eDps, w.cDps);
  const ailmentScore = Math.min(14, stats.ailmentDamagePct * 0.25 * Math.max(w.cDps, w.pDps, w.spellDamage * 0.6));
  // Foci roll weapon-sized spell damage and no Life, so their spell damage is measured against the
  // one-hand caster reference (a smaller budget than a wand's), with the caster weights normalised.
  const isFocus = ['foci', 'focuses'].includes(normalizeClass(item.itemClass));
  const casterNorm = isFocus ? Math.max(w.spellDamage, w.castSpeed, w.plusSkillLevels, 0.01) : 1;
  const incSpellDmg = stats.spellDamagePct + (isFocus ? typedSpellDamagePct(stats, profile) * 0.75 : 0);
  const dt = damageTypeOf(profile);
  const spellEleW = dt === 'elemental' || dt === 'physical_elemental' ? w.spellDamage : 0;
  const spellChaosW = dt === 'chaos' ? w.spellDamage : 0;
  const spellPhysW = dt === 'physical' || dt === 'physical_elemental' ? w.spellDamage : 0;
  const spellDmgScore = isFocus
    ? Math.min(30, (26 * incSpellDmg) / (25 + level * 1.1)) * (w.spellDamage / casterNorm)
    : Math.min(
        18,
        stats.spellDamagePct * 0.25 * w.spellDamage +
          stats.elementalDamagePct * 0.25 * Math.max(spellEleW, w.eDps * 0.5) +
          stats.chaosDamagePct * 0.25 * Math.max(spellChaosW, w.cDps * 0.5) +
          stats.physicalDamagePct * 0.25 * Math.max(spellPhysW, w.pDps * 0.5) +
          stats.spellPhysicalDamagePct * 0.25 * spellPhysW
      );
  const castSpeedScore = Math.min(12, stats.castSpeedPct * 0.7 * (w.castSpeed / casterNorm));
  const casterScore = spellDmgScore + Math.min(14, stats.moreSpellDamagePct * 0.5 * w.spellDamage) + castSpeedScore;
  const minionScore = Math.min(10, (stats.minionDamagePct * 0.25 + stats.minionSpeedPct * 0.3) * w.minionDamage);
  const critScore = Math.min(12, (stats.critChancePct + relevantCritBonusPct(stats, profile)) * 0.22 * w.crit);

  let offDmgScore: number;
  // Offence split for comparisons: minions, crit and attack speed have their own factors.
  let offSplit: ScoreParts;
  if (isQuiver) {
    // Quivers: flat and bow damage against per-level references, expected arrows counted once.
    const flatRef = interpolate(level, QUIVER_FLAT);
    const bowRef = interpolate(level, QUIVER_BOW_DMG);
    const projectileLevels = resolveSkillLevels(stats.skillLevelMods, [{ delivery: 'attack', projectile: true }], getSkillFocus(profile).elements);
    const quiverMult = attackWeight / Math.max(attackWeight, 0.8);
    const quiverLevelPts = Math.min(20, 14 * projectileLevels);
    const quiverSpeedPts = Math.min(12, 0.8 * stats.attackSpeedPct);
    offDmgScore =
      (Math.min(45, (38 * stats.flatAddedAttackDmg) / flatRef) +
        Math.min(26, (24 * stats.bowAndProjDamagePct) / bowRef) +
        Math.min(6, (6 * stats.accuracy) / (20 + level)) +
        quiverLevelPts +
        quiverSpeedPts +
        Math.min(14, 11 * stats.extraArrows)) *
        quiverMult +
      critScore +
      ailmentScore;
    offSplit = {
      damage: offDmgScore - critScore - (quiverLevelPts + quiverSpeedPts) * quiverMult,
      skillLevels: quiverLevelPts * quiverMult,
      speed: quiverSpeedPts * quiverMult,
      crit: critScore,
    };
    if (stats.flatAddedAttackDmg >= flatRef * 0.8) {
      callouts.push({
        severity: 'good',
        title: `Strong Flat Attack Quiver (+${stats.flatAddedAttackDmg} per hit)`,
        detail: 'Flat attack damage on a quiver scales with every bow attack.',
      });
    }
  } else {
    // Gloves, rings and amulets roll smaller flat attack damage than weapons.
    const smallSlot = item.slot === 'gloves' || item.slot === 'ring' || item.slot === 'amulet';
    const flatAttackBench = (4 + level * 0.45) * (smallSlot ? 0.6 : 1);
    const flatAttackScore =
      !isCasterProfile && stats.flatAddedAttackDmg > 0
        ? Math.min(30, (stats.flatAddedAttackDmg / flatAttackBench) * 22 * attackWeight)
        : 0;
    const projScore =
      !isCasterProfile && usesProjectiles(profile) ? Math.min(24, stats.bowAndProjDamagePct * 0.48 * attackWeight) : 0;
    const attackDmgScore = !isCasterProfile ? Math.min(12, stats.attackDamagePct * 0.3 * attackWeight) : 0;
    const accuracyScore = !isCasterProfile ? Math.min(6, (stats.accuracy / (80 + level * 6)) * 5) : 0;
    offDmgScore =
      flatAttackScore +
      projScore +
      attackDmgScore +
      accuracyScore +
      ailmentScore +
      Math.min(14, stats.trapAndCooldownPct * 0.28) +
      casterScore +
      Math.min(14, stats.attackSpeedPct * 0.75 * w.attackSpeed) +
      minionScore +
      critScore;
    const attackSpeedScore = Math.min(14, stats.attackSpeedPct * 0.75 * w.attackSpeed);
    offSplit = {
      damage: offDmgScore - attackSpeedScore - castSpeedScore - minionScore - critScore,
      speed: attackSpeedScore + castSpeedScore,
      minions: minionScore,
      crit: critScore,
    };
  }

  const attrCap = ascMod?.highlightAttributes ? 15 : 8;
  const attrMult = ascMod?.highlightAttributes ? 10 : 6;
  // Equal attribute weights keep the pre-split order of operations, so no existing score moves by rounding.
  const sameAttrWeight = w.strength === w.dexterity && w.dexterity === w.intelligence;
  const attrScore = Math.min(
    attrCap,
    sameAttrWeight
      ? (stats.totalAttributes / 30) * attrMult * w.strength
      : ((stats.strength * w.strength + stats.dexterity * w.dexterity + stats.intelligence * w.intelligence) / 30) *
          attrMult
  );
  const manaScore = Math.min(
    ascMod?.highlightMana ? 12 : 6,
    ((stats.totalMana / (40 + level * 1.5)) * 6 + stats.manaRegenPct * 0.1) * w.mana
  );
  // Attack-only leech and on-hit recovery do not score for spell/minion builds.
  const attackLifeSustain = !isCasterProfile ? stats.lifeLeechPct * 1.5 + stats.lifeOnHit * 0.8 : 0;
  const attackManaSustain = !isCasterProfile ? stats.manaLeechPct * 1.0 + stats.manaOnHit * 0.6 : 0;
  // Regeneration as a share of a typical Life pool at this level: 1% of it a second scores 5.25.
  const regenPctOfLife = (stats.lifeRegen / interpolate(level, EXPECTED_LIFE_POOL)) * 100 + stats.lifeRegenPct;
  const regenPts = regenPctOfLife * 5.25 * interpolate(level, EARLY_REGEN_BOOST);
  const sustainScore = Math.min(
    8,
    (regenPts + stats.lifeOnKill * 0.25 + attackLifeSustain) * w.lifeRecovery +
      (stats.manaRegenPct * 0.12 + stats.manaOnKill * 0.2 + attackManaSustain) * w.manaRecovery
  );

  const score = lifeScore + resScore + defScore + slotBonus + offDmgScore + attrScore + manaScore + sustainScore;
  const parts: ScoreParts = {
    ...offSplit,
    life: lifeScore,
    resistances: resScore,
    defences: defScore,
    movementSpeed: speedPts,
    skillLevels: slotLevelPts + (offSplit.skillLevels ?? 0),
    spirit: spiritPts,
    utility: slotBonus - speedPts - slotLevelPts - spiritPts + attrScore + manaScore + sustainScore,
  };

  if (ascMod) {
    if (ascMod.fireResMultiplier && stats.fireRes >= 20) {
      callouts.push({
        severity: 'good',
        title: `${ascMod.ascendancy} Synergy (+${stats.fireRes}% Fire Res)`,
        detail: `Fire Resistance is weighted ${ascMod.fireResMultiplier}× for your ascendancy.`,
      });
    }
    if (ascMod.highlightNormalBody && item.slot === 'body' && item.rarity === 'Normal') {
      callouts.push({
        severity: 'craft',
        title: `${ascMod.ascendancy} — Normal Body Base`,
        detail: 'Eligible for your ascendancy’s normal body armour traits.',
      });
    }
    if (ascMod.bodyEsAsLife && item.slot === 'body' && item.properties.energyShield >= 45) {
      callouts.push({
        severity: 'gem',
        title: `${ascMod.ascendancy} Synergy (+${item.properties.energyShield} Body ES → Life)`,
        detail: 'Energy Shield on your Body Armour counts toward your effective Life.',
      });
    }
    if (ascMod.highlightChaosRes && stats.chaosRes >= 15) {
      callouts.push({
        severity: 'good',
        title: `${ascMod.ascendancy} (+${stats.chaosRes}% Chaos Res)`,
        detail: 'Chaos Resistance is a high-value defensive layer for your ascendancy.',
      });
    }
    if (ascMod.highlightMana && (stats.totalMana >= 40 || stats.manaRegenPct >= 30)) {
      callouts.push({
        severity: 'good',
        title: `${ascMod.ascendancy} Mana Scaling`,
        detail: 'Mana and Mana Regeneration support your ascendancy’s scaling.',
      });
    }
    if (ascMod.highlightAttributes && stats.totalAttributes >= 25) {
      callouts.push({
        severity: 'good',
        title: `${ascMod.ascendancy} Attribute Value (+${stats.totalAttributes} Attributes)`,
        detail: 'Attributes are prioritised for your ascendancy.',
      });
    }
    if (ascMod.highlightSpirit && stats.flatSpirit >= 25) {
      callouts.push({
        severity: 'good',
        title: `${ascMod.ascendancy} Spirit Value (+${stats.flatSpirit} Spirit)`,
        detail: 'Extra Spirit unlocks stronger reservations, minions or companions.',
      });
    }
  }

  if (stats.totalElementalRes >= resBudget * 3) {
    callouts.push({
      severity: 'good',
      title: `High Resistances (${stats.totalElementalRes}% total)`,
      detail: 'Covers several resistances at once, freeing your other gear for damage.',
    });
  }

  return { score, parts, noSpeedBoots, benchmarkLabel: `Benchmarked for Lv.${level}` };
}

// ---------------------------------------------------------------------------------------------
// Per-mod breakdown labels
// ---------------------------------------------------------------------------------------------

function describeMod(
  text: string,
  item: ParsedItem,
  profile: BuildProfile,
  w: StatWeights,
  isCasterProfile: boolean
): Pick<ModContribution, 'impact' | 'reason' | 'score'> {
  const t = text.toLowerCase();
  const attackW = Math.max(w.pDps, w.eDps, w.cDps);
  const wantsProj = usesProjectiles(profile) && !isCasterProfile;

  if (/^(?:your\s+)?minions?\b|^allies in your presence\b|^companions?\b/.test(t)) {
    if (t.includes('to level of all')) {
      const relevant = modMatchesSkillTags(text, profile);
      return relevant
        ? { impact: 'high', reason: 'Skill levels for your minions', score: 25 }
        : { impact: 'low', reason: 'Only helps minion builds', score: 0 };
    }
    return w.minionDamage >= 0.5
      ? { impact: 'high', reason: 'Buffs your minions and allies', score: 16 }
      : { impact: 'low', reason: 'Buffs minions/allies, not you', score: 0 };
  }
  if (t.includes('to level of all')) {
    const relevant = modMatchesSkillTags(text, profile);
    return relevant
      ? { impact: 'high', reason: 'Skill levels for your main skills', score: 25 }
      : { impact: 'low', reason: 'Levels skills your build does not use', score: 2 };
  }
  if (t.includes('reduced attribute requirements')) {
    return { impact: 'low', reason: 'Utility — lowers attribute requirements', score: 0 };
  }
  if (/\breduced\b|^-\d|\bless\b/.test(t) && !t.includes('reduced charges used') && !t.includes('cooldown')) {
    return { impact: 'low', reason: 'Drawback', score: 0 };
  }
  if (t.includes('movement speed')) return { impact: 'high', reason: 'Top-priority leveling stat', score: 20 };
  if (t.includes('to maximum life')) return { impact: 'high', reason: 'Core survivability pool', score: 16 };
  const recoveryWeightFor = (line: string) =>
    line.includes('mana') && !line.includes('life')
      ? w.manaRecovery
      : line.includes('life') && !line.includes('mana')
        ? w.lifeRecovery
        : Math.max(w.lifeRecovery, w.manaRecovery);
  if (/life regeneration per second|regenerate \d+(?:\.\d+)?%?(?: of maximum)? life per second/.test(t)) {
    return w.lifeRecovery >= 0.4
      ? { impact: 'medium', reason: 'Steady Life regeneration', score: 8 }
      : { impact: 'low', reason: 'Minor Life regeneration', score: 3 };
  }
  const leech = parseLeechMod(text);
  if (leech) {
    if (item.isCasterWeapon || isCasterProfile) {
      return { impact: 'low', reason: 'Attack leech — not used by spell/minion builds', score: 0 };
    }
    const leechW = leech.resource === 'life' ? w.lifeRecovery : w.manaRecovery;
    return leechW >= 0.4
      ? {
          impact: 'medium',
          reason: leech.resource === 'life' ? 'Life leech sustain from attacks' : 'Mana leech sustain from attacks',
          score: 9,
        }
      : { impact: 'low', reason: 'Minor leech sustain', score: 3 };
  }
  if (t.includes('leech')) {
    return { impact: 'neutral', reason: 'Leech utility (not directly scored)', score: 0 };
  }
  if (t.includes('per enemy hit')) {
    if (item.isCasterWeapon || isCasterProfile) {
      return { impact: 'low', reason: 'Attack recovery on hit — not used by spell/minion builds', score: 0 };
    }
    return recoveryWeightFor(t) >= 0.4
      ? { impact: 'medium', reason: 'Recovery per enemy hit with attacks', score: 8 }
      : { impact: 'low', reason: 'Minor recovery on hit', score: 3 };
  }
  if (t.includes('per enemy killed')) {
    return recoveryWeightFor(t) >= 0.4
      ? { impact: 'medium', reason: 'Recovery on kill while clearing', score: 7 }
      : { impact: 'low', reason: 'Minor recovery on kill', score: 3 };
  }
  if (t.includes('resistance')) return { impact: 'high', reason: 'Helps reach resistance caps', score: 15 };
  if (t.includes('spirit')) {
    return w.spirit >= 0.6
      ? { impact: 'high', reason: 'Unlocks extra persistent buffs or minions', score: 20 }
      : { impact: 'medium', reason: 'Unlocks extra persistent buffs', score: 10 };
  }
  if (t.includes('gain') && t.includes('as extra')) {
    const dt = damageTypeOf(profile);
    if (t.includes('extra chaos')) {
      return w.cDps >= 0.5 || (w.spellDamage >= 0.5 && dt === 'chaos')
        ? { impact: 'high', reason: 'Extra chaos damage — very strong', score: 18 }
        : { impact: 'low', reason: 'Extra chaos damage your build barely scales', score: 2 };
    }
    if (t.includes('extra physical')) {
      return w.pDps >= 0.6 || (w.spellDamage >= 0.5 && (dt === 'physical' || dt === 'physical_elemental'))
        ? { impact: 'high', reason: 'Extra physical damage — very strong', score: 18 }
        : { impact: 'low', reason: 'Extra physical damage your build barely scales', score: 2 };
    }
    if (/extra (?:fire|cold|lightning)/.test(t)) {
      return w.eDps >= 0.5 || (w.spellDamage >= 0.5 && (dt === 'elemental' || dt === 'physical_elemental'))
        ? { impact: 'high', reason: 'Extra elemental damage — very strong', score: 18 }
        : { impact: 'low', reason: 'Extra elemental damage your build barely scales', score: 2 };
    }
    return { impact: 'high', reason: 'Extra damage of another type — very strong', score: 18 };
  }
  if (t.includes('adds') && t.includes('damage to attacks')) {
    return attackW >= 0.5 && !isCasterProfile
      ? { impact: 'high', reason: 'Flat damage for every attack', score: 18 }
      : { impact: 'low', reason: 'Attack-only flat damage', score: 1 };
  }
  if (t.includes('additional arrow') || t.includes('additional projectile')) {
    return wantsProj
      ? { impact: 'high', reason: 'Extra projectiles multiply clear and hit coverage', score: 18 }
      : { impact: 'low', reason: 'Projectile mod your build does not use', score: 1 };
  }
  if (/bow skills|projectile speed|projectile damage|chain|pierce|fork/.test(t)) {
    return wantsProj
      ? { impact: 'high', reason: 'Scales bow and projectile attacks', score: 16 }
      : { impact: 'low', reason: 'Projectile mod your build does not use', score: 1 };
  }
  if (t.includes('trap') || t.includes('cooldown recovery')) {
    return { impact: 'medium', reason: 'Scales traps and cooldown skills', score: 12 };
  }
  if (/poison|bleed|ailment|ignite/.test(t)) {
    return w.cDps >= 0.5 || w.pDps >= 0.6
      ? { impact: 'medium', reason: 'Boosts damage over time from ailments', score: 11 }
      : { impact: 'low', reason: 'Ailment damage your build barely uses', score: 3 };
  }
  if (t.includes('more') && /spell|fire|cold|lightning|chaos|elemental/.test(t) && t.includes('damage')) {
    return w.spellDamage >= 0.5
      ? { impact: 'high', reason: 'Multiplies spell damage', score: 20 }
      : { impact: 'low', reason: 'Not used by attack builds', score: 1 };
  }
  if (t.includes('attack and cast speed')) {
    return w.attackSpeed >= 0.5 || w.castSpeed >= 0.5
      ? { impact: 'high', reason: 'Faster attacks and spell casts', score: 15 }
      : { impact: 'low', reason: 'Minor attack and cast speed', score: 3 };
  }
  if (t.includes('critical')) {
    if ((t.includes('critical spell') || /\bfor spells\b/.test(t)) && !scalesSpells(profile)) {
      return { impact: 'low', reason: 'Spell crit — not used by attack/minion builds', score: 0 };
    }
    if (/\bfor attack/.test(t) && isCasterProfile) {
      return { impact: 'low', reason: 'Attack crit — not used by spell/minion builds', score: 0 };
    }
    return w.crit >= 0.5
      ? { impact: 'medium', reason: 'Scales critical hits', score: 10 }
      : { impact: 'low', reason: 'Crit your build barely uses', score: 3 };
  }
  if (t.includes('spell physical damage')) {
    const dt = damageTypeOf(profile);
    return w.spellDamage >= 0.5 && (dt === 'physical' || dt === 'physical_elemental')
      ? { impact: 'high', reason: 'Scales physical spell damage', score: 16 }
      : { impact: 'low', reason: 'Only helps physical spell builds', score: 1 };
  }
  if (t.includes('increased spell damage') || t.includes('cast speed')) {
    return w.spellDamage >= 0.5 || w.castSpeed >= 0.5
      ? { impact: 'high', reason: 'Core caster damage', score: 16 }
      : { impact: 'low', reason: 'Not used by attack builds', score: 1 };
  }
  if (t.includes('with attacks') || t.includes('attack damage')) {
    return attackW >= 0.5 && !isCasterProfile
      ? { impact: 'medium', reason: 'Scales attack damage', score: 10 }
      : { impact: 'low', reason: 'Attack-only damage', score: 1 };
  }
  if (t.includes('physical damage')) {
    const local = item.isWeapon && !item.isCasterWeapon && !t.includes('with ') && !t.includes('while ');
    const dt = damageTypeOf(profile);
    const scalesPhys =
      w.pDps >= 0.6 || (w.spellDamage >= 0.5 && (dt === 'physical' || dt === 'physical_elemental'));
    return scalesPhys
      ? { impact: 'high', reason: local ? 'Raises this weapon’s physical damage' : 'Scales physical damage', score: 18 }
      : { impact: 'low', reason: 'Low value for non-physical builds', score: 2 };
  }
  if (/(fire|cold|lightning) damage/.test(t)) {
    if (item.isWeapon && !item.isCasterWeapon && t.includes('adds')) {
      return w.eDps >= 0.5
        ? { impact: 'high', reason: 'Raises this weapon’s elemental damage', score: 16 }
        : { impact: 'medium', reason: 'Adds weapon damage', score: 8 };
    }
    return w.eDps >= 0.5 || w.spellDamage >= 0.5
      ? { impact: 'medium', reason: 'Scales elemental damage', score: 10 }
      : { impact: 'low', reason: 'Elemental damage your build barely uses', score: 2 };
  }
  if (t.includes('chaos damage')) {
    return w.cDps >= 0.5 || damageTypeOf(profile) === 'chaos'
      ? { impact: 'high', reason: 'Scales chaos damage', score: 14 }
      : { impact: 'low', reason: 'Chaos damage your build barely uses', score: 2 };
  }
  if (t.includes('attack speed')) {
    return w.attackSpeed >= 0.5
      ? { impact: 'high', reason: 'More attacks per second', score: 14 }
      : { impact: 'low', reason: 'Little value for casters', score: 1 };
  }
  if (t.includes('accuracy rating')) {
    return !isCasterProfile && !item.isCasterWeapon
      ? { impact: 'medium', reason: 'Improves attack hit chance', score: 7 }
      : { impact: 'low', reason: 'Attack accuracy — not used by spells', score: 0 };
  }
  if (/stun|armour break|area of effect/.test(t)) {
    return { impact: 'low', reason: 'Situational utility', score: 3 };
  }
  if ((/armour|evasion|energy shield|global defences/.test(t)) && !/\b(?:recharge|recovery|delay)\b/.test(t)) {
    const relevant =
      t.includes('global defences') ||
      (t.includes('armour') && w.armour >= 0.5) ||
      (t.includes('evasion') && w.evasion >= 0.5) ||
      (t.includes('energy shield') && w.energyShield >= 0.5);
    return relevant
      ? { impact: 'medium', reason: 'Defences of your type', score: 9 }
      : { impact: 'low', reason: 'Defence type your build does not stack', score: 3 };
  }
  if (t.includes('maximum mana') || t.includes('mana regeneration')) {
    return w.mana >= 0.5
      ? { impact: 'medium', reason: 'Mana for your skills', score: 8 }
      : { impact: 'low', reason: 'Some mana sustain', score: 3 };
  }
  if (/strength|dexterity|intelligence|all attributes/.test(t)) {
    return { impact: 'medium', reason: 'Helps meet gem and gear requirements', score: 7 };
  }
  if (t.includes('rarity of items')) return { impact: 'medium', reason: 'Finds better loot', score: 6 };
  if (t.startsWith('grants skill:')) return { impact: 'neutral', reason: 'Skill that comes with the base', score: 0 };
  if (t.includes('light radius') || t.includes('thorns')) {
    return { impact: 'low', reason: 'Filler modifier', score: 0 };
  }
  return UNLABELLED_MOD;
}

/** describeMod's answer for a line none of its rules knows. */
const UNLABELLED_MOD = { impact: 'neutral', reason: 'Situational / minor utility', score: 0 } as const;

/**
 * Whether nothing in the scoring reads this line: no label rule knows it, and on its own it adds
 * nothing to the item's stats. After a game patch, these are the lines whose wording changed.
 */
function isUnreadMod(item: ParsedItem, mod: ParsedItem['mods'][number], label: object): boolean {
  // A unique's special lines are its mechanics, judged by the unique evaluation, not stat lines.
  if (label !== UNLABELLED_MOD || item.rarity === 'Unique') return false;
  const alone = calculateDerivedStats({ ...item, mods: [mod] });
  const none = calculateDerivedStats({ ...item, mods: [] });
  return (Object.keys(alone) as (keyof DerivedStats)[]).every(
    (k) => AFFIX_ACCOUNTING.has(k) || JSON.stringify(alone[k]) === JSON.stringify(none[k])
  );
}

/** Derived fields that count lines and sockets rather than read what a line says. */
const AFFIX_ACCOUNTING = new Set<keyof DerivedStats>([
  'openPrefixes',
  'openSuffixes',
  'estimatedOpenAffixes',
  'explicitCount',
  'maxExplicitAffixes',
  'emptySockets',
]);

// ---------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------

export function evaluateItem(
  item: ParsedItem,
  profile: BuildProfile,
  priorities: LevelingPriorities,
  ascendancy?: string,
  ascendancyOverrides?: AscendancyOverrideMap,
  options: EvaluateOptions = {}
): ItemEvaluation {
  const stats = calculateDerivedStats(item);
  if (!item.isGradable) return ungradedEvaluation(item, stats, profile, 'unsupported');
  if (item.unidentified) return ungradedEvaluation(item, stats, profile, 'unidentified');

  const weaponLevel = clamp(options.benchmarkLevel ?? benchmarkLevelFor(item, priorities.characterLevel), 1, WEAPON_LEVEL_CAP);
  const level = Math.min(weaponLevel, GEAR_LEVEL_CAP);

  if (item.slot === 'jewel') {
    return evaluateJewel(item, stats, profile, priorities, level, ascendancy, ascendancyOverrides);
  }
  if (item.slot === 'flask') return evaluateFlask(item, stats, profile, priorities, level);
  if (item.slot === 'charm') return evaluateCharm(item, stats, profile, priorities, level);

  const { weights: w, modifier: ascMod } = resolveEffectiveWeights(profile, ascendancy, ascendancyOverrides, priorities.buildFocus);
  const callouts: EvalCallout[] = [];
  const craftingAdvice: string[] = [];
  const relevantLevels = getRelevantSkillLevels(stats, profile);
  const compat = isItemCompatibleWithProfile(item, profile, ascendancy);
  const isIncompatible = !compat.compatible;
  // Spell and minion builds get nothing from attack stats on their other gear.
  const isCasterProfile = !scalesAttacks(profile);

  const ctx: ScorerContext = { item, stats, profile, priorities, w, level, weaponLevel, relevantLevels, callouts };

  let result: ScorerResult;
  let noSpeedBoots = false;
  // Only weapons are judged above level 80; report the level the item was scored at.
  let scoredLevel = level;
  const isThrowOnlyTrap = normalizeClass(item.itemClass) === 'traps' && stats.totalDps === 0;
  if (isThrowOnlyTrap) {
    result = scoreTrap(ctx);
  } else if (item.isWeapon) {
    result = item.isCasterWeapon ? scoreCasterWeapon(ctx) : scoreAttackWeapon(ctx);
    scoredLevel = weaponLevel;
  } else {
    const defensive = scoreDefensive(ctx, ascMod, isCasterProfile);
    result = defensive;
    noSpeedBoots = defensive.noSpeedBoots;
  }

  if (item.isWeapon && relevantLevels >= 2) {
    callouts.push({
      severity: 'gem',
      title: `+${relevantLevels} Skill Levels`,
      detail: 'Skill levels are the strongest leveling multiplier in PoE 2.',
    });
  }
  if (item.isWeapon && isMinionBuild(profile) && stats.flatSpirit >= 120) {
    callouts.push({
      severity: 'gem',
      title: `High Spirit (${stats.flatSpirit})`,
      detail: 'More Spirit lets you summon extra minions or run another persistent buff.',
    });
  }

  let rawScore = result.score;
  let scoreParts = result.parts;
  if (isIncompatible) {
    rawScore *= 0.25;
    scoreParts = Object.fromEntries(Object.entries(scoreParts).map(([k, v]) => [k, (v ?? 0) * 0.25]));
  }
  // The score is always the item as it is: craft upside changes the verdict text, never the points.
  let finalScore = Math.round(clamp(rawScore, 0, 100));
  if (noSpeedBoots) finalScore = Math.min(finalScore, NO_SPEED_BOOTS_CAP);
  const grade = scoreToGrade(finalScore);

  // --- Crafting headroom ---
  let upside: CraftUpside = 'none';
  const lockedForOrbs = item.corrupted || item.mirrored || item.sanctified;
  // Runes can still be socketed into a corrupted item's empty sockets.
  const canSocket = !item.mirrored && !item.sanctified;
  if (!isIncompatible && canSocket && stats.emptySockets > 0) {
    upside = 'socket';
    const runeTip =
      item.isWeapon && !item.isCasterWeapon
        ? 'Socket damage runes for an instant DPS jump.'
        : 'Socket resistance or life/mana runes to patch what your character is missing.';
    callouts.push({
      severity: 'craft',
      title: `${stats.emptySockets} Empty Rune Socket${stats.emptySockets > 1 ? 's' : ''}`,
      detail: runeTip,
    });
    craftingAdvice.push(runeTip);
  }
  if (!isIncompatible && !lockedForOrbs) {
    if (item.rarity === 'Magic' && finalScore >= 46) {
      upside = 'magic';
      callouts.push({
        severity: 'gem',
        title: 'Sleeper Blue — Worth a Regal',
        detail: 'Already strong as a Magic item. A Regal Orb makes it Rare and adds a mod.',
      });
      craftingAdvice.push('Strong Magic item: a Regal Orb makes it Rare and keeps these mods.');
    } else if (item.rarity === 'Rare' && stats.estimatedOpenAffixes >= 2 && finalScore >= 52) {
      upside = 'affixes';
      const affixText =
        stats.openPrefixes !== null && stats.openSuffixes !== null
          ? `${stats.openPrefixes} open prefix(es), ${stats.openSuffixes} open suffix(es)`
          : `~${stats.estimatedOpenAffixes} open affix slot(s)`;
      callouts.push({
        severity: 'craft',
        title: `Room to Craft (${affixText})`,
        detail: 'Solid core stats with room for an Exalted Orb.',
      });
      craftingAdvice.push(`Has ${affixText} — an Exalted Orb is worth it if you'll wear this for an Act or more.`);
    }
  }
  if (item.corrupted) {
    callouts.push({
      severity: 'warning',
      title: stats.emptySockets > 0 ? 'Corrupted — no more orbs' : "Corrupted — can't be changed",
      detail:
        stats.emptySockets > 0
          ? 'Corrupted — no more orbs. Empty rune sockets can still be filled.'
          : "Corrupted — can't be changed. Judge it as it is.",
    });
  } else if (item.mirrored || item.sanctified) {
    const label = item.mirrored ? 'Mirrored' : 'Sanctified';
    callouts.push({
      severity: 'warning',
      title: `${label} — can't be changed`,
      detail: "Can't be improved — judge it as it is.",
    });
  }

  // --- Per-mod breakdown ---
  const modContributions: ModContribution[] = item.mods.map((mod) => {
    const label = describeMod(mod.text, item, profile, w, isCasterProfile);
    const text = mod.text + (mod.tier ? ` [T${mod.tier}]` : '');
    return isUnreadMod(item, mod, label)
      ? { text, impact: 'neutral', reason: 'Not recognised — not counted', score: 0, unread: true }
      : { text, ...label };
  });

  // --- Verdict ---
  let verdict: string;
  if (isIncompatible) {
    verdict = compat.shortTitle ?? 'Wrong Weapon Type for This Playstyle';
  } else if (noSpeedBoots && grade === 'B') {
    verdict = 'Good Stats, No Movement Speed — Stopgap';
  } else {
    verdict = gradeToVerdict(grade, upside);
  }
  // Name what blocks equipping it: the level (above the character's, or shown unmet) and unmet attributes.
  const blockers = [
    ...(item.requirements.level > priorities.characterLevel || item.requirements.unmet?.level
      ? [`Lv.${item.requirements.level}`]
      : []),
    ...getUnmetAttributeLabels(item.requirements),
  ];
  if (blockers.length > 0) verdict += ` · Needs ${blockers.join(', ')}`;

  if (isIncompatible) {
    // Praise for an item the build can't use contradicts the verdict: keep only the warning.
    for (let i = callouts.length - 1; i >= 0; i--) {
      if (callouts[i].severity !== 'warning' && callouts[i].severity !== 'trap') callouts.splice(i, 1);
    }
    callouts.unshift({ severity: 'trap', title: compat.shortTitle!, detail: compat.reason! });
  }

  const unmetAttrs = getUnmetAttributeLabels(item.requirements);
  if (unmetAttrs.length > 0) {
    callouts.push({
      severity: 'warning',
      title: `Cannot Equip — Unmet Attributes (${unmetAttrs.join(', ')})`,
      detail: 'Your character does not meet the attribute requirements yet.',
    });
  }
  if (item.requirements.level > priorities.characterLevel) {
    const levelsAway = item.requirements.level - priorities.characterLevel;
    const worthStashing = !isIncompatible && (finalScore >= 58 || (upside !== 'none' && finalScore >= 48));
    callouts.push({
      severity: 'warning',
      title: `Requires Lv.${item.requirements.level} (You are Lv.${priorities.characterLevel})`,
      detail: worthStashing
        ? `Cannot equip for ${levelsAway} more level(s) — strong enough to stash as a future upgrade.`
        : `Cannot equip for ${levelsAway} more level(s) — not strong enough to bother stashing.`,
    });
  } else if (item.requirements.unmet?.level) {
    callouts.push({
      severity: 'warning',
      title: `Cannot Equip — Unmet Level (Req Lv.${item.requirements.level})`,
      detail: 'Your character level is too low to equip this item.',
    });
  }

  // --- Summary ---
  const summaryParts: string[] = [];
  if (item.isWeapon && !item.isCasterWeapon && stats.totalDps > 0) {
    summaryParts.push(`${stats.totalDps} DPS (${stats.pDps} pDPS / ${stats.eDps} eDPS)`);
  }
  if (relevantLevels > 0) summaryParts.push(`+${relevantLevels} Skill Levels`);
  if (stats.totalLife > 0) {
    const fromStr = stats.strength * 2;
    summaryParts.push(
      fromStr > 0 && stats.flatLife > 0
        ? `+${stats.totalLife} Life (${stats.flatLife} + ${fromStr} from Str)`
        : `+${stats.totalLife} Life`
    );
  }
  if (stats.totalElementalRes > 0) summaryParts.push(`${stats.totalElementalRes}% Ele Res`);
  if (stats.movementSpeed > 0) summaryParts.push(`${stats.movementSpeed}% MS`);
  if (stats.flatSpirit > 0) summaryParts.push(`+${stats.flatSpirit} Spirit`);
  if (stats.emptySockets > 0) summaryParts.push(`${stats.emptySockets} Open Socket${stats.emptySockets > 1 ? 's' : ''}`);
  const summary =
    summaryParts.length > 0 ? summaryParts.join(' • ') : `Lv.${item.requirements.level} ${item.rarity} ${item.itemClass}`;

  const baseEvaluation: ItemEvaluation = {
    item,
    stats,
    profileId: profile.id,
    profileName: profile.name,
    score: finalScore,
    grade,
    verdict,
    summary,
    levelBenchmarkLabel: result.benchmarkLabel,
    benchmarkLevel: scoredLevel,
    callouts,
    modContributions,
    craftingAdvice,
    relevantSkillLevels: relevantLevels,
    incompatibleReason: isIncompatible ? compat.reason : undefined,
    scoreParts,
  };

  if (item.rarity === 'Unique') {
    return enhanceUniqueEvaluation(item, stats, baseEvaluation, profile, priorities, ascendancy, ascendancyOverrides);
  }
  return baseEvaluation;
}
