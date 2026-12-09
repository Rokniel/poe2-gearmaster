import { ComparisonResult, ItemEvaluation, ParsedItem, ParsedMod } from '../types/item';
import { BuildProfile, LevelingPriorities, StatWeights } from '../types/profile';
import { deliveryOf, isMinionBuild } from './buildSetup';

export type CraftStatus = 'keep_going' | 'finish_and_equip' | 'caution' | 'stop_abandon' | 'locked';

export type CurrencyCostTier = 'free' | 'cheap' | 'moderate' | 'expensive' | 'risky';

export type StepRollOutcome = 'initial' | 'jackpot' | 'solid' | 'meh' | 'dead_roll' | 'regression';

export interface CraftActionSuggestion {
  id: string;
  label: string;
  currency: string;
  role: 'recommended' | 'fallback' | 'optional';
  costTier: CurrencyCostTier;
  detail: string;
}

export interface CraftStepSnapshot {
  stepNumber: number;
  item: ParsedItem;
  evaluation: ItemEvaluation;
  scoreDelta: number; // vs previous step (0 for step 1)
  addedMods: string[];
  removedMods: string[];
  addedSockets: number;
  addedQuality: number;
  outcome: StepRollOutcome;
  outcomeSummary: string;
  timestamp: number;
}

export interface CraftPlan {
  status: CraftStatus;
  statusLabel: string;
  headline: string;
  reasoning: string;
  suggestions: CraftActionSuggestion[];
  targetStats: string[];
  maxSocketsForBase: number;
  economyTier: 'early' | 'mid' | 'late';
}

export function getMaxSocketsForItem(item: ParsedItem): number {
  if (item.slot === 'weapon') {
    if (item.isCasterWeapon && !item.isTwoHanded) return 1; // 1H Wand / Sceptre
    return item.isTwoHanded ? 2 : 1;
  }
  if (item.slot === 'body') return 2;
  if (
    item.slot === 'helmet' ||
    item.slot === 'gloves' ||
    item.slot === 'boots' ||
    (item.slot === 'offhand' && item.itemClass.toLowerCase() !== 'quivers')
  ) {
    return 1;
  }
  return 0;
}

/**
 * Checks whether `next` looks like a direct crafting continuation of `prev`
 * (same base item evolving through orbs/runes/quality rather than a brand-new item).
 */
export function isSameCraftBase(prev: ParsedItem, next: ParsedItem): boolean {
  if (prev.itemClass.toLowerCase() !== next.itemClass.toLowerCase()) return false;
  if (prev.itemLevel !== next.itemLevel) return false;
  const prevBase = prev.baseType.toLowerCase();
  const nextBase = next.baseType.toLowerCase();
  if (prevBase === nextBase) return true;
  // On Normal/Magic items, `name` includes prefix/suffix while `baseType` equals `name`
  // when single-line. Check substring containment so e.g. "Dualstring Bow" -> "Heavy Dualstring Bow" -> Rare "Dualstring Bow" matches!
  if (prevBase.includes(nextBase) || nextBase.includes(prevBase)) return true;
  return false;
}

function modSignatureList(mods: ParsedMod[]): string[] {
  return mods.map((m) => (m.kind === 'rune' ? `${m.text} (rune)` : m.text));
}

function diffStringLists(prev: string[], next: string[]): { added: string[]; removed: string[] } {
  const prevCounts = new Map<string, number>();
  for (const s of prev) prevCounts.set(s, (prevCounts.get(s) ?? 0) + 1);

  const nextCounts = new Map<string, number>();
  for (const s of next) nextCounts.set(s, (nextCounts.get(s) ?? 0) + 1);

  const added: string[] = [];
  const removed: string[] = [];

  for (const s of next) {
    const c = prevCounts.get(s) ?? 0;
    if (c > 0) {
      prevCounts.set(s, c - 1);
    } else {
      added.push(s);
    }
  }

  for (const s of prev) {
    const c = nextCounts.get(s) ?? 0;
    if (c > 0) {
      nextCounts.set(s, c - 1);
    } else {
      removed.push(s);
    }
  }

  return { added, removed };
}

/**
 * Creates a CraftStepSnapshot comparing the newly pasted item against the previous step (if any).
 */
