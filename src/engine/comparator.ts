import {
  ComparisonResult,
  ItemEvaluation,
  StatDelta,
  UpgradeVerdict,
} from '../types/item';
import { BuildProfile, LevelingPriorities } from '../types/profile';
import {
  getRelevantSkillLevels,
  getUnmetAttributeLabels,
  getUnmetRequirementLabels,
} from './evaluator';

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
}

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `−${Math.abs(n)}`;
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
    // A displaced focus's spell stats belong to the equipped side too.
    const offSpell = (off?.spellDamagePct ?? 0) + (off?.elementalDamagePct ?? 0);
    pushIf(makeDelta('spellDmg', 'Spell / Ele Damage %', eq.spellDamagePct + eq.elementalDamagePct + offSpell, ca.spellDamagePct + ca.elementalDamagePct, '%'));
    pushIf(makeDelta('castSpeed', 'Cast Speed', eq.castSpeedPct + (off?.castSpeedPct ?? 0), ca.castSpeedPct, '%'));
    pushIf(makeDelta('minionDmg', 'Minion Damage', eq.minionDamagePct + (off?.minionDamagePct ?? 0), ca.minionDamagePct, '%'));
  }

  // Universal high-impact deltas (only count skill levels the build's skills receive)
  const eqRelevantLvls =
    (equipped.relevantSkillLevels ?? getRelevantSkillLevels(eq, profile)) +
    (options.displacedOffhand?.relevantSkillLevels ?? 0);
  const caRelevantLvls = candidate.relevantSkillLevels ?? getRelevantSkillLevels(ca, profile);
  pushIf(makeDelta('skillLvls', 'Skill Levels', eqRelevantLvls, caRelevantLvls));
  pushIf(makeDelta('spirit', 'Spirit', eqSide.spirit, ca.flatSpirit));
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
      : `Better on paper (${signed(scoreDelta)}), but ${cappedBy}.`;
  } else if (options.displacedOffhand && (verdict === 'Strong Upgrade' || verdict === 'Upgrade')) {
    headline = `Upgrade even without ${options.displacedOffhand.item.name} (${signed(scoreDelta)}).`;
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
  };
}
