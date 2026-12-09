import { describe, expect, it } from 'vitest';
import { parsePoE2Item } from '../src/engine/parser';
import { comparisonLevel, evaluateItem } from '../src/engine/evaluator';
import { compareEvaluations } from '../src/engine/comparator';
import { applyEquippedItem, getDisplacedOffhand, resolvePinTargetSlot } from '../src/engine/slots';
import { DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';
import { ParsedItem } from '../src/types/item';

const parse = (raw: string): ParsedItem => {
  const item = parsePoE2Item(raw);
  if (!item) throw new Error('paste did not parse');
  return item;
};

const mace = (name: string, phys: string, req: number, extra = '') =>
  parse(`Item Class: One Hand Maces
Rarity: Rare
${name}
Spiked Club
--------
Physical Damage: ${phys}
Critical Hit Chance: 5.00%
Attacks per Second: 1.45
--------
Requires: Level ${req}
--------
${extra}Item Level: ${req + 2}
--------
+20 to Strength`);

const boots = (name: string, mods: string) =>
  parse(`Item Class: Boots
Rarity: Rare
${name}
Leather Boots
--------
Evasion Rating: 80
--------
Requires: Level 30
--------
Item Level: 32
--------
${mods}`);

const melee = getProfileById('playstyle_phys_melee');
const at = (level: number) => ({ ...DEFAULT_PRIORITIES, characterLevel: level });

function compare(eqItem: ParsedItem, caItem: ParsedItem, level: number, extra = {}) {
  const prio = at(level);
  const opts = { benchmarkLevel: comparisonLevel(eqItem, caItem, level) };
  return compareEvaluations(
    evaluateItem(eqItem, melee, prio, undefined, undefined, opts),
    evaluateItem(caItem, melee, prio, undefined, undefined, opts),
    melee,
    prio,
    extra
  );
}

describe('Comparison verdicts', () => {
  it('compares identical stats as equal, whatever their level requirement or empty sockets', () => {
    const low = mace('Grim Club', '40-60', 30);
    const high = mace('Grim Club', '40-60', 60, 'Sockets: S S\n--------\n');
    const cmp = compare(low, high, 30);
    expect(cmp.scoreDelta).toBe(0);
    expect(cmp.warnings).toContain("Needs Lv.60 — you're Lv.30.");
  });

  it('caps an otherwise better pair of boots at Trade-off when it loses movement speed, naming the loss', () => {
    const fast = boots('Swift Soles', '25% increased Movement Speed');
    const tanky = boots('Bulky Soles', '+90 to maximum Life\n+35% to Fire Resistance\n+35% to Cold Resistance\n+30% to Lightning Resistance');
    const cmp = compare(fast, tanky, 32);
    expect(cmp.scoreDelta).toBeGreaterThan(0);
    expect(cmp.verdict).toBe('Trade-off');
    expect(cmp.headline).toContain('you lose 25% Movement Speed');
  });

  it('never calls a much stronger attack weapon that costs no skill levels a Downgrade', () => {
    const club = (name: string, phys: string, mods: string, levels = 1) =>
      parse(`Item Class: One Hand Maces
Rarity: Rare
${name}
Spiked Club
--------
Physical Damage: ${phys}
Critical Hit Chance: 5.00%
Attacks per Second: 1.45
--------
Requires: Level 20
--------
Item Level: 22
--------
+${levels} to Level of all Melee Skills
${mods}`);
    // The equipped club's bleed, leech and crit outscore the candidate's extra damage.
    const extras =
      '60% increased Magnitude of Bleeding you inflict\nLeeches 5% of Physical Attack Damage as Life\n50% increased Critical Damage Bonus';
    const candidate = club('Brutal Club', '14-26', '+20 to Strength');

    const sameLevels = compare(club('Old Club', '10-20', extras), candidate, 20);
    expect(sameLevels.deltas.find((d) => d.key === 'totalDps')!.deltaPct).toBeGreaterThanOrEqual(25);
    expect(sameLevels.deltas.find((d) => d.key === 'skillLvls')).toBeUndefined();
    expect(sameLevels.scoreDelta).toBeLessThan(-5);
    expect(sameLevels.verdict).toBe('Sidegrade / Situational');

    const losesALevel = compare(club('Old Club', '10-20', extras, 2), candidate, 20);
    expect(losesALevel.verdict).toBe('Downgrade');
  });

  it('nets a displaced offhand out of a two-handed swap and caps only for a real offhand', () => {
    const oneHand = mace('Plain Club', '20-30', 30);
    const twoHand = parse(`Item Class: Two Hand Maces
Rarity: Rare
Big Maul
Felled Greatclub
--------
Physical Damage: 80-120
Critical Hit Chance: 5.00%
Attacks per Second: 1.10
--------
Requires: Level 30
--------
Item Level: 32
--------
+20 to Strength`);
    const goodShield = parse(`Item Class: Shields
Rarity: Rare
Stout Wall
Tower Shield
--------
Block chance: 26%
Armour: 120
--------
Requires: Level 30
--------
Item Level: 32
--------
+80 to maximum Life
+30% to Fire Resistance
+30% to Cold Resistance`);
    const prio = at(32);
    const equipped = { weapon1: oneHand, offhand1: goodShield };
    const displaced = getDisplacedOffhand(twoHand, 'weapon1', equipped);
    expect(displaced?.name).toBe('Stout Wall');

    const offEval = evaluateItem(goodShield, melee, prio);
    const cmp = compare(oneHand, twoHand, 32, { displacedOffhand: offEval });
    expect(cmp.warnings[0]).toBe('Two-handed — replaces Stout Wall too.');
    expect(cmp.verdict).toBe('Trade-off');
    expect(cmp.deltas.find((d) => d.key === 'life')!.delta).toBeLessThan(0);

    const junk = parse(`Item Class: Shields
Rarity: Normal
Splintered Tower Shield
--------
Block chance: 20%
Armour: 30
--------
Item Level: 5`);
    const cmpJunk = compare(oneHand, twoHand, 32, { displacedOffhand: evaluateItem(junk, melee, prio) });
    expect(cmpJunk.verdict).not.toBe('Trade-off');
    expect(cmpJunk.warnings[0]).toContain('Two-handed');
  });

  it('never suggests a Regal Orb for a corrupted Magic item', () => {
    const eqItem = mace('Plain Club', '20-30', 20);
    const corrupted = parse(`Item Class: One Hand Maces
Rarity: Magic
Heavy Club
--------
Physical Damage: 21-31
Critical Hit Chance: 5.00%
Attacks per Second: 1.45
--------
Requires: Level 20
--------
Item Level: 22
--------
+20 to Strength
--------
Corrupted`);
    const cmp = compare(eqItem, corrupted, 22);
    expect(cmp.highlights.some((h) => h.includes('Regal'))).toBe(false);
  });
});

describe('Weapon-set pairing', () => {
  const bow = parse(`Item Class: Bows
Rarity: Rare
Long Reach
Shortbow
--------
Physical Damage: 20-40
Critical Hit Chance: 5.00%
Attacks per Second: 1.20
--------
Item Level: 20`);
  const quiver = parse(`Item Class: Quivers
Rarity: Magic
Fine Quiver
--------
Item Level: 20
--------
Adds 2 to 4 Physical Damage to Attacks`);
  const shield = parse(`Item Class: Shields
Rarity: Magic
Thick Shield
--------
Block chance: 25%
Armour: 50
--------
Item Level: 20
--------
+20 to maximum Life`);
  const staff = parse(`Item Class: Staves
Rarity: Magic
Ashen Staff
--------
Item Level: 20
--------
20% increased Spell Damage`);
  const focus = parse(`Item Class: Foci
Rarity: Magic
Glyph Focus
--------
Energy Shield: 20
--------
Item Level: 20
--------
20% increased Spell Damage`);

  it('keeps a quiver when pinning a bow, and clears a shield', () => {
    expect(applyEquippedItem({ offhand1: quiver }, 'weapon1', bow).offhand1).toBe(quiver);
    expect(applyEquippedItem({ offhand1: shield }, 'weapon1', bow).offhand1).toBeUndefined();
  });

  it('lets the newly pinned offhand win over a two-handed weapon it cannot be used with', () => {
    const eq = applyEquippedItem({ weapon1: bow }, 'offhand1', shield);
    expect(eq.offhand1).toBe(shield);
    expect(eq.weapon1).toBeUndefined();
  });

  it('keeps a focus beside a staff only for Disciple of Varashta', () => {
    expect(applyEquippedItem({ offhand1: focus }, 'weapon1', staff, 'Disciple of Varashta').offhand1).toBe(focus);
    expect(applyEquippedItem({ offhand1: focus }, 'weapon1', staff, 'Stormweaver').offhand1).toBeUndefined();

    const staffOnly = { ...getProfileById('playstyle_ele_caster'), preferredWeapons: ['Staves'] };
    const gradeFocus = (ascendancy: string) => evaluateItem(focus, staffOnly, at(20), ascendancy);
    expect(gradeFocus('Disciple of Varashta').incompatibleReason).toBeUndefined();
    expect(gradeFocus('Stormweaver').incompatibleReason).toContain('two-handed');
  });

  it('never pins an unidentified item as worn gear', () => {
    const unid = parse(`Item Class: Rings
Rarity: Rare
Ruby Ring
--------
Item Level: 24
--------
Unidentified`);
    expect(resolvePinTargetSlot(unid, 1, {})).toBeNull();
  });
});

describe('Comparison edge cases', () => {
  const caster = getProfileById('playstyle_ele_caster');
  const crit = getProfileById('playstyle_crit_skirmisher');

  function compareFor(profile: typeof caster, level: number, eqItem: ParsedItem, caItem: ParsedItem, extra = {}) {
    const prio = at(level);
    const opts = { benchmarkLevel: comparisonLevel(eqItem, caItem, level) };
    return compareEvaluations(
      evaluateItem(eqItem, profile, prio, undefined, undefined, opts),
      evaluateItem(caItem, profile, prio, undefined, undefined, opts),
      profile,
      prio,
      extra
    );
  }

  it("counts a displaced focus's spell damage and cast speed on the equipped side", () => {
    const wand = parse(`Item Class: Wands
Rarity: Magic
Plain Wand
--------
Item Level: 30
--------
20% increased Spell Damage`);
    const focus = parse(`Item Class: Foci
Rarity: Rare
Rune Mind
Woven Focus
--------
Energy Shield: 30
--------
Item Level: 30
--------
60% increased Spell Damage
15% increased Cast Speed`);
    const staff = parse(`Item Class: Staves
Rarity: Magic
Plain Staff
--------
Item Level: 30
--------
70% increased Spell Damage
10% increased Cast Speed`);
    const cmp = compareFor(caster, 30, wand, staff, { displacedOffhand: evaluateItem(focus, caster, at(30)) });
    expect(cmp.deltas.find((d) => d.key === 'spellDmg')!.delta).toBe(-10);
    expect(cmp.deltas.find((d) => d.key === 'castSpeed')!.delta).toBe(-5);
  });

  it('caps a unique that loses most of the weapon DPS at Trade-off', () => {
    const rare = parse(`Item Class: Daggers
Rarity: Rare
Keen Edge
Glass Shank
--------
Physical Damage: 40-90
Critical Hit Chance: 6.50%
Attacks per Second: 1.55
--------
Requires: Level 22
--------
Item Level: 24`);
    const unique = parse(`Item Class: Daggers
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
Always Poison Enemies on Critical Hit`);
    const cmp = compareFor(crit, 24, rare, unique);
    expect(cmp.scoreDelta).toBeGreaterThan(0);
    expect(cmp.verdict).toBe('Trade-off');
    expect(cmp.headline).toContain('weapon DPS drops');
  });

  it('only counts an Exalt as craft upside for a B-grade candidate', () => {
    const ring = (name: string, mods: string) =>
      parse(`Item Class: Rings
Rarity: Rare
${name}
Iron Ring
--------
Item Level: 30
--------
${mods}`);
    const equipped = ring('Old Loop', ['+30 to maximum Life', '+20% to Fire Resistance', '+10% to Cold Resistance'].join('\n'));
    const weak = ring('New Loop', ['+30 to maximum Life', '+30% to Fire Resistance'].join('\n'));
    const cmp = compareFor(melee, 30, equipped, weak);
    // About even, four open affixes, but grade C: no Exalt promise.
    expect(cmp.candidate.score).toBeLessThan(52);
    expect(cmp.scoreDelta).toBeGreaterThanOrEqual(-8);
    expect(cmp.verdict).not.toBe('Craft Potential');
    expect(cmp.headline).not.toContain('Exalt');
  });
});
