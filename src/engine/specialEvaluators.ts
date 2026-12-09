import {
  DerivedStats,
  EvalCallout,
  ItemEvaluation,
  ModContribution,
  ParsedItem,
} from '../types/item';
import {
  AscendancyOverrideMap,
  BuildProfile,
  LevelingPriorities,
  StatWeights,
} from '../types/profile';
import { resolveEffectiveWeights } from './ascendancies';
import { damageTypeOf, isMinionBuild, scalesAttacks, scalesSpells } from './buildSetup';
import { scoreToGrade } from './grade';
import { charmRoll, describeRoll, groupJewelAffixes, jewelRoll, rollFactor } from './rollQuality';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/** Requirements the character can't meet yet, as shown on the item ("Lv.40", "60 Dex"). */
function blockingRequirements(item: ParsedItem, priorities: LevelingPriorities): string[] {
  const req = item.requirements;
  const unmet = req.unmet;
  const out: string[] = [];
  if (req.level > priorities.characterLevel || (unmet?.level && req.level > 1)) out.push(`Lv.${req.level}`);
  if (unmet?.str && req.str > 0) out.push(`${req.str} Str`);
  if (unmet?.dex && req.dex > 0) out.push(`${req.dex} Dex`);
  if (unmet?.int && req.int > 0) out.push(`${req.int} Int`);
  return out;
}

function addRequirementCallout(
  item: ParsedItem,
  priorities: LevelingPriorities,
  finalScore: number,
  callouts: EvalCallout[]
): string[] {
  const blockers = blockingRequirements(item, priorities);
  if (blockers.length === 0) return blockers;
  callouts.push({
    severity: 'warning',
    title: `Can't use yet — needs ${blockers.join(', ')}`,
    detail:
      finalScore >= 52
        ? 'Strong enough to stash until you meet the requirement.'
        : 'Not strong enough to bother stashing.',
  });
  return blockers;
}

function withNeeds(verdict: string, blockers: string[]): string {
  return blockers.length > 0 ? `${verdict} · Needs ${blockers.join(', ')}` : verdict;
}

interface JewelModEval {
  impact: ModContribution['impact'];
  score: number;
  reason: string;
}

/** Weapon families a jewel mod can be restricted to, with the weapon classes (lower case) each covers. */
const JEWEL_WEAPON_FAMILIES: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  [/\bcrossbows?\b/, ['crossbows']],
  [/\bbows?\b/, ['bows']],
  [/\bquarterstaff\b|\bquarterstaves\b/, ['quarterstaves', 'warstaves']],
  [/\bmaces?\b/, ['one hand maces', 'two hand maces']],
  [/\bswords?\b/, ['one hand swords', 'two hand swords']],
  [/\baxes?\b/, ['one hand axes', 'two hand axes']],
  [/\bspears?\b/, ['spears']],
  [/\bflails?\b/, ['flails']],
  [/\bdaggers?\b/, ['daggers']],
  [/\bclaws?\b/, ['claws']],
];

/** False when the mod names weapons the build doesn't use; a build open to any weapon uses them all. */
function usesNamedWeapon(modText: string, profile: BuildProfile): boolean {
  const named = JEWEL_WEAPON_FAMILIES.filter(([re]) => re.test(modText)).flatMap(([, classes]) => classes);
  if (named.length === 0 || profile.preferredWeapons.length === 0) return true;
  return profile.preferredWeapons.some((w) => named.includes(w.trim().toLowerCase()));
}

