import { describe, expect, it } from 'vitest';
import { parsePoE2Item } from '../src/engine/parser';
import { evaluateItem } from '../src/engine/evaluator';
import { compareEvaluations } from '../src/engine/comparator';
import { DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';

const WIDOWHAIL_BOW = `Item Class: Bows
Rarity: Unique
Widowhail
Crude Bow
--------
Physical Damage: 5-8
Critical Hit Chance: 5.00%
Attacks per Second: 1.20
--------
Item Level: 12
--------
242% increased bonuses gained from Equipped Quiver`;

const UNKNOWN_NEW_1_0_UNIQUE = `Item Class: Daggers
Rarity: Unique
Shadowfang Prototype
Glass Shank
--------
Physical Damage: 18-32
Critical Hit Chance: 11.50%
Attacks per Second: 1.55
--------
Requires: Level 22, 36 Dex, 36 Int
--------
Item Level: 24
--------
Grants Skill: Level 7 Shade Step
Always Poison Enemies on Critical Hit`;

const GOOD_LEVELING_QUIVER = `Item Class: Quivers
Rarity: Rare
Storm Feather
Broadhead Quiver
--------
Requires: Level 35
--------
Item Level: 38
--------
Adds 12 to 24 Physical Damage to Attacks
Adds 8 to 26 Lightning Damage to Attacks
28% increased Damage with Bow Skills
12% increased Attack Speed
+1 to Level of all Projectile Skills`;

const SOLID_SHIELD = `Item Class: Shields
Rarity: Rare
Iron Bastion
Tower Shield
--------
Armour: 240 (augmented)
Block chance: 32%
--------
Requires: Level 32, 58 Str
--------
Item Level: 34
--------
+62 to maximum Life
+26% to Fire Resistance
+22% to Cold Resistance`;

describe('PoE 2 v1.0 Uniques, Quivers, Shields, and Core Quality', () => {
  it('recognizes Widowhail as an S-tier leveling bow despite tiny base bow DPS', () => {
    const bow = parsePoE2Item(WIDOWHAIL_BOW)!;
    const bowProfile = getProfileById('playstyle_ele_bow');
    const ev = evaluateItem(bow, bowProfile, { ...DEFAULT_PRIORITIES, characterLevel: 30 });

    expect(ev.grade).toBe('S');
    expect(ev.callouts.some((c) => c.title.includes('Known Unique'))).toBe(true);
    expect(ev.callouts.some((c) => c.title.includes('Slot Multiplier Unique'))).toBe(true);
    expect(ev.callouts.some((c) => c.severity === 'trap')).toBe(false);
  });

  it('flags an off-archetype curated Unique as Stash for Alt / Trade rather than vendor trash', () => {
    const bow = parsePoE2Item(WIDOWHAIL_BOW)!;
    const caster = getProfileById('playstyle_ele_caster');
    const ev = evaluateItem(bow, caster, { ...DEFAULT_PRIORITIES, characterLevel: 30 });

    expect(ev.verdict).toContain('Stash for Alt / Trade');
    expect(ev.callouts.some((c) => c.title.includes('Build-Specific Unique'))).toBe(true);
  });

  it('evaluates brand-new unknown 1.0 Uniques via mechanic patterns & high local crit', () => {
    const dagger = parsePoE2Item(UNKNOWN_NEW_1_0_UNIQUE)!;
    const critProfile = getProfileById('playstyle_crit_skirmisher');
    const ev = evaluateItem(dagger, critProfile, { ...DEFAULT_PRIORITIES, characterLevel: 24 }, 'Assassin');

    expect(ev.score).toBeGreaterThanOrEqual(68);
    expect(ev.callouts.some((c) => c.title.includes('Grants Unique Active Skill'))).toBe(true);
    expect(ev.callouts.some((c) => c.title.includes('Guaranteed Combat Effect'))).toBe(true);
    expect(ev.callouts.some((c) => c.title.includes('High Base Crit Unique'))).toBe(true);
  });

  it('scores a flat-damage + Bow % + +Projectile Quiver accurately as S/A instead of D', () => {
    const quiver = parsePoE2Item(GOOD_LEVELING_QUIVER)!;
    const bowProfile = getProfileById('playstyle_ele_bow');
    const ev = evaluateItem(quiver, bowProfile, { ...DEFAULT_PRIORITIES, characterLevel: 37 });

    expect(ev.stats.flatAddedAttackDmg).toBeCloseTo(35, 1);
    expect(ev.stats.bowAndProjDamagePct).toBe(28);
    expect(ev.grade === 'S' || ev.grade === 'A').toBe(true);
    expect(ev.callouts.some((c) => c.title.includes('Strong Flat Attack Quiver'))).toBe(true);
  });

  it('factors Shield Block Chance into defense scoring cleanly', () => {
    const shield = parsePoE2Item(SOLID_SHIELD)!;
    const melee = getProfileById('playstyle_phys_melee');
    const ev = evaluateItem(shield, melee, { ...DEFAULT_PRIORITIES, characterLevel: 34 });

    expect(ev.stats.blockChance).toBe(32);
    expect(ev.grade === 'S' || ev.grade === 'A').toBe(true);
  });
});

describe('Curated unique knowledge', () => {
  const agnar = parsePoE2Item(`Item Class: Two Hand Swords
Rarity: Unique
Agnar
Vampiric Longsword
--------
Physical Damage: 15-25
Critical Hit Chance: 15.02% (augmented)
Attacks per Second: 1.25
--------
Requires: Level 9, 14 Str, 11 Dex
--------
Item Level: 12
--------
Grants Skill: Level 19 Fangs of Agnar
Hits with this Weapon have 3 to 5 Added Cold Damage per Player Level
+5.01% to Critical Hit Chance
+10% to Critical Damage Bonus
Hits with this Weapon Penetrate 50% Cold Resistance against Frozen Enemies
Life Leech recovers based on your Cold damage as well as Physical damage`)!;

  it('recognises a 1.0 unique by its in-game name', () => {
    const ev = evaluateItem(agnar, getProfileById('playstyle_ele_melee'), { ...DEFAULT_PRIORITIES, characterLevel: 12 });
    expect(ev.callouts.some((c) => c.title.startsWith('Known Unique'))).toBe(true);
    expect(ev.callouts.some((c) => c.title.includes('Stat-Stacking Scaling'))).toBe(true);
  });

  it('never shows wrong-weapon text on a unique known to fit the playstyle', () => {
    const ev = evaluateItem(agnar, getProfileById('playstyle_crit_skirmisher'), { ...DEFAULT_PRIORITIES, characterLevel: 12 });
    expect(ev.incompatibleReason).toBeUndefined();
    expect(ev.verdict).not.toContain('Wrong Weapon');
  });

  it('compares a unique known to fit the playstyle instead of calling it incompatible', () => {
    const profile = getProfileById('playstyle_crit_skirmisher');
    const prio = { ...DEFAULT_PRIORITIES, characterLevel: 12 };
    const plain = parsePoE2Item(`Item Class: One Hand Swords
Rarity: Normal
Shortsword
--------
Physical Damage: 6-10
Critical Hit Chance: 5.00%
Attacks per Second: 1.55
--------
Item Level: 5`)!;
    const cmp = compareEvaluations(evaluateItem(plain, profile, prio), evaluateItem(agnar, profile, prio), profile, prio);
    expect(cmp.verdict).not.toBe('Incompatible');
  });
});
