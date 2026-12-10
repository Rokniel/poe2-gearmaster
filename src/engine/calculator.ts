import { DerivedStats, ParsedItem, SkillElement, SkillLevelMod, SkillLevelScope } from '../types/item';
import { groupJewelAffixes } from './rollQuality';

const SKILL_ELEMENTS: SkillElement[] = ['fire', 'cold', 'lightning', 'chaos', 'physical'];

/** Parses "+N to Level of all [Fire] [Spell] Skills" into its level gain and restriction. */
export function parseSkillLevelMod(text: string): SkillLevelMod | null {
  const m = text.match(/\+(\d+)\s+to Level of all (.*?)\s*Skills?\b/i);
  if (!m) return null;
  const words = m[2].toLowerCase();
  const element = SKILL_ELEMENTS.find((e) => words.includes(e));
  let scope: SkillLevelScope = 'other';
  if (words.trim() === '' || words.trim() === 'elemental') scope = 'all';
  else if (words.includes('spell')) scope = 'spell';
  else if (words.includes('minion')) scope = 'minion';
  else if (words.includes('melee')) scope = 'melee';
  else if (words.includes('projectile')) scope = 'projectile';
  else if (words.includes('attack')) scope = 'attack';
  else if (words.includes('trap')) scope = 'trap';
  else if (element) scope = 'all'; // "+N to Level of all Fire Skills"
  return { levels: Number(m[1]), scope, element };
}

/** A kind of skill a build actually casts: one delivery, plus the forms it takes. */
export interface SkillCapability {
  delivery: 'attack' | 'spell' | 'minion' | 'trap';
  melee?: boolean;
  projectile?: boolean;
  trap?: boolean;
}

function scopeApplies(scope: SkillLevelScope, cap: SkillCapability): boolean {
  switch (scope) {
    case 'all':
      return true;
    case 'spell':
      return cap.delivery === 'spell';
    case 'attack':
      return cap.delivery === 'attack';
    case 'melee':
      return Boolean(cap.melee);
    case 'projectile':
      return Boolean(cap.projectile);
    case 'minion':
      return cap.delivery === 'minion';
    case 'trap':
      return Boolean(cap.trap);
    default:
      return false;
  }
}

/**
 * Levels one skill gains from these mods. Restrictions are resolved per skill: a skill has one
 * element, so Fire and Cold levels never add up, while All + Spell + Fire levels on a fire spell do.
 */
export function resolveSkillLevels(
  mods: SkillLevelMod[],
  capabilities: SkillCapability[],
  elements: SkillElement[]
): number {
  let best = 0;
  for (const cap of capabilities) {
    for (const element of [undefined, ...elements]) {
      const total = mods
        .filter((mod) => scopeApplies(mod.scope, cap) && (!mod.element || mod.element === element))
        .reduce((sum, mod) => sum + mod.levels, 0);
      best = Math.max(best, total);
    }
  }
  return best;
}

/** Lines that buff minions or allies, not the player ("Minions have +10% to all Resistances"). */
function isMinionOrAllyLine(text: string): boolean {
  return /^(?:Your\s+)?Minions?\b|^Allies in your Presence\b|^Companions?\b/i.test(text);
}

/** Parses real leech grants ("Leech(es) N% of ... Damage as Life/Mana", "N% of ... Damage Leeched as Life/Mana"). */
export function parseLeechMod(text: string): { pct: number; resource: 'life' | 'mana' } | null {
  const m =
    text.match(/\bLeech(?:es)?\s+(\d+(?:\.\d+)?)%\s+of\s+(?:[\w\s]*?)Damage\s+as\s+(Life|Mana)\b/i) ??
    text.match(/(\d+(?:\.\d+)?)%\s+of\s+(?:[\w\s]*?)Damage\s+Leeched\s+as\s+(Life|Mana)\b/i);
  if (!m) return null;
  return { pct: Number(m[1]), resource: m[2].toLowerCase() as 'life' | 'mana' };
}

