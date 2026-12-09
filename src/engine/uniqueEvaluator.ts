import uniquesData from '../data/uniques.json';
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
} from '../types/profile';

export interface CuratedUniqueEntry {
  name: string;
  slot: string;
  tier: Grade;
  archetypes: string[]; // empty = universal across all builds
  role: string;
  levelingNote: string;
  watchOut: string;
}

const CURATED_UNIQUES: CuratedUniqueEntry[] = uniquesData as CuratedUniqueEntry[];

interface UniqueMechanicPattern {
  regex: RegExp;
  label: string;
  bonus: number;
  detail: string;
}

/**
 * Pattern engine that recognizes build-enabling Unique mechanics on ANY Unique,
 * including all 66 brand-new and 47 reworked PoE 2 v1.0 Uniques!
 */
const UNIQUE_MECHANIC_PATTERNS: UniqueMechanicPattern[] = [
  {
    regex: /grants skill:\s*(.+)/i,
    label: 'Grants Unique Active Skill',
    bonus: 18,
    detail: 'Provides a dedicated skill that can socket Support Gems directly.',
  },
  {
    regex: /increased bonuses gained from equipped (quiver|rings|left ring|right ring|shield|focus|helmet|body|gloves|boots)/i,
    label: 'Slot Multiplier Unique',
    bonus: 28,
    detail: 'Multiplies stats from another gear slot — raw stats on this item alone understate its real power!',
  },
  {
    regex: /per (?:\d+\s+(?:strength|dexterity|intelligence|life|mana|spirit|energy shield|evasion|armour)|player level)/i,
    label: 'Stat-Stacking Scaling',
    bonus: 26,
    detail: 'Build-defining stat-stacker — scales continuously as you stack the referenced stat.',
  },
  {
    regex: /(converted to|apply to|instead of|count as|counts as)/i,
    label: 'Rule-Bending Conversion / Mechanic',
    bonus: 22,
    detail: 'Changes core scaling rules (conversion, substitution, or cross-stat scaling) — evaluate around the synergy.',
  },
  {
    regex: /always (ignite|shock|freeze|chill|poison|bleed|crit|critical|hit|pierce)/i,
    label: 'Guaranteed Combat Effect',
    bonus: 22,
    detail: 'Guaranteed ailment, hit, or crit enables combos without passive-tree investment.',
  },
  {
    regex: /cannot be (frozen|chilled|stunned|shocked|ignited|slowed|blinded|poisoned)/i,
    label: 'Defensive Immunity',
    bonus: 18,
    detail: 'Built-in immunity solves major campaign/boss hazards.',
  },
  {
    regex: /additional (arrow|arrows|projectile|projectiles|charm slot|curse|totem|minion|trap|mine)/i,
    label: 'Extra Projectile / Slot / Limit',
    bonus: 24,
    detail: 'Raises a hard mechanical cap — very high value compared to standard Rare mods.',
  },
  {
    regex: /\+\d+%?\s+to maximum (fire|cold|lightning|chaos|all elemental) resistance/i,
    label: '+Maximum Resistance Cap',
    bonus: 20,
    detail: 'Raises resistance caps above 75%, dramatically multiplying elemental survivability.',
  },
  {
    regex: /(steal|nearby enemies|in your presence|on kill|on hit|when you)/i,
    label: 'Unique Trigger / Aura Effect',
    bonus: 14,
    detail: 'Provides a conditional trigger or presence aura that standard Rares cannot roll.',
  },
];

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

export function findCuratedUnique(name: string): CuratedUniqueEntry | undefined {
  const target = name.trim().toLowerCase();
  return CURATED_UNIQUES.find((u) => u.name.toLowerCase() === target);
}

/**
 * Evaluates a Unique item by combining:
 * 1. The standard stat-based baseline evaluation (`baseEval`)
 * 2. Mechanic-aware pattern detection (works on ALL 1.0 new & reworked Uniques)
 * 3. Curated offline Unique knowledge (`src/data/uniques.json`)
 *
 * Ensures build-defining Uniques are never dismissed as "D — Safe to Vendor" just for lacking raw flat Life or base weapon DPS.
 */
