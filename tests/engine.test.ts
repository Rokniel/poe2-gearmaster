import { describe, expect, it } from 'vitest';
import { parsePoE2Item } from '../src/engine/parser';
import { calculateDerivedStats } from '../src/engine/calculator';
import { evaluateItem } from '../src/engine/evaluator';
import { compareEvaluations } from '../src/engine/comparator';
import { DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';
import { applyBuildSetup } from '../src/engine/buildSetup';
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

describe('Ordinary gear scoring coverage', () => {
  const prio = { ...DEFAULT_PRIORITIES, characterLevel: 40 };
  const melee = getProfileById('playstyle_phys_melee');
  const eleCaster = getProfileById('playstyle_ele_caster');
  const chaosCaster = getProfileById('playstyle_chaos_dot');
  const physCaster = applyBuildSetup(eleCaster, { damageType: 'physical' });
  const minion = getProfileById('playstyle_minion_army');
  const itemWith = (itemClass: string, base: string, mods: string[], props: string[] = []) =>
    parsePoE2Item(
      [
        `Item Class: ${itemClass}`, 'Rarity: Rare', 'Test Item', base, '--------',
        ...(props.length ? [...props, '--------'] : []),
        'Requires: Level 35', '--------', 'Item Level: 40', '--------', ...mods,
      ].join('\n')
    )!;
  const evalMod = (itemClass: string, base: string, mods: string[], profile: typeof melee, props: string[] = []) =>
    evaluateItem(itemWith(itemClass, base, mods, props), profile, prio);

  it.each<[string, () => void]>([
    ['attack leech scores on attacks, 0 on casters/caster weapons, non-grants 0', () => {
      expect(evalMod('Rings', 'Iron Ring', ['Leech 5% of Physical Attack Damage as Life'], melee).score).toBeGreaterThan(0);
      expect(evalMod('Rings', 'Iron Ring', ['Leech 5% of Physical Attack Damage as Mana'], melee).score).toBeGreaterThan(0);
      expect(evalMod('Rings', 'Iron Ring', ['100% increased amount of Life Leeched', '20% increased Damage while Leeching'], melee).score).toBe(0);
      expect(evalMod('Rings', 'Iron Ring', ['Leech 5% of Physical Attack Damage as Life'], eleCaster).score).toBe(0);
      const wand = evalMod('Wands', 'Attuned Wand', ['Leeches 5% of Physical Damage as Life'], eleCaster);
      expect(wand.score).toBe(0);
      expect(wand.modContributions[0].reason).toMatch(/not used/i);
    }],
    ['standard and percent Life regeneration score sustain with matching breakdown', () => {
      const ev = evalMod('Amulets', 'Crimson Amulet', ['10 Life Regeneration per second', 'Regenerate 0.6% of maximum Life per second'], melee);
      expect(ev.scoreParts?.utility).toBeGreaterThan(0);
      expect(ev.modContributions.every((m) => /regeneration/i.test(m.reason))).toBe(true);
    }],
    ['in Act 1, before any resistance penalty, regeneration is worth a small resistance roll and Life tips it; from Act 2 resistance counts in full', () => {
      const gloves = (mods: string[]) =>
        parsePoE2Item(['Item Class: Gloves', 'Rarity: Magic', 'Stocky Mitts', '--------', 'Armour: 12', '--------', 'Requires: Level 4', '--------', 'Item Level: 6', '--------', ...mods].join('\n'))!;
      const fire = gloves(['+8% to Fire Resistance']);
      const regen = gloves(['Regenerate 1.5 Life per second']);
      const at = (level: number, extra: Partial<typeof prio> = {}) => (item: ReturnType<typeof gloves>) =>
        evaluateItem(item, melee, { ...prio, characterLevel: level, ...extra }).score;
      expect(at(5)(regen)).toBeGreaterThanOrEqual(at(5)(fire));
      expect(at(5)(gloves(['Regenerate 1.5 Life per second', '+5 to maximum Life']))).toBeGreaterThan(at(5)(fire) * 1.5);
      // "Need right now" fire resistance counts in full at any level.
      expect(at(5, { needFireRes: true })(fire)).toBeGreaterThan(at(5)(regen));
      // The same regeneration is worth far less to a level-40 character with a larger Life pool.
      expect(at(40)(regen)).toBeLessThan(at(5)(regen) / 2);
      expect(at(20)(fire)).toBeGreaterThan(at(20)(regen));
    }],
    ['increased Critical Damage Bonus variants score crit and describe as crit', () => {
      expect(evalMod('Wands', 'Attuned Wand', ['30% increased Critical Spell Damage Bonus'], eleCaster).scoreParts?.crit).toBeGreaterThan(0);
      const gloves = evalMod('Gloves', 'Riveted Mitts', ['25% increased Critical Damage Bonus for Attack Damage'], melee);
      expect(gloves.scoreParts?.crit).toBeGreaterThan(0);
      expect(gloves.modContributions[0].reason).toMatch(/crit/i);
    }],
    ['on-kill scores on caster weapons; attack on-hit scores only on attack builds', () => {
      const wand = evalMod('Wands', 'Attuned Wand', ['Gain 15 Mana per enemy killed'], eleCaster);
      expect(wand.scoreParts?.utility).toBeGreaterThan(0);
      expect(wand.modContributions[0].reason).toMatch(/on kill/i);
      const onHit = ['Gain 4 Life per Enemy Hit with Attacks', 'Gain 2 Mana per Enemy Hit with Attacks'];
      expect(evalMod('Gloves', 'Riveted Mitts', onHit, melee).scoreParts?.utility).toBeGreaterThan(0);
      expect(evalMod('Gloves', 'Riveted Mitts', onHit, eleCaster).scoreParts?.utility).toBe(0);
    }],
    ['global flat/% defences score on jewellery without double-counting armour', () => {
      expect(evalMod('Amulets', 'Lapis Amulet', ['+48 to maximum Energy Shield'], eleCaster).scoreParts?.defences).toBeGreaterThan(
        evalMod('Amulets', 'Lapis Amulet', ['+48 to maximum Energy Shield'], melee).scoreParts?.defences ?? 0
      );
      expect(evalMod('Amulets', 'Lapis Amulet', ['40% increased maximum Energy Shield'], eleCaster).scoreParts?.defences).toBeGreaterThan(0);
      const plain = evalMod('Body Armours', 'Arcane Robe', ['+20% to Fire Resistance'], eleCaster, ['Energy Shield: 200']);
      const local = evalMod('Body Armours', 'Arcane Robe', ['+74 to maximum Energy Shield', '96% increased Energy Shield', '+20% to Fire Resistance'], eleCaster, ['Energy Shield: 200']);
      expect(local.scoreParts?.defences).toBe(plain.scoreParts?.defences);
    }],
    ['Attack and Cast Speed scores speed on both attack and caster builds', () => {
      const m = evalMod('Rings', 'Ruby Ring', ['12% increased Attack and Cast Speed'], melee);
      const c = evalMod('Rings', 'Ruby Ring', ['12% increased Attack and Cast Speed'], eleCaster);
      expect(m.scoreParts?.speed).toBeGreaterThan(0);
      expect(c.scoreParts?.speed).toBeGreaterThan(0);
      expect(m.modContributions[0].reason).not.toMatch(/not used/i);
    }],
    ['flat Accuracy scores on attack weapons', () => {
      const props = ['Physical Damage: 50-90', 'Critical Hit Chance: 5.00%', 'Attacks per Second: 1.40'];
      const base = evalMod('One Hand Swords', 'Arming Sword', ['+20 to Strength'], melee, props);
      const acc = evalMod('One Hand Swords', 'Arming Sword', ['+20 to Strength', '+150 to Accuracy Rating'], melee, props);
      expect(acc.scoreParts?.damage).toBeGreaterThan(base.scoreParts?.damage ?? 0);
      expect(acc.modContributions[1].reason).toMatch(/hit chance/i);
    }],
    ['global increased Spirit scores through the Spirit weight', () => {
      expect(evalMod('Amulets', 'Crimson Amulet', ['15% increased Spirit'], minion).scoreParts?.spirit).toBeGreaterThan(
        evalMod('Amulets', 'Crimson Amulet', ['15% increased Spirit'], melee).scoreParts?.spirit ?? 0
      );
    }],
    ['Gain as Extra counts once on caster weapons and respects destination type', () => {
      expect(evalMod('Wands', 'Attuned Wand', ['Gain 20% of Damage as Extra Lightning Damage'], eleCaster).scoreParts?.damage).toBeCloseTo(
        evalMod('Wands', 'Attuned Wand', ['36% increased Lightning Damage'], eleCaster).scoreParts?.damage ?? 0, 5
      );
      expect(evalMod('Rings', 'Iron Ring', ['Gain 15% of Physical Damage as Extra Chaos Damage'], chaosCaster).scoreParts?.damage).toBeGreaterThan(0);
      expect(evalMod('Rings', 'Iron Ring', ['Gain 15% of Physical Damage as Extra Chaos Damage'], eleCaster).scoreParts?.damage).toBe(0);
      expect(evalMod('Rings', 'Iron Ring', ['Gain 15% of Damage as Extra Physical Damage'], melee).scoreParts?.damage).toBeGreaterThan(0);
    }],
    ['global Physical Damage and Spell Physical Damage score for matching builds only', () => {
      const wand = evalMod('Wands', 'Withered Wand', ['60% increased Spell Physical Damage'], physCaster);
      expect(wand.scoreParts?.damage).toBeGreaterThan(0);
      expect(wand.modContributions[0].reason).toMatch(/physical spell/i);
      expect(evalMod('Wands', 'Withered Wand', ['60% increased Spell Physical Damage'], eleCaster).scoreParts?.damage).toBe(0);
      expect(evalMod('Rings', 'Iron Ring', ['30% increased Physical Damage'], melee).scoreParts?.damage).toBeGreaterThan(0);
      expect(evalMod('Rings', 'Iron Ring', ['30% increased Physical Damage'], eleCaster).scoreParts?.damage).toBe(0);
    }],
    ['reduced Attribute Requirements is described as utility, never Drawback', () => {
      const ev = evalMod('Body Armours', 'Chain Mail', ['20% reduced Attribute Requirements'], melee, ['Armour: 150']);
      expect(ev.modContributions[0].reason).not.toBe('Drawback');
      expect(ev.modContributions[0].reason).toMatch(/utility|attribute requirements/i);
    }],
    ['spell-only build with Claws gets 0 from weapon attack leech/on-hit while keeping on-kill', () => {
      const clawCaster = applyBuildSetup(eleCaster, { weapons: ['Claws'] });
      const props = ['Physical Damage: 20-35', 'Critical Hit Chance: 5.00%', 'Attacks per Second: 1.60'];
      const attackOnly = evalMod('Claws', 'Forked Claw', ['Grants 4 Life per Enemy Hit', 'Leeches 5% of Physical Damage as Life'], clawCaster, props);
      expect(attackOnly.scoreParts?.utility).toBe(0);
      expect(evalMod('Claws', 'Forked Claw', ['Gain 15 Mana per enemy killed'], clawCaster, props).scoreParts?.utility).toBeGreaterThan(0);
    }],
    ['delivery-restricted Critical Damage Bonus scores 0 for mismatched deliveries', () => {
      const atkCritOnCaster = evalMod('Gloves', 'Riveted Mitts', ['25% increased Critical Damage Bonus for Attack Damage'], eleCaster);
      const spellCritOnMelee = evalMod('Rings', 'Iron Ring', ['30% increased Critical Spell Damage Bonus'], melee);
      expect(atkCritOnCaster.scoreParts?.crit).toBe(0);
      expect(atkCritOnCaster.modContributions[0].reason).toMatch(/not used/i);
      expect(spellCritOnMelee.scoreParts?.crit).toBe(0);
      expect(spellCritOnMelee.modContributions[0].reason).toMatch(/not used/i);
    }],
    ['a flat-for-percentage Spirit trade is flagged, not treated as a sure loss or gain', () => {
      const filler = ['+10 to Intelligence', '+10 to Dexterity', '+10 to Strength', '+12 to maximum Mana', '+20 to maximum Life'];
      const flat = evalMod('Amulets', 'Jade Amulet', ['+20 to Spirit', ...filler], minion);
      const pct = evalMod('Amulets', 'Jade Amulet', ['23% increased Spirit', ...filler], minion);
      const both = evalMod('Amulets', 'Jade Amulet', ['+20 to Spirit', '23% increased Spirit', ...filler], minion);
      const trade = compareEvaluations(flat, pct, minion, prio);
      expect(trade.deltas.find((d) => d.key === 'spiritPct')).toMatchObject({ delta: 23 });
      expect(trade.warnings).toContain(
        'Trades 20 Spirit for other Spirit — whether you keep enough depends on your base Spirit; check your minions and auras still fit.'
      );
      expect(trade.warnings.some((w) => w.startsWith('Loses'))).toBe(false);
      expect(compareEvaluations(both, flat, minion, prio).warnings).toContain(
        'Loses 23% increased Spirit — check your minions and auras still fit.'
      );
    }],
    ['equal attribute weights score exactly as the single pre-split weight did', () => {
      // 4 + 4 + 4 + 6 attributes land on a rounding boundary that a reordered formula flips from 4 to 3.
      const equalAttr = { ...melee, weights: { ...melee.weights, strength: 0.4, dexterity: 0.4, intelligence: 0.4 } };
      const ring = itemWith('Rings', 'Iron Ring', ['+4 to all Attributes', '+6 to Dexterity']);
      expect(evaluateItem(ring, equalAttr, { ...prio, characterLevel: 80 }).score).toBe(4);
    }],
    ['unequal attribute and recovery weights score favoured stats higher', () => {
      const strFavored = { ...melee, weights: { ...melee.weights, life: 0.5, mana: 0.5, strength: 1, dexterity: 0, intelligence: 0 } };
      const intFavored = { ...melee, weights: { ...melee.weights, life: 0.5, mana: 0.5, strength: 0, dexterity: 0, intelligence: 1 } };
      const strRing = itemWith('Rings', 'Iron Ring', ['+30 to Strength']);
      const intRing = itemWith('Rings', 'Iron Ring', ['+30 to Intelligence']);
      expect(evaluateItem(strRing, strFavored, prio).score).toBeGreaterThan(evaluateItem(intRing, strFavored, prio).score);
      expect(evaluateItem(intRing, intFavored, prio).scoreParts?.utility).toBeGreaterThan(
        evaluateItem(strRing, intFavored, prio).scoreParts?.utility ?? 0
      );

      const lifeRec = { ...melee, weights: { ...melee.weights, lifeRecovery: 1, manaRecovery: 0 } };
      const manaRec = { ...melee, weights: { ...melee.weights, lifeRecovery: 0, manaRecovery: 1 } };
      expect(evalMod('Rings', 'Iron Ring', ['Leech 5% of Physical Attack Damage as Life'], lifeRec).score).toBeGreaterThan(
        evalMod('Rings', 'Iron Ring', ['Leech 5% of Physical Attack Damage as Mana'], lifeRec).score
      );
      expect(evalMod('Rings', 'Iron Ring', ['Leech 5% of Physical Attack Damage as Mana'], manaRec).score).toBeGreaterThan(
        evalMod('Rings', 'Iron Ring', ['Leech 5% of Physical Attack Damage as Life'], manaRec).score
      );
      expect(evalMod('Rings', 'Iron Ring', ['Gain 20 Life per enemy killed'], lifeRec).score).toBeGreaterThan(
        evalMod('Rings', 'Iron Ring', ['Gain 20 Mana per enemy killed'], lifeRec).score
      );
      expect(evalMod('Rings', 'Iron Ring', ['Gain 20 Mana per enemy killed'], manaRec).score).toBeGreaterThan(
        evalMod('Rings', 'Iron Ring', ['Gain 20 Life per enemy killed'], manaRec).score
      );
      // Mana regen still gets its extra points through the Mana weight even when manaRecovery is 0.
      expect(evalMod('Rings', 'Iron Ring', ['40% increased Mana Regeneration Rate'], manaRec).score).toBeGreaterThan(
        evalMod('Rings', 'Iron Ring', ['40% increased Mana Regeneration Rate'], lifeRec).score
      );
      expect(evalMod('Rings', 'Iron Ring', ['40% increased Mana Regeneration Rate'], lifeRec).score).toBeGreaterThan(0);
      // Caster weapon on-kill uses the matching resource's recovery weight.
      const casterLifeRec = { ...eleCaster, weights: { ...eleCaster.weights, lifeRecovery: 1, manaRecovery: 0 } };
      const casterManaRec = { ...eleCaster, weights: { ...eleCaster.weights, lifeRecovery: 0, manaRecovery: 1 } };
      expect(evalMod('Wands', 'Attuned Wand', ['Gain 15 Mana per enemy killed'], casterManaRec).score).toBeGreaterThan(0);
      expect(evalMod('Wands', 'Attuned Wand', ['Gain 15 Mana per enemy killed'], casterLifeRec).score).toBe(0);
    }],
    ['marks lines no scoring rule reads, so a changed wording shows instead of silently counting for nothing', () => {
      const ring = itemWith('Rings', 'Iron Ring', [
        '+20% to Fire Resistance',
        '12% increased Frobnication of Foes',
        'Grants Skill: Level 3 Spark',
      ]);
      const unread = evaluateItem(ring, melee, prio).modContributions.filter((m) => m.unread).map((m) => m.text);
      expect(unread).toEqual(['12% increased Frobnication of Foes']);
      // A unique's special lines are its mechanics, not misread stats.
      expect(evaluateItem({ ...ring, rarity: 'Unique' }, melee, prio).modContributions.some((m) => m.unread)).toBe(false);
    }],
  ])('%s', (_name, check) => check());
});