function avgRange(min: number, max: number): number {
  return (min + max) / 2;
}

function round1(n: number): number {
  return Math.round((n + Number.EPSILON) * 10) / 10;
}

export function calculateDerivedStats(item: ParsedItem): DerivedStats {
  const props = item.properties;
  const aps = props.attacksPerSecond ?? (item.isWeapon && !item.isCasterWeapon ? 1.0 : 0);

  const physAvg = props.physicalDamage
    ? avgRange(props.physicalDamage.min, props.physicalDamage.max)
    : 0;

  const eleAvg = props.elementalDamages.reduce(
    (sum, r) => sum + avgRange(r.min, r.max),
    0
  );

  const chaosAvg = props.chaosDamage
    ? avgRange(props.chaosDamage.min, props.chaosDamage.max)
    : 0;

  const pDps = round1(physAvg * aps);
  const eDps = round1(eleAvg * aps);
  const cDps = round1(chaosAvg * aps);
  const totalDps = round1(pDps + eDps + cDps);

  let flatLife = 0;
  let flatMana = 0;
  let flatSpirit = props.spirit;
  let spiritPct = 0;
  let flatArmour = 0;
  let flatEvasion = 0;
  let flatEnergyShield = 0;
  let armourPct = 0;
  let evasionPct = 0;
  let energyShieldPct = 0;
  let fireRes = 0;
  let coldRes = 0;
  let lightningRes = 0;
  let chaosRes = 0;
  let movementSpeed = 0;
  let attackSpeedPct = 0;
  let castSpeedPct = 0;
  let spellDamagePct = 0;
  let elementalDamagePct = 0;
  let chaosDamagePct = 0;
  let physicalDamagePct = 0;
  let spellPhysicalDamagePct = 0;
  let minionDamagePct = 0;
  let minionLifePct = 0;
  let minionSpeedPct = 0;
  let attackDamagePct = 0;
  let moreSpellDamagePct = 0;
  let critChancePct = 0;
  let critBonusPct = 0;
  let spellCritBonusPct = 0;
  let attackCritBonusPct = 0;
  const skillLevelMods: SkillLevelMod[] = [];
  let strength = 0;
  let dexterity = 0;
  let intelligence = 0;
  let lifeRegen = 0;
  let lifeOnKill = 0;
  let manaOnKill = 0;
  let lifeOnHit = 0;
  let manaOnHit = 0;
  let manaRegenPct = 0;
  let lifeLeechPct = 0;
  let manaLeechPct = 0;
  let flatAddedAttackDmg = 0;
  let bowAndProjDamagePct = 0;
  let ailmentDamagePct = 0;
  let trapAndCooldownPct = 0;
  let blockChance = props.blockChance;
  let accuracy = 0;
  let extraArrows = 0;

  // Weapon-local lines (attack speed, crit, physical %) are already in the displayed
  // APS / crit / damage; shields' block likewise. Only global copies are counted below.
  const isMartialWeapon = item.isWeapon && !item.isCasterWeapon;
  const hasLocalBlock = props.blockChance > 0;
  let socketedLines = 0;

  for (const mod of item.mods) {
    const t = mod.text;
    let m: RegExpMatchArray | null;

    if (mod.kind === 'rune') socketedLines++;

    // Minion / ally lines never buff the player: route their damage, life and speed to
    // the minion fields and skip every player stat below.
    if (isMinionOrAllyLine(t)) {
      if ((m = t.match(/(\d+)%\s+increased Damage/i))) minionDamagePct += Number(m[1]);
      if ((m = t.match(/(\d+)%\s+increased maximum Life/i))) minionLifePct += Number(m[1]);
      if ((m = t.match(/(\d+)%\s+increased (?:Attack|Cast|Attack and Cast) Speed/i))) {
        minionSpeedPct += Number(m[1]);
      }
      const minionLevels = parseSkillLevelMod(t);
      if (minionLevels) skillLevelMods.push(minionLevels);
      continue;
    }

    // Flat Life / Mana / Spirit & global % Spirit (sceptres already include local % Spirit in props.spirit)
    if ((m = t.match(/\+(\d+)\s+to maximum Life/i))) flatLife += Number(m[1]);
    if ((m = t.match(/\+(\d+)\s+to maximum Mana/i))) flatMana += Number(m[1]);
    if ((m = t.match(/\+(\d+)\s+to Spirit/i))) flatSpirit += Number(m[1]);
    if (props.spirit === 0 && (m = t.match(/(\d+)%\s+increased Spirit(?!\s+Reservation)\b/i))) {
      spiritPct += Number(m[1]);
    }

    // Global flat and % defences outside armour items (armour pieces already fold local defences into properties)
    if (!item.isArmour) {
      if (props.armour === 0 && (m = t.match(/\+(\d+)\s+to Armour\b/i))) flatArmour += Number(m[1]);
      if (props.evasion === 0 && (m = t.match(/\+(\d+)\s+to Evasion(?: Rating)?\b/i))) flatEvasion += Number(m[1]);
      if (props.energyShield === 0 && (m = t.match(/\+(\d+)\s+to maximum Energy Shield\b/i))) {
        flatEnergyShield += Number(m[1]);
      }
      if (
        !/\b(?:recharge|recovery|delay|break)\b/i.test(t) &&
        (m = t.match(
          /(\d+)%\s+increased\s+(Global\s+Defences|(?:Global\s+)?(?:Armour|Evasion(?: Rating)?|(?:maximum )?Energy Shield)(?:(?:,\s*|\s+and\s+)(?:Armour|Evasion(?: Rating)?|(?:maximum )?Energy Shield))*)\b/i
        ))
      ) {
        const v = Number(m[1]);
        const target = m[2].toLowerCase();
        const all = target.includes('global defences');
        if (all || target.includes('armour')) armourPct += v;
        if (all || target.includes('evasion')) evasionPct += v;
        if (all || target.includes('energy shield')) energyShieldPct += v;
      }
    }

    // Resistances
    if ((m = t.match(/([+-]?\d+)%\s+to all Elemental Resistances/i))) {
      const v = Number(m[1]);
      fireRes += v;
      coldRes += v;
      lightningRes += v;
    } else {
      if ((m = t.match(/([+-]?\d+)%\s+to Fire Resistance/i))) fireRes += Number(m[1]);
      if ((m = t.match(/([+-]?\d+)%\s+to Cold Resistance/i))) coldRes += Number(m[1]);
      if ((m = t.match(/([+-]?\d+)%\s+to Lightning Resistance/i))) lightningRes += Number(m[1]);
      if ((m = t.match(/([+-]?\d+)%\s+to Chaos Resistance/i))) chaosRes += Number(m[1]);
      if ((m = t.match(/([+-]?\d+)%\s+to Fire and Cold Resistances/i))) {
        fireRes += Number(m[1]);
        coldRes += Number(m[1]);
      }
      if ((m = t.match(/([+-]?\d+)%\s+to Fire and Lightning Resistances/i))) {
        fireRes += Number(m[1]);
        lightningRes += Number(m[1]);
      }
      if ((m = t.match(/([+-]?\d+)%\s+to Cold and Lightning Resistances/i))) {
        coldRes += Number(m[1]);
        lightningRes += Number(m[1]);
      }
    }

    // Movement / Attack / Cast Speed
    if ((m = t.match(/(\d+)%\s+increased Movement Speed/i))) movementSpeed += Number(m[1]);
    if ((m = t.match(/(\d+)%\s+increased Attack and Cast Speed/i))) {
      const v = Number(m[1]);
      attackSpeedPct += v;
      castSpeedPct += v;
    } else {
      if ((m = t.match(/^(\d+)%\s+increased Attack Speed$/i)) && isMartialWeapon) {
        // local: already in the weapon's Attacks per Second
      } else if ((m = t.match(/(\d+)%\s+increased Attack Speed/i))) {
        attackSpeedPct += Number(m[1]);
      }
      if ((m = t.match(/(\d+)%\s+increased Cast Speed/i))) castSpeedPct += Number(m[1]);
    }

    // Spell & Elemental & Physical & Attack Damage %
    if ((m = t.match(/(\d+)%\s+increased Spell Damage/i))) spellDamagePct += Number(m[1]);
    if ((m = t.match(/(\d+)%\s+more (?:Spell|Fire|Cold|Lightning|Chaos|Elemental) Damage/i))) {
      moreSpellDamagePct += Number(m[1]);
    }
    if ((m = t.match(/(\d+)%\s+increased (?:Elemental |Physical |Fire |Cold |Lightning |Chaos )?Damage with Attacks|(\d+)%\s+increased Attack Damage/i))) {
      attackDamagePct += Number(m[1] ?? m[2]);
    } else if ((m = t.match(/(\d+)%\s+increased (?:Elemental|Fire|Cold|Lightning) Damage/i))) {
      elementalDamagePct += Number(m[1]);
    } else if ((m = t.match(/(\d+)%\s+increased Chaos Damage/i))) {
      chaosDamagePct += Number(m[1]);
    } else if ((m = t.match(/(\d+)%\s+increased Spell Physical Damage/i))) {
      spellPhysicalDamagePct += Number(m[1]);
    } else if ((m = t.match(/(\d+)%\s+increased Physical Damage(.*)/i))) {
      const isLocal = isMartialWeapon && m[2].trim() === '';
      if (!isLocal) physicalDamagePct += Number(m[1]);
    }
    if ((m = t.match(/Gain (\d+)% of (?:Physical )?Damage as Extra (Fire|Cold|Lightning|Chaos|Physical) Damage/i))) {
      // "Gain % as Extra" is roughly 1.8x as valuable as normal increased damage during leveling;
      // route to the destination type only so caster scoring never counts it twice.
      const gainVal = Number(m[1]) * 1.8;
      const dest = m[2].toLowerCase();
      if (dest === 'chaos') chaosDamagePct += gainVal;
      else if (dest === 'physical') physicalDamagePct += gainVal;
      else elementalDamagePct += gainVal;
    }

    // Crit (weapon-local crit is already in the displayed Critical Hit Chance)
    if ((m = t.match(/(\d+)%\s+increased Critical (?:Hit|Strike) Chance(.*)/i))) {
      const isLocal = isMartialWeapon && m[2].trim() === '';
      if (!isLocal) critChancePct += Number(m[1]);
    }
    if (
      (m = t.match(
        /(?:\+?(\d+)%\s+to|(\d+)%\s+increased)\s+Critical (Spell )?(?:Damage Bonus|Strike Multiplier)(.*)/i
      ))
    ) {
      const v = Number(m[1] ?? m[2]);
      if (m[3] || /\bfor Spells\b/i.test(m[4])) spellCritBonusPct += v;
      else if (/\bfor Attack/i.test(m[4])) attackCritBonusPct += v;
      else critBonusPct += v;
    }

    // +Level of Skills (huge leveling multiplier in PoE 2!)
    const skillLevelMod = parseSkillLevelMod(t);
    if (skillLevelMod) skillLevelMods.push(skillLevelMod);

    // Attributes
    if ((m = t.match(/\+(\d+)\s+to all Attributes/i))) {
      const v = Number(m[1]);
      strength += v;
      dexterity += v;
      intelligence += v;
    } else {
      if ((m = t.match(/\+(\d+)\s+to Strength(?!\s+and)/i))) strength += Number(m[1]);
      if ((m = t.match(/\+(\d+)\s+to Dexterity(?!\s+and)/i))) dexterity += Number(m[1]);
      if ((m = t.match(/\+(\d+)\s+to Intelligence/i))) intelligence += Number(m[1]);
      if ((m = t.match(/\+(\d+)\s+to Strength and Dexterity/i))) {
        strength += Number(m[1]);
        dexterity += Number(m[1]);
      }
      if ((m = t.match(/\+(\d+)\s+to Strength and Intelligence/i))) {
        strength += Number(m[1]);
        intelligence += Number(m[1]);
      }
      if ((m = t.match(/\+(\d+)\s+to Dexterity and Intelligence/i))) {
        dexterity += Number(m[1]);
        intelligence += Number(m[1]);
      }
    }

    // Utility & Sustain
    if ((m = t.match(/Regenerate\s+(\d+(?:\.\d+)?)%\s+of\s+maximum\s+Life\s+per\s+second/i))) {
      // 1% max Life/s ≈ 15 flat Life/s at a typical ~1500 mid-game Life pool.
      lifeRegen += Number(m[1]) * 15;
    } else if ((m = t.match(/Regenerate\s+(\d+(?:\.\d+)?)\s+Life\s+per\s+second/i))) {
      lifeRegen += Number(m[1]);
    } else if ((m = t.match(/(?:^|\s)\+?(\d+(?:\.\d+)?)\s+Life\s+Regeneration\s+per\s+second/i))) {
      lifeRegen += Number(m[1]);
    }
    if ((m = t.match(/(?:Gain|Grants)\s+\+?(\d+)\s+(Life|Mana)\s+per\s+Enemy\s+(Killed|Hit)\b/i))) {
      const v = Number(m[1]);
      const isLife = m[2].toLowerCase() === 'life';
      if (m[3].toLowerCase() === 'killed') {
        if (isLife) lifeOnKill += v;
        else manaOnKill += v;
      } else {
        if (isLife) lifeOnHit += v;
        else manaOnHit += v;
      }
    }
    if ((m = t.match(/(\d+)%\s+increased Mana Regeneration Rate/i))) manaRegenPct += Number(m[1]);
    const leech = parseLeechMod(t);
    if (leech) {
      if (leech.resource === 'life') lifeLeechPct += leech.pct;
      else manaLeechPct += leech.pct;
    }

    // Flat Added Damage to Attacks (huge on Quivers, Rings, Gloves, Amulets!)
    if (
      !item.isWeapon &&
      (m = t.match(
        /Adds (\d+)\s+to\s+(\d+)\s+(?:Physical|Fire|Cold|Lightning|Chaos)\s+Damage\s+to\s+Attacks/i
      ))
    ) {
      flatAddedAttackDmg += avgRange(Number(m[1]), Number(m[2]));
    }

    // Bow / Projectile / Quiver stats
    if ((m = t.match(/(\d+)%\s+increased (?:Damage with Bow Skills|Projectile Damage|Damage with Crossbows)/i))) {
      bowAndProjDamagePct += Number(m[1]);
    }
    if ((m = t.match(/(\d+)%\s+increased Projectile Speed/i))) {
      bowAndProjDamagePct += Number(m[1]) * 0.45;
    }

    // Patch 1.0 Ailment / Poison / Bleed / Ignite scaling
    if (
      (m = t.match(
        /(\d+)%\s+increased (?:Magnitude of (?:Poison|Bleeding|Ignite|Ailments|Damaging Ailments)|Poison Damage|Bleeding Damage|Chaos Damage over Time|Damage with Ailments)/i
      ))
    ) {
      ailmentDamagePct += Number(m[1]);
    }
    if ((m = t.match(/(?:Damaging Ailments|Poison|Bleeding|Ignite) deal damage (\d+)%\s+faster/i))) {
      ailmentDamagePct += Number(m[1]) * 1.4;
    }

    // Patch 1.0 Shadow Traps & Cooldown Recovery
    if ((m = t.match(/(\d+)%\s+increased (?:Trap Damage|Trap Throwing Speed|Cooldown Recovery Rate)/i))) {
      trapAndCooldownPct += Number(m[1]);
    }

    // Block: a shield's own "increased Block chance" is already in its displayed Block chance.
    if ((m = t.match(/\+(\d+)%\s+to Block chance/i))) {
      blockChance += Number(m[1]);
    } else if ((m = t.match(/(\d+)%\s+increased Block chance/i)) && !hasLocalBlock) {
      blockChance += Number(m[1]) * 0.35;
    }
    if ((m = t.match(/\+(\d+)\s+to Accuracy Rating/i))) {
      accuracy += Number(m[1]);
    }

    // Additional arrows/projectiles: a "chance" line adds chance/100 expected arrows,
    // "fire(s) N additional Arrows" adds N.
    if (/additional (?:Arrow|Projectile)/i.test(t)) {
      if ((m = t.match(/(\d+(?:\.\d+)?)%\s+(?:Surpassing\s+)?chance\b/i))) {
        extraArrows += Number(m[1]) / 100;
      } else if ((m = t.match(/(\d+)\s+additional (?:Arrows|Projectiles)/i))) {
        extraArrows += Number(m[1]);
      } else {
        extraArrows += 1;
      }
    }
  }

  // In PoE 2, each point of Strength grants +2 maximum Life and each point of Intelligence +2 Mana.
  // (Dexterity's Accuracy bonus is not counted: sources disagree on the 1.0 value.)
  const totalLife = flatLife + strength * 2;
  const totalMana = flatMana + intelligence * 2;
  const totalElementalRes = fireRes + coldRes + lightningRes;
  const totalAttributes = strength + dexterity + intelligence;
  const totalDefense = props.armour + props.evasion + props.energyShield + flatArmour + flatEvasion + flatEnergyShield;
  // 1% global Spirit ≈ 1.2 flat Spirit at ~120 base campaign+gear Spirit.
  const effectiveSpirit = round1(flatSpirit + spiritPct * 1.2);

  // Skill levels: one value per kind of skill, restrictions resolved per element.
  const anyElement: SkillElement[] = SKILL_ELEMENTS;
  const plusSpellLevels = resolveSkillLevels(skillLevelMods, [{ delivery: 'spell' }], anyElement);
  const plusMeleeLevels = resolveSkillLevels(skillLevelMods, [{ delivery: 'attack', melee: true }], anyElement);
  const plusProjectileLevels = resolveSkillLevels(
    skillLevelMods,
    [{ delivery: 'attack', projectile: true }],
    anyElement
  );
  const plusMinionLevels = resolveSkillLevels(skillLevelMods, [{ delivery: 'minion' }], anyElement);
  const plusSkillLevels = Math.max(
    plusSpellLevels,
    plusMeleeLevels,
    plusProjectileLevels,
    plusMinionLevels,
    resolveSkillLevels(skillLevelMods, [{ delivery: 'attack', trap: true }], anyElement)
  );

  // Affix headroom (Jewels cap at 4 rare affixes; Flasks/Charms cap at 2 magic affixes)
  const rareCap = item.slot === 'flask' || item.slot === 'charm' ? 0 : item.slot === 'jewel' ? 4 : 6;
  const maxExplicitAffixes = item.rarity === 'Rare' ? rareCap : item.rarity === 'Magic' ? 2 : 0;

  // Mods that occupy an affix: explicit, fractured, crafted and desecrated.
  const explicitMods = item.mods.filter(
    (m) =>
      m.kind === 'explicit' || m.kind === 'fractured' || m.kind === 'crafted' || m.kind === 'desecrated'
  );

  let openPrefixes: number | null = null;
  let openSuffixes: number | null = null;
  // A plain copy has no affix headers: a jewel's two-line hybrid affix still fills one slot.
  let explicitCount = Math.min(
    maxExplicitAffixes,
    item.slot === 'jewel' ? groupJewelAffixes(explicitMods, item.hasAdvancedModInfo).length : explicitMods.length
  );

  if (item.hasAdvancedModInfo && (item.rarity === 'Rare' || item.rarity === 'Magic')) {
    // One affix per Ctrl+Alt+C header occurrence: hybrid lines share a group.
    const prefixGroups = new Set<number | undefined>();
    const suffixGroups = new Set<number | undefined>();
    const unknownGroups = new Set<number | undefined>();
    for (const m of explicitMods) {
      if (m.affixType === 'prefix') prefixGroups.add(m.groupId);
      else if (m.affixType === 'suffix') suffixGroups.add(m.groupId);
      else unknownGroups.add(m.groupId);
    }
    explicitCount = Math.min(maxExplicitAffixes, prefixGroups.size + suffixGroups.size + unknownGroups.size);
    // An affix of unknown side occupies a slot, but we cannot tell which side is open.
    if (unknownGroups.size === 0) {
      const maxEach = maxExplicitAffixes / 2;
      openPrefixes = Math.max(0, maxEach - prefixGroups.size);
      openSuffixes = Math.max(0, maxEach - suffixGroups.size);
    }
  }

  const locked = item.rarity === 'Unique' || item.corrupted || item.mirrored || item.sanctified;
  const estimatedOpenAffixes = locked
    ? 0
    : item.rarity === 'Normal'
      ? rareCap || 2
      : Math.max(0, maxExplicitAffixes - explicitCount);

  // Socket occupancy: identical socketables merge into one line, so only "no socketed
  // lines at all" proves the sockets are empty. Anything else claims no empty socket.
  const emptySockets = socketedLines === 0 ? item.sockets : 0;

  return {
    pDps,
    eDps,
    cDps,
    totalDps,
    totalDefense,
    totalLife,
    flatLife,
    flatMana,
    totalMana,
    flatSpirit,
    spiritPct,
    effectiveSpirit,
    flatArmour,
    flatEvasion,
    flatEnergyShield,
    armourPct,
    evasionPct,
    energyShieldPct,
    fireRes,
    coldRes,
    lightningRes,
    chaosRes,
    totalElementalRes,
    movementSpeed,
    attackSpeedPct,
    castSpeedPct,
    spellDamagePct,
    elementalDamagePct: round1(elementalDamagePct),
    chaosDamagePct: round1(chaosDamagePct),
    physicalDamagePct: round1(physicalDamagePct),
    spellPhysicalDamagePct,
    minionDamagePct,
    minionLifePct,
    minionSpeedPct,
    attackDamagePct,
    moreSpellDamagePct,
    critChancePct,
    critBonusPct,
    spellCritBonusPct,
    attackCritBonusPct,
    plusSkillLevels,
    skillLevelMods,
    plusSpellLevels,
    plusMeleeLevels,
    plusProjectileLevels,
    plusMinionLevels,
    totalAttributes,
    strength,
    dexterity,
    intelligence,
    lifeRegen: round1(lifeRegen),
    lifeOnKill,
    manaOnKill,
    lifeOnHit,
    manaOnHit,
    manaRegenPct,
    lifeLeechPct: round1(lifeLeechPct),
    manaLeechPct: round1(manaLeechPct),
    flatAddedAttackDmg: round1(flatAddedAttackDmg),
    bowAndProjDamagePct: round1(bowAndProjDamagePct),
    ailmentDamagePct: round1(ailmentDamagePct),
    trapAndCooldownPct: round1(trapAndCooldownPct),
    blockChance: round1(blockChance),
    accuracy,
    extraArrows,
    openPrefixes,
    openSuffixes,
    estimatedOpenAffixes,
    explicitCount,
    maxExplicitAffixes,
    emptySockets,
  };
}