function evaluateJewelMod(
  text: string,
  profile: BuildProfile,
  w: StatWeights
): JewelModEval {
  const t = text.toLowerCase();
  if (!usesNamedWeapon(t, profile)) {
    return { impact: 'low', score: 0, reason: "Scales a weapon this build doesn't use" };
  }
  const isCaster = scalesSpells(profile);
  const isMinion = isMinionBuild(profile);
  const isAttack = scalesAttacks(profile);
  const tags = profile.skillTags;
  const wantsMelee = tags.length === 0 || tags.includes('melee');
  const wantsProj = tags.length === 0 || tags.includes('projectile');
  const wantsSpell = tags.length === 0 || tags.includes('spell');
  const wantsMinion = tags.length === 0 || tags.includes('minion');

  // Minion mods
  if (t.includes('minion') || t.includes('companion')) {
    if (isMinion || wantsMinion && w.minionDamage >= 0.4) {
      return { impact: 'high', score: 25, reason: 'Directly scales minion / companion power' };
    }
    return { impact: 'low', score: 0, reason: 'Dead mod for non-minion builds' };
  }

  // Spell / Cast Speed mods
  if (t.includes('spell damage') || t.includes('cast speed') || t.includes('with spells')) {
    if (isCaster || (wantsSpell && w.spellDamage >= 0.45)) {
      return { impact: 'high', score: 25, reason: 'Core spellcaster scaling on a jewel' };
    }
    return { impact: 'low', score: 0, reason: 'Spell mod — little value for attack builds' };
  }

  // Bow / Crossbow / Projectile / Quiver mods
  if (t.includes('bow') || t.includes('crossbow') || t.includes('projectile') || t.includes('quiver')) {
    if (isAttack && wantsProj) {
      return { impact: 'high', score: 25, reason: 'Directly scales ranged / projectile attacks' };
    }
    return { impact: 'low', score: 0, reason: 'Projectile/bow mod — off-archetype' };
  }

  // Melee / Weapon-specific attack mods
  if (
    t.includes('melee') ||
    t.includes('quarterstaff') ||
    t.includes('quarterstaves') ||
    t.includes('mace') ||
    t.includes('spear') ||
    t.includes('sword') ||
    t.includes('axe') ||
    t.includes('two handed') ||
    t.includes('one handed')
  ) {
    if (isAttack && wantsMelee) {
      return { impact: 'high', score: 25, reason: 'Directly scales melee attack builds' };
    }
    return { impact: 'low', score: 0, reason: 'Melee weapon mod — off-archetype' };
  }

  // Attack Damage / Attack Speed
  if (t.includes('attack damage') || t.includes('attack speed') || t.includes('with attacks')) {
    if (isAttack) {
      return { impact: 'high', score: 25, reason: 'Strong attack DPS scaling' };
    }
    return { impact: 'low', score: 0, reason: 'Attack mod — not used by pure casters/minions' };
  }

  // Critical Hit / Damage Bonus
  if (t.includes('critical')) {
    if (w.crit >= 0.5) {
      return { impact: 'high', score: 24, reason: 'High-leverage crit scaling on a jewel' };
    }
    return { impact: 'medium', score: 12, reason: 'Moderate crit bonus' };
  }

  // Elemental / Fire / Cold / Lightning Damage. Poison and bleeding are chaos and physical
  // ailments, scored further down.
  const isPoisonOrBleed = t.includes('poison') || t.includes('bleed');
  if (
    /(elemental|fire|cold|lightning)\s+damage/.test(t) ||
    t.includes('penetrate') ||
    t.includes('exposure') ||
    (t.includes('magnitude of') && !isPoisonOrBleed) ||
    t.includes('ignite') ||
    t.includes('shock') ||
    t.includes('freeze') ||
    t.includes('chill')
  ) {
    if (w.eDps >= 0.5 || w.spellDamage >= 0.5) {
      return { impact: 'high', score: 23, reason: 'Strong elemental / ailment scaling' };
    }
    return { impact: 'medium', score: 10, reason: 'Secondary elemental utility' };
  }

  // Physical / Bleed / Poison / Chaos Damage
  if (t.includes('physical damage') || t.includes('bleed') || t.includes('impale')) {
    if (w.pDps >= 0.55) {
      return { impact: 'high', score: 24, reason: 'Strong physical attack scaling' };
    }
    return { impact: 'low', score: 2, reason: 'Low impact for non-physical builds' };
  }
  if (t.includes('chaos damage') || t.includes('poison') || t.includes('wither')) {
    if (w.cDps >= 0.5 || damageTypeOf(profile) === 'chaos') {
      return { impact: 'high', score: 24, reason: 'Strong Chaos / Poison scaling' };
    }
    return { impact: 'low', score: 2, reason: 'Off-element Chaos/Poison mod' };
  }

  // Defenses: ES / Evasion / Armour / Block / Maximum Resistances
  if (t.includes('maximum') && t.includes('resistance')) {
    return { impact: 'high', score: 26, reason: 'Maximum resistance is a top-tier defensive jewel roll' };
  }
  if (t.includes('energy shield')) {
    if (w.energyShield >= 0.55) {
      return { impact: 'high', score: 23, reason: 'Directly scales your Energy Shield defense layer' };
    }
    return { impact: 'low', score: 4, reason: 'Low priority for non-ES builds' };
  }
  if (t.includes('evasion')) {
    if (w.evasion >= 0.55) {
      return { impact: 'high', score: 22, reason: 'Directly scales your Evasion defense layer' };
    }
    return { impact: 'low', score: 4, reason: 'Low priority for non-Evasion builds' };
  }
  if (t.includes('armour') && !t.includes('armour break')) {
    if (w.armour >= 0.55) {
      return { impact: 'high', score: 22, reason: 'Directly scales your Armour defense layer' };
    }
    return { impact: 'low', score: 4, reason: 'Low priority for non-Armour builds' };
  }
  if (t.includes('block chance')) {
    return { impact: 'medium', score: 15, reason: 'Useful defense if using a shield or buckler' };
  }

  // Universal good stats: Life, Resistances, Spirit, Mana, Sustain, Area, Rage, Stun
  if (t.includes('resistance')) {
    return { impact: 'high', score: 20, reason: 'Helps cap resistances from the passive tree' };
  }
  if (t.includes('life on kill') || t.includes('mana on kill') || t.includes('recoup') || t.includes('leech') || t.includes('regeneration')) {
    return { impact: 'medium', score: 15, reason: 'Helpful sustain during campaign & mapping' };
  }
  if (t.includes('rage') || t.includes('stun') || t.includes('armour break')) {
    if (isAttack) {
      return { impact: 'medium', score: 16, reason: 'Useful combat utility for attack builds' };
    }
    return { impact: 'low', score: 2, reason: 'Attack-oriented utility' };
  }
  if (t.includes('area of effect') || t.includes('skill effect duration') || t.includes('presence')) {
    return { impact: 'medium', score: 14, reason: 'Solid utility scaling' };
  }
  if (t.includes('strength') || t.includes('dexterity') || t.includes('intelligence') || t.includes('attributes')) {
    return { impact: 'medium', score: 12, reason: 'Helps solve attribute requirements' };
  }
  if (t.includes('thorns') || t.includes('light radius') || t.includes('charm')) {
    return { impact: 'low', score: 2, reason: 'Niche / filler jewel mod' };
  }

  return { impact: 'neutral', score: 8, reason: 'Situational jewel modifier' };
}

