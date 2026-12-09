import {
  AltMatch,
  ArchetypeMatch,
  ItemEvaluation,
  KeepForOthersRecommendation,
  ParsedItem,
} from '../types/item';
import {
  AscendancyOverrideMap,
  BuildProfile,
  CharacterLoadout,
  LevelingPriorities,
} from '../types/profile';
import { BUILTIN_PROFILES, DEFAULT_PRIORITIES, getProfileById } from './profiles';
import { compareEvaluations } from './comparator';
import { resolveEffectiveWeights } from './ascendancies';
import { applyBuildSetup } from './buildSetup';
import { comparisonLevel, evaluateItem } from './evaluator';
import { getDisplacedOffhand, getSlotShortLabel, pickComparisonSlot } from './slots';

function extractTopReason(ev: ItemEvaluation): string {
  const gemOrGood = ev.callouts.find((c) => c.severity === 'gem' || c.severity === 'good');
  if (gemOrGood) return gemOrGood.title;
  return ev.summary;
}

/** Below this required level an off-build item is a leveling piece for an alt, above it a trade piece. */
const TRADE_LEVEL = 45;

/**
 * Evaluates whether an item that is weak or mediocre for the active character is strong for:
 *  1) one of the player's other saved characters (alts), judged against what they wear, and/or
 *  2) another playstyle (or this one at the item's own level), for trade or a future alt.
 *
 * Thresholds are strict so ordinary junk never raises a keep flag.
 */
export function analyzeKeepForTradeOrAlts(
  currentEval: ItemEvaluation,
  options: {
    activeCharacterId: string;
    characters: CharacterLoadout[];
    customProfiles: BuildProfile[];
    ascendancyOverrides?: AscendancyOverrideMap;
  }
): KeepForOthersRecommendation | undefined {
  const { item } = currentEval;

  // Flasks and charms are scored build-agnostically; ungraded items get no keep advice.
  if (item.slot === 'flask' || item.slot === 'charm' || currentEval.assessment) return undefined;

  const altMatches: AltMatch[] = [];
  const archetypeMatches: ArchetypeMatch[] = [];

  // 1. Other saved characters (alts)
  for (const alt of options.characters) {
    if (alt.id === options.activeCharacterId) continue;

    const altProfile = applyBuildSetup(getProfileById(alt.profileId, options.customProfiles), alt.buildSetup);
    const altEval = evaluateItem(item, altProfile, alt.priorities, alt.ascendancy, options.ascendancyOverrides);

    let upgradeDelta: number | undefined;
    let comparedAsUpgrade = false;
    let slotLabel: string | undefined;
    const slotPick = pickComparisonSlot(
      item,
      alt.equipped,
      alt.activeWeaponSet,
      altProfile,
      alt.priorities,
      null,
      alt.ascendancy,
      options.ascendancyOverrides
    );
    const altEq = slotPick.selectedKey ? alt.equipped[slotPick.selectedKey] : undefined;
    if (slotPick.selectedKey && altEq && altEq.rawText !== item.rawText) {
      // Both sides at one level, so identical stats compare equal.
      const opts = { benchmarkLevel: comparisonLevel(item, altEq, alt.priorities.characterLevel) };
      const evaluate = (it: ParsedItem) =>
        evaluateItem(it, altProfile, alt.priorities, alt.ascendancy, options.ascendancyOverrides, opts);
      const displaced = getDisplacedOffhand(item, slotPick.selectedKey, alt.equipped, alt.ascendancy);
      const comparison = compareEvaluations(evaluate(altEq), evaluate(item), altProfile, alt.priorities, {
        displacedOffhand: displaced && evaluate(displaced),
        weights: resolveEffectiveWeights(altProfile, alt.ascendancy, options.ascendancyOverrides, alt.priorities.buildFocus).weights,
      });
      upgradeDelta = comparison.scoreDelta;
      comparedAsUpgrade = comparison.verdict === 'Upgrade' || comparison.verdict === 'Strong Upgrade';
      slotLabel = getSlotShortLabel(slotPick.selectedKey);
    }

    // An occupied slot needs a real as-is gain the comparison agrees with; an empty one a strong item.
    const isStrongForAlt =
      upgradeDelta !== undefined
        ? comparedAsUpgrade && altEval.score >= 58 && upgradeDelta >= 5
        : altEval.score >= 70;

    if (isStrongForAlt && (currentEval.score < 68 || altEval.score >= currentEval.score + 12)) {
      altMatches.push({
        characterId: alt.id,
        characterName: alt.name,
        characterLevel: alt.priorities.characterLevel,
        profileName: altProfile.name,
        score: altEval.score,
        grade: altEval.grade,
        upgradeDelta,
        slotLabel,
        reason: extractTopReason(altEval),
      });
    }
  }
  altMatches.sort((a, b) => b.score - a.score);

  // 2. Other playstyles, judged at the item's own level so a strong Lv.16 wand found at Lv.38 is
  //    judged for a Lv.16 character. The active playstyle is included when the item is well below
  //    the character's level (old leveling gear for an alt of the same build).
  const naturalLevel = Math.max(1, Math.min(80, item.requirements.level > 1 ? item.requirements.level : item.itemLevel || 1));
  // A jewel is kept for another build only when it is full (four mods) and, below, at least three
  // of them are high-impact for that build: a partly matching jewel is not worth a socket elsewhere.
  const jewelEligible =
    item.slot !== 'jewel' ||
    (currentEval.modContributions.length >= 4 &&
      item.mods.filter((m) => m.kind !== 'implicit' && m.kind !== 'enchant').length >= 4);
  if (currentEval.score < 72 && jewelEligible) {
    const neutralPriorities: LevelingPriorities = { ...DEFAULT_PRIORITIES, characterLevel: naturalLevel };
    // naturalLevel stops at 80, so measure "well below" against at most 80 too.
    const includeOwn = naturalLevel <= Math.min(currentEval.benchmarkLevel, 80) - 10;
    // A character whose settings change its playstyle (say Minion Army played with spells) is a
    // different build from that playstyle as it comes, so the playstyle itself is worth asking.
    const active = options.characters.find((c) => c.id === options.activeCharacterId);
    const ownPreset = BUILTIN_PROFILES.find((p) => p.id === currentEval.profileId);
    const playsOwnPresetAsIs = !ownPreset || applyBuildSetup(ownPreset, active?.buildSetup) === ownPreset;

    for (const candidateProfile of BUILTIN_PROFILES) {
      if (candidateProfile.id === 'playstyle_general') continue;
      if (candidateProfile.id === currentEval.profileId && playsOwnPresetAsIs && !includeOwn) continue;

      const otherEval = evaluateItem(item, candidateProfile, neutralPriorities);
      const highMatches = otherEval.modContributions.filter((c) => c.impact === 'high').length;
      if (item.slot === 'jewel' && highMatches < 3) continue;

      if (otherEval.score >= 70 && otherEval.score >= currentEval.score + 18) {
        archetypeMatches.push({
          profileId: candidateProfile.id,
          profileName: candidateProfile.name,
          score: otherEval.score,
          grade: otherEval.grade,
          reason: extractTopReason(otherEval),
        });
      }
    }
    archetypeMatches.sort((a, b) => b.score - a.score);
  }

  const topAlts = altMatches.slice(0, 2);
  const topArchetypes = archetypeMatches.slice(0, 3);
  if (topAlts.length === 0 && topArchetypes.length === 0) return undefined;

  if (topAlts.length > 0) {
    const bestAlt = topAlts[0];
    const hasDelta = bestAlt.upgradeDelta !== undefined && bestAlt.slotLabel;
    return {
      kind: 'alt_upgrade',
      headline: hasDelta
        ? `Upgrade for ${bestAlt.characterName} (+${bestAlt.upgradeDelta} over their ${bestAlt.slotLabel}).`
        : `Good for ${bestAlt.characterName} — ${bestAlt.grade} for ${bestAlt.profileName}`,
      detail: `Strong for ${bestAlt.characterName} (Lv.${bestAlt.characterLevel} ${bestAlt.profileName}): ${bestAlt.reason}.`,
      altMatches: topAlts,
      archetypeMatches: topArchetypes,
    };
  }

  const best = topArchetypes[0];
  const forTrade = naturalLevel >= TRADE_LEVEL || (best.grade === 'S' && (item.rarity === 'Unique' || item.slot === 'jewel'));
  return {
    kind: 'trade_or_alt',
    headline: forTrade
      ? `Keep for Trade — ${best.grade} for ${best.profileName}`
      : `Good for an Alt — ${best.grade} for ${best.profileName}`,
    detail: forTrade
      ? `Not for this build, but a ${best.profileName} player would want it. Stash or sell it.`
      : `Strong for a Lv.${naturalLevel} ${best.profileName} character. Stash it if you plan to level one; otherwise vendor.`,
    altMatches: [],
    archetypeMatches: topArchetypes,
  };
}

