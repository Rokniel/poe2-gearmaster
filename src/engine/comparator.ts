import {
  ComparisonResult,
  ItemEvaluation,
  ScoreFactor,
  ScoreParts,
  StatDelta,
  UpgradeVerdict,
} from '../types/item';
import { BuildProfile, LevelingPriorities, StatWeights } from '../types/profile';
import {
  getRelevantSkillLevels,
  getUnmetAttributeLabels,
  getUnmetRequirementLabels,
} from './evaluator';
import { damageTypeOf, typedSpellDamagePct } from './buildSetup';

function makeDelta(
  key: string,
  label: string,
  equippedValue: number,
  candidateValue: number,
  unit = '',
  higherIsBetter = true
): StatDelta | null {
  const delta = Number((candidateValue - equippedValue).toFixed(1));
  if (Math.abs(delta) < 0.05 && equippedValue === 0 && candidateValue === 0) {
    return null;
  }
  if (Math.abs(delta) < 0.05) return null;

  const deltaPct =
    equippedValue > 0 ? Math.round(((candidateValue - equippedValue) / equippedValue) * 100) : undefined;

  const isBetter = higherIsBetter ? delta > 0 : delta < 0;
  return {
    key,
    label,
    equippedValue,
    candidateValue,
    delta,
    deltaPct,
    unit,
    sentiment: isBetter ? 'upgrade' : 'downgrade',
  };
}

export interface CompareOptions {
  /** The offhand a two-handed candidate would push out of the active weapon set. */
  displacedOffhand?: ItemEvaluation;
  /** The weights both evaluations were scored with (after ascendancy changes); defaults to the playstyle's own. */
  weights?: StatWeights;
}

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `−${Math.abs(n)}`;
}

/** The score factor each comparison stat belongs to. */
const DELTA_FACTOR: Record<string, ScoreFactor> = {
  totalDps: 'damage',
  pDps: 'damage',
  eDps: 'damage',
  spellDmg: 'damage',
  castSpeed: 'speed',
  minionDmg: 'minions',
  skillLvls: 'skillLevels',
  spirit: 'spirit',
  spiritPct: 'spirit',
  life: 'life',
  eleRes: 'resistances',
  fireRes: 'resistances',
  coldRes: 'resistances',
  lightningRes: 'resistances',
  chaosRes: 'resistances',
  ms: 'movementSpeed',
  defense: 'defences',
};

/** Words for a factor that has no stat line of its own in the comparison. */
const FACTOR_WORDS: Record<ScoreFactor, string> = {
  damage: 'damage',
  skillLevels: 'skill levels',
  spirit: 'Spirit',
  minions: 'minion damage',
  speed: 'attack or cast speed',
  crit: 'crit',
  life: 'Life',
  resistances: 'resistances',
  defences: 'defences',
  movementSpeed: 'Movement Speed',
  utility: 'attributes, mana and recovery',
};

/** Differences smaller than this many score points do not tip a close call. */
const MEANINGFUL_POINTS = 2;
/** A factor providing this share of an item's points is core to what the slot gives the playstyle. */
const CORE_SHARE = 0.2;

function addParts(a: ScoreParts | undefined, b: ScoreParts | undefined): ScoreParts | undefined {
  if (!a || !b) return a;
  const sum: ScoreParts = { ...a };
  for (const [k, v] of Object.entries(b) as [ScoreFactor, number][]) sum[k] = (sum[k] ?? 0) + v;
  return sum;
}

function totalPoints(parts: ScoreParts): number {
  return Object.values(parts).reduce((s, v) => s + (v ?? 0), 0);
}

/** The stat line that best shows a factor's gain (sign 1) or loss (sign -1), e.g. "+43% Minion Damage". */
function describeFactor(factor: ScoreFactor, sign: 1 | -1, deltas: StatDelta[]): string {
  const wanted = sign > 0 ? 'upgrade' : 'downgrade';
  const lines = deltas.filter((d) => DELTA_FACTOR[d.key] === factor && d.sentiment === wanted);
  // Name one resistance rather than the total; the total and the DPS split repeat other lines.
  const specific = lines.filter((d) => d.key !== 'eleRes' && d.key !== 'pDps' && d.key !== 'eDps');
  const pick = (specific.length > 0 ? specific : lines).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];
  if (!pick) return `${sign > 0 ? 'more' : 'less'} ${FACTOR_WORDS[factor]}`;
  const unit = pick.unit === '%' ? '%' : '';
  return `${pick.delta > 0 ? '+' : '−'}${Math.abs(pick.delta)}${unit} ${pick.label}`;
}

