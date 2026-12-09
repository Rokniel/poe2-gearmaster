import {
  AltMatch,
  ArchetypeMatch,
  ItemEvaluation,
  KeepForOthersRecommendation,
} from '../types/item';
import {
  AscendancyOverrideMap,
  BuildProfile,
  CharacterLoadout,
  LevelingPriorities,
} from '../types/profile';
import { BUILTIN_PROFILES, DEFAULT_PRIORITIES, getProfileById } from './profiles';
import { evaluateItem } from './evaluator';
import { pickComparisonSlot } from './slots';

function extractTopReason(ev: ItemEvaluation): string {
  const gemOrGood = ev.callouts.find((c) => c.severity === 'gem' || c.severity === 'good');
  if (gemOrGood) return gemOrGood.title;
  return ev.summary;
}

/**
 * Evaluates whether an item that is weak/mediocre for the currently active character
 * is actually exceptional for:
 *  1) One of the player's OTHER saved CharacterLoadouts (Alts), and/or
 *  2) Another PoE 2 Playstyle archetype (Trade / future Alt value).
 *
 * Strictly filtered with high thresholds so ordinary junk never triggers false alarms.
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

  // Flasks & Charms are universal (already scored build-agnostically), skip cross-build scan
  if (item.slot === 'flask' || item.slot === 'charm' || item.slot === 'other') {
    return undefined;
  }

  // Unidentified items cannot be judged yet
  if (item.unidentified) {
    return undefined;
  }

  const altMatches: AltMatch[] = [];
  const archetypeMatches: ArchetypeMatch[] = [];

  // 1. Check all OTHER saved characters (Alts)
  for (const alt of options.characters) {
    if (alt.id === options.activeCharacterId) continue;

    const altProfile = getProfileById(alt.profileId, options.customProfiles);
    const altEval = evaluateItem(
      item,
      altProfile,
      alt.priorities,
      alt.ascendancy,
      options.ascendancyOverrides
    );

    // Check if it beats what that alt currently wears in that slot
    let upgradeDelta: number | undefined;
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
    if (slotPick.selectedKey) {
      const altEq = alt.equipped[slotPick.selectedKey];
      if (altEq && altEq.rawText !== item.rawText) {
        const altEqEval = evaluateItem(
          altEq,
          altProfile,
          alt.priorities,
          alt.ascendancy,
          options.ascendancyOverrides
        );
        upgradeDelta = altEval.score - altEqEval.score;
      }
    }

    const isStrongForAlt =
      altEval.score >= 70 || (upgradeDelta !== undefined && upgradeDelta >= 12 && altEval.score >= 58);

    // Only surface if it's meaningfully better for the alt than for the active character (or active char doesn't want it)
    if (isStrongForAlt && (currentEval.score < 68 || altEval.score >= currentEval.score + 12)) {
      altMatches.push({
        characterId: alt.id,
        characterName: alt.name,
        characterLevel: alt.priorities.characterLevel,
        profileName: altProfile.name,
        score: altEval.score,
        grade: altEval.grade,
        upgradeDelta,
        reason: extractTopReason(altEval),
      });
    }
  }

  altMatches.sort((a, b) => b.score - a.score);

  // 2. Check other built-in Playstyles for Trade / Future Alt value
  // Only show generic trade/alt alerts when the item isn't already A/S-tier for your current character
  // (or when another archetype scores dramatically higher, e.g., an off-build S-tier Unique/Weapon/Jewel).
  if (currentEval.score < 72) {
    // Benchmark against the item's own natural level bracket so a god-tier Lv.16 leveling wand
    // dropped while you're Lv.38 is judged fairly for a Lv.16 character!
    const naturalLevel = Math.max(
      1,
      Math.min(80, item.requirements.level > 1 ? item.requirements.level : item.itemLevel || 1)
    );
    const neutralPriorities: LevelingPriorities = {
      ...DEFAULT_PRIORITIES,
      characterLevel: naturalLevel,
    };

    for (const candidateProfile of BUILTIN_PROFILES) {
      if (
        candidateProfile.id === currentEval.profileId ||
        candidateProfile.id === 'playstyle_general'
      ) {
        continue;
      }

      const otherEval = evaluateItem(item, candidateProfile, neutralPriorities);

      // Strict bar: must be solid Grade A or S (70+) AND significantly better than for current build (+18 pts)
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

  if (topAlts.length === 0 && topArchetypes.length === 0) {
    return undefined;
  }

  if (topAlts.length > 0) {
    const bestAlt = topAlts[0];
    const deltaNote =
      bestAlt.upgradeDelta !== undefined && bestAlt.upgradeDelta > 0
        ? ` (+${bestAlt.upgradeDelta} pts over their equipped slot)`
        : '';
    return {
      kind: 'alt_upgrade',
      headline: `Keep for Alt: ${bestAlt.characterName} (${bestAlt.grade} · ${bestAlt.score}/100)`,
      detail: `Strong fit for ${bestAlt.characterName} (Lv.${bestAlt.characterLevel} ${bestAlt.profileName})${deltaNote} — ${bestAlt.reason}.`,
      altMatches: topAlts,
      archetypeMatches: topArchetypes,
    };
  }

  const bestArch = topArchetypes[0];
  const tierWord = bestArch.grade === 'S' ? 'Exceptional' : 'Strong';
  return {
    kind: 'trade_or_alt',
    headline: `Keep for Trade / Alts (${bestArch.grade} · ${bestArch.score}/100 for ${bestArch.profileName})`,
    detail: `${tierWord} for its level on ${bestArch.profileName} — ${bestArch.reason}. Don't vendor just because it doesn't fit your current build!`,
    altMatches: [],
    archetypeMatches: topArchetypes,
  };
}

/**
 * Attaches a `keepForOthers` recommendation to `evaluation` if warranted,
 * and softens a "Safe to Vendor" verdict so players don't accidentally trash valuable off-build loot.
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

  const softenedVerdict =
    evaluation.verdict.includes('Safe to Vendor') ||
    evaluation.verdict.includes('Weak / Off-Build') ||
    evaluation.verdict.includes('Incompatible') ||
    evaluation.verdict.includes('Mostly Filler')
      ? rec.kind === 'alt_upgrade'
        ? `Not for This Character — Stash for ${rec.altMatches[0].characterName}`
        : 'Not for Your Build — Keep for Trade / Alts'
      : evaluation.verdict;

  return {
    ...evaluation,
    verdict: softenedVerdict,
    keepForOthers: rec,
  };
}
