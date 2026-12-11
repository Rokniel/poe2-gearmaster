import { describe, expect, it } from 'vitest';
import { parsePoE2Item } from '../src/engine/parser';
import { calculateDerivedStats } from '../src/engine/calculator';
import { getRelevantSkillLevels } from '../src/engine/evaluator';
import { getProfileById } from '../src/engine/profiles';

function statsOf(raw: string) {
  const item = parsePoE2Item(raw);
  if (!item) throw new Error('paste did not parse');
  return calculateDerivedStats(item);
}

const ring = (mods: string) => `Item Class: Rings
Rarity: Rare
Test Loop
Ruby Ring
--------
Item Level: 40
--------
${mods}`;

describe('Derived stat calculation', () => {
  it('counts hybrid attribute lines once per attribute, and Str/Int as Life/Mana', () => {
    const s = statsOf(ring('+20 to Strength and Dexterity\n+10 to Intelligence\n+30 to maximum Mana'));
    expect(s.strength).toBe(20);
    expect(s.dexterity).toBe(20);
    expect(s.intelligence).toBe(10);
    expect(s.totalLife).toBe(40);
    expect(s.totalMana).toBe(50);
  });

  it('keeps minion and ally stats off the player', () => {
    const s = statsOf(ring(
      'Minions have +20% to all Elemental Resistances\nMinions deal 30% increased Damage\nAllies in your Presence deal 12% increased Damage\nAllies in your Presence have 8% increased Attack Speed\nMinions have 15% increased maximum Life'
    ));
    expect(s.totalElementalRes).toBe(0);
    expect(s.attackSpeedPct).toBe(0);
    expect(s.minionDamagePct).toBe(42);
    expect(s.minionSpeedPct).toBe(8);
    expect(s.minionLifePct).toBe(15);
  });

  it('keeps damage that only applies to attacks out of spell, elemental and chaos damage', () => {
    const s = statsOf(
      ring('25% increased Elemental Damage with Attacks\n15% increased Chaos Damage with Attacks\n10% increased Cold Damage\n8% increased Chaos Damage')
    );
    expect(s.attackDamagePct).toBe(40);
    expect(s.elementalDamagePct).toBe(10);
    expect(s.chaosDamagePct).toBe(8);
    expect(s.spellDamagePct).toBe(0);
  });

  it('resolves skill-level restrictions per skill: elements never stack, matching scopes do', () => {
    const s = statsOf(ring('+2 to Level of all Fire Spell Skills\n+3 to Level of all Cold Spell Skills\n+1 to Level of all Spell Skills'));
    expect(s.plusSpellLevels).toBe(4); // a cold spell gets +3 cold and +1 spell
    expect(getRelevantSkillLevels(s, getProfileById('playstyle_ele_caster'))).toBe(4);
    // A chaos caster gets only the unrestricted spell level.
    expect(getRelevantSkillLevels(s, getProfileById('playstyle_chaos_dot'))).toBe(1);
    expect(getRelevantSkillLevels(s, getProfileById('playstyle_ele_bow'))).toBe(0);
  });

  it('counts +Attack Skills for every attack build, and +Minion levels only for minions', () => {
    const attack = statsOf(ring('+1 to Level of all Attack Skills'));
    expect(getRelevantSkillLevels(attack, getProfileById('playstyle_phys_melee'))).toBe(1);
    expect(getRelevantSkillLevels(attack, getProfileById('playstyle_ele_bow'))).toBe(1);
    expect(getRelevantSkillLevels(attack, getProfileById('playstyle_ele_caster'))).toBe(0);
    const minion = statsOf(ring('+2 to Level of all Minion Skills'));
    expect(getRelevantSkillLevels(minion, getProfileById('playstyle_minion_army'))).toBe(2);
    expect(getRelevantSkillLevels(minion, getProfileById('playstyle_ele_caster'))).toBe(0);
  });

  it('reads arrow chance as expected arrows and fixed counts as counts', () => {
    expect(statsOf(ring('50% Surpassing chance to fire an additional Arrow')).extraArrows).toBeCloseTo(0.5);
    expect(statsOf(ring('Bow Attacks fire 2 additional Arrows')).extraArrows).toBe(2);
    expect(statsOf(ring('Bow Attacks fire an additional Arrow')).extraArrows).toBe(1);
  });

  it('does not re-count weapon-local attack speed, crit or a shield’s local block', () => {
    const sword = statsOf(`Item Class: One Hand Swords
Rarity: Magic
Quick Blade of Skill
--------
Physical Damage: 10-20
Critical Hit Chance: 6.00%
Attacks per Second: 1.65
--------
Item Level: 20
--------
10% increased Attack Speed
20% increased Critical Hit Chance
80% increased Physical Damage
20% increased Physical Damage with One Handed Weapons`);
    expect(sword.attackSpeedPct).toBe(0);
    expect(sword.critChancePct).toBe(0);
    expect(sword.physicalDamagePct).toBe(20);

    const body = statsOf(`Item Class: Body Armours
Rarity: Rare
Soul Wrap
Arcane Robe
--------
Energy Shield: 312 (augmented)
--------
Item Level: 70
--------
96% increased Energy Shield
+74 to maximum Energy Shield`);
    expect(body).toMatchObject({ flatEnergyShield: 0, energyShieldPct: 0, totalDefense: 312 });

    const sceptre = statsOf(`Item Class: Sceptres
Rarity: Rare
Dusk Call
Rattling Sceptre
--------
Spirit: 193 (augmented)
--------
Item Level: 70
--------
58% increased Spirit`);
    expect(sceptre).toMatchObject({ flatSpirit: 193, spiritPct: 0 });

    const shield = statsOf(`Item Class: Shields
Rarity: Magic
Steady Shield
--------
Block chance: 30%
Armour: 50
--------
Item Level: 20
--------
20% increased Block chance`);
    expect(shield.blockChance).toBe(30);

    const gloves = statsOf(`Item Class: Gloves
Rarity: Magic
Quick Gloves
--------
Armour: 20
--------
Item Level: 20
--------
8% increased Attack Speed`);
    expect(gloves.attackSpeedPct).toBe(8);
  });

  it('counts a hybrid affix as one affix and leaves open sides unknown when a header is unrecognised', () => {
    const full = statsOf(`Item Class: Body Armours
Rarity: Rare
Test Coat
Chain Mail
--------
Armour: 200
--------
Item Level: 40
--------
{ Prefix Modifier "Thickened" (Tier: 5) — Life, Defences }
20(18-24)% increased Armour
+18(15-20) to maximum Life
{ Prefix Modifier "Healthy" (Tier: 5) — Life }
+50 to maximum Life
{ Suffix Modifier "of the Whelpling" (Tier: 5) }
+20% to Fire Resistance`);
    expect(full.explicitCount).toBe(3);
    expect(full.openPrefixes).toBe(1);
    expect(full.openSuffixes).toBe(2);

    const unknown = statsOf(`Item Class: Body Armours
Rarity: Rare
Test Coat
Chain Mail
--------
Armour: 200
--------
Item Level: 40
--------
{ Prefix Modifier "Healthy" (Tier: 5) — Life }
+50 to maximum Life
{ Some New 1.0 Modifier }
10% increased Armour`);
    expect(unknown.openPrefixes).toBeNull();
    expect(unknown.explicitCount).toBe(2);
    expect(unknown.estimatedOpenAffixes).toBe(4);
  });

  it('only claims empty sockets when no socketed effect is present', () => {
    const helm = (extra: string) => `Item Class: Helmets
Rarity: Rare
Test Cap
Iron Cap
--------
Armour: 60
--------
Sockets: S S
--------
Item Level: 30
--------
${extra}+40 to maximum Life`;
    expect(statsOf(helm('')).emptySockets).toBe(2);
    expect(statsOf(helm('+30 to maximum Life (rune)\n--------\n')).emptySockets).toBe(0);
  });

  it('gives Mirrored and Sanctified items no open affixes', () => {
    const raw = `Item Class: Rings
Rarity: Rare
Test Loop
Ruby Ring
--------
Item Level: 40
--------
+30 to maximum Life
--------
`;
    expect(statsOf(raw + 'Mirrored').estimatedOpenAffixes).toBe(0);
    expect(statsOf(raw + 'Sanctified').estimatedOpenAffixes).toBe(0);
    expect(statsOf(raw.replace(/\n--------\n$/, '')).estimatedOpenAffixes).toBe(5);
  });

  it.each<[string, Partial<ReturnType<typeof statsOf>>]>([
    ['5% of Physical Attack Damage Leeched as Life', { lifeLeechPct: 5, manaLeechPct: 0 }],
    ['Leech 5.4% of Physical Attack Damage as Life', { lifeLeechPct: 5.4, manaLeechPct: 0 }],
    ['Leech 6% of Physical Attack Damage as Mana', { lifeLeechPct: 0, manaLeechPct: 6 }],
    ['Leeches 5% of Physical Damage as Life', { lifeLeechPct: 5, manaLeechPct: 0 }],
    ['Leeches 4% of Physical Damage as Mana', { lifeLeechPct: 0, manaLeechPct: 4 }],
    ['100% increased amount of Life Leeched', { lifeLeechPct: 0, manaLeechPct: 0 }],
    ['20% increased Damage while Leeching', { lifeLeechPct: 0, manaLeechPct: 0 }],
    ['Regenerate 8.4 Life per second', { lifeRegen: 8.4 }],
    ['6.5 Life Regeneration per second', { lifeRegen: 6.5 }],
    ['Regenerate 0.4% of maximum Life per second', { lifeRegen: 0, lifeRegenPct: 0.4 }],
    ['10% increased Life Regeneration rate', { lifeRegen: 0 }],
    ['+24% to Critical Damage Bonus', { critBonusPct: 24, spellCritBonusPct: 0, attackCritBonusPct: 0 }],
    ['50% increased Critical Damage Bonus', { critBonusPct: 50, spellCritBonusPct: 0, attackCritBonusPct: 0 }],
    ['28% increased Critical Spell Damage Bonus', { critBonusPct: 0, spellCritBonusPct: 28, attackCritBonusPct: 0 }],
    ['30% increased Critical Damage Bonus for Spells', { critBonusPct: 0, spellCritBonusPct: 30, attackCritBonusPct: 0 }],
    ['25% increased Critical Damage Bonus for Attack Damage', { critBonusPct: 0, spellCritBonusPct: 0, attackCritBonusPct: 25 }],
    ['Gain 12 Life per Enemy Killed', { lifeOnKill: 12, manaOnKill: 0 }],
    ['Gain 15 Mana per enemy killed', { lifeOnKill: 0, manaOnKill: 15 }],
    ['Gain 4 Life per Enemy Hit with Attacks', { lifeOnHit: 4, manaOnHit: 0 }],
    ['Gain 2 Mana per Enemy Hit with Attacks', { lifeOnHit: 0, manaOnHit: 2 }],
    ['Grants 4 Life per Enemy Hit', { lifeOnHit: 4 }],
    ['+90 to Armour\n+65 to Evasion Rating\n+48 to maximum Energy Shield', { flatArmour: 90, flatEvasion: 65, flatEnergyShield: 48, totalDefense: 203 }],
    ['30% increased Armour\n25% increased Evasion Rating\n35% increased maximum Energy Shield', { armourPct: 30, evasionPct: 25, energyShieldPct: 35 }],
    ['20% increased Global Armour, Evasion and Energy Shield', { armourPct: 20, evasionPct: 20, energyShieldPct: 20 }],
    ['15% increased Energy Shield Recharge Rate\n20% increased Armour Break', { armourPct: 0, energyShieldPct: 0 }],
    ['12% increased Attack and Cast Speed', { attackSpeedPct: 12, castSpeedPct: 12 }],
    ['15% increased Spirit\n5% increased Spirit Reservation Efficiency of Skills', { spiritPct: 15, flatSpirit: 0, effectiveSpirit: 18 }],
    ['Gain 20% of Damage as Extra Fire Damage', { elementalDamagePct: 36, spellDamagePct: 0, chaosDamagePct: 0, physicalDamagePct: 0 }],
    ['Gain 15% of Physical Damage as Extra Cold Damage', { elementalDamagePct: 27, spellDamagePct: 0 }],
    ['Gain 10% of Damage as Extra Chaos Damage', { chaosDamagePct: 18, elementalDamagePct: 0, spellDamagePct: 0 }],
    ['Gain 12% of Physical Damage as Extra Chaos Damage', { chaosDamagePct: 21.6, elementalDamagePct: 0 }],
    ['Gain 10% of Damage as Extra Physical Damage', { physicalDamagePct: 18, elementalDamagePct: 0, spellDamagePct: 0 }],
    ['25% increased Physical Damage\n20% increased Physical Damage with Attacks', { physicalDamagePct: 25, attackDamagePct: 20 }],
    ['60% increased Spell Physical Damage', { spellPhysicalDamagePct: 60, physicalDamagePct: 0 }],
  ])('extracts wording: %s', (mod, expected) => {
    expect(statsOf(ring(mod))).toMatchObject(expected);
  });
});
