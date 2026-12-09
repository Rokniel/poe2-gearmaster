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
    const sorc = getProfileById('sorceress_ele_caster');

    const rareItem = parsePoE2Item(rareSample.rawText)!;
    const magicItem = parsePoE2Item(magicSample.rawText)!;

    const rareEval = evaluateItem(rareItem, sorc, { ...DEFAULT_PRIORITIES, characterLevel: 24 });
    const magicEval = evaluateItem(magicItem, sorc, { ...DEFAULT_PRIORITIES, characterLevel: 24 });

    expect(magicEval.score).toBeGreaterThan(rareEval.score + 15);
    expect(magicEval.callouts.some((c) => c.severity === 'gem')).toBe(true);

    const cmp = compareEvaluations(rareEval, magicEval, sorc, {
      ...DEFAULT_PRIORITIES,
      characterLevel: 24,
    });
    expect(cmp.verdict).toBe('Strong Upgrade');
    expect(cmp.scoreDelta).toBeGreaterThan(15);
  });

  it('flags boots without Movement Speed as a leveling trap', () => {
    const bootsSample = SAMPLE_ITEMS.find((s) => s.id === 'boots_no_ms_trap')!;
    const item = parsePoE2Item(bootsSample.rawText)!;
    const general = getProfileById('general_leveling');

    const ev = evaluateItem(item, general, DEFAULT_PRIORITIES);
    expect(ev.callouts.some((c) => c.severity === 'trap' && c.title.includes('Movement Speed'))).toBe(
      true
    );
  });

  it('scores a +2 Minion / High Spirit Sceptre highly for Witch Minions', () => {
    const sceptreSample = SAMPLE_ITEMS.find((s) => s.id === 'sceptre_minion')!;
    const item = parsePoE2Item(sceptreSample.rawText)!;
    const witch = getProfileById('witch_minions');

    const ev = evaluateItem(item, witch, { ...DEFAULT_PRIORITIES, characterLevel: 26 });
    expect(ev.grade === 'S' || ev.grade === 'A').toBe(true);
    expect(ev.stats.plusMinionLevels).toBe(2);
    expect(ev.stats.flatSpirit).toBe(148);
  });

  it('warns when swapping an item loses a needed resistance', () => {
    const eqSample = SAMPLE_ITEMS.find((s) => s.id === 'mace_equipped')!;
    const candSample = SAMPLE_ITEMS.find((s) => s.id === 'mace_candidate_sockets')!;
    const warrior = getProfileById('warrior_phys_slam');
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
});