/** Positive verdicts can be capped at Trade-off; negative ones are never softened. */
const POSITIVE_VERDICTS: UpgradeVerdict[] = ['Strong Upgrade', 'Upgrade', 'Craft Potential'];

export function compareEvaluations(
  equipped: ItemEvaluation,
  candidate: ItemEvaluation,
  profile: BuildProfile,
  priorities: LevelingPriorities,
  options: CompareOptions = {}
): ComparisonResult {
  const eq = equipped.stats;
  const ca = candidate.stats;
  const weights = options.weights ?? profile.weights;
  const deltas: StatDelta[] = [];
  const warnings: string[] = [];
  const highlights: string[] = [];

  const pushIf = (d: StatDelta | null) => {
    if (d) deltas.push(d);
  };

  // Hard compatibility gate: never recommend equipping an incompatible weapon/offhand
  // (e.g. a Two Hand Mace on a Bow/Crossbow profile, or a Quiver on a Melee profile).
  // The evaluation owns the compatibility decision (a curated unique can override the weapon check).
  const candidateIncompatibleReason = candidate.incompatibleReason;

  const unmetAll = getUnmetRequirementLabels(candidate.item.requirements);
  const unmetAttrs = getUnmetAttributeLabels(candidate.item.requirements);

  if (candidateIncompatibleReason) {
    warnings.push(candidateIncompatibleReason);
    if (unmetAll.length > 0) {
      warnings.push(`Cannot equip: unmet requirement (${unmetAll.join(', ')}).`);
    } else if (candidate.item.requirements.level > priorities.characterLevel) {
      warnings.push(
        `Cannot equip yet: requires Lv.${candidate.item.requirements.level} (current Lv.${priorities.characterLevel}).`
      );
    }

    return {
      equipped,
      candidate,
      scoreDelta: candidate.score - equipped.score,
      verdict: 'Incompatible',
      headline: `Incompatible with ${profile.name} — keep ${equipped.item.name}.`,
      deltas: [],
      warnings,
      highlights: [],
    };
  }

  // The equipped side includes an offhand the candidate would push out.
  const off = options.displacedOffhand?.stats;
  const offLife = off?.totalLife ?? 0;
  const offRes = {
    fire: off?.fireRes ?? 0,
    cold: off?.coldRes ?? 0,
    lightning: off?.lightningRes ?? 0,
    chaos: off?.chaosRes ?? 0,
  };
  const eqSide = {
    life: eq.totalLife + offLife,
    fire: eq.fireRes + offRes.fire,
    cold: eq.coldRes + offRes.cold,
    lightning: eq.lightningRes + offRes.lightning,
    chaos: eq.chaosRes + offRes.chaos,
    eleRes: eq.totalElementalRes + (off?.totalElementalRes ?? 0),
    spirit: eq.flatSpirit + (off?.flatSpirit ?? 0),
    spiritPct: eq.spiritPct + (off?.spiritPct ?? 0),
    defense: eq.totalDefense + (off?.totalDefense ?? 0),
  };

  // Weapon damage deltas: chosen by the items, not the playstyle (hybrid builds use both kinds).
  const attackWeapons =
    equipped.item.isWeapon && candidate.item.isWeapon && !equipped.item.isCasterWeapon && !candidate.item.isCasterWeapon;
  if (attackWeapons) {
    pushIf(makeDelta('totalDps', 'Total Weapon DPS', eq.totalDps, ca.totalDps, ' DPS'));
    pushIf(makeDelta('pDps', 'Physical DPS', eq.pDps, ca.pDps, ' pDPS'));
    pushIf(makeDelta('eDps', 'Elemental DPS', eq.eDps, ca.eDps, ' eDPS'));
  } else if (equipped.item.isCasterWeapon || candidate.item.isCasterWeapon) {
    // A displaced focus's spell stats belong to the equipped side too. Typed damage is the build's own.
    const spellDmg = (s: typeof eq) => s.spellDamagePct + typedSpellDamagePct(s, profile);
    const label =
      damageTypeOf(profile) === 'chaos'
        ? 'Spell / Chaos Damage %'
        : damageTypeOf(profile) === 'physical'
          ? 'Spell / Phys Damage %'
          : 'Spell / Ele Damage %';
    pushIf(makeDelta('spellDmg', label, spellDmg(eq) + (off ? spellDmg(off) : 0), spellDmg(ca), '%'));
    pushIf(makeDelta('castSpeed', 'Cast Speed', eq.castSpeedPct + (off?.castSpeedPct ?? 0), ca.castSpeedPct, '%'));
  }
  // Minion damage rolls on attack weapons (talisman implicits), caster weapons and jewellery alike.
  pushIf(makeDelta('minionDmg', 'Minion Damage', eq.minionDamagePct + (off?.minionDamagePct ?? 0), ca.minionDamagePct, '%'));

  // Universal high-impact deltas (only count skill levels the build's skills receive)
  const eqRelevantLvls =
    (equipped.relevantSkillLevels ?? getRelevantSkillLevels(eq, profile)) +
    (options.displacedOffhand?.relevantSkillLevels ?? 0);
  const caRelevantLvls = candidate.relevantSkillLevels ?? getRelevantSkillLevels(ca, profile);
  pushIf(makeDelta('skillLvls', 'Skill Levels', eqRelevantLvls, caRelevantLvls));
  pushIf(makeDelta('spirit', 'Spirit', eqSide.spirit, ca.flatSpirit));
  pushIf(makeDelta('spiritPct', 'Spirit', eqSide.spiritPct, ca.spiritPct, '%'));
  pushIf(makeDelta('life', 'Life', eqSide.life, ca.totalLife));
  pushIf(makeDelta('eleRes', 'Total Ele Res', eqSide.eleRes, ca.totalElementalRes, '%'));
  pushIf(makeDelta('fireRes', 'Fire Res', eqSide.fire, ca.fireRes, '%'));
  pushIf(makeDelta('coldRes', 'Cold Res', eqSide.cold, ca.coldRes, '%'));
  pushIf(makeDelta('lightningRes', 'Lightning Res', eqSide.lightning, ca.lightningRes, '%'));
  pushIf(makeDelta('chaosRes', 'Chaos Res', eqSide.chaos, ca.chaosRes, '%'));
  pushIf(makeDelta('ms', 'Movement Speed', eq.movementSpeed, ca.movementSpeed, '%'));
  pushIf(makeDelta('defense', 'Total Base Defense', eqSide.defense, ca.totalDefense));
  pushIf(makeDelta('openSockets', 'Empty Rune Sockets', eq.emptySockets, ca.emptySockets));

  // --- Warnings, and the major losses that cap a positive verdict ---
  const majorLosses: string[] = [];
  const neededLoss = (label: string, needed: boolean, before: number, after: number) => {
    if (!needed || after >= before) return;
    warnings.push(`Loses ${before - after}% ${label} Resistance (marked as needed).`);
    if (before - after >= 20) majorLosses.push(`you lose ${before - after}% ${label} Resistance — cover it elsewhere first`);
  };
  neededLoss('Fire', priorities.needFireRes, eqSide.fire, ca.fireRes);
  neededLoss('Cold', priorities.needColdRes, eqSide.cold, ca.coldRes);
  neededLoss('Lightning', priorities.needLightningRes, eqSide.lightning, ca.lightningRes);

  const resDrop = eqSide.eleRes - ca.totalElementalRes;
  if (resDrop >= 25) {
    warnings.push(`Significant resistance drop (−${resDrop}% total Ele Res). Make sure another slot covers it.`);
    majorLosses.push(`you lose ${resDrop}% total Elemental Resistance — cover it elsewhere first`);
  }
  // Spirit pays for minions and auras in fixed amounts: any loss can switch one off. What % increased
  // Spirit is worth depends on base Spirit the app doesn't know, so a flat-for-% trade is only flagged.
  const flatSpiritChange = ca.flatSpirit - eqSide.spirit;
  const spiritPctChange = ca.spiritPct - eqSide.spiritPct;
  const spiritLost = [
    flatSpiritChange < 0 ? `${-flatSpiritChange} Spirit` : '',
    spiritPctChange < 0 ? `${-spiritPctChange}% increased Spirit` : '',
  ]
    .filter(Boolean)
    .join(' and ');
  const surelyLosesSpirit = weights.spirit >= 0.6 && spiritLost !== '' && flatSpiritChange <= 0 && spiritPctChange <= 0;
  if (surelyLosesSpirit) {
    warnings.push(`Loses ${spiritLost} — check your minions and auras still fit.`);
  } else if (weights.spirit >= 0.6 && spiritLost) {
    warnings.push(`Trades ${spiritLost} for other Spirit — whether you keep enough depends on your base Spirit; check your minions and auras still fit.`);
  }
  if (candidate.item.slot === 'boots' && ca.movementSpeed < eq.movementSpeed) {
    const msLoss = eq.movementSpeed - ca.movementSpeed;
    warnings.push(`Slower boots (−${msLoss}% Movement Speed) — usually feels worse during leveling.`);
    if (msLoss >= 10) majorLosses.push(`you lose ${msLoss}% Movement Speed`);
  }

  // Weapon DPS loss on attack builds. Gaining 2+ skill levels can justify a moderate loss.
  const levelGain = caRelevantLvls - eqRelevantLvls;
  let dpsChangePct = 0;
  if (attackWeapons && eq.totalDps > 0) {
    dpsChangePct = Math.round(((ca.totalDps - eq.totalDps) / eq.totalDps) * 100);
    const dpsLoss = -dpsChangePct;
    if (dpsLoss >= 25) {
      warnings.push(`Weapon DPS drops ${dpsLoss}%${levelGain > 0 ? ` (for ${signed(levelGain)} Skill Levels)` : ''}.`);
      const levelsJustify = (levelGain >= 1 && dpsLoss < 40) || (levelGain >= 2 && dpsLoss < 50);
      if (!levelsJustify) majorLosses.push(`weapon DPS drops ${dpsLoss}%`);
    }
  }

  // Two-handed candidate pushing out an offhand: always say so; cap only for a real offhand.
  if (options.displacedOffhand) {
    const offEval = options.displacedOffhand;
    warnings.unshift(`Two-handed — replaces ${offEval.item.name} too.`);
    if (offEval.grade === 'S' || offEval.grade === 'A' || offEval.grade === 'B') {
      const parts = [
        offLife > 0 ? `−${offLife} Life` : null,
        off && off.totalElementalRes > 0 ? `−${off.totalElementalRes}% Res` : null,
      ].filter(Boolean);
      majorLosses.unshift(`you give up ${offEval.item.name}${parts.length ? ` (${parts.join(', ')})` : ''}`);
    }
  } else if (equipped.item.isTwoHanded && candidate.item.isWeapon && !candidate.item.isTwoHanded) {
    highlights.push('One-handed — leaves room for an offhand, which this comparison does not count.');
  }

  if (unmetAttrs.length > 0) {
    warnings.push(`Cannot equip right now: unmet attribute requirement (${unmetAttrs.join(', ')}).`);
  }
  if (candidate.item.requirements.level > priorities.characterLevel) {
    warnings.push(`Needs Lv.${candidate.item.requirements.level} — you're Lv.${priorities.characterLevel}.`);
  } else if (candidate.item.requirements.unmet?.level) {
    warnings.push(`Cannot equip yet: requires Lv.${candidate.item.requirements.level} (unmet).`);
  }

  const reqStrDiff = candidate.item.requirements.str - equipped.item.requirements.str;
  const reqDexDiff = candidate.item.requirements.dex - equipped.item.requirements.dex;
  const reqIntDiff = candidate.item.requirements.int - equipped.item.requirements.int;
  if (reqStrDiff >= 25 && !candidate.item.requirements.unmet?.str) {
    warnings.push(`Needs +${reqStrDiff} more Strength to equip.`);
  }
  if (reqDexDiff >= 25 && !candidate.item.requirements.unmet?.dex) {
    warnings.push(`Needs +${reqDexDiff} more Dexterity to equip.`);
  }
  if (reqIntDiff >= 25 && !candidate.item.requirements.unmet?.int) {
    warnings.push(`Needs +${reqIntDiff} more Intelligence to equip.`);
  }

  // --- Highlights ---
  const lockedForOrbs = candidate.item.corrupted || candidate.item.mirrored || candidate.item.sanctified;
  const canSocket = !candidate.item.mirrored && !candidate.item.sanctified;
  if (canSocket && ca.emptySockets > eq.emptySockets) {
    highlights.push(`Candidate has ${ca.emptySockets} empty rune socket(s) — it gets stronger once socketed.`);
  }
  if (candidate.item.rarity === 'Magic' && !lockedForOrbs && candidate.score >= equipped.score - 8) {
    highlights.push('Magic item already rivals your equipped gear — a Regal Orb could make it a clear upgrade.');
  }
  for (const d of deltas) {
    if (d.sentiment === 'upgrade' && (d.key === 'totalDps' || d.key === 'skillLvls' || d.key === 'ms')) {
      const pctText = d.deltaPct ? ` (+${d.deltaPct}%)` : '';
      highlights.push(`+${d.delta}${d.unit ?? ''} ${d.label}${pctText}`);
    }
  }

  // --- Verdict ---
  const scoreDelta = candidate.score - equipped.score;
  const eqName = equipped.item.name;
  const craftUpsides = [
    canSocket && ca.emptySockets > 0 ? `fill ${ca.emptySockets} socket${ca.emptySockets > 1 ? 's' : ''}` : null,
    !lockedForOrbs && candidate.item.rarity === 'Magic' ? 'Regal' : null,
    // Same gate as the craft plan: an Exalt needs a B-grade item as it is.
    !lockedForOrbs && candidate.item.rarity === 'Rare' && ca.estimatedOpenAffixes >= 2 && candidate.score >= 52
      ? 'Exalt'
      : null,
  ].filter((x): x is string => Boolean(x));

  let verdict: UpgradeVerdict;
  let headline: string;
  if (scoreDelta >= 12) {
    verdict = 'Strong Upgrade';
    headline = `Clear upgrade over ${eqName} (${signed(scoreDelta)}).`;
  } else if (scoreDelta >= 4) {
    verdict = 'Upgrade';
    headline = `Upgrade over ${eqName} (${signed(scoreDelta)}).${resDrop > 0 ? ' Check your resistances.' : ''}`;
  } else if (scoreDelta >= -8 && craftUpsides.length > 0) {
    verdict = 'Craft Potential';
    headline =
      scoreDelta < 0
        ? `Behind as-is (${signed(scoreDelta)}), likely ahead once crafted: ${craftUpsides.join(', ')}.`
        : `About even as-is (${signed(scoreDelta)}), likely ahead once crafted: ${craftUpsides.join(', ')}.`;
  } else if (scoreDelta >= -5) {
    verdict = 'Sidegrade / Situational';
    headline = `About even with ${eqName} — swap only for the stats you need.`;
  } else {
    verdict = 'Downgrade';
    headline = `Weaker than ${eqName} (${signed(scoreDelta)}) — keep what you have.`;
  }

  // A much stronger attack weapon that costs no skill levels is never a Downgrade.
  if (verdict === 'Downgrade' && dpsChangePct >= 25 && levelGain >= 0) {
    verdict = 'Sidegrade / Situational';
    headline = `About even with ${eqName} — swap only for the stats you need.`;
  }

  let cappedBy: string | undefined;
  if (majorLosses.length > 0 && POSITIVE_VERDICTS.includes(verdict)) {
    cappedBy = majorLosses[0];
    verdict = 'Trade-off';
    headline = cappedBy.startsWith('you give up')
      ? `Better weapon, but ${cappedBy}.`
      : scoreDelta < 0
        ? `Could pull ahead once crafted, but ${cappedBy}.`
        : `Better on paper (${signed(scoreDelta)}), but ${cappedBy}.`;
  } else if (options.displacedOffhand && (verdict === 'Strong Upgrade' || verdict === 'Upgrade')) {
    headline = `Upgrade even without ${options.displacedOffhand.item.name} (${signed(scoreDelta)}).`;
  }

  // --- How the differences weigh for this playstyle ---
  const eqParts = addParts(equipped.scoreParts, options.displacedOffhand?.scoreParts);
  const caParts = candidate.scoreParts;
  const factorDiff = new Map<ScoreFactor, number>();
  if (eqParts && caParts) {
    for (const f of new Set([...Object.keys(eqParts), ...Object.keys(caParts)]) as Set<ScoreFactor>) {
      factorDiff.set(f, (caParts[f] ?? 0) - (eqParts[f] ?? 0));
    }
    const coreFloor = CORE_SHARE * Math.max(totalPoints(eqParts), totalPoints(caParts), 1);
    for (const d of deltas) {
      const f = DELTA_FACTOR[d.key];
      if (f && Math.max(eqParts[f] ?? 0, caParts[f] ?? 0) >= coreFloor) d.core = true;
    }
    const impact = (d: StatDelta) => Math.abs(factorDiff.get(DELTA_FACTOR[d.key]) ?? 0);
    deltas.sort((a, b) => impact(b) - impact(a));
  }

  let lean: ComparisonResult['lean'];
  if (verdict === 'Sidegrade / Situational') {
    const closeCall = `Close call with ${eqName}.`;
    const neededResLoss = (
      [
        ['Fire', priorities.needFireRes, eqSide.fire, ca.fireRes],
        ['Cold', priorities.needColdRes, eqSide.cold, ca.coldRes],
        ['Lightning', priorities.needLightningRes, eqSide.lightning, ca.lightningRes],
        ['Chaos', priorities.needChaosRes, eqSide.chaos, ca.chaosRes],
      ] as const
    ).find(([, needed, before, after]) => needed && before - after >= 5);
    const ranked = [...factorDiff.entries()].sort((a, b) => b[1] - a[1]);
    const gain = ranked[0] && ranked[0][1] >= MEANINGFUL_POINTS ? ranked[0] : undefined;
    const last = ranked[ranked.length - 1];
    const loss = last && last[1] <= -MEANINGFUL_POINTS ? last : undefined;
    const gainText = gain ? describeFactor(gain[0], 1, deltas) : undefined;
    const lossText = loss ? describeFactor(loss[0], -1, deltas).replace(/^[−+]/, '') : undefined;

    lean = 'keep';
    if (surelyLosesSpirit) {
      headline = `${closeCall} Lean keep: you'd lose ${spiritLost}, which can switch off a minion or aura.`;
    } else if (neededResLoss) {
      const [label, , before, after] = neededResLoss;
      headline = `${closeCall} Lean keep: you'd lose ${before - after}% ${label} Resistance, which you marked as needed.`;
    } else if (gain && scoreDelta >= 0 && gain[1] >= 1.5 * MEANINGFUL_POINTS && gain[1] > -(loss?.[1] ?? 0)) {
      lean = 'swap';
      headline = loss
        ? `${closeCall} Lean swap: ${gainText} outweighs losing ${lossText}.`
        : `${closeCall} Lean swap: ${gainText}, and it gives up nothing ${profile.name} relies on.`;
    } else if (loss && (!gain || -loss[1] >= gain[1])) {
      headline = gain
        ? `${closeCall} Lean keep: losing ${lossText} outweighs ${gainText}.`
        : `${closeCall} Lean keep: losing ${lossText} isn't worth it.`;
    } else if (loss) {
      headline = `${closeCall} Lean keep: ${gainText} and losing ${lossText} roughly cancel out.`;
    } else if (gain && scoreDelta < 0) {
      headline = `${closeCall} Lean keep: ${gainText} doesn't make up for small losses across the board.`;
    } else if (deltas.length > 0 && deltas.every((d) => d.sentiment === 'upgrade')) {
      const best = DELTA_FACTOR[deltas[0].key];
      const what = best ? describeFactor(best, 1, deltas) : `${signed(deltas[0].delta)} ${deltas[0].label}`;
      headline = `${closeCall} Lean keep: only slightly better (${what}), not worth a swap on its own.`;
    } else {
      headline = `${closeCall} Lean keep: no difference here matters much for ${profile.name}.`;
    }
  }

  const blockers = [
    ...unmetAttrs,
    ...(candidate.item.requirements.level > priorities.characterLevel || candidate.item.requirements.unmet?.level
      ? [`Lv.${candidate.item.requirements.level}`]
      : []),
  ];
  if (blockers.length > 0 && verdict !== 'Downgrade') headline += ` Needs ${blockers.join(', ')} first.`;

  return {
    equipped,
    candidate,
    scoreDelta,
    verdict,
    headline,
    cappedBy,
    deltas,
    warnings,
    highlights,
    lean,
  };
}
