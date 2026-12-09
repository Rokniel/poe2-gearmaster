import {
  DerivedStats,
  EvalCallout,
  Grade,
  ItemEvaluation,
  ModContribution,
  ParsedItem,
} from '../types/item';
import { AscendancyOverrideMap, BuildProfile, LevelingPriorities } from '../types/profile';
import { calculateDerivedStats } from './calculator';
import { resolveEffectiveWeights } from './ascendancies';
import { evaluateCharm, evaluateFlask, evaluateJewel } from './specialEvaluators';
import { enhanceUniqueEvaluation } from './uniqueEvaluator';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/**
 * Expected "good leveling" DPS benchmark for a weapon at a given level.
 * Calibrated for PoE 2 campaign progression (Acts 1–6 / Cruel / Early Maps).
 */
function expectedWeaponDps(level: number, isTwoHanded: boolean): number {
  const lvl = clamp(level, 1, 80);
  // 1H curve: ~18 DPS at lvl 5, ~55 at lvl 20, ~135 at lvl 40, ~250 at lvl 60, ~360 at lvl 75
  const oneHandBase = 12 + lvl * 1.4 + Math.pow(lvl, 1.48) * 0.42;
  return isTwoHanded ? oneHandBase * 1.42 : oneHandBase;
}

/**
 * Expected "good leveling" flat life roll on an armour/jewellery slot at a given level.
 */
function expectedLifeForLevel(level: number, slot: ParsedItem['slot']): number {
  const lvl = clamp(level, 1, 80);
  const base = 18 + lvl * 1.35;
  if (slot === 'body') return base * 1.35;
  if (slot === 'belt' || slot === 'helmet') return base * 1.1;
  if (slot === 'ring' || slot === 'amulet') return base * 0.9;
  return base;
}

/**
 * Expected "good leveling" total elemental resistance on a non-weapon piece.
 */
function expectedResForLevel(level: number): number {
  const lvl = clamp(level, 1, 80);
  return 16 + lvl * 0.85; // ~28% at lvl 15, ~50% at lvl 40, ~72% at lvl 65
}

/**
 * Expected base armour/evasion/ES for an armour piece by level.
 */
function expectedDefenseForLevel(level: number, slot: ParsedItem['slot']): number {
  const lvl = clamp(level, 1, 80);
  const bodyRef = 55 + lvl * 7.5 + Math.pow(lvl, 1.35) * 1.2;
  if (slot === 'body') return bodyRef;
  if (slot === 'offhand') return bodyRef * 0.7;
  if (slot === 'helmet') return bodyRef * 0.5;
  return bodyRef * 0.4;
}

function getRelevantSkillLevels(stats: DerivedStats, profile: BuildProfile): number {
  const tags = profile.skillTags;
  if (!tags || tags.length === 0) {
    return stats.plusSkillLevels;
  }
  let best = 0;
  if (tags.includes('spell')) best = Math.max(best, stats.plusSpellLevels);
  if (tags.includes('melee')) best = Math.max(best, stats.plusMeleeLevels);
  if (tags.includes('projectile')) best = Math.max(best, stats.plusProjectileLevels);
  if (tags.includes('minion')) best = Math.max(best, stats.plusMinionLevels);
  return best;
}

function modMatchesSkillTags(modLower: string, profile: BuildProfile): boolean {
  const tags = profile.skillTags;
  if (!tags || tags.length === 0) return true;
  if (modLower.includes('all skills')) return true;
  if (tags.includes('spell') && /(spell|fire|cold|lightning|chaos|occult)/.test(modLower)) {
    return true;
  }
  if (tags.includes('melee') && modLower.includes('melee')) return true;
  if (tags.includes('projectile') && modLower.includes('projectile')) return true;
  if (tags.includes('minion') && modLower.includes('minion')) return true;
  return false;
}

function scoreToGrade(score: number): Grade {
  if (score >= 82) return 'S';
  if (score >= 68) return 'A';
  if (score >= 52) return 'B';
  if (score >= 35) return 'C';
  return 'D';
}