export function evaluateJewel(
  item: ParsedItem,
  stats: DerivedStats,
  profile: BuildProfile,
  priorities: LevelingPriorities,
  benchmarkLevel: number,
  ascendancy?: string,
  ascendancyOverrides?: AscendancyOverrideMap
): ItemEvaluation {
  const { weights: w } = resolveEffectiveWeights(profile, ascendancy, ascendancyOverrides, priorities.buildFocus);
  const callouts: EvalCallout[] = [];
  const modContributions: ModContribution[] = [];
  const craftingAdvice: string[] = [];

  const explicitMods = item.mods.filter((m) => m.kind !== 'implicit' && m.kind !== 'enchant');
  let rawScore = 0;
  let highMatches = 0;
  let medMatches = 0;

  // Build-relevant lines scale with how well they rolled; a two-line hybrid affix counts once.
  const affixes = groupJewelAffixes(explicitMods, item.hasAdvancedModInfo);
  for (const affix of affixes) {
    const lines = affix.lines.map((mod) => {
      const res = evaluateJewelMod(mod.text, profile, w);
      const scales = res.impact === 'high' || res.impact === 'medium';
      const roll = jewelRoll(mod);
      return { mod, res, scales, roll, score: scales ? res.score * rollFactor(roll.q) : res.score };
    });
    const best = lines.reduce((a, b) => (b.score > a.score ? b : a));
    if (best.res.impact === 'high') highMatches++;
    else if (best.res.impact === 'medium') medMatches++;

    for (const line of lines) {
      const score = line === best ? line.score : line.score / 2;
      rawScore += score;
      modContributions.push({
        text: line.mod.text + (line.mod.tier ? ` [T${line.mod.tier}]` : ''),
        impact: line.res.impact,
        reason:
          line.res.reason +
          (line.scales ? describeRoll(line.roll) : '') +
          (line === best ? '' : ' · other line of a two-line affix, half weight'),
        score: Math.round(score),
      });
    }
  }

  // Scored as it is: craft upside changes the advice, never the points.
  const asIsScore = Math.round(clamp(rawScore, 0, 100));
  let craftUpside: 'regal' | 'exalt' | null = null;
  const locked = item.corrupted || item.mirrored || item.sanctified;
  if (!locked && !item.unidentified) {
    if (item.rarity === 'Magic' && highMatches >= 2) {
      craftUpside = 'regal';
      callouts.push({
        severity: 'craft',
        title: 'Both Mods Fit — Worth a Regal Orb',
        detail: 'Both mods fit your build. A Regal Orb adds a third; Exalt only if that one hits too.',
      });
      craftingAdvice.push('Apply a Regal Orb to upgrade this 2-mod Magic jewel to Rare.');
    } else if (item.rarity === 'Rare' && highMatches >= 2 && stats.estimatedOpenAffixes >= 1 && asIsScore >= 52) {
      // Same gate as the craft plan: an Exalt needs a B-grade item as it is.
      craftUpside = 'exalt';
      callouts.push({
        severity: 'craft',
        title: `Open Jewel Affix (${stats.estimatedOpenAffixes} open of 4)`,
        detail: 'Already has multiple strong mods for your build — good Exalted Orb candidate.',
      });
      craftingAdvice.push('Has room for another modifier via an Exalted Orb.');
    }
  } else if (locked) {
    callouts.push({
      severity: 'warning',
      title: item.corrupted ? 'Corrupted Jewel' : item.mirrored ? 'Mirrored Jewel' : 'Sanctified Jewel',
      detail: "Can't be changed with orbs.",
    });
  }

  if (highMatches >= 3) {
    callouts.push({
      severity: 'gem',
      title: `${highMatches}/4 Build-Matching Jewel`,
      detail: 'Three or more strong synergistic mods on one jewel is a great long-term passive-tree socket.',
    });
  } else if (highMatches === 0 && medMatches <= 1 && affixes.length >= 2) {
    callouts.push({
      severity: 'trap',
      title: 'Off-Build Jewel',
      detail: "Most mods don't help this build — trade it or stash it for an alt.",
    });
  }

  const finalScore = asIsScore;
  const grade = scoreToGrade(finalScore);
  const blockers = addRequirementCallout(item, priorities, finalScore, callouts);
  const verdict = withNeeds(
    grade === 'S'
      ? 'Top-Tier Jewel — Socket It Now'
      : grade === 'A'
        ? 'Strong Jewel for This Build — Socket It'
        : grade === 'B'
          ? craftUpside
            ? 'Good Jewel — Worth Crafting On'
            : 'Usable Filler Jewel'
          : grade === 'C'
            ? craftUpside === 'regal'
              ? 'Decent Start — Worth a Regal Orb'
              : 'Middling Jewel — Use Until Something Better Drops'
            : 'Weak for This Build — Trade or Stash for an Alt',
    blockers
  );

  return {
    item,
    stats,
    profileId: profile.id,
    profileName: profile.name,
    score: finalScore,
    grade,
    verdict,
    summary: `${highMatches} high-impact & ${medMatches} utility match(es) out of ${affixes.length} mod(s)`,
    levelBenchmarkLabel: `Standalone Jewel Evaluation (4-affix cap)`,
    benchmarkLevel,
    callouts,
    modContributions,
    craftingAdvice,
  };
}

