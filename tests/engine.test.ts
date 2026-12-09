import { describe, expect, it } from 'vitest';
import { parsePoE2Item } from '../src/engine/parser';
import { calculateDerivedStats } from '../src/engine/calculator';
import { evaluateItem } from '../src/engine/evaluator';
import { compareEvaluations } from '../src/engine/comparator';
import { DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';
import { SAMPLE_ITEMS } from './fixtures';

describe('PoE2 GearMaster Engine', () => {
  it('parses standard Ctrl+C rare items accurately', () => {
    const sample = SAMPLE_ITEMS.find((s) => s.id === 'mace_equipped')!;
    const item = parsePoE2Item(sample.rawText);

    expect(item).not.toBeNull();
    expect(item!.itemClass).toBe('Two Hand Maces');
    expect(item!.slot).toBe('weapon');
    expect(item!.isWeapon).toBe(true);
    expect(item!.isTwoHanded).toBe(true);
    expect(item!.rarity).toBe('Rare');
    expect(item!.name).toBe('Skull Crusher');
    expect(item!.baseType).toBe('Felled Greatclub');
    expect(item!.sockets).toBe(1);
    expect(item!.requirements.level).toBe(24);
    expect(item!.requirements.str).toBe(62);

    const stats = calculateDerivedStats(item!);
    expect(stats.pDps).toBeCloseTo(73.5, 1);
    expect(stats.emptySockets).toBe(0); // 1 socket, 1 (rune) mod
    expect(stats.strength).toBe(18);
    expect(stats.totalLife).toBe(36); // 18 Str * 2 life in PoE 2
    expect(stats.fireRes).toBe(14);
  });

  it('parses Ctrl+Alt+C advanced mod descriptions, tiers, and open affixes', () => {
    const sample = SAMPLE_ITEMS.find((s) => s.id === 'mace_candidate_sockets')!;
    const item = parsePoE2Item(sample.rawText);

    expect(item).not.toBeNull();
    expect(item!.hasAdvancedModInfo).toBe(true);
    expect(item!.sockets).toBe(2);

    const stats = calculateDerivedStats(item!);
    expect(stats.pDps).toBeCloseTo(104.7, 1);
    expect(stats.eDps).toBeCloseTo(20.7, 1);
    expect(stats.totalDps).toBeCloseTo(125.4, 1);
    expect(stats.openPrefixes).toBe(1); // 2 prefixes out of 3
    expect(stats.openSuffixes).toBe(2); // 1 suffix out of 3
    expect(stats.emptySockets).toBe(2);
  });

  it('recognizes a "secret magic leveling stick" wand as much stronger than a flashy Rare without +levels', () => {
    const rareSample = SAMPLE_ITEMS.find((s) => s.id === 'wand_mediocre_rare')!;
    const magicSample = SAMPLE_ITEMS.find((s) => s.id === 'wand_secret_gem_magic')!;
    const sorc = getProfileById('playstyle_ele_caster');

    const rareItem = parsePoE2Item(rareSample.rawText)!;
    const magicItem = parsePoE2Item(magicSample.rawText)!;

    const rareEval = evaluateItem(rareItem, sorc, { ...DEFAULT_PRIORITIES, characterLevel: 24 });
    const magicEval = evaluateItem(magicItem, sorc, { ...DEFAULT_PRIORITIES, characterLevel: 24 });

    // Scores are as-is (no craft bonus points): +2 levels and cast speed beat one damage prefix.
    expect(magicEval.score).toBeGreaterThan(rareEval.score);
    expect(magicEval.callouts.some((c) => c.severity === 'gem')).toBe(true);

    const cmp = compareEvaluations(rareEval, magicEval, sorc, {
      ...DEFAULT_PRIORITIES,
      characterLevel: 24,
    });
    expect(['Upgrade', 'Strong Upgrade']).toContain(cmp.verdict);
    expect(cmp.scoreDelta).toBeGreaterThanOrEqual(4);
  });

  it('flags boots without Movement Speed as a leveling trap', () => {
    const bootsSample = SAMPLE_ITEMS.find((s) => s.id === 'boots_no_ms_trap')!;
    const item = parsePoE2Item(bootsSample.rawText)!;
    const general = getProfileById('playstyle_general');

    const ev = evaluateItem(item, general, DEFAULT_PRIORITIES);
    expect(ev.callouts.some((c) => c.severity === 'trap' && c.title.includes('Movement Speed'))).toBe(
      true
    );
  });

  it('scores a +2 Minion / High Spirit Sceptre highly for Witch Minions', () => {
    const sceptreSample = SAMPLE_ITEMS.find((s) => s.id === 'sceptre_minion')!;
    const item = parsePoE2Item(sceptreSample.rawText)!;
    const witch = getProfileById('playstyle_minion_army');

    const ev = evaluateItem(item, witch, { ...DEFAULT_PRIORITIES, characterLevel: 26 });
    expect(ev.grade === 'S' || ev.grade === 'A').toBe(true);
    expect(ev.stats.plusMinionLevels).toBe(2);
    expect(ev.stats.flatSpirit).toBe(148);
  });

  it('warns when swapping an item loses a needed resistance', () => {
    const eqSample = SAMPLE_ITEMS.find((s) => s.id === 'mace_equipped')!;
    const candSample = SAMPLE_ITEMS.find((s) => s.id === 'mace_candidate_sockets')!;
    const warrior = getProfileById('playstyle_phys_melee');
    const prio = { ...DEFAULT_PRIORITIES, characterLevel: 26, needFireRes: true };

    const eqEval = evaluateItem(parsePoE2Item(eqSample.rawText)!, warrior, prio);
    const candEval = evaluateItem(parsePoE2Item(candSample.rawText)!, warrior, prio);
    const cmp = compareEvaluations(eqEval, candEval, warrior, prio);

    expect(cmp.verdict).toBe('Strong Upgrade');
    expect(cmp.warnings.some((w) => w.includes('Fire Resistance'))).toBe(true);
  });

  it('parses real PoE 2 Quarterstaff with split inactive-slot header and single-line Requires', () => {
    const raw = `Item Class: Quarterstaves
Rarity: Rare
You cannot use this item. Its stats will be ignored
--------
Oblivion Mast
Long Quarterstaff
--------
Physical Damage: 9-18
Elemental Damage: 2-5 (cold), 1-14 (lightning)
Critical Hit Chance: 10.00%
Attacks per Second: 1.40
--------
Requires: Level 4, 9 Dex
--------
Item Level: 7
--------
{ Implicit Modifier — Attack }
16% increased Melee Strike Range with this weapon
--------
{ Prefix Modifier "Humming" (Tier: 10) — Damage, Elemental, Lightning, Attack }
Adds 1 to 14(7-10) Lightning Damage
{ Prefix Modifier "Frosted" (Tier: 10) — Damage, Elemental, Cold, Attack }
Adds 2(2-3) to 5(4-6) Cold Damage
{ Suffix Modifier "of Combat" — Attack }
+2 to Level of all Melee Skills
{ Suffix Modifier "of the Pugilist" (Tier: 6) }
Causes 30(21-30)% increased Stun Buildup
{ Suffix Modifier "of Impact" (Tier: 6) }
13(11-13)% increased Stun Duration`;

    const item = parsePoE2Item(raw);
    expect(item).not.toBeNull();
    expect(item!.name).toBe('Oblivion Mast');
    expect(item!.baseType).toBe('Long Quarterstaff');
    expect(item!.slot).toBe('weapon');
    expect(item!.isWeapon).toBe(true);
    expect(item!.isTwoHanded).toBe(true);
    expect(item!.requirements.level).toBe(4);
    expect(item!.requirements.dex).toBe(9);
    expect(item!.itemLevel).toBe(7);
    expect(item!.mods.some((m) => m.text.toLowerCase().includes('cannot use'))).toBe(false);

    const stats = calculateDerivedStats(item!);
    expect(stats.plusMeleeLevels).toBe(2);
    expect(stats.pDps).toBeCloseTo(18.9, 1);
    expect(stats.eDps).toBeCloseTo(15.4, 1);
    expect(stats.totalDps).toBeCloseTo(34.3, 1);
    expect(stats.openPrefixes).toBe(1);
    expect(stats.openSuffixes).toBe(0);

    const focusRaw = `Item Class: Foci
Rarity: Rare
Aether Tome
Crystal Focus
--------
Energy Shield: 68
--------
Requirements:
Level: 20
Int: 40
--------
Item Level: 22
--------
30% increased Spell Damage`;
    const focus = parsePoE2Item(focusRaw);
    expect(focus?.slot).toBe('offhand');
  });

  it('does not tell the player to stash a weak higher-level item as a future upgrade', () => {
    const weakQuiver = parsePoE2Item(`Item Class: Quivers
Rarity: Rare
Glyph Bolt
Toxic Quiver
--------
Requires: Level 39
--------
Item Level: 40
--------
+8% to Light Radius`)!;

    const bowProfile = getProfileById('playstyle_ele_bow');
    const ev = evaluateItem(weakQuiver, bowProfile, { ...DEFAULT_PRIORITIES, characterLevel: 37 });
    const reqCallout = ev.callouts.find((c) => c.title.includes('Requires Lv.39'));

    expect(ev.grade).toBe('D');
    expect(reqCallout).toBeDefined();
    expect(reqCallout!.detail).toContain('not strong enough');
    expect(reqCallout!.detail).not.toContain('future upgrade');
  });

  it('never recommends an incompatible Two Hand Mace with unmet Str over an equipped Bow on an Archer', () => {
    const maceRaw = `Item Class: Two Hand Maces
Rarity: Magic
Reaver's Leaden Greathammer of Dueling
--------
Quality: +16% (augmented)
Physical Damage: 88-119 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.10
--------
Requires: Level 33, 60 (unmet) Str
--------
Sockets: S S
--------
Item Level: 34
--------
{ Prefix Modifier "Reaver's" (Tier: 6) — Damage, Physical, Attack }
31(25-34)% increased Physical Damage
+64(47-72) to Accuracy Rating
{ Suffix Modifier "of Dueling" (Tier: 4) — Attack }
+3(2) to Level of all Melee Skills`;

    const bowRaw = `Item Class: Bows
Rarity: Rare
Rapture Thirst
Dualstring Bow
--------
Physical Damage: 45-82 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.15
--------
Requires: Level 28, 52 Dex
--------
Sockets: S S
--------
Item Level: 32
--------
32% increased Physical Damage (rune)
--------
{ Implicit Modifier — Attack }
+1(50)% Surpassing chance to fire an additional Arrow
--------
{ Prefix Modifier "Polished" (Tier: 7) — Damage, Physical, Attack }
Adds 7(6-9) to 12(11-16) Physical Damage
{ Prefix Modifier "Deliberate" (Tier: 7) — Attack }
+88(85-123) to Accuracy Rating
{ Prefix Modifier "Heavy" (Tier: 8) — Damage, Physical, Attack }
42(40-49)% increased Physical Damage
{ Suffix Modifier "of Ire" (Tier: 6) — Damage, Attack, Critical }
+12(10-11)% to Critical Damage Bonus
{ Suffix Modifier "of Shining" (Tier: 3) — Attack }
+18(10-20) to Accuracy Rating
5% increased Light Radius
{ Suffix Modifier "of the Fox" (Tier: 6) — Attribute }
+15(13-16) to Dexterity`;

    const mace = parsePoE2Item(maceRaw)!;
    const bow = parsePoE2Item(bowRaw)!;
    const bowProfile = getProfileById('playstyle_ele_bow');
    const prio = { ...DEFAULT_PRIORITIES, characterLevel: 37 };

    // 1. Unmet attribute requirement parsing
    expect(mace.requirements.level).toBe(33);
    expect(mace.requirements.str).toBe(60);
    expect(mace.requirements.unmet?.str).toBe(true);
    expect(mace.requirements.unmet?.level).toBe(false);

    // 2. Merged rune lines on Dualstring Bow (2x 16% = 32% fills both sockets) + extra arrow detection
    const bowEval = evaluateItem(bow, bowProfile, prio, 'Deadeye');
    expect(bowEval.stats.emptySockets).toBe(0);
    // "+1% Surpassing chance to fire an additional Arrow" is a 1% chance, not a whole arrow.
    expect(bowEval.stats.extraArrows).toBeCloseTo(0.01);

    // 3. Incompatible mace evaluation: low score, 0 relevant skill levels, trap callout, unmet Str callout, no rune/craft advice
    const maceEval = evaluateItem(mace, bowProfile, prio, 'Deadeye');
    expect(maceEval.score).toBeLessThan(20);
    expect(maceEval.score).toBeLessThan(bowEval.score);
    expect(maceEval.relevantSkillLevels).toBe(0);
    expect(maceEval.incompatibleReason).toContain('Bows');
    expect(maceEval.callouts.some((c) => c.severity === 'trap' && c.title.includes('Wrong Weapon Type'))).toBe(true);
    expect(maceEval.callouts.some((c) => c.title.includes('Unmet Attributes') && c.title.includes('60 Str'))).toBe(true);
    expect(maceEval.craftingAdvice).toHaveLength(0);

    // 4. Comparison: hard Incompatible verdict, no misleading DPS/Skill/Regal highlights, clear warnings
    const cmp = compareEvaluations(bowEval, maceEval, bowProfile, prio);
    expect(cmp.verdict).toBe('Incompatible');
    expect(cmp.deltas).toHaveLength(0);
    expect(cmp.highlights).toHaveLength(0);
    expect(cmp.warnings.some((w) => w.includes('Bows'))).toBe(true);
    expect(cmp.warnings.some((w) => w.includes('60 Str'))).toBe(true);
  });
});