function gradeToVerdict(grade: Grade, hasCraftUpside: boolean): string {
  switch (grade) {
    case 'S':
      return 'Exceptional Leveling Item — Equip & Keep';
    case 'A':
      return 'Strong Piece — Likely Upgrade';
    case 'B':
      return hasCraftUpside
        ? 'Solid Base with Strong Craft Potential'
        : 'Usable — Check Against Equipped';
    case 'C':
      return hasCraftUpside
        ? 'Mediocre As-Is, Worth Crafting Only If Desperate'
        : 'Below Average — Mostly Filler';
    case 'D':
      return 'Weak for Your Build — Safe to Vendor / Disenchant';
  }
}

export function evaluateItem(
  item: ParsedItem,
  profile: BuildProfile,
  priorities: LevelingPriorities,
  ascendancy?: string,
  ascendancyOverrides?: AscendancyOverrideMap
): ItemEvaluation {
  const stats = calculateDerivedStats(item);

  // Route non-gear standalone item types to their dedicated evaluators
  if (item.slot === 'jewel') {
    return evaluateJewel(item, stats, profile, priorities, ascendancy, ascendancyOverrides);
  }
  if (item.slot === 'flask') {
    return evaluateFlask(item, stats, profile, priorities);
  }
  if (item.slot === 'charm') {
    return evaluateCharm(item, stats, profile, priorities);
  }

  const { weights: w, modifier: ascMod } = resolveEffectiveWeights(
    profile,
    ascendancy,
    ascendancyOverrides
  );
  const effLevel = clamp(
    Math.max(item.requirements.level || 1, Math.min(priorities.characterLevel, item.itemLevel || priorities.characterLevel)),
    1,
    80
  );

  const callouts: EvalCallout[] = [];
  const modContributions: ModContribution[] = [];
  const craftingAdvice: string[] = [];

  const relevantLevels = getRelevantSkillLevels(stats, profile);
  const isCasterProfile =
    profile.damageStyle === 'spell_caster' ||
    profile.damageStyle === 'minion' ||
    profile.damageStyle === 'dot_chaos';

  let rawScore = 0;
  let benchmarkLabel = `Benchmarked for Lv.${effLevel}`;

  // --- 1. WEAPON EVALUATION ---
  if (item.isWeapon) {
    if (item.isCasterWeapon || isCasterProfile) {
      // Evaluate caster / minion weapon by skill levels, spell/ele/minion %, cast speed, spirit
      const levelCap = item.isTwoHanded ? 4 : 2.5;
      const lvlScore = Math.min(48, (relevantLevels / levelCap) * 44);

      const dmgPct =
        profile.damageStyle === 'minion'
          ? stats.minionDamagePct
          : stats.spellDamagePct + stats.elementalDamagePct * 0.75;
      const expectedDmgPct = (item.isTwoHanded ? 85 : 55) + effLevel * 0.9;
      const dmgScore = Math.min(30, (dmgPct / expectedDmgPct) * 28);

      const speedScore =
        profile.damageStyle === 'minion'
          ? Math.min(26, (stats.flatSpirit / (100 + effLevel * 1.2)) * 24)
          : Math.min(18, (stats.castSpeedPct / 22) * 18);

      const critScore = Math.min(10, ((stats.critChancePct + stats.critBonusPct) / 60) * 10 * w.crit);
      const manaScore = Math.min(8, (stats.flatMana / (40 + effLevel * 1.5)) * 8);

      rawScore = lvlScore + dmgScore + speedScore + critScore + manaScore;

      // Penalize mismatched weapon type (e.g. Warrior looking at a Wand or Sorceress looking at a 2H Mace)
      if (!isCasterProfile && item.isCasterWeapon) {
        rawScore *= 0.3;
        callouts.push({
          severity: 'trap',
          title: 'Wrong Weapon Archetype',
          detail: `${item.itemClass} scale spells/minions, not ${profile.name} attacks.`,
        });
      } else if (isCasterProfile && !item.isCasterWeapon) {
        rawScore *= 0.35;
        callouts.push({
          severity: 'trap',
          title: 'Attack Weapon on Caster/Minion Profile',
          detail: `This ${item.itemClass} mainly scales weapon DPS rather than your spells/minions.`,
        });
      }

      if (relevantLevels >= 2) {
        callouts.push({
          severity: 'gem',
          title: `+${relevantLevels} to Relevant Skill Levels`,
          detail:
            'Skill levels are the single strongest leveling multiplier in PoE 2 — this alone beats many higher-rarity drops.',
        });
      }
      if (profile.damageStyle === 'minion' && stats.flatSpirit >= 120) {
        callouts.push({
          severity: 'gem',
          title: `High Spirit (${stats.flatSpirit})`,
          detail: 'More Spirit lets you summon extra minions or run another persistent buff.',
        });
      }

      benchmarkLabel = `Caster/Minion weapon @ Lv.${effLevel}`;
    } else {
      // Evaluate Attack Weapon by weighted DPS relative to level curve
      const expectedDps = expectedWeaponDps(effLevel, item.isTwoHanded);
      const weightedDps =
        stats.pDps * Math.max(0.2, w.pDps) +
        stats.eDps * Math.max(0.2, w.eDps) +
        stats.cDps * Math.max(0.15, w.cDps);

      // Normalize against max primary weight so pure phys & hybrid builds score fairly
      const normFactor = Math.max(w.pDps, w.eDps, 0.8);
      const effectiveDps = weightedDps / normFactor;
      const dpsRatio = effectiveDps / expectedDps;

      // 1.0x expected leveling DPS -> ~64 points; 1.35x+ -> ~85+ points
      const dpsScore = clamp(dpsRatio * 64, 0, 82);
      const lvlBonus = Math.min(14, relevantLevels * 6.5 * w.plusSkillLevels);
      const speedBonus = Math.min(7, (stats.attackSpeedPct / 20) * 6 * w.attackSpeed);
      const critBonus = Math.min(8, ((stats.critChancePct + stats.critBonusPct) / 60) * 8 * w.crit);
      const leechBonus = Math.min(5, stats.leechPct * 1.2 * w.leechAndSustain);

      // 1.0 Crit Scarcity: high local weapon base crit is extra valuable now that tree/jewel crit was stripped
      const localCritBonus =
        item.properties.critChance && item.properties.critChance >= 9.0 && w.crit >= 0.5
          ? Math.min(10, (item.properties.critChance - 7.5) * 2.5 * w.crit)
          : 0;
      const ailmentBonus = Math.min(10, stats.ailmentDamagePct * 0.18 * Math.max(w.pDps, w.cDps));
      const trapBonus = Math.min(14, stats.trapAndCooldownPct * 0.25);

      rawScore =
        dpsScore +
        lvlBonus +
        speedBonus +
        critBonus +
        localCritBonus +
        ailmentBonus +
        trapBonus +
        leechBonus;

      if (localCritBonus >= 4.5 && item.rarity !== 'Unique') {
        callouts.push({
          severity: 'good',
          title: `High Local Crit Weapon (${item.properties.critChance!.toFixed(1)}%)`,
          detail: 'High base weapon crit is extra valuable in PoE 2 v1.0 after passive-tree crit reductions.',
        });
      }

      if (
        profile.preferredWeapons.length > 0 &&
        !profile.preferredWeapons.some((pw) => {
          const pwl = pw.toLowerCase();
          const icl = item.itemClass.toLowerCase();
          return (
            pwl === icl ||
            (pwl === 'quarterstaves' && icl === 'warstaves') ||
            (pwl === 'warstaves' && icl === 'quarterstaves')
          );
        })
      ) {
        rawScore *= 0.72;
        callouts.push({
          severity: 'warning',
          title: `Off-Archetype Base (${item.itemClass})`,
          detail: `${profile.name} typically uses ${profile.preferredWeapons.join(' / ')}.`,
        });
      }

      if (dpsRatio >= 1.25) {
        callouts.push({
          severity: 'gem',
          title: `Crusher DPS for Lv.${effLevel} (${stats.totalDps} DPS)`,
          detail: `About ${Math.round((dpsRatio - 1) * 100)}% above typical leveling weapons at this level.`,
        });
      } else if (dpsRatio < 0.65 && item.rarity === 'Rare') {
        callouts.push({
          severity: 'trap',
          title: 'Shiny Rare, Low Weapon DPS',
          detail: `Only ${stats.totalDps} DPS vs ~${Math.round(expectedDps)} benchmark at Lv.${effLevel}. Don't be fooled by lots of low-impact lines.`,
        });
      }

      benchmarkLabel = `${stats.totalDps} DPS vs ~${Math.round(expectedDps)} benchmark (Lv.${effLevel})`;
    }
  } else {
    // --- 2. ARMOUR / OFFHAND / JEWELLERY EVALUATION ---
    const lifeBench = expectedLifeForLevel(effLevel, item.slot);
    const resBench = expectedResForLevel(effLevel);
    const defBench = expectedDefenseForLevel(effLevel, item.slot);

    const survMult = priorities.prioritizeSurvivability ? 1.2 : 1.0;

    // Life score (Blood Mage Crimson Power adds Body Armour Energy Shield to effective Life)
    const effectiveLifePool =
      stats.totalLife +
      (ascMod?.bodyEsAsLife && item.slot === 'body' ? item.properties.energyShield : 0);
    const lifeScore = Math.min(34, (effectiveLifePool / lifeBench) * 24 * w.life * survMult);

    // Weighted resistance score (boosts resistances marked as needed + ascendancy synergies!)
    const fireW = (priorities.needFireRes ? 1.65 : 1.0) * (ascMod?.fireResMultiplier ?? 1.0);
    const coldW = priorities.needColdRes ? 1.65 : 1.0;
    const lightW = priorities.needLightningRes ? 1.65 : 1.0;
    const chaosW = priorities.needChaosRes ? 1.8 : ascMod?.highlightChaosRes ? 1.5 : 0.8;

    const weightedRes =
      stats.fireRes * fireW +
      stats.coldRes * coldW +
      stats.lightningRes * lightW +
      stats.chaosRes * chaosW;
    const resScore = Math.min(34, (weightedRes / resBench) * 24 * w.elementalRes * survMult);

    // Base defense score (Armour / Evasion / ES + Shield/Buckler Block Chance)
    let defScore = 0;
    if (item.isArmour) {
      const weightedDef =
        item.properties.armour * w.armour +
        item.properties.evasion * w.evasion +
        item.properties.energyShield * 2.2 * w.energyShield;
      const maxDefWeight = Math.max(w.armour, w.evasion, w.energyShield, 0.5);
      defScore = Math.min(20, (weightedDef / maxDefWeight / defBench) * 16);
      if (stats.blockChance >= 20) {
        defScore += Math.min(12, (stats.blockChance / 35) * 10);
      }
    }

    // Slot-specific high-leverage stats
    let slotBonus = 0;

    if (item.slot === 'boots') {
      const msMult = priorities.prioritizeMovementSpeed ? 1.2 : 0.9;
      if (stats.movementSpeed >= 25) {
        slotBonus += 28 * msMult;
        callouts.push({
          severity: 'gem',
          title: `Fast Boots (${stats.movementSpeed}% Movement Speed)`,
          detail: 'High movement speed dramatically speeds up campaign clearing and boss dodging.',
        });
      } else if (stats.movementSpeed >= 15) {
        slotBonus += 20 * msMult;
      } else if (stats.movementSpeed >= 10) {
        slotBonus += 13 * msMult;
      } else {
        rawScore -= 14;
        callouts.push({
          severity: 'trap',
          title: 'No Movement Speed on Boots',
          detail:
            'Even great defensive boots feel sluggish without Movement Speed — only equip if you desperately need the resists/life.',
        });
      }
    }

    if (item.slot === 'amulet' || item.slot === 'helmet' || item.slot === 'offhand') {
      if (relevantLevels > 0) {
        slotBonus += Math.min(28, relevantLevels * 15 * w.plusSkillLevels);
        callouts.push({
          severity: 'gem',
          title: `+${relevantLevels} Skill Levels on ${item.itemClass}`,
          detail: 'Rare and huge damage multiplier outside of your main weapon slot.',
        });
      }
    }

    if (stats.flatSpirit > 0) {
      slotBonus += Math.min(22, (stats.flatSpirit / 35) * 14 * w.spirit);
      if (stats.flatSpirit >= 30) {
        callouts.push({
          severity: 'good',
          title: `+${stats.flatSpirit} Spirit`,
          detail: 'Extra Spirit on gear unlocks additional aura/minion/meta-gem setups.',
        });
      }
    }

    // Offensive mods on Quivers / Gloves / Rings / Amulets / Focuses
    const attackWeight = Math.max(w.pDps, w.eDps, w.cDps);
    const flatAttackBench = 4 + effLevel * 0.45; // ~15 avg flat dmg at Lv.25, ~24 at Lv.45
    const flatAttackScore =
      !isCasterProfile && stats.flatAddedAttackDmg > 0
        ? Math.min(30, (stats.flatAddedAttackDmg / flatAttackBench) * 22 * attackWeight)
        : 0;
    const bowProjScore =
      !isCasterProfile &&
      (profile.skillTags.length === 0 || profile.skillTags.includes('projectile'))
        ? Math.min(24, stats.bowAndProjDamagePct * 0.48 * attackWeight)
        : 0;
    const ailmentScore = Math.min(
      14,
      stats.ailmentDamagePct * 0.25 * Math.max(w.cDps, w.pDps, w.spellDamage * 0.6)
    );
    const trapCdScore = Math.min(14, stats.trapAndCooldownPct * 0.28);
    const accuracyScore = !isCasterProfile ? Math.min(6, (stats.accuracy / (80 + effLevel * 6)) * 5) : 0;

    const isQuiver = item.itemClass.toLowerCase() === 'quivers';
    const offSlotMult = isQuiver ? 1.35 : 1.0;

    const offDmgScore =
      (flatAttackScore +
        bowProjScore +
        ailmentScore +
        trapCdScore +
        accuracyScore +
        Math.min(18, (stats.spellDamagePct + stats.elementalDamagePct) * 0.25 * Math.max(w.spellDamage, w.eDps * 0.5)) +
        Math.min(14, stats.attackSpeedPct * 0.75 * w.attackSpeed) +
        Math.min(12, stats.castSpeedPct * 0.7 * w.castSpeed) +
        Math.min(10, stats.minionDamagePct * 0.25 * w.minionDamage) +
        Math.min(12, (stats.critChancePct + stats.critBonusPct) * 0.22 * w.crit)) *
      offSlotMult;

    if (isQuiver && stats.flatAddedAttackDmg >= flatAttackBench * 0.8) {
      callouts.push({
        severity: 'good',
        title: `Strong Flat Attack Quiver (+${stats.flatAddedAttackDmg} avg dmg/hit)`,
        detail: 'Flat added attack damage on Quivers directly multiplies with Bow attack speed and skill scaling.',
      });
    }

    const attrCap = ascMod?.highlightAttributes ? 15 : 8;
    const attrScore = Math.min(attrCap, (stats.totalAttributes / 30) * (ascMod?.highlightAttributes ? 10 : 6) * w.attributes);
    const manaBonus = ascMod?.highlightMana
      ? Math.min(12, ((stats.flatMana / (40 + effLevel * 1.5)) * 8 + stats.manaRegenPct * 0.1) * w.mana)
      : 0;
    const sustainScore = Math.min(
      8,
      (stats.lifeRegen * 0.35 + stats.lifeOnKill * 0.25 + stats.manaRegenPct * 0.12 + stats.leechPct * 1.5) *
        w.leechAndSustain
    );

    rawScore += lifeScore + resScore + defScore + slotBonus + offDmgScore + attrScore + manaBonus + sustainScore;

    // Ascendancy-specific itemization callouts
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
          detail: 'Eligible for Masterwork / custom normal body armour traits.',
        });
      }
      if (ascMod.bodyEsAsLife && item.slot === 'body' && item.properties.energyShield >= 45) {
        callouts.push({
          severity: 'gem',
          title: `${ascMod.ascendancy} Synergy (+${item.properties.energyShield} Body ES → Life)`,
          detail: 'Energy Shield on your Body Armour contributes directly toward effective Life.',
        });
      }
      if (ascMod.highlightChaosRes && stats.chaosRes >= 15) {
        callouts.push({
          severity: 'good',
          title: `${ascMod.ascendancy} (+${stats.chaosRes}% Chaos Res)`,
          detail: 'Chaos Resistance is prioritized as a high-value defensive layer.',
        });
      }
      if (ascMod.highlightMana && (stats.flatMana >= 40 || stats.manaRegenPct >= 30)) {
        callouts.push({
          severity: 'good',
          title: `${ascMod.ascendancy} Mana Scaling`,
          detail: 'Strong Mana / Mana Regen directly supports your ascendancy scaling.',
        });
      }
      if (ascMod.highlightAttributes && stats.totalAttributes >= 25) {
        callouts.push({
          severity: 'good',
          title: `${ascMod.ascendancy} Attribute Value (+${stats.totalAttributes} Attributes)`,
          detail: 'High Attributes are prioritized for your ascendancy.',
        });
      }
      if (ascMod.highlightSpirit && stats.flatSpirit >= 25) {
        callouts.push({
          severity: 'good',
          title: `${ascMod.ascendancy} Spirit Value (+${stats.flatSpirit} Spirit)`,
          detail: 'Extra Spirit unlocks stronger reservations, minions, or companions.',
        });
      }
    }

    if (stats.totalElementalRes >= resBench * 1.35) {
      callouts.push({
        severity: 'good',
        title: `Resistance Powerhouse (${stats.totalElementalRes}% Total Ele Res)`,
        detail: 'Fixes multiple resistance slots at once, freeing up your other gear for pure damage.',
      });
    }
  }

  // --- 3. CRAFTING HEADROOM & "SECRET LEVELING GEM" DETECTION ---
  let hasCraftUpside = false;

  if (!item.corrupted && !item.unidentified) {
    if (stats.emptySockets > 0) {
      hasCraftUpside = true;
      rawScore += Math.min(8, stats.emptySockets * 4);
      const runeTip = item.isWeapon && !item.isCasterWeapon
        ? 'Socket Iron Runes (+20% Phys each) or elemental runes for an instant DPS jump.'
        : 'Socket Resistance or Life/Mana Runes to patch whatever your character is missing.';
      callouts.push({
        severity: 'craft',
        title: `${stats.emptySockets} Empty Rune Socket${stats.emptySockets > 1 ? 's' : ''}`,
        detail: runeTip,
      });
      craftingAdvice.push(runeTip);
    }

    if (item.rarity === 'Magic' && rawScore >= 46) {
      hasCraftUpside = true;
      rawScore += 8;
      callouts.push({
        severity: 'gem',
        title: 'Secret Magic Leveling Gem!',
        detail:
          'This blue item already rolled high-impact stats for your build. Use a Regal Orb to turn it Rare (and Exalt if it hits well)!',
      });
      craftingAdvice.push(
        'Strong Magic base: apply a Regal Orb (or Greater Essence if available) to upgrade to Rare without losing these stats.'
      );
    } else if (item.rarity === 'Rare' && stats.estimatedOpenAffixes >= 2 && rawScore >= 52) {
      hasCraftUpside = true;
      rawScore += 4;
      const affixText =
        stats.openPrefixes !== null && stats.openSuffixes !== null
          ? `${stats.openPrefixes} open prefix(es), ${stats.openSuffixes} open suffix(es)`
          : `~${stats.estimatedOpenAffixes} open affix slot(s)`;
      callouts.push({
        severity: 'craft',
        title: `Craftable Upside (${affixText})`,
        detail: 'Solid core stats with room to grow via Exalted Orbs.',
      });
      craftingAdvice.push(`Has ${affixText} — good candidate for an Exalted Orb if you plan to wear it for an Act or more.`);
    }
  } else if (item.corrupted) {
    callouts.push({
      severity: 'warning',
      title: 'Corrupted Item',
      detail: 'Cannot be modified further with crafting orbs or runes.',
    });
  }

  if (item.unidentified) {
    callouts.push({
      severity: 'warning',
      title: 'Unidentified',
      detail: 'Identify this item first with a Scroll of Wisdom or the Hooded One before evaluating.',
    });
  }

  // --- 4. PER-MOD BREAKDOWN ---
  for (const mod of item.mods) {
    const t = mod.text.toLowerCase();
    let impact: ModContribution['impact'] = 'neutral';
    let reason = 'Situational / minor utility';
    let mScore = 0;

    if (t.includes('to level of all')) {
      const relevant = modMatchesSkillTags(t, profile);
      impact = relevant ? 'high' : 'low';
      reason = relevant ? 'Massive leveling multiplier for your skills' : 'Wrong skill tag for your build';
      mScore = relevant ? 25 : 2;
    } else if (t.includes('movement speed')) {
      impact = 'high';
      reason = 'Top-priority campaign QoL & survivability stat';
      mScore = 20;
    } else if (t.includes('to maximum life')) {
      impact = 'high';
      reason = 'Core survivability pool';
      mScore = 16;
    } else if (t.includes('resistance')) {
      impact = 'high';
      reason = 'Helps hit elemental/chaos resistance caps';
      mScore = 15;
    } else if (t.includes('spirit')) {
      impact = w.spirit >= 0.6 ? 'high' : 'medium';
      reason = 'Unlocks extra persistent buffs or minions';
      mScore = w.spirit >= 0.6 ? 20 : 10;
    } else if (t.includes('gain') && t.includes('as extra')) {
      impact = 'high';
      reason = 'Multiplicative extra damage — very strong in PoE 2';
      mScore = 18;
    } else if (t.includes('adds') && t.includes('damage to attacks')) {
      const attW = Math.max(w.pDps, w.eDps, w.cDps);
      impact = attW >= 0.5 ? 'high' : 'low';
      reason = attW >= 0.5 ? 'High-value flat added damage for attacks' : 'Attack-only flat damage';
      mScore = attW >= 0.5 ? 18 : 1;
    } else if (t.includes('bow skills') || t.includes('projectile speed') || t.includes('projectile damage')) {
      const wantsProj = profile.skillTags.length === 0 || profile.skillTags.includes('projectile');
      impact = wantsProj && !isCasterProfile ? 'high' : 'low';
      reason = impact === 'high' ? 'Directly scales bow / projectile attacks' : 'Off-tag projectile mod';
      mScore = impact === 'high' ? 16 : 1;
    } else if (t.includes('trap') || t.includes('cooldown recovery')) {
      impact = 'medium';
      reason = 'Scales Traps & Cooldown skills (PoE 2 v1.0)';
      mScore = 12;
    } else if (t.includes('poison') || t.includes('bleed') || t.includes('ailment')) {
      impact = w.cDps >= 0.5 || w.pDps >= 0.6 ? 'medium' : 'low';
      reason = 'Boosts DoT / Ailment output (buffed in 1.0)';
      mScore = impact === 'medium' ? 11 : 3;
    } else if (t.includes('increased physical damage') || (t.includes('adds') && t.includes('physical damage'))) {
      impact = w.pDps >= 0.6 ? 'high' : 'low';
      reason = w.pDps >= 0.6 ? 'Directly scales weapon physical DPS' : 'Low value for non-phys builds';
      mScore = w.pDps >= 0.6 ? 18 : 2;
    } else if (t.includes('increased spell damage') || t.includes('cast speed')) {
      impact = w.spellDamage >= 0.5 || w.castSpeed >= 0.5 ? 'high' : 'low';
      reason = impact === 'high' ? 'Core caster DPS scaling' : 'Not used by attack builds';
      mScore = impact === 'high' ? 16 : 1;
    } else if (t.includes('minion')) {
      impact = w.minionDamage >= 0.5 ? 'high' : 'low';
      reason = impact === 'high' ? 'Directly scales minion army' : 'Dead mod for non-minion builds';
      mScore = impact === 'high' ? 18 : 0;
    } else if (t.includes('attack speed')) {
      impact = w.attackSpeed >= 0.5 ? 'high' : 'low';
      reason = impact === 'high' ? 'Boosts DPS and makes attacks feel snappier' : 'Little value for pure casters';
      mScore = impact === 'high' ? 14 : 1;
    } else if (t.includes('critical')) {
      impact = w.crit >= 0.5 ? 'medium' : 'low';
      reason = 'Scales critical hits (stronger mid-to-late game)';
      mScore = w.crit >= 0.5 ? 10 : 3;
    } else if (t.includes('strength') || t.includes('dexterity') || t.includes('intelligence') || t.includes('all attributes')) {
      impact = 'medium';
      reason = 'Helps meet gem & gear attribute requirements';
      mScore = 7;
    } else if (t.includes('rarity of items')) {
      impact = 'medium';
      reason = 'Nice leveling bonus for finding better loot';
      mScore = 6;
    } else if (t.includes('light radius') || t.includes('reduced attribute') || t.includes('thorns')) {
      impact = 'low';
      reason = 'Low-impact / filler modifier';
      mScore = 0;
    }

    modContributions.push({
      text: mod.text + (mod.tier ? ` [T${mod.tier}]` : ''),
      impact,
      reason,
      score: mScore,
    });
  }

  const finalScore = Math.round(clamp(rawScore, 0, 100));
  const grade = scoreToGrade(finalScore);
  const verdict = gradeToVerdict(grade, hasCraftUpside);

  if (item.requirements.level > priorities.characterLevel) {
    const levelsAway = item.requirements.level - priorities.characterLevel;
    const worthStashing = finalScore >= 58 || (hasCraftUpside && finalScore >= 48);
    callouts.push({
      severity: 'warning',
      title: `Requires Lv.${item.requirements.level} (You are Lv.${priorities.characterLevel})`,
      detail: worthStashing
        ? `Cannot equip for ${levelsAway} more level(s) — strong enough to stash as a future upgrade.`
        : `Cannot equip for ${levelsAway} more level(s) — not strong enough to bother stashing.`,
    });
  }

  // Build concise human summary
  const summaryParts: string[] = [];
  if (item.isWeapon && !item.isCasterWeapon && stats.totalDps > 0) {
    summaryParts.push(`${stats.totalDps} DPS (${stats.pDps} pDPS / ${stats.eDps} eDPS)`);
  }
  if (relevantLevels > 0) summaryParts.push(`+${relevantLevels} Skill Lvls`);
  if (stats.totalLife > 0) summaryParts.push(`+${stats.totalLife} Eff. Life`);
  if (stats.totalElementalRes > 0) summaryParts.push(`${stats.totalElementalRes}% Ele Res`);
  if (stats.movementSpeed > 0) summaryParts.push(`${stats.movementSpeed}% MS`);
  if (stats.flatSpirit > 0) summaryParts.push(`+${stats.flatSpirit} Spirit`);
  if (stats.emptySockets > 0) summaryParts.push(`${stats.emptySockets} Open Socket${stats.emptySockets > 1 ? 's' : ''}`);

  const summary =
    summaryParts.length > 0
      ? summaryParts.join(' • ')
      : `Lv.${item.requirements.level} ${item.rarity} ${item.itemClass}`;

  const baseEvaluation: ItemEvaluation = {
    item,
    stats,
    profileId: profile.id,
    profileName: profile.name,
    score: finalScore,
    grade,
    verdict,
    summary,
    levelBenchmarkLabel: benchmarkLabel,
    callouts,
    modContributions,
    craftingAdvice,
  };

  if (item.rarity === 'Unique') {
    return enhanceUniqueEvaluation(
      item,
      stats,
      baseEvaluation,
      profile,
      priorities,
      ascendancy,
      ascendancyOverrides
    );
  }

  return baseEvaluation;
}
