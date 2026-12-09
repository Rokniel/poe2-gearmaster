import {
  DerivedStats,
  EvalCallout,
  Grade,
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

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function scoreToGrade(score: number): Grade {
  if (score >= 82) return 'S';
  if (score >= 68) return 'A';
  if (score >= 52) return 'B';
  if (score >= 35) return 'C';
  return 'D';
}

function addLevelRequirementCallout(
  item: ParsedItem,
  priorities: LevelingPriorities,
  finalScore: number,
  hasCraftUpside: boolean,
  callouts: EvalCallout[]
) {
  if (item.requirements.level > priorities.characterLevel) {
    const levelsAway = item.requirements.level - priorities.characterLevel;
    const worthStashing = finalScore >= 58 || (hasCraftUpside && finalScore >= 48);
    callouts.push({
      severity: 'warning',
      title: `Requires Lv.${item.requirements.level} (You are Lv.${priorities.characterLevel})`,
      detail: worthStashing
        ? `Cannot use for ${levelsAway} more level(s) — strong enough to stash for later.`
        : `Cannot use for ${levelsAway} more level(s) — not strong enough to bother stashing.`,
    });
  }
}

interface JewelModEval {
  impact: ModContribution['impact'];
  score: number;
  reason: string;
}

function evaluateJewelMod(
  text: string,
  profile: BuildProfile,
  w: StatWeights
): JewelModEval {
  const t = text.toLowerCase();
  const isCaster =
    profile.damageStyle === 'spell_caster' ||
    profile.damageStyle === 'dot_chaos';
  const isMinion = profile.damageStyle === 'minion';
  const isAttack = !isCaster && !isMinion;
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

  // Elemental / Fire / Cold / Lightning Damage
  if (
    /(elemental|fire|cold|lightning)\s+damage/.test(t) ||
    t.includes('penetrate') ||
    t.includes('exposure') ||
    t.includes('magnitude of') ||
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
    if (w.cDps >= 0.5 || profile.damageStyle === 'dot_chaos') {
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
  ascendancy?: string,
  ascendancyOverrides?: AscendancyOverrideMap
): ItemEvaluation {
  const { weights: w } = resolveEffectiveWeights(profile, ascendancy, ascendancyOverrides);
  const callouts: EvalCallout[] = [];
  const modContributions: ModContribution[] = [];
  const craftingAdvice: string[] = [];

  const explicitMods = item.mods.filter((m) => m.kind !== 'implicit' && m.kind !== 'enchant');
  let rawScore = 0;
  let highMatches = 0;
  let medMatches = 0;

  for (const mod of explicitMods) {
    const res = evaluateJewelMod(mod.text, profile, w);
    rawScore += res.score;
    if (res.impact === 'high') highMatches++;
    else if (res.impact === 'medium') medMatches++;

    modContributions.push({
      text: mod.text + (mod.tier ? ` [T${mod.tier}]` : ''),
      impact: res.impact,
      reason: res.reason,
      score: res.score,
    });
  }

  let hasCraftUpside = false;
  if (!item.corrupted && !item.unidentified) {
    if (item.rarity === 'Magic' && highMatches >= 2) {
      hasCraftUpside = true;
      rawScore += 18;
      callouts.push({
        severity: 'gem',
        title: '2/2 Matching Magic Jewel — Regal Candidate!',
        detail:
          'Both blue mods fit your build. Use a Regal Orb (and Exalt if it hits) to turn this into a strong 3–4 mod passive-tree jewel.',
      });
      craftingAdvice.push('Apply a Regal Orb to upgrade this 2-mod Magic jewel to Rare.');
    } else if (item.rarity === 'Rare' && highMatches >= 2 && stats.estimatedOpenAffixes >= 1) {
      hasCraftUpside = true;
      rawScore += 8;
      callouts.push({
        severity: 'craft',
        title: `Open Jewel Affix (${stats.estimatedOpenAffixes} open of 4)`,
        detail: 'Already has multiple strong mods for your build — good Exalted Orb candidate.',
      });
      craftingAdvice.push('Has room for another modifier via an Exalted Orb.');
    }
  } else if (item.corrupted) {
    callouts.push({
      severity: 'warning',
      title: 'Corrupted Jewel',
      detail: 'Cannot be modified further with orbs.',
    });
  }

  if (highMatches >= 3) {
    callouts.push({
      severity: 'gem',
      title: `${highMatches}/4 Build-Matching Jewel`,
      detail: 'Three or more strong synergistic mods on one jewel is a great long-term passive-tree socket.',
    });
  } else if (highMatches === 0 && medMatches <= 1 && explicitMods.length >= 2) {
    callouts.push({
      severity: 'trap',
      title: 'Off-Build Jewel',
      detail: 'Most modifiers do not scale your active Playstyle — safe to reforge, trade, or stash for an alt.',
    });
  }

  const finalScore = Math.round(clamp(rawScore, 0, 100));
  const grade = scoreToGrade(finalScore);
  addLevelRequirementCallout(item, priorities, finalScore, hasCraftUpside, callouts);
  const verdict =
    grade === 'S'
      ? 'Top-Tier Jewel — Socket Immediately'
      : grade === 'A'
        ? 'Strong Build Jewel — Worth Socketing'
        : grade === 'B'
          ? hasCraftUpside
            ? 'Good Jewel Base — Worth Regaling / Exalting'
            : 'Usable Filler Jewel'
          : 'Weak / Off-Build Jewel — Reforge or Stash for Alt';

  return {
    item,
    stats,
    profileId: profile.id,
    profileName: profile.name,
    score: finalScore,
    grade,
    verdict,
    summary: `${highMatches} high-impact & ${medMatches} utility match(es) out of ${explicitMods.length} mod(s)`,
    levelBenchmarkLabel: `Standalone Jewel Evaluation (4-affix cap)`,
    benchmarkLevel: priorities.characterLevel,
    callouts,
    modContributions,
    craftingAdvice,
  };
}

function expectedFlaskRecovery(level: number, isMana: boolean): number {
  const lvl = clamp(level, 1, 80);
  const lifeCurve = 55 + lvl * 12 + Math.pow(lvl, 1.38) * 1.4;
  return isMana ? lifeCurve * 0.45 : lifeCurve;
}

export function evaluateFlask(
  item: ParsedItem,
  stats: DerivedStats,
  profile: BuildProfile,
  priorities: LevelingPriorities
): ItemEvaluation {
  const callouts: EvalCallout[] = [];
  const modContributions: ModContribution[] = [];
  const craftingAdvice: string[] = [];

  const isMana =
    item.itemClass.toLowerCase().includes('mana') ||
    item.properties.recoveryResource === 'Mana';
  const recovery = item.properties.recoveryAmount ?? 0;
  const expectedRec = expectedFlaskRecovery(priorities.characterLevel, isMana);

  let rawScore = 24; // baseline usable flask

  // Tier check relative to character level
  if (recovery > 0) {
    const ratio = recovery / expectedRec;
    rawScore += clamp(ratio * 24, 0, 30);
    if (ratio < 0.55 && priorities.characterLevel >= 12) {
      rawScore -= 14;
      callouts.push({
        severity: 'trap',
        title: `Outdated Flask Tier (${recovery} ${isMana ? 'Mana' : 'Life'})`,
        detail: `Very low recovery for Lv.${priorities.characterLevel} (target ~${Math.round(expectedRec)}+). Grab a higher-level base from a vendor.`,
      });
    } else if (ratio >= 1.15) {
      callouts.push({
        severity: 'good',
        title: `High Recovery Tier (${recovery} ${isMana ? 'Mana' : 'Life'})`,
        detail: `Strong recovery amount for Lv.${priorities.characterLevel}.`,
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
      impact = 'high';
      reason = 'Boosts total recovery per sip';
      mScore = 18;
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

  let hasCraftUpside = false;
  if (!item.corrupted && item.rarity === 'Normal') {
    hasCraftUpside = true;
    craftingAdvice.push('Use an Orb of Transmutation + Orb of Augmentation to roll Instant Recovery or Charges per Second.');
  } else if (!item.corrupted && item.rarity === 'Magic' && stats.estimatedOpenAffixes >= 1) {
    hasCraftUpside = true;
    callouts.push({
      severity: 'craft',
      title: 'Open Flask Affix',
      detail: 'Use an Orb of Augmentation to add a second modifier for free.',
    });
    craftingAdvice.push('Apply an Orb of Augmentation to fill the open prefix/suffix.');
  }

  const finalScore = Math.round(clamp(rawScore, 0, 100));
  const grade = scoreToGrade(finalScore);
  addLevelRequirementCallout(item, priorities, finalScore, hasCraftUpside, callouts);

  const verdict =
    grade === 'S'
      ? 'Top-Tier Leveling Flask — Keep & Use'
      : grade === 'A'
        ? 'Strong Flask — Great Upgrade'
        : grade === 'B'
          ? 'Solid Usable Flask'
          : 'Mediocre or Outdated Flask — Upgrade Base / Reroll';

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
    levelBenchmarkLabel: `Standalone ${isMana ? 'Mana' : 'Life'} Flask @ Lv.${priorities.characterLevel}`,
    benchmarkLevel: priorities.characterLevel,
    callouts,
    modContributions,
    craftingAdvice,
  };
}

export function evaluateCharm(
  item: ParsedItem,
  stats: DerivedStats,
  profile: BuildProfile,
  priorities: LevelingPriorities
): ItemEvaluation {
  const callouts: EvalCallout[] = [];
  const modContributions: ModContribution[] = [];
  const craftingAdvice: string[] = [];

  const combinedText = `${item.name} ${item.baseType} ${item.mods.map((m) => m.text).join(' ')}`.toLowerCase();

  let roleLabel = 'Utility Charm';
  let rawScore = 36;

  if (combinedText.includes('freeze') || combinedText.includes('thawing')) {
    roleLabel = 'Anti-Freeze Charm (S-Tier Safety)';
    rawScore = 54;
    callouts.push({
      severity: 'gem',
      title: 'Anti-Freeze Protection',
      detail: 'Thawing / Anti-Freeze is widely considered the #1 defensive charm while leveling.',
    });
  } else if (combinedText.includes('stun') || combinedText.includes('stone charm')) {
    roleLabel = 'Anti-Stun Charm (S-Tier Safety)';
    rawScore = 52;
    callouts.push({
      severity: 'gem',
      title: 'Anti-Stun Protection',
      detail: 'Prevents lethal stun-locks from heavy packs and bosses.',
    });
  } else if (combinedText.includes('bleed') || combinedText.includes('staunching')) {
    roleLabel = 'Anti-Bleed Charm';
    rawScore = 46;
  } else if (combinedText.includes('golden charm') || combinedText.includes('rarity of items')) {
    roleLabel = 'Item Rarity Charm';
    rawScore = 48;
    callouts.push({
      severity: 'good',
      title: 'Bonus Item Rarity on Rare/Unique Kills',
      detail: 'Great offensive/loot charm once your freeze/stun defense is covered.',
    });
  } else if (combinedText.includes('shock') || combinedText.includes('grounding')) {
    roleLabel = 'Anti-Shock Charm';
    rawScore = 45;
  } else if (combinedText.includes('poison') || combinedText.includes('antidote') || combinedText.includes('chaos') || combinedText.includes('amethyst')) {
    roleLabel = 'Anti-Poison / Chaos Charm';
    rawScore = 45;
  } else if (combinedText.includes('ignite') || combinedText.includes('dousing') || combinedText.includes('slow') || combinedText.includes('silver')) {
    roleLabel = 'Anti-Ignite / Slow Charm';
    rawScore = 42;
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
    let mScore = 5;

    if (t.includes('charges per second')) {
      impact = 'high';
      reason = 'Keeps charm topped up automatically during bosses';
      mScore = 24;
    } else if (t.includes('reduced charges used') || t.includes('increased charges gained')) {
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

    rawScore += mScore;
    modContributions.push({
      text: mod.text + (mod.tier ? ` [T${mod.tier}]` : ''),
      impact,
      reason,
      score: mScore,
    });
  }

  let hasCraftUpside = false;
  if (!item.corrupted && item.rarity === 'Normal') {
    hasCraftUpside = true;
    craftingAdvice.push('Use Transmutation + Augmentation Orbs to roll Charges per Second, Reduced Charges Used, or Duration.');
  } else if (!item.corrupted && item.rarity === 'Magic' && stats.estimatedOpenAffixes >= 1) {
    hasCraftUpside = true;
    callouts.push({
      severity: 'craft',
      title: 'Open Charm Affix',
      detail: 'Use an Orb of Augmentation to roll a second modifier.',
    });
    craftingAdvice.push('Apply an Orb of Augmentation to fill the open prefix/suffix.');
  }

  const finalScore = Math.round(clamp(rawScore, 0, 100));
  const grade = scoreToGrade(finalScore);
  addLevelRequirementCallout(item, priorities, finalScore, hasCraftUpside, callouts);

  const verdict =
    grade === 'S'
      ? 'Top-Tier Utility Charm — Equip & Keep'
      : grade === 'A'
        ? 'Strong Charm — Great Belt Slot Choice'
        : grade === 'B'
          ? 'Solid Situational Charm'
          : 'Basic Charm — Roll Better Mods or Swap Base';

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
    benchmarkLevel: priorities.characterLevel,
    callouts,
    modContributions,
    craftingAdvice,
  };
}