export function enhanceUniqueEvaluation(
  item: ParsedItem,
  stats: DerivedStats,
  baseEval: ItemEvaluation,
  profile: BuildProfile,
  priorities: LevelingPriorities,
  _ascendancy?: string,
  _ascendancyOverrides?: AscendancyOverrideMap
): ItemEvaluation {
  const curated = findCuratedUnique(item.name);
  const callouts: EvalCallout[] = [...baseEval.callouts];
  const modContributions: ModContribution[] = [...baseEval.modContributions];
  const craftingAdvice: string[] = [...baseEval.craftingAdvice];

  let bonusScore = 0;
  const detectedMechanics: string[] = [];

  // 1. Detect unique build-defining mechanics directly from item text
  for (const mod of item.mods) {
    for (const pat of UNIQUE_MECHANIC_PATTERNS) {
      if (pat.regex.test(mod.text)) {
        if (!detectedMechanics.includes(pat.label)) {
          detectedMechanics.push(pat.label);
          bonusScore += pat.bonus;
          callouts.unshift({
            severity: 'gem',
            title: `Unique Mechanic: ${pat.label}`,
            detail: `${mod.text} — ${pat.detail}`,
          });
        }
        // Upgrade the mod's contribution row so it stands out as high-impact
        const existing = modContributions.find((mc) => mc.text.startsWith(mod.text));
        if (existing) {
          existing.impact = 'high';
          existing.reason = pat.label;
          existing.score = Math.max(existing.score, pat.bonus);
        }
      }
    }
  }

  // 2. Patch 1.0 Crit Check: high base weapon crit on a Unique is extra valuable now that tree/jewel crit was stripped
  if (item.isWeapon && item.properties.critChance && item.properties.critChance >= 10) {
    bonusScore += 12;
    callouts.push({
      severity: 'good',
      title: `High Base Crit Unique (${item.properties.critChance.toFixed(1)}%)`,
      detail:
        'In PoE 2 v1.0, generic passive-tree & jewel crit was heavily trimmed — high local weapon crit is a major build enabler.',
    });
  }

  // 3. Apply curated offline Unique knowledge if recognized
  let roleHeadline: string | null = null;
  let offArchetypeCurated = false;
  // A curated unique known to fit this playstyle overrides the generic weapon-type check.
  let incompatibleReason = baseEval.incompatibleReason;

  if (curated) {
    roleHeadline = curated.role;
    const isUniversal = curated.archetypes.length === 0;
    const matchesProfile =
      isUniversal ||
      curated.archetypes.includes(profile.id) ||
      profile.id === 'playstyle_general';

    if (matchesProfile) {
      incompatibleReason = undefined;
      const floor = curated.tier === 'S' ? 86 : curated.tier === 'A' ? 74 : 60;
      bonusScore = Math.max(bonusScore, floor - baseEval.score);
      callouts.unshift({
        severity: 'gem',
        title: `Known Unique: ${curated.role}`,
        detail: curated.levelingNote,
      });
    } else {
      offArchetypeCurated = true;
      callouts.unshift({
        severity: 'warning',
        title: `Build-Specific Unique (${curated.role})`,
        detail: `${curated.levelingNote} Note: Better suited for a different Playstyle — consider stashing for an alt or trade!`,
      });
    }

    if (curated.watchOut) {
      callouts.push({
        severity: 'warning',
        title: 'Unique Caveat',
        detail: curated.watchOut,
      });
    }
  } else if (detectedMechanics.length === 0) {
    // Unknown unique with no obvious build-bending line — still advise checking wiki before vendoring
    callouts.push({
      severity: 'warning',
      title: 'Unique Item — Check Special Effects',
      detail:
        'Uniques can enable combos that pure stat weights miss. Check its wording or click PoE2 Wiki / PoE2DB before vendoring.',
    });
  }

  // Remove misleading "Shiny Rare, Low Weapon DPS" or "Safe to Vendor" traps on build-enabling Uniques
  const cleanedCallouts = callouts.filter(
    (c) =>
      !(
        (curated || detectedMechanics.length > 0) &&
        c.severity === 'trap' &&
        (c.title.includes('Low Weapon DPS') || c.title.includes('Wrong Weapon'))
      )
  );

  // Floor score for Uniques with real detected mechanics so they don't look like vendor trash.
  // An item this playstyle can't use keeps its base (incompatible) score and verdict.
  let finalScore = incompatibleReason
    ? baseEval.score
    : clamp(baseEval.score + Math.min(45, bonusScore), 0, 100);
  if (curated && !offArchetypeCurated && !incompatibleReason) {
    const floor = curated.tier === 'S' ? 86 : curated.tier === 'A' ? 74 : 60;
    finalScore = Math.max(finalScore, floor);
  } else if (detectedMechanics.length > 0 && !offArchetypeCurated && !incompatibleReason) {
    finalScore = Math.max(finalScore, 56);
  }
  finalScore = Math.round(finalScore);

  const grade = scoreToGrade(finalScore);

  const needsSuffix = baseEval.verdict.match(/ · Needs .+$/)?.[0] ?? '';
  let uniqueVerdict: string;
  if (offArchetypeCurated) uniqueVerdict = 'Strong Unique for Another Build — Stash for Alt / Trade';
  else if (incompatibleReason) uniqueVerdict = baseEval.verdict.replace(/ · Needs .+$/, '');
  else if (curated && finalScore >= 82) uniqueVerdict = `Top-Tier Unique (${curated.role}) — Build Around / Equip`;
  else if (detectedMechanics.length > 0 && finalScore >= 68) uniqueVerdict = 'Build-Enabling Unique — Test With Your Skills';
  else if (detectedMechanics.length > 0) uniqueVerdict = 'Build-Specific Unique — Check Synergy Before Replacing';
  else if (finalScore >= 52) uniqueVerdict = 'Solid Leveling Unique — Compare Against Equipped';
  else uniqueVerdict = 'Niche / Low-Impact Unique — Check Wiki or Stash for Alt';
  const verdict = uniqueVerdict + needsSuffix;

  // Update level-requirement callout wording if present
  if (item.requirements.level > priorities.characterLevel) {
    const idx = cleanedCallouts.findIndex((c) => c.title.startsWith('Requires Lv.'));
    if (idx !== -1 && (curated || detectedMechanics.length > 0)) {
      const levelsAway = item.requirements.level - priorities.characterLevel;
      cleanedCallouts[idx] = {
        ...cleanedCallouts[idx],
        detail: `Cannot equip for ${levelsAway} more level(s) — worth stashing for its Unique mechanic.`,
      };
    }
  }

  // Runes still fit a corrupted item's empty sockets; mirrored and sanctified items are fixed.
  if (!item.mirrored && !item.sanctified && stats.emptySockets > 0) {
    craftingAdvice.push(
      `Has ${stats.emptySockets} empty rune socket(s) — socket Runes or Soul Cores to round out missing DPS or Resistances.`
    );
  }

  return {
    ...baseEval,
    score: finalScore,
    grade,
    verdict,
    incompatibleReason,
    summary: roleHeadline
      ? `${roleHeadline} • ${baseEval.summary}`
      : detectedMechanics.length > 0
        ? `${detectedMechanics[0]} • ${baseEval.summary}`
        : baseEval.summary,
    levelBenchmarkLabel: curated
      ? `Unique Knowledge Base (PoE2 1.0) • Lv.${baseEval.benchmarkLevel}`
      : `Unique Mechanic Analysis • Lv.${baseEval.benchmarkLevel}`,
    callouts: cleanedCallouts,
    modContributions,
    craftingAdvice,
  };
}