/**
 * Recovery of the best flask base a character can use at each required level (0.x base tables,
 * provisional for 1.0). Life: Lesser … Ultimate; Mana: Lesser … Ultimate.
 */
const FLASK_BASE_TIERS: { level: number; life: number; mana: number }[] = [
  { level: 1, life: 50, mana: 50 },
  { level: 4, life: 90, mana: 70 },
  { level: 10, life: 150, mana: 90 },
  { level: 16, life: 260, mana: 110 },
  { level: 23, life: 340, mana: 165 },
  { level: 30, life: 450, mana: 165 },
  { level: 40, life: 710, mana: 185 },
  { level: 50, life: 840, mana: 285 },
  { level: 60, life: 920, mana: 310 },
];

function bestFlaskBaseRecovery(level: number, isMana: boolean): number {
  let best = FLASK_BASE_TIERS[0];
  for (const tier of FLASK_BASE_TIERS) if (tier.level <= level) best = tier;
  return isMana ? best.mana : best.life;
}

export function evaluateFlask(
  item: ParsedItem,
  stats: DerivedStats,
  profile: BuildProfile,
  priorities: LevelingPriorities,
  benchmarkLevel: number
): ItemEvaluation {
  const callouts: EvalCallout[] = [];
  const modContributions: ModContribution[] = [];
  const craftingAdvice: string[] = [];

  const isMana =
    item.itemClass.toLowerCase().includes('mana') ||
    item.properties.recoveryResource === 'Mana';
  const recovery = item.properties.recoveryAmount ?? 0;
  const expectedRec = bestFlaskBaseRecovery(benchmarkLevel, isMana);

  let rawScore = 24; // baseline usable flask

  // Displayed recovery (which already includes "increased amount recovered") vs. the best base
  // at this level: an on-tier plain flask scores 48.
  if (recovery > 0) {
    const ratio = recovery / expectedRec;
    rawScore += Math.min(44, ratio * 24);
    if (ratio < 0.55 && benchmarkLevel >= 12) {
      rawScore -= 14;
      callouts.push({
        severity: 'trap',
        title: `Outdated Flask Tier (${recovery} ${isMana ? 'Mana' : 'Life'})`,
        detail: `Low recovery for Lv.${benchmarkLevel} (best base: ${expectedRec}). Buy a higher-level base from a vendor.`,
      });
    } else if (ratio >= 1.15) {
      callouts.push({
        severity: 'good',
        title: `High Recovery Tier (${recovery} ${isMana ? 'Mana' : 'Life'})`,
        detail: `Strong recovery amount for Lv.${benchmarkLevel}.`,
      });
    }
  }

  let hasInstant = false;
  let hasChargesPerSec = false;

  for (const mod of item.mods) {
    const t = mod.text.toLowerCase();
    let impact: ModContribution['impact'] = 'neutral';
    let reason = 'Situational flask modifier';
    let mScore = 4;

    if (t.includes('instant') && (t.includes('recovery') || t.includes('applied instantly'))) {
      hasInstant = true;
      impact = 'high';
      reason = 'Top panic-button mod for surviving spike damage & bosses';
      mScore = 28;
    } else if (t.includes('charges per second')) {
      hasChargesPerSec = true;
      impact = 'high';
      reason = 'Auto-refills during long PoE 2 boss fights';
      mScore = 22;
    } else if (t.includes('more recovery') || t.includes('increased amount recovered')) {
      // Already counted through the displayed recovery amount.
      impact = 'high';
      reason = 'Boosts total recovery per use (counted in the recovery amount)';
      mScore = 0;
    } else if (
      t.includes('reduced charges used') ||
      t.includes('increased charges gained') ||
      t.includes('increased maximum charges')
    ) {
      impact = 'high';
      reason = 'More uses before running dry';
      mScore = 15;
    } else if (t.includes('increased recovery rate') || t.includes('faster')) {
      impact = 'medium';
      reason = 'Heals/restores noticeably faster';
      mScore = 13;
    } else if (t.includes('remove') || t.includes('bleeding') || t.includes('corrupted blood')) {
      impact = 'medium';
      reason = 'Nice defensive utility on use';
      mScore = 12;
    }

    rawScore += mScore;
    modContributions.push({
      text: mod.text + (mod.tier ? ` [T${mod.tier}]` : ''),
      impact,
      reason,
      score: mScore,
    });
  }

  if (hasInstant) {
    callouts.push({
      severity: 'gem',
      title: 'Instant Recovery Roll',
      detail: 'Instant recovery is the #1 lifesaver mod on leveling Life/Mana flasks.',
    });
  }
  if (hasChargesPerSec) {
    callouts.push({
      severity: 'gem',
      title: 'Passive Charge Regeneration',
      detail: 'Gaining charges per second is huge for sustained PoE 2 boss fights.',
    });
  }

  const flaskLocked = item.corrupted || item.mirrored || item.sanctified;
  if (!flaskLocked && item.rarity === 'Normal') {
    craftingAdvice.push('Use an Orb of Transmutation + Orb of Augmentation to roll Instant Recovery or Charges per Second.');
  } else if (!flaskLocked && item.rarity === 'Magic' && stats.estimatedOpenAffixes >= 1) {
    callouts.push({
      severity: 'craft',
      title: 'Open Flask Affix',
      detail: 'Use an Orb of Augmentation to add a second modifier for free.',
    });
    craftingAdvice.push('Apply an Orb of Augmentation to fill the open prefix/suffix.');
  }

  const finalScore = Math.round(clamp(rawScore, 0, 100));
  const grade = scoreToGrade(finalScore);
  const blockers = addRequirementCallout(item, priorities, finalScore, callouts);

  const verdict = withNeeds(
    grade === 'S'
      ? 'Top-Tier Flask — Keep and Use'
      : grade === 'A'
        ? 'Strong Flask — Use It'
        : grade === 'B'
          ? 'Solid Flask'
          : grade === 'C'
            ? 'Usable Flask — Better Mods Would Help'
            : 'Weak or Outdated Flask — Find a Better Base',
    blockers
  );

  const summaryParts = [
    recovery > 0 ? `${recovery} ${isMana ? 'Mana' : 'Life'}` : isMana ? 'Mana Flask' : 'Life Flask',
    hasInstant ? 'Instant Recovery' : null,
    hasChargesPerSec ? 'Charges/sec' : null,
  ].filter(Boolean);

  return {
    item,
    stats,
    profileId: profile.id,
    profileName: profile.name,
    score: finalScore,
    grade,
    verdict,
    summary: summaryParts.join(' • '),
    levelBenchmarkLabel: `Standalone ${isMana ? 'Mana' : 'Life'} Flask @ Lv.${benchmarkLevel}`,
    benchmarkLevel,
    callouts,
    modContributions,
    craftingAdvice,
  };
}

