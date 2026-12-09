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
  isItemCompatibleWithProfile,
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

export function compareEvaluations(
  equipped: ItemEvaluation,
  candidate: ItemEvaluation,
  profile: BuildProfile,
  priorities: LevelingPriorities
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
  const candidateCompat = isItemCompatibleWithProfile(candidate.item, profile);
  const candidateIncompatibleReason =
    candidate.incompatibleReason ?? (!candidateCompat.compatible ? candidateCompat.reason : undefined);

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

  // Weapon DPS deltas
  if (equipped.item.isWeapon || candidate.item.isWeapon) {
    const isCaster =
      profile.damageStyle === 'spell_caster' ||
      profile.damageStyle === 'minion' ||
      profile.damageStyle === 'dot_chaos';

    if (!isCaster) {
      pushIf(makeDelta('totalDps', 'Total Weapon DPS', eq.totalDps, ca.totalDps, ' DPS'));
      pushIf(makeDelta('pDps', 'Physical DPS', eq.pDps, ca.pDps, ' pDPS'));
      pushIf(makeDelta('eDps', 'Elemental DPS', eq.eDps, ca.eDps, ' eDPS'));
    } else {
      pushIf(makeDelta('spellDmg', 'Spell / Ele Damage %', eq.spellDamagePct + eq.elementalDamagePct, ca.spellDamagePct + ca.elementalDamagePct, '%'));
      pushIf(makeDelta('castSpeed', 'Cast Speed', eq.castSpeedPct, ca.castSpeedPct, '%'));
      pushIf(makeDelta('minionDmg', 'Minion Damage', eq.minionDamagePct, ca.minionDamagePct, '%'));
    }
  }

  // Universal high-impact deltas (only count +Skill Levels matching the build's skillTags!)
  const eqRelevantLvls = equipped.relevantSkillLevels ?? getRelevantSkillLevels(eq, profile);
  const caRelevantLvls = candidate.relevantSkillLevels ?? getRelevantSkillLevels(ca, profile);
  pushIf(makeDelta('skillLvls', '+Skill Levels', eqRelevantLvls, caRelevantLvls));
  pushIf(makeDelta('spirit', 'Spirit', eq.flatSpirit, ca.flatSpirit));
  pushIf(makeDelta('life', 'Effective Life', eq.totalLife, ca.totalLife));
  pushIf(makeDelta('eleRes', 'Total Ele Res', eq.totalElementalRes, ca.totalElementalRes, '%'));
  pushIf(makeDelta('fireRes', 'Fire Res', eq.fireRes, ca.fireRes, '%'));
  pushIf(makeDelta('coldRes', 'Cold Res', eq.coldRes, ca.coldRes, '%'));
  pushIf(makeDelta('lightningRes', 'Lightning Res', eq.lightningRes, ca.lightningRes, '%'));
  pushIf(makeDelta('chaosRes', 'Chaos Res', eq.chaosRes, ca.chaosRes, '%'));
  pushIf(makeDelta('ms', 'Movement Speed', eq.movementSpeed, ca.movementSpeed, '%'));
  pushIf(makeDelta('defense', 'Total Base Defense', eq.totalDefense, ca.totalDefense));
  pushIf(makeDelta('openSockets', 'Empty Rune Sockets', eq.emptySockets, ca.emptySockets));

  // Warnings for hidden downsides
  if (priorities.needFireRes && ca.fireRes < eq.fireRes) {
    warnings.push(`Loses ${eq.fireRes - ca.fireRes}% Fire Resistance (marked as needed).`);
  }
  if (priorities.needColdRes && ca.coldRes < eq.coldRes) {
    warnings.push(`Loses ${eq.coldRes - ca.coldRes}% Cold Resistance (marked as needed).`);
  }
  if (priorities.needLightningRes && ca.lightningRes < eq.lightningRes) {
    warnings.push(`Loses ${eq.lightningRes - ca.lightningRes}% Lightning Resistance (marked as needed).`);
  }
  if (eq.totalElementalRes - ca.totalElementalRes >= 25) {
    warnings.push(
      `Significant resistance drop (-${eq.totalElementalRes - ca.totalElementalRes}% total Ele Res). Make sure another slot covers it.`
    );
  }
  if (candidate.item.slot === 'boots' && ca.movementSpeed < eq.movementSpeed) {
    warnings.push(
      `Slower boots (-${eq.movementSpeed - ca.movementSpeed}% Movement Speed) — usually feels worse during leveling.`
    );
  }
  if (unmetAttrs.length > 0) {
    warnings.push(
      `Cannot equip right now: unmet attribute requirement (${unmetAttrs.join(', ')}).`
    );
  }
  if (candidate.item.requirements.level > priorities.characterLevel) {
    warnings.push(
      `Cannot equip yet: requires Lv.${candidate.item.requirements.level} (current Lv.${priorities.characterLevel}).`
    );
  } else if (candidate.item.requirements.unmet?.level) {
    warnings.push(
      `Cannot equip yet: requires Lv.${candidate.item.requirements.level} (unmet).`
    );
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

  // Highlights
  if (ca.emptySockets > eq.emptySockets) {
    highlights.push(
      `Candidate has ${ca.emptySockets} empty rune socket(s) — actual power will be even higher once socketed!`
    );
  }
  if (candidate.item.rarity === 'Magic' && candidate.score >= equipped.score - 8) {
    highlights.push(
      'Magic item already rivals your equipped gear — Regaling it could turn it into a massive upgrade.'
    );
  }
  for (const d of deltas) {
    if (d.sentiment === 'upgrade' && (d.key === 'totalDps' || d.key === 'skillLvls' || d.key === 'ms')) {
      const pctText = d.deltaPct ? ` (+${d.deltaPct}%)` : '';
      highlights.push(`+${d.delta}${d.unit ?? ''} ${d.label}${pctText}`);
    }
  }

  const scoreDelta = candidate.score - equipped.score;
  const unmetBlockers = [
    ...unmetAttrs,
    ...(candidate.item.requirements.level > priorities.characterLevel ||
    candidate.item.requirements.unmet?.level
      ? [`Lv.${candidate.item.requirements.level}`]
      : []),
  ];
  let verdict: UpgradeVerdict;
  let headline: string;

  if (scoreDelta >= 12) {
    verdict = 'Strong Upgrade';
    headline =
      unmetBlockers.length > 0
        ? `Strong upgrade once equippable (+${scoreDelta} pts) — needs ${unmetBlockers.join(', ')}.`
        : `Clear upgrade (+${scoreDelta} pts) over ${equipped.item.name}.`;
  } else if (scoreDelta >= 4) {
    verdict = 'Upgrade';
    headline =
      unmetBlockers.length > 0
        ? `Upgrade once equippable (+${scoreDelta} pts) — needs ${unmetBlockers.join(', ')}.`
        : `Solid upgrade (+${scoreDelta} pts) — double-check any resistance trade-offs.`;
  } else if (
    scoreDelta >= -8 &&
    !candidate.item.corrupted &&
    (ca.emptySockets > 0 || candidate.item.rarity === 'Magic' || ca.estimatedOpenAffixes >= 2)
  ) {
    verdict = 'Craft Potential';
    headline = `Close as-is (${scoreDelta >= 0 ? '+' : ''}${scoreDelta} pts), but runes/orbs can push it ahead.`;
  } else if (scoreDelta >= -5) {
    verdict = 'Sidegrade / Situational';
    headline = `Roughly even (${scoreDelta >= 0 ? '+' : ''}${scoreDelta} pts) — pick based on resists or feel.`;
  } else {
    verdict = 'Downgrade';
    headline = `Weaker than equipped (${scoreDelta} pts) — keep ${equipped.item.name}.`;
  }

  return {
    equipped,
    candidate,
    scoreDelta,
    verdict,
    headline,
    deltas,
    warnings,
    highlights,
  };
}