export function createCraftStep(
  item: ParsedItem,
  evaluation: ItemEvaluation,
  previousStep?: CraftStepSnapshot
): CraftStepSnapshot {
  if (!previousStep) {
    return {
      stepNumber: 1,
      item,
      evaluation,
      scoreDelta: 0,
      addedMods: [],
      removedMods: [],
      addedSockets: 0,
      addedQuality: 0,
      outcome: 'initial',
      outcomeSummary: `Started craft (${item.rarity} ${item.baseType}, Grade ${evaluation.grade} · ${evaluation.score}/100)`,
      timestamp: Date.now(),
    };
  }

  const prevEval = previousStep.evaluation;
  const scoreDelta = evaluation.score - prevEval.score;
  const { added: addedMods, removed: removedMods } = diffStringLists(
    modSignatureList(previousStep.item.mods),
    modSignatureList(item.mods)
  );
  const addedSockets = Math.max(0, item.sockets - previousStep.item.sockets);
  const addedQuality = Math.max(0, item.properties.quality - previousStep.item.properties.quality);

  let outcome: StepRollOutcome;
  let outcomeSummary: string;

  if (scoreDelta <= -4) {
    outcome = 'regression';
    outcomeSummary = `Score dropped (${scoreDelta} pts) — lost useful stats on that roll.`;
  } else if (scoreDelta >= 12) {
    outcome = 'jackpot';
    outcomeSummary = `Big hit! +${scoreDelta} pts (now ${evaluation.grade} · ${evaluation.score}/100).`;
  } else if (scoreDelta >= 4) {
    outcome = 'solid';
    outcomeSummary = `Solid improvement (+${scoreDelta} pts → ${evaluation.score}/100).`;
  } else if (addedSockets > 0 || addedQuality > 0) {
    outcome = 'solid';
    const parts: string[] = [];
    if (addedSockets > 0) parts.push(`+${addedSockets} socket`);
    if (addedQuality > 0) parts.push(`+${addedQuality}% quality`);
    outcomeSummary = `Upgraded base (${parts.join(', ')})${scoreDelta > 0 ? ` · +${scoreDelta} pts` : ''}.`;
  } else if (addedMods.length > 0 && scoreDelta <= 2) {
    // Check whether the newly added mod(s) were rated low/neutral for the build
    const addedLowImpact = addedMods.every((am) => {
      const clean = am.replace(/\s*\(rune\)$/i, '').toLowerCase();
      const contrib = evaluation.modContributions.find((mc) =>
        mc.text.toLowerCase().startsWith(clean)
      );
      return !contrib || contrib.impact === 'low';
    });
    if (addedLowImpact) {
      outcome = 'dead_roll';
      outcomeSummary = `Missed roll (+${Math.max(0, scoreDelta)} pts) — the new mod does little for your build.`;
    } else {
      outcome = 'meh';
      outcomeSummary = `Small gain (+${Math.max(0, scoreDelta)} pts) — useful tag, modest roll.`;
    }
  } else {
    outcome = 'meh';
    outcomeSummary =
      scoreDelta > 0
        ? `Minor gain (+${scoreDelta} pts → ${evaluation.score}/100).`
        : 'Minimal score change after this step.';
  }

  return {
    stepNumber: previousStep.stepNumber + 1,
    item,
    evaluation,
    scoreDelta,
    addedMods,
    removedMods,
    addedSockets,
    addedQuality,
    outcome,
    outcomeSummary,
    timestamp: Date.now(),
  };
}

/**
 * Essence that guarantees a mod the build wants. Essences only upgrade Magic -> Rare (Perfect
 * Essences replace a mod on a Rare); they never apply to Normal items. Haste is weapon attack
 * speed, not movement speed, so boots get a defensive essence.
 */
function getEssenceHintForItem(
  item: ParsedItem,
  profile: BuildProfile,
  priorities: LevelingPriorities
): { essenceName: string; targetDesc: string } {
  if (item.isWeapon) {
    if (item.isCasterWeapon) {
      return item.itemClass.toLowerCase() === 'sceptres' && isMinionBuild(profile)
        ? { essenceName: 'Essence of Command', targetDesc: 'Minion stats' }
        : { essenceName: 'Essence of Sorcery', targetDesc: 'Spell Damage' };
    }
    if (profile.weights.pDps >= profile.weights.eDps) {
      return { essenceName: 'Essence of Abrasion', targetDesc: 'Physical weapon damage' };
    }
    return { essenceName: 'Essence of Flames / Ice / Electricity', targetDesc: 'Elemental weapon damage' };
  }

  if (priorities.needFireRes) return { essenceName: 'Essence of Insulation', targetDesc: 'Fire Resistance' };
  if (priorities.needColdRes) return { essenceName: 'Essence of Thawing', targetDesc: 'Cold Resistance' };
  if (priorities.needLightningRes) return { essenceName: 'Essence of Grounding', targetDesc: 'Lightning Resistance' };
  return { essenceName: 'Essence of the Body', targetDesc: 'Maximum Life' };
}

function getRuneSuggestionDetail(
  item: ParsedItem,
  profile: BuildProfile,
  priorities: LevelingPriorities
): string {
  if (item.isWeapon) {
    if (item.isCasterWeapon) {
      return 'Socket Soul Cores or Spell/Mana runes suited to your caster skills.';
    }
    if (profile.weights.pDps >= profile.weights.eDps) {
      return 'Socket Iron Runes (more Physical Damage) for an immediate weapon DPS boost with no risk.';
    }
    return 'Socket Elemental Runes (Storm / Glacial / Desert) or Iron Runes for an instant weapon DPS jump.';
  }

  const neededRes: string[] = [];
  if (priorities.needFireRes) neededRes.push('Desert (Fire Res)');
  if (priorities.needColdRes) neededRes.push('Glacial (Cold Res)');
  if (priorities.needLightningRes) neededRes.push('Storm (Lightning Res)');
  if (priorities.needChaosRes) neededRes.push('Chaos Res Soul Core');

  if (neededRes.length > 0) {
    return `Socket ${neededRes.slice(0, 2).join(' or ')} Runes to patch the resistances you flagged as needed.`;
  }
  if (profile.defenseStyle === 'energy_shield') {
    return 'Socket Resistance Runes (Desert / Glacial / Storm) or Iron/Body Runes for defenses.';
  }
  return 'Socket Resistance Runes to cap resists, or Body Runes (+Life) if your resistances are already capped.';
}