/**
 * Attaches a `keepForOthers` recommendation when warranted. For weak (D) and wrong-type items the
 * action half of the verdict comes from the keep result, so "Vendor" never sits beside "Keep".
 */
export function attachKeepForOthers(
  evaluation: ItemEvaluation,
  options: {
    activeCharacterId: string;
    characters: CharacterLoadout[];
    customProfiles: BuildProfile[];
    ascendancyOverrides?: AscendancyOverrideMap;
  }
): ItemEvaluation {
  const rec = analyzeKeepForTradeOrAlts(evaluation, options);
  if (!rec) return evaluation;

  const action =
    rec.kind === 'alt_upgrade'
      ? `Stash for ${rec.altMatches[0].characterName}`
      : rec.headline.startsWith('Keep for Trade')
        ? 'Keep for Trade'
        : 'Stash for an Alt';
  const needs = evaluation.verdict.match(/ · Needs .+$/)?.[0] ?? '';
  // Another build's attributes differ, so an item stashed for others only keeps the level it needs.
  const needsLevel = needs.match(/ · Needs Lv\.\d+/)?.[0] ?? '';
  let verdict = evaluation.verdict;
  if (evaluation.incompatibleReason) {
    const head = evaluation.item.isWeapon ? 'Wrong Weapon Type' : 'Wrong Offhand';
    verdict = `${head} — ${action}${needsLevel}`;
  } else if (evaluation.grade === 'D') {
    verdict = `Weak for This Build — ${action}${needs}`;
  }

  return { ...evaluation, verdict, keepForOthers: rec };
}