export function evaluateCharm(
  item: ParsedItem,
  stats: DerivedStats,
  profile: BuildProfile,
  priorities: LevelingPriorities,
  benchmarkLevel: number
): ItemEvaluation {
  const callouts: EvalCallout[] = [];
  const modContributions: ModContribution[] = [];
  const craftingAdvice: string[] = [];

  const combinedText = `${item.name} ${item.baseType} ${item.mods.map((m) => m.text).join(' ')}`.toLowerCase();

  let roleLabel = 'Utility Charm';
  let rawScore = 28;

  if (combinedText.includes('freeze') || combinedText.includes('thawing')) {
    roleLabel = 'Anti-Freeze Charm (S-Tier Safety)';
    rawScore = 46;
    callouts.push({
      severity: 'gem',
      title: 'Anti-Freeze Protection',
      detail: 'Freeze protection is the most valuable defensive charm while leveling.',
    });
  } else if (combinedText.includes('stun') || combinedText.includes('stone charm')) {
    roleLabel = 'Anti-Stun Charm (S-Tier Safety)';
    rawScore = 44;
    callouts.push({
      severity: 'gem',
      title: 'Anti-Stun Protection',
      detail: 'Prevents lethal stun-locks from heavy packs and bosses.',
    });
  } else if (combinedText.includes('bleed') || combinedText.includes('staunching')) {
    roleLabel = 'Anti-Bleed Charm';
    rawScore = 38;
  } else if (combinedText.includes('golden charm') || combinedText.includes('rarity of items')) {
    roleLabel = 'Item Rarity Charm';
    rawScore = 40;
    callouts.push({
      severity: 'good',
      title: 'Bonus Item Rarity on Rare/Unique Kills',
      detail: 'Great offensive/loot charm once your freeze/stun defense is covered.',
    });
  } else if (combinedText.includes('shock') || combinedText.includes('grounding')) {
    roleLabel = 'Anti-Shock Charm';
    rawScore = 37;
  } else if (combinedText.includes('poison') || combinedText.includes('antidote') || combinedText.includes('chaos') || combinedText.includes('amethyst')) {
    roleLabel = 'Anti-Poison / Chaos Charm';
    rawScore = 37;
  } else if (combinedText.includes('ignite') || combinedText.includes('dousing') || combinedText.includes('slow') || combinedText.includes('silver')) {
    roleLabel = 'Anti-Ignite / Slow Charm';
    rawScore = 34;
  }

  for (const mod of item.mods) {
    const t = mod.text.toLowerCase();
    // Skip pure base trigger reminder lines
    if (t.startsWith('used when you')) {
      modContributions.push({
        text: mod.text,
        impact: 'neutral',
        reason: 'Base trigger condition',
        score: 0,
      });
      continue;
    }

    let impact: ModContribution['impact'] = 'neutral';
    let reason = 'Situational charm modifier';
    let mScore = 0;

    if (t.includes('charges per second')) {
      impact = 'high';
      reason = 'Keeps charm topped up automatically during bosses';
      mScore = 24;
    } else if (
      t.includes('reduced charges used') ||
      t.includes('reduced charges per use') ||
      t.includes('increased charges') ||
      t.includes('chance to gain a charge')
    ) {
      impact = 'high';
      reason = 'Allows more triggers per zone / boss fight';
      mScore = 20;
    } else if (t.includes('increased duration')) {
      impact = 'high';
      reason = 'Longer protection window when triggered';
      mScore = 16;
    } else if (t.includes('guard') || t.includes('life') || t.includes('mana') || t.includes('rarity')) {
      impact = 'high';
      reason = 'Strong extra bonus whenever charm triggers';
      mScore = 16;
    } else if (t.includes('resistance')) {
      impact = 'medium';
      reason = 'Helpful defensive boost during trigger window';
      mScore = 10;
    }

    // Charm affixes are scored by value (a top-tier 40% Duration beats a 16% one), measured
    // across all their tiers. Lines the table doesn't know, such as a base's own effect, aren't rolls.
    const roll = charmRoll(mod);
    if (mScore > 0 && roll.range) {
      mScore *= rollFactor(roll.q);
      reason += describeRoll(roll);
    }

    rawScore += mScore;
    modContributions.push({
      text: mod.text + (mod.tier ? ` [T${mod.tier}]` : ''),
      impact,
      reason,
      score: Math.round(mScore),
    });
  }

  const charmLocked = item.corrupted || item.mirrored || item.sanctified;
  if (!charmLocked && item.rarity === 'Normal') {
    craftingAdvice.push('Use Transmutation + Augmentation Orbs to roll Charges per Second, Reduced Charges Used, or Duration.');
  } else if (!charmLocked && item.rarity === 'Magic' && stats.estimatedOpenAffixes >= 1) {
    callouts.push({
      severity: 'craft',
      title: 'Open Charm Affix',
      detail: 'Use an Orb of Augmentation to roll a second modifier.',
    });
    craftingAdvice.push('Apply an Orb of Augmentation to fill the open prefix/suffix.');
  }

  const finalScore = Math.round(clamp(rawScore, 0, 100));
  const grade = scoreToGrade(finalScore);
  const blockers = addRequirementCallout(item, priorities, finalScore, callouts);

  const verdict = withNeeds(
    grade === 'S'
      ? 'Top-Tier Charm — Equip and Keep'
      : grade === 'A'
        ? 'Strong Charm — Worth a Belt Slot'
        : grade === 'B'
          ? 'Solid Situational Charm'
          : 'Basic Charm — Look for Better Mods',
    blockers
  );

  return {
    item,
    stats,
    profileId: profile.id,
    profileName: profile.name,
    score: finalScore,
    grade,
    verdict,
    summary: roleLabel + (item.properties.durationSeconds ? ` • ${item.properties.durationSeconds}s` : ''),
    levelBenchmarkLabel: 'Standalone Charm Evaluation',
    benchmarkLevel,
    callouts,
    modContributions,
    craftingAdvice,
  };
}