function buildTargetStats(
  item: ParsedItem,
  profile: BuildProfile,
  priorities: LevelingPriorities
): string[] {
  const targets: string[] = [];
  // A hybrid's targets follow the weapon: spell targets on a caster weapon, attack targets otherwise.
  const isCaster = deliveryOf(profile) === 'spell' || (deliveryOf(profile) === 'hybrid' && item.isCasterWeapon);
  const isMinion = isMinionBuild(profile);

  if (item.slot === 'flask' || item.slot === 'charm') {
    if (item.slot === 'flask') {
      return ['Instant Recovery / Increased Recovery', 'Extra Charges / Charges Gained'];
    }
    return ['Increased Duration / Reduced Charges Used', 'Guard / Charges Gained'];
  }

  if (item.slot === 'jewel') {
    if (isMinion) return ['Minion Damage / Minion Life', 'Energy Shield / Resistances'];
    if (isCaster) return ['Spell / Elemental Damage', 'Cast Speed / Crit / Energy Shield'];
    if (profile.skillTags.includes('projectile')) {
      return ['Bow / Projectile / Attack Damage', 'Attack Speed / Crit / Evasion'];
    }
    return ['Attack / Melee / Physical Damage', 'Attack Speed / Crit / Life or Armour'];
  }

  if (item.isWeapon) {
    if (isMinion) return ['+Minion Skill Levels', 'High Spirit / Spirit %', 'Minion Damage'];
    if (isCaster) return ['+Spell / Ele Skill Levels', 'Spell / Ele Damage %', 'Cast Speed / Gain % as Extra'];
    if (profile.weights.pDps >= profile.weights.eDps) {
      return ['% Increased Physical Damage', 'Flat Added Physical Damage', 'Attack Speed / +Skill Levels'];
    }
    return ['Flat Added Elemental / Phys Damage', '% Physical or Ele Damage', 'Attack Speed / +Skill Levels'];
  }

  if (item.slot === 'boots') targets.push('Movement Speed (15–30%)');
  if (item.itemClass.toLowerCase() === 'quivers') {
    return ['Flat Added Attack Damage', 'Bow / Projectile Damage %', 'Attack Speed / +Projectile Skills'];
  }

  if (profile.defenseStyle === 'energy_shield') targets.push('Maximum Energy Shield / Life');
  else targets.push('Maximum Life');

  const resNeeds: string[] = [];
  if (priorities.needFireRes) resNeeds.push('Fire');
  if (priorities.needColdRes) resNeeds.push('Cold');
  if (priorities.needLightningRes) resNeeds.push('Lightning');
  if (priorities.needChaosRes) resNeeds.push('Chaos');
  if (resNeeds.length > 0) targets.push(`${resNeeds.join('/')} Res`);
  else targets.push('Elemental Resistances');

  if (item.slot === 'amulet' || item.slot === 'helmet') targets.push('+Skill Levels / Spirit');
  else if (item.slot === 'gloves' || item.slot === 'ring') {
    targets.push(isCaster ? 'Cast Speed / Mana' : 'Flat Attack Damage / Attack Speed');
  }

  return targets.slice(0, 3);
}

/**
 * Generates level-appropriate PoE 2 crafting advice, fallback currency alternatives,
 * and a clear Keep Going vs. Finish & Equip vs. Stop/Abandon verdict.
 */
