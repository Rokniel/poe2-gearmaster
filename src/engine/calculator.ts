import { DerivedStats, ParsedItem } from '../types/item';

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
  const avgHit = round1(physAvg + eleAvg + chaosAvg);

  let flatLife = 0;
  let flatMana = 0;
  let flatEnergyShield = 0;
  let flatSpirit = props.spirit;
  let fireRes = 0;
  let coldRes = 0;
  let lightningRes = 0;
  let chaosRes = 0;
  let movementSpeed = 0;
  let attackSpeedPct = 0;
  let castSpeedPct = 0;
  let spellDamagePct = 0;
  let elementalDamagePct = 0;
  let physicalDamagePct = 0;
  let minionDamagePct = 0;
  let critChancePct = 0;
  let critBonusPct = 0;
  let plusSkillLevels = 0;
  let plusSpellLevels = 0;
  let plusMeleeLevels = 0;
  let plusProjectileLevels = 0;
  let plusMinionLevels = 0;
  let strength = 0;
  let dexterity = 0;
  let intelligence = 0;
  let rarityFindPct = 0;
  let lifeRegen = 0;
  let lifeOnKill = 0;
  let manaRegenPct = 0;
  let leechPct = 0;
  let flatAddedAttackDmg = 0;
  let bowAndProjDamagePct = 0;
  let ailmentDamagePct = 0;
  let trapAndCooldownPct = 0;
  let blockChance = props.blockChance;
  let accuracy = 0;
  let extraArrows = 0;

  let runeModCount = 0;

  for (const mod of item.mods) {
    const t = mod.text;
    const tl = t.toLowerCase();

    if (mod.kind === 'rune') {
      // PoE 2 merges identical socketed runes into a single combined (rune) line
      // (e.g. 2x Lesser Iron Rune -> "32% increased Physical Damage (rune)").
      let estRunes = 1;
      let rm: RegExpMatchArray | null;
      if (item.sockets > 1) {
        if ((rm = t.match(/(\d+)%\s+increased Physical Damage/i)) && Number(rm[1]) >= 30) {
          estRunes = Math.min(item.sockets, Math.ceil(Number(rm[1]) / 25));
        } else if (
          (rm = t.match(/\+(\d+)%\s+to (?:Fire|Cold|Lightning) Resistance/i)) &&
          Number(rm[1]) >= 20
        ) {
          estRunes = Math.min(item.sockets, Math.ceil(Number(rm[1]) / 14));
        } else if (
          (rm = t.match(/\+(\d+)\s+to maximum (?:Life|Mana)/i)) &&
          Number(rm[1]) >= 50
        ) {
          estRunes = Math.min(item.sockets, Math.ceil(Number(rm[1]) / 40));
        }
      }
      runeModCount += estRunes;
    }

    // Flat Life / Mana / ES / Spirit
    let m: RegExpMatchArray | null;
    if ((m = t.match(/\+(\d+)\s+to maximum Life/i))) flatLife += Number(m[1]);
    if ((m = t.match(/\+(\d+)\s+to maximum Mana/i))) flatMana += Number(m[1]);
    if ((m = t.match(/\+(\d+)\s+to maximum Energy Shield/i))) flatEnergyShield += Number(m[1]);
    if ((m = t.match(/\+(\d+)\s+to Spirit/i))) flatSpirit += Number(m[1]);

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
    if ((m = t.match(/(\d+)%\s+increased Attack Speed/i))) attackSpeedPct += Number(m[1]);
    if ((m = t.match(/(\d+)%\s+increased Cast Speed/i))) castSpeedPct += Number(m[1]);

    // Spell & Elemental & Physical & Minion Damage %
    if ((m = t.match(/(\d+)%\s+increased Spell Damage/i))) spellDamagePct += Number(m[1]);
    if (
      (m = t.match(
        /(\d+)%\s+increased (?:Elemental|Fire|Cold|Lightning) Damage(?! with)/i
      ))
    ) {
      elementalDamagePct += Number(m[1]);
    }
    if ((m = t.match(/(\d+)%\s+increased Elemental Damage with Attacks/i))) {
      elementalDamagePct += Number(m[1]);
    }
    if ((m = t.match(/Gain (\d+)% of Damage as Extra (?:Fire|Cold|Lightning|Chaos|Physical) Damage/i))) {
      // "Gain % as Extra" is roughly 1.8x as valuable as normal increased damage during leveling
      const gainVal = Number(m[1]) * 1.8;
      spellDamagePct += gainVal;
      elementalDamagePct += gainVal;
    }
    if ((m = t.match(/(\d+)%\s+increased Physical Damage/i))) physicalDamagePct += Number(m[1]);
    if ((m = t.match(/Minions deal (\d+)%\s+increased Damage/i))) minionDamagePct += Number(m[1]);

    // Crit
    if ((m = t.match(/(\d+)%\s+increased Critical (?:Hit|Strike) Chance/i))) {
      critChancePct += Number(m[1]);
    }
    if ((m = t.match(/\+?(\d+)%\s+to Critical (?:Damage Bonus|Strike Multiplier)/i))) {
      critBonusPct += Number(m[1]);
    }

    // +Level of Skills (huge leveling multiplier in PoE 2!)
    if ((m = t.match(/\+(\d+)\s+to Level of all (.*?)Skills/i))) {
      const lvls = Number(m[1]);
      const kindStr = (m[2] || '').toLowerCase();
      plusSkillLevels += lvls;
      if (
        kindStr.includes('spell') ||
        kindStr.includes('fire') ||
        kindStr.includes('cold') ||
        kindStr.includes('lightning') ||
        kindStr.includes('chaos') ||
        kindStr.includes('occult')
      ) {
        plusSpellLevels += lvls;
      }
      if (kindStr.includes('melee')) plusMeleeLevels += lvls;
      if (kindStr.includes('projectile')) plusProjectileLevels += lvls;
      if (kindStr.includes('minion')) plusMinionLevels += lvls;
      if (kindStr.trim() === '') {
        // Generic "+X to Level of all Skills" boosts everything
        plusSpellLevels += lvls;
        plusMeleeLevels += lvls;
        plusProjectileLevels += lvls;
        plusMinionLevels += lvls;
      }
    }

    // Attributes
    if ((m = t.match(/\+(\d+)\s+to all Attributes/i))) {
      const v = Number(m[1]);
      strength += v;
      dexterity += v;
      intelligence += v;
    } else {
      if ((m = t.match(/\+(\d+)\s+to Strength/i))) strength += Number(m[1]);
      if ((m = t.match(/\+(\d+)\s+to Dexterity/i))) dexterity += Number(m[1]);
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
    if ((m = t.match(/(\d+)%\s+increased Rarity of Items found/i))) rarityFindPct += Number(m[1]);
    if ((m = t.match(/Regenerate (\d+(?:\.\d+)?)\s+Life per second/i))) lifeRegen += Number(m[1]);
    if ((m = t.match(/Gain (\d+)\s+Life per Enemy Killed/i))) lifeOnKill += Number(m[1]);
    if ((m = t.match(/(\d+)%\s+increased Mana Regeneration Rate/i))) manaRegenPct += Number(m[1]);
    if (tl.includes('leech') && (m = t.match(/(\d+(?:\.\d+)?)%/))) leechPct += Number(m[1]);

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

    // Shield / Buckler Block & Accuracy
    if ((m = t.match(/\+?(\d+)%\s+(?:increased Block chance|to Block chance|Chance to Block)/i))) {
      blockChance += Number(m[1]) * 0.35;
    }
    if ((m = t.match(/\+(\d+)\s+to Accuracy Rating/i))) {
      accuracy += Number(m[1]);
    }

    // Dualstring Bow / Additional Arrow implicits & mods
    if (
      /additional Arrow/i.test(t) ||
      /additional Projectile/i.test(t)
    ) {
      const arrowM = t.match(/\+(\d+)/);
      extraArrows += arrowM ? Number(arrowM[1]) : 1;
    }
  }

  // In PoE 2, each point of Strength grants +2 maximum Life
  const totalLife = flatLife + strength * 2;
  const totalElementalRes = fireRes + coldRes + lightningRes;
  const totalAllRes = totalElementalRes + chaosRes;
  const totalAttributes = strength + dexterity + intelligence;
  const totalDefense = props.armour + props.evasion + props.energyShield;

  // Calculate affix headroom (Jewels cap at 4 rare affixes; Flasks/Charms cap at 2 magic affixes)
  const maxExplicitAffixes =
    item.slot === 'flask' || item.slot === 'charm'
      ? item.rarity === 'Magic'
        ? 2
        : 0
      : item.slot === 'jewel'
        ? item.rarity === 'Rare'
          ? 4
          : item.rarity === 'Magic'
            ? 2
            : 0
        : item.rarity === 'Rare'
          ? 6
          : item.rarity === 'Magic'
            ? 2
            : 0;

  const explicitMods = item.mods.filter(
    (m) => m.kind === 'explicit' || m.kind === 'fractured' || m.kind === 'crafted'
  );

  let openPrefixes: number | null = null;
  let openSuffixes: number | null = null;

  if (item.hasAdvancedModInfo && (item.rarity === 'Rare' || item.rarity === 'Magic')) {
    const maxEach = maxExplicitAffixes / 2;
    // Deduplicate multi-line hybrid modifiers by checking distinct prefix/suffix headers when named
    const prefixSet = new Set<string>();
    const suffixSet = new Set<string>();
    let unnamedPrefix = 0;
    let unnamedSuffix = 0;

    for (const m of explicitMods) {
      if (m.affixType === 'prefix') {
        if (m.name) prefixSet.add(`${m.name}-${m.tier ?? ''}`);
        else unnamedPrefix++;
      } else if (m.affixType === 'suffix') {
        if (m.name) suffixSet.add(`${m.name}-${m.tier ?? ''}`);
        else unnamedSuffix++;
      }
    }

    openPrefixes = Math.max(0, maxEach - (prefixSet.size + unnamedPrefix));
    openSuffixes = Math.max(0, maxEach - (suffixSet.size + unnamedSuffix));
  }

  const explicitCount =
    openPrefixes !== null && openSuffixes !== null
      ? maxExplicitAffixes - openPrefixes - openSuffixes
      : Math.min(maxExplicitAffixes, explicitMods.length);

  const estimatedOpenAffixes =
    item.rarity === 'Unique' || item.corrupted
      ? 0
      : item.rarity === 'Normal'
        ? 6
        : openPrefixes !== null && openSuffixes !== null
          ? openPrefixes + openSuffixes
          : Math.max(0, maxExplicitAffixes - explicitCount);

  const emptySockets = Math.max(0, item.sockets - runeModCount);

  return {
    pDps,
    eDps,
    cDps,
    totalDps,
    avgHit,
    totalDefense,
    totalLife,
    flatLife,
    flatMana,
    flatEnergyShield,
    flatSpirit,
    fireRes,
    coldRes,
    lightningRes,
    chaosRes,
    totalElementalRes,
    totalAllRes,
    movementSpeed,
    attackSpeedPct,
    castSpeedPct,
    spellDamagePct,
    elementalDamagePct,
    physicalDamagePct,
    minionDamagePct,
    critChancePct,
    critBonusPct,
    plusSkillLevels,
    plusSpellLevels,
    plusMeleeLevels,
    plusProjectileLevels,
    plusMinionLevels,
    totalAttributes,
    strength,
    dexterity,
    intelligence,
    rarityFindPct,
    lifeRegen,
    lifeOnKill,
    manaRegenPct,
    leechPct,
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