export function buildCraftPlan(
  steps: CraftStepSnapshot[],
  playstyle: BuildProfile,
  priorities: LevelingPriorities,
  comparison?: ComparisonResult | null,
  /** The weights the items were scored with (after ascendancy and build focus); defaults to the playstyle's own. */
  weights: StatWeights = playstyle.weights
): CraftPlan {
  const profile: BuildProfile = { ...playstyle, weights };
  const latest = steps[steps.length - 1];
  const { item, evaluation } = latest;
  const stats = evaluation.stats;
  const charLvl = Math.max(1, priorities.characterLevel);
  const economyTier: CraftPlan['economyTier'] =
    charLvl <= 22 ? 'early' : charLvl <= 52 ? 'mid' : 'late';

  const maxSocketsForBase = getMaxSocketsForItem(item);
  const targetStats = buildTargetStats(item, profile, priorities);
  const suggestions: CraftActionSuggestion[] = [];

  // Count consecutive dead/regression rolls to detect when a craft has bricked or stalled
  let recentDeadRolls = 0;
  for (let i = steps.length - 1; i >= 1; i--) {
    if (steps[i].outcome === 'dead_roll' || steps[i].outcome === 'regression') {
      recentDeadRolls++;
    } else {
      break;
    }
  }

  // --- HARD STOPS / LOCKED STATES ---
  if (item.unidentified) {
    return {
      status: 'keep_going',
      statusLabel: 'Identify First',
      headline: 'Identify this item before deciding whether to craft.',
      reasoning: 'Use a Scroll of Wisdom (or talk to the Hooded One in town) to reveal its stats, then Ctrl+C it again.',
      suggestions: [
        {
          id: 'identify',
          label: 'Identify Item',
          currency: 'Scroll of Wisdom / Hooded One',
          role: 'recommended',
          costTier: 'free',
          detail: 'Reveal all rolled modifiers before spending any crafting orbs.',
        },
      ],
      targetStats,
      maxSocketsForBase,
      economyTier,
    };
  }

  if (evaluation.assessment === 'unsupported') {
    return {
      status: 'locked',
      statusLabel: 'Not Gear',
      headline: 'Nothing to craft — GearMaster only tracks gear crafts.',
      reasoning: evaluation.summary,
      suggestions: [],
      targetStats,
      maxSocketsForBase,
      economyTier,
    };
  }

  if (item.corrupted || item.mirrored || item.sanctified) {
    const beats = comparison?.verdict === 'Strong Upgrade' || comparison?.verdict === 'Upgrade';
    // Runes can still go into a corrupted item's empty sockets; mirrored/sanctified are fully fixed.
    const socketable = item.corrupted && !item.mirrored && !item.sanctified && stats.emptySockets > 0;
    const label = item.mirrored ? 'Mirrored' : item.sanctified ? 'Sanctified' : 'Corrupted';
    return {
      status: 'locked',
      statusLabel: `${label} (Locked)`,
      headline: socketable
        ? 'Corrupted — no more orbs. Empty rune sockets can still be filled.'
        : `${label} — can't be changed.`,
      reasoning: beats
        ? `Can't be improved, but it already beats ${comparison!.equipped.item.name}. Equip it.`
        : "Can't be improved — judge it as it is.",
      suggestions: socketable
        ? [
            {
              id: 'socket_runes_corrupted',
              label: `Fill ${stats.emptySockets} Empty Rune Socket${stats.emptySockets > 1 ? 's' : ''}`,
              currency: 'Runes / Soul Cores',
              role: 'recommended',
              costTier: 'cheap',
              detail: getRuneSuggestionDetail(item, profile, priorities),
            },
          ]
        : [],
      targetStats,
      maxSocketsForBase,
      economyTier,
    };
  }

  if (evaluation.incompatibleReason) {
    const tradeNote = evaluation.keepForOthers
      ? ` However, ${evaluation.keepForOthers.headline} — stash it as-is rather than crafting for your current character.`
      : '';
    return {
      status: 'stop_abandon',
      statusLabel: 'Stop — Wrong Base',
      headline: `Do not spend currency crafting ${item.itemClass} for ${profile.name}.`,
      reasoning: `${evaluation.incompatibleReason}${tradeNote}`,
      suggestions: [],
      targetStats,
      maxSocketsForBase,
      economyTier,
    };
  }

  if (item.rarity === 'Unique') {
    if (stats.emptySockets > 0) {
      suggestions.push({
        id: 'socket_runes_unique',
        label: `Fill ${stats.emptySockets} Empty Rune Socket${stats.emptySockets > 1 ? 's' : ''}`,
        currency: 'Runes / Soul Cores',
        role: 'recommended',
        costTier: 'cheap',
        detail: getRuneSuggestionDetail(item, profile, priorities),
      });
    }
    if (item.sockets < maxSocketsForBase && evaluation.score >= 55) {
      suggestions.push({
        id: 'artificer_unique',
        label: 'Add a Rune Socket',
        currency: "Artificer's Orb",
        role: stats.emptySockets > 0 ? 'optional' : 'recommended',
        costTier: 'moderate',
        detail: `This base supports up to ${maxSocketsForBase} rune socket(s).`,
      });
    }
    if (item.properties.quality < 20 && (item.isWeapon || item.isArmour) && evaluation.score >= 60) {
      const qualOrb = item.isWeapon
        ? item.isCasterWeapon
          ? "Arcanist's Etcher"
          : "Blacksmith's Whetstone"
        : "Armourer's Scrap";
      suggestions.push({
        id: 'quality_unique',
        label: 'Boost Quality to 20%',
        currency: qualOrb,
        role: 'optional',
        costTier: 'cheap',
        detail: `Currently +${item.properties.quality}% quality — deterministic upgrade with zero RNG.`,
      });
    }
    return {
      status: suggestions.length > 0 ? 'finish_and_equip' : 'locked',
      statusLabel: 'Unique Item',
      headline:
        suggestions.length > 0
          ? 'Uniques have fixed mods — add sockets/runes or quality if you plan to wear it.'
          : 'Unique item is ready to equip as-is.',
      reasoning: 'Orbs cannot add or reroll explicit modifiers on Unique gear in PoE 2 (only sockets, runes, quality, or risky Vaal corruption).',
      suggestions,
      targetStats,
      maxSocketsForBase,
      economyTier,
    };
  }

  // Check if the item base level is way too outdated for the player's current level
  const itemEffectiveLvl = Math.max(item.requirements.level, item.itemLevel);
  const severelyOutdatedBase =
    item.slot !== 'jewel' &&
    item.slot !== 'charm' &&
    item.slot !== 'flask' &&
    charLvl >= 20 &&
    charLvl - itemEffectiveLvl >= 16 &&
    evaluation.score < 58;

  if (severelyOutdatedBase) {
    return {
      status: 'stop_abandon',
      statusLabel: 'Stop — Outdated Base',
      headline: `Base is too low level (iLvl ${item.itemLevel}) for a Lv.${charLvl} character.`,
      reasoning:
        'Low item-level bases cannot roll high-tier damage, life, or resistance tiers. Save your orbs for a current-zone base.',
      suggestions: [],
      targetStats,
      maxSocketsForBase,
      economyTier,
    };
  }

  const essenceHint = getEssenceHintForItem(item, profile, priorities);
  const isFlaskOrCharm = item.slot === 'flask' || item.slot === 'charm';
  const isJewel = item.slot === 'jewel';
  const highImpactCount = evaluation.modContributions.filter((m) => m.impact === 'high').length;
  const mediumImpactCount = evaluation.modContributions.filter((m) => m.impact === 'medium').length;
  const beatsEquipped =
    comparison !== null &&
    comparison !== undefined &&
    (comparison.verdict === 'Strong Upgrade' || comparison.verdict === 'Upgrade');

  // Helper to attach deterministic socket/rune/quality finishing steps
  const addFinishingSteps = (asPrimary: boolean) => {
    if (stats.emptySockets > 0) {
      suggestions.push({
        id: 'socket_runes',
        label: `Socket ${stats.emptySockets} Empty Rune Slot${stats.emptySockets > 1 ? 's' : ''}`,
        currency: 'Runes / Soul Cores',
        role: asPrimary ? 'recommended' : 'fallback',
        costTier: 'cheap',
        detail: getRuneSuggestionDetail(item, profile, priorities),
      });
    }
    if (item.sockets < maxSocketsForBase && evaluation.score >= 58) {
      suggestions.push({
        id: 'artificer',
        label: 'Add Rune Socket',
        currency: "Artificer's Orb",
        role: 'optional',
        costTier: economyTier === 'early' ? 'moderate' : 'cheap',
        detail: `Can hold up to ${maxSocketsForBase} socket(s) (currently ${item.sockets}). Great deterministic upgrade once you're sure you'll wear it.`,
      });
    }
    if (
      (item.isWeapon || item.isArmour) &&
      item.properties.quality < 20 &&
      evaluation.score >= 60
    ) {
      const qualOrb = item.isWeapon
        ? item.isCasterWeapon
          ? "Arcanist's Etcher"
          : "Blacksmith's Whetstone"
        : "Armourer's Scrap";
      suggestions.push({
        id: 'quality',
        label: `Raise Quality (+${item.properties.quality}% → 20%)`,
        currency: qualOrb,
        role: 'optional',
        costTier: 'cheap',
        detail: item.isWeapon
          ? 'Directly multiplies local weapon damage / base stats with zero risk.'
          : 'Boosts base Armour / Evasion / Energy Shield with zero risk.',
      });
    }
  };

  // --- STAGE 1: NORMAL (WHITE) BASE ---
  // Essences cannot be used on Normal items: Transmutation is the only start.
  if (item.rarity === 'Normal') {
    suggestions.push({
      id: 'transmute',
      label: 'Upgrade Normal → Magic (Random 1st Mod)',
      currency: 'Orb of Transmutation',
      role: 'recommended',
      costTier: 'cheap',
      detail: 'Cheap first roll — check the mod before spending an Augmentation.',
    });
    const onLevel = itemEffectiveLvl >= charLvl - 8;

    return {
      status: 'keep_going',
      statusLabel: 'Step 1 — Start Base',
      headline: onLevel
        ? `Good ${item.baseType} base — roll it to Magic first.`
        : `${item.baseType} — roll it to Magic only if you have nothing better.`,
      reasoning: `Look for ${targetStats.slice(0, 2).join(' or ')} on the first roll. If it misses, you only spent 1 cheap orb.`,
      suggestions,
      targetStats,
      maxSocketsForBase,
      economyTier,
    };
  }

  // --- STAGE 2: MAGIC (BLUE) ITEM ---
  if (item.rarity === 'Magic') {
    const explicitCount = stats.explicitCount;
    const hasOpenMagicSlot = explicitCount < 2;

    // 2a. 1-mod Magic item: decide whether to Augment or Stop
    if (hasOpenMagicSlot) {
      const singleModWorthAug =
        highImpactCount >= 1 ||
        evaluation.score >= 30 ||
        (item.slot === 'boots' && stats.movementSpeed >= 10) ||
        (evaluation.relevantSkillLevels ?? 0) >= 1;

      if (!singleModWorthAug) {
        suggestions.push({
          id: 'aug_desperate',
          label: 'Optional Cheap Gamble → 2nd Mod',
          currency: 'Orb of Augmentation',
          role: 'optional',
          costTier: 'cheap',
          detail: 'Only worth an Augmentation if this slot is currently empty/terrible — otherwise wait for a better base.',
        });
        return {
          status: 'stop_abandon',
          statusLabel: 'Stop — Weak 1st Mod',
          headline: 'First roll missed your build stats — save your currency.',
          reasoning: `This 1-mod Magic item didn't hit ${targetStats[0] ?? 'a core stat'} (${evaluation.score}/100). Better to transmute a fresh base than sink orbs into a weak start.`,
          suggestions,
          targetStats,
          maxSocketsForBase,
          economyTier,
        };
      }

      suggestions.push({
        id: 'augment',
        label: 'Add 2nd Magic Modifier',
        currency: 'Orb of Augmentation',
        role: 'recommended',
        costTier: 'cheap',
        detail: 'Very cheap and fills the remaining Prefix/Suffix slot before deciding whether to Regal.',
      });

      if (!isFlaskOrCharm && !isJewel && (highImpactCount >= 1 || evaluation.score >= 45)) {
        suggestions.push({
          id: 'greater_essence_magic',
          label: `Skip Aug? Upgrade Straight to Rare (${essenceHint.targetDesc})`,
          currency: `Greater ${essenceHint.essenceName.split('/')[0].trim()}`,
          role: 'fallback',
          costTier: 'moderate',
          detail: 'Usually better to Augment first (cheap!) so you carry 2 mods into your Regal / Greater Essence.',
        });
      }

      return {
        status: 'keep_going',
        statusLabel: 'Keep Going — Augment',
        headline: 'Promising 1st mod — hit it with an Orb of Augmentation.',
        reasoning: `Already rolled a useful start (${evaluation.score}/100). Augmenting is cheap and lets you see both Magic mods before risking a Regal Orb.`,
        suggestions,
        targetStats,
        maxSocketsForBase,
        economyTier,
      };
    }

    // 2b. 2-mod Magic Flask / Charm — DONE! (Cannot be Regaled in PoE 2)
    if (isFlaskOrCharm) {
      const goodRoll = evaluation.score >= 55;
      return {
        status: goodRoll ? 'finish_and_equip' : 'stop_abandon',
        statusLabel: goodRoll ? 'Craft Complete' : 'Stop — Weak Roll',
        headline: goodRoll
          ? `Solid 2-mod ${item.itemClass.slice(0, -1)} (Grade ${evaluation.grade} · ${evaluation.score}/100) — ready to equip.`
          : `Weak 2-mod roll (${evaluation.score}/100) — keep looking for a better drop.`,
        reasoning: 'Flasks and Charms cap at Magic rarity (2 modifiers) in PoE 2 and cannot be upgraded with Regal Orbs.',
        suggestions: [],
        targetStats,
        maxSocketsForBase,
        economyTier,
      };
    }

    // 2c. 2-mod Magic Gear / Jewel: decide whether to Regal / Greater Essence or Stop!
    const hasCoreMagicHook =
      evaluation.score >= 46 ||
      highImpactCount >= 2 ||
      (evaluation.relevantSkillLevels ?? 0) >= 2 ||
      (item.slot === 'boots' && stats.movementSpeed >= 15) ||
      (item.isWeapon && !item.isCasterWeapon && evaluation.score >= 42) ||
      (beatsEquipped && evaluation.score >= 40);

    if (!hasCoreMagicHook) {
      return {
        status: 'stop_abandon',
        statusLabel: 'Stop — Save Your Regal',
        headline: 'Not strong enough to justify a Regal Orb — abandon this craft.',
        reasoning: `With both Magic slots filled, this item only reached ${evaluation.score}/100 (${highImpactCount} high-impact mod${highImpactCount === 1 ? '' : 's'}). In PoE 2, Regal Orbs are far better spent on Magic bases that already hit a strong core stat like ${targetStats[0] ?? 'high DPS / Life / +Skills'}.`,
        suggestions:
          stats.emptySockets > 0 && evaluation.score >= 34
            ? [
                {
                  id: 'emergency_rune',
                  label: 'Only If Desperate: Socket Cheap Rune & Use Temporarily',
                  currency: 'Basic Runes',
                  role: 'optional',
                  costTier: 'cheap',
                  detail: 'Do not Regal — only toss a spare low-tier rune in if your current slot is empty.',
                },
              ]
            : [],
        targetStats,
        maxSocketsForBase,
        economyTier,
      };
    }

    // Worth Regaling! Suggest Greater Essence (targeted) + Regal Orb (standard) + Runes
    if (!isJewel && economyTier !== 'early') {
      suggestions.push({
        id: 'greater_essence',
        label: `Targeted Upgrade → Rare (${essenceHint.targetDesc})`,
        currency: `Greater ${essenceHint.essenceName.split('/')[0].trim()}`,
        role: 'recommended',
        costTier: 'moderate',
        detail: `Upgrades Magic → Rare while keeping both current mods AND guaranteeing a ${essenceHint.targetDesc} roll.`,
      });
    }

    suggestions.push({
      id: 'regal',
      label: 'Upgrade Magic → Rare (+1 Random Mod)',
      currency: 'Regal Orb',
      role: !isJewel && economyTier !== 'early' ? 'fallback' : 'recommended',
      costTier: economyTier === 'early' ? 'moderate' : 'cheap',
      detail:
        !isJewel && economyTier !== 'early'
          ? "No Greater Essence on hand? A Regal Orb safely keeps both current mods and opens Rare Exalt slots."
          : 'Keeps both strong Magic mods and upgrades the item to Rare with a 3rd modifier.',
    });

    if (stats.emptySockets > 0) {
      suggestions.push({
        id: 'socket_runes_magic',
        label: `Socket ${stats.emptySockets} Empty Rune Slot${stats.emptySockets > 1 ? 's' : ''}`,
        currency: 'Runes',
        role: 'fallback',
        costTier: 'cheap',
        detail: getRuneSuggestionDetail(item, profile, priorities),
      });
    }

    return {
      status: 'keep_going',
      statusLabel: 'Keep Going — Regal Base',
      headline: `Strong Magic base (Grade ${evaluation.grade} · ${evaluation.score}/100) — worth upgrading to Rare!`,
      reasoning:
        beatsEquipped
          ? 'Already beats your equipped item as a Magic piece — Regaling keeps these stats and adds a 3rd mod.'
          : `Both Magic rolls give you a solid foundation. Upgrade to Rare and re-copy with Ctrl+C to see if the 3rd mod hits.`,
      suggestions,
      targetStats,
      maxSocketsForBase,
      economyTier,
    };
  }

  // --- STAGE 3: RARE (YELLOW) ITEM ---
  const openAffixes = stats.estimatedOpenAffixes;

  // 3a. Full Rare (0 open affixes)
  if (openAffixes <= 0) {
    addFinishingSteps(true);

    if (evaluation.score >= 58 || beatsEquipped) {
      if (economyTier === 'late' && !item.corrupted) {
        suggestions.push({
          id: 'vaal_gamble',
          label: 'Optional Endgame Gamble (Locks Item)',
          currency: 'Vaal Orb',
          role: 'optional',
          costTier: 'risky',
          detail: 'Can add an extra socket or boost values, but permanently locks the item and can brick it — only Vaal if you have a backup.',
        });
      }

      return {
        status: 'finish_and_equip',
        statusLabel: 'Craft Complete',
        headline: beatsEquipped
          ? `Finished! Now an upgrade (+${comparison!.scoreDelta} pts) — equip it.`
          : `All affix slots are full (Grade ${evaluation.grade} · ${evaluation.score}/100) — equip as-is.`,
        reasoning:
          stats.emptySockets > 0
            ? 'All explicit affixes are rolled — socket your empty rune slots for free extra power and wear it.'
            : 'No open affix slots remain. Solid piece to carry you through upcoming zones.',
        suggestions,
        targetStats,
        maxSocketsForBase,
        economyTier,
      };
    }

    // Full Rare with low score -> Stop! (Optional Chaos Orb only in mid/late if it has at least 2 strong mods)
    if (economyTier !== 'early' && highImpactCount >= 2 && !isJewel) {
      suggestions.push({
        id: 'chaos_rescue',
        label: 'Risky Rescue: Swap 1 Random Mod',
        currency: 'Chaos Orb',
        role: 'optional',
        costTier: 'risky',
        detail:
          'In PoE 2, Chaos Orb removes 1 random mod and adds 1 new mod. Only gamble if you have spare Chaos — it can delete a good mod.',
      });
    }

    return {
      status: 'stop_abandon',
      statusLabel: 'Stop — Full of Weak Mods',
      headline: `All affix slots are full at ${evaluation.score}/100 — don't sink more currency here.`,
      reasoning:
        'Low-impact rolls filled the item. Keep looking for a better base, or check whether another build wants it.',
      suggestions,
      targetStats,
      maxSocketsForBase,
      economyTier,
    };
  }

  // 3b. Rare with Open Affix Slots (1–3 open on gear, 1 open on Jewel)
  const stalledAfterBadRolls =
    recentDeadRolls >= 2 && evaluation.score < 64 && !beatsEquipped;
  // An Exalt needs a B-grade item (52+) as it is, or a real, uncapped win over what's equipped.
  const weakRareNotWorthExalt = evaluation.score < 52 && !beatsEquipped;
  // Boots without Movement Speed stay capped at B; only an open prefix could still roll it.
  const noSpeedBoots = item.slot === 'boots' && stats.movementSpeed <= 0;

  if (stalledAfterBadRolls || weakRareNotWorthExalt || (noSpeedBoots && stats.openPrefixes === 0)) {
    if (stats.emptySockets > 0 && (beatsEquipped || evaluation.grade !== 'D')) {
      suggestions.push({
        id: 'rune_salvage',
        label: 'No More Orbs — Just Socket Cheap Runes If Needed',
        currency: 'Basic Runes',
        role: 'optional',
        costTier: 'cheap',
        detail: 'Save your Exalted Orbs. Only fill sockets with spare runes if you have to wear this temporarily.',
      });
    }
    if (economyTier === 'late' && highImpactCount >= 2 && !isJewel) {
      suggestions.push({
        id: 'chaos_pivot',
        label: 'Risky Pivot: Replace 1 Random Mod',
        currency: 'Chaos Orb',
        role: 'optional',
        costTier: 'risky',
        detail: 'PoE 2 Chaos Orb deletes 1 random mod and adds 1 — risky, only worth trying on a high-iLvl base with a rare core mod.',
      });
    }

    return {
      status: 'stop_abandon',
      statusLabel: 'Stop — Save Exalts',
      headline: stalledAfterBadRolls
        ? `${recentDeadRolls} missed rolls in a row — stop spending Exalted Orbs.`
        : noSpeedBoots && !weakRareNotWorthExalt
          ? 'No Movement Speed and no open prefix — an Exalt can never fix these boots.'
          : `Too weak (${evaluation.score}/100) to justify an Exalted Orb.`,
      reasoning:
        stalledAfterBadRolls
          ? 'More Exalts rarely rescue a stalled Rare; a fresh, better drop is the cheaper path.'
          : 'Save Exalted Orbs for Rares that already rolled strong stats for your build, or for trading.',
      suggestions,
      targetStats,
      maxSocketsForBase,
      economyTier,
    };
  }

  // Borderline Rare after 1 dead roll OR early-campaign Exalt conservation
  const earlyExaltConserve =
    (economyTier === 'early' && evaluation.score < 66 && !beatsEquipped) || noSpeedBoots;
  const justWhiffedOne = recentDeadRolls === 1 && evaluation.score < 68;

  if (earlyExaltConserve || justWhiffedOne) {
    if (stats.emptySockets > 0) {
      suggestions.push({
        id: 'socket_runes_first',
        label: `Fill ${stats.emptySockets} Empty Rune Socket${stats.emptySockets > 1 ? 's' : ''} First`,
        currency: 'Runes',
        role: 'recommended',
        costTier: 'cheap',
        detail: getRuneSuggestionDetail(item, profile, priorities),
      });
    }

    suggestions.push({
      id: 'exalt_cautious',
      label: `Optional: Use 1 Exalted Orb (${openAffixes} open slot${openAffixes > 1 ? 's' : ''})`,
      currency: 'Exalted Orb',
      role: stats.emptySockets > 0 ? 'fallback' : 'recommended',
      costTier: economyTier === 'early' ? 'expensive' : 'moderate',
      detail: noSpeedBoots
        ? 'Only worth a gamble for Movement Speed in the open prefix.'
        : earlyExaltConserve
          ? 'In Acts 1–2, Exalted Orbs are rare — only use one if you plan to wear this item for a full Act or more.'
          : 'Last roll missed — try at most 1 more Exalt if you have spares, then stop if it misses again.',
    });

    if (beatsEquipped || evaluation.score >= 55) {
      suggestions.push({
        id: 'stop_and_wear',
        label: 'Safe Play: Equip As-Is & Save Currency',
        currency: 'No Currency',
        role: 'fallback',
        costTier: 'free',
        detail: 'Already usable without spending more Exalts — wear it until a stronger base drops.',
      });
    }

    return {
      status: 'caution',
      statusLabel: noSpeedBoots
        ? 'Caution — No Movement Speed'
        : justWhiffedOne
          ? 'Caution — Last Roll Missed'
          : 'Caution — Conserve Exalts',
      headline: noSpeedBoots
        ? 'Boots without Movement Speed stay a stopgap — Exalt only to try for it.'
        : justWhiffedOne
          ? 'Last roll missed — fill sockets or try at most 1 more Exalt.'
          : 'Usable piece, but think twice before spending early Exalts.',
      reasoning: earlyExaltConserve
        ? `At Lv.${charLvl}, gear gets replaced quickly. Socket runes first and only Exalt if this slot is holding you back.`
        : `Still has ${openAffixes} open slot(s) and sits at ${evaluation.score}/100, so 1 more Exalt is defensible — but stop if the next roll also whiffs.`,
      suggestions,
      targetStats,
      maxSocketsForBase,
      economyTier,
    };
  }

  // Strong Rare with open slots — KEEP GOING!
  const affixSummary =
    stats.openPrefixes !== null && stats.openSuffixes !== null
      ? `${stats.openPrefixes} open prefix${stats.openPrefixes === 1 ? '' : 'es'}, ${stats.openSuffixes} open suffix${stats.openSuffixes === 1 ? '' : 'es'}`
      : `~${openAffixes} open slot${openAffixes > 1 ? 's' : ''}`;

  if (stats.emptySockets > 0 && item.isWeapon) {
    // On weapons, socketing runes is zero-RNG and immediately proves DPS — suggest alongside Exalt
    suggestions.push({
      id: 'exalt_strong',
      label: `Add Random Modifier (${affixSummary})`,
      currency: 'Exalted Orb',
      role: 'recommended',
      costTier: economyTier === 'early' ? 'expensive' : 'moderate',
      detail: `Strong core (${evaluation.score}/100, ${highImpactCount + mediumImpactCount} useful mods) — high upside to fill open slots.`,
    });
    addFinishingSteps(false);
  } else {
    suggestions.push({
      id: 'exalt_strong',
      label: `Add Random Modifier (${affixSummary})`,
      currency: 'Exalted Orb',
      role: 'recommended',
      costTier: economyTier === 'early' ? 'expensive' : 'moderate',
      detail: `Strong base (Grade ${evaluation.grade} · ${evaluation.score}/100) with ${affixSummary}. Use an Exalted Orb and Ctrl+C again to track the result.`,
    });
    if (economyTier === 'late' && stats.openPrefixes !== null && stats.openSuffixes !== null) {
      if (stats.openPrefixes > 0 && stats.openSuffixes > 0) {
        suggestions.push({
          id: 'omen_exalt',
          label: 'High-End Option: Target Prefix or Suffix',
          currency: 'Exalted Orb + Omen of Sinistral / Dextral Exaltation',
          role: 'optional',
          costTier: 'expensive',
          detail: 'Pair with a Sinistral (Prefix) or Dextral (Suffix) Omen if you specifically need damage/life vs. resists/speed.',
        });
      }
    }
    addFinishingSteps(false);
  }

  if (beatsEquipped && evaluation.score >= 68) {
    suggestions.push({
      id: 'equip_now_fallback',
      label: "No Exalts to Spare? Equip As-Is — It's Already an Upgrade",
      currency: 'No Currency',
      role: 'fallback',
      costTier: 'free',
      detail: `Already +${comparison!.scoreDelta} pts ahead of your equipped ${comparison!.equipped.item.name}. You can always Exalt it later.`,
    });
  }

  return {
    status: 'keep_going',
    statusLabel: 'Keep Going — Exalt Worthy',
    headline: `Strong Rare (${affixSummary}) — worth an Exalted Orb!`,
    reasoning: beatsEquipped
      ? `Already beats your equipped item (+${comparison!.scoreDelta} pts) and still has room to grow. Use an Exalted Orb, then Ctrl+C to re-evaluate.`
      : `Solid core stats (${evaluation.score}/100) with ${affixSummary}. Looking for ${targetStats.slice(0, 2).join(' or ')}.`,
    suggestions,
    targetStats,
    maxSocketsForBase,
    economyTier,
  };
}
