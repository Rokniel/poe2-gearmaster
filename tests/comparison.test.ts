import { describe, expect, it } from 'vitest';
import { parsePoE2Item } from '../src/engine/parser';
import { comparisonLevel, evaluateItem } from '../src/engine/evaluator';
import { compareEvaluations } from '../src/engine/comparator';
import { applyEquippedItem, getDisplacedOffhand, resolvePinTargetSlot } from '../src/engine/slots';
import { DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';
import { resolveEffectiveWeights } from '../src/engine/ascendancies';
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

  it("compares a chaos caster's weapons on spell and chaos damage, not elemental damage", () => {
    const wand = (mod: string) =>
      parse(`Item Class: Wands
Rarity: Magic
Plain Wand
--------
Item Level: 30
--------
${mod}`);
    const cmp = compareFor(getProfileById('playstyle_chaos_dot'), 30, wand('40% increased Chaos Damage'), wand('40% increased Cold Damage'));
    expect(cmp.deltas.find((d) => d.key === 'spellDmg')).toMatchObject({ label: 'Spell / Chaos Damage %', delta: -40 });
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

describe('Close calls', () => {
  // Six mods leave no affix open, so these items have no craft upside to fall back on.
  const ms = '25% increased Movement Speed';
  const filler = ['+10 to Strength', '+10 to Dexterity', '+12 to Accuracy Rating'];
  const fullBoots = (name: string, ...mods: string[]) => boots(name, [...mods, ms, ...filler].join('\n'));
  const fullAmulet = (name: string, ...mods: string[]) =>
    parse(
      [
        'Item Class: Amulets', 'Rarity: Rare', name, 'Jade Amulet', '--------', 'Requires: Level 30', '--------',
        'Item Level: 32', '--------', ...mods, '+10 to Intelligence', '+10 to Dexterity', '+10 to Strength',
        '+12 to maximum Mana',
      ].join('\n')
    );
  const compareFor = (profileId: string, eqItem: ParsedItem, caItem: ParsedItem, prio = {}) => {
    const profile = getProfileById(profileId);
    const priorities = { ...at(30), ...prio };
    const opts = { benchmarkLevel: comparisonLevel(eqItem, caItem, 30) };
    return compareEvaluations(
      evaluateItem(eqItem, profile, priorities, undefined, undefined, opts),
      evaluateItem(caItem, profile, priorities, undefined, undefined, opts),
      profile,
      priorities
    );
  };
  const lifeBoots = fullBoots('Lifey Boots', '+70 to maximum Life', '+10% to Fire Resistance');

  it('leans swap when the gain outweighs the loss, naming both', () => {
    const cmp = compareFor('playstyle_phys_melee', lifeBoots, fullBoots('Warm Boots', '+15 to maximum Life', '+30% to Fire Resistance'));
    expect(cmp.verdict).toBe('Sidegrade / Situational');
    expect(cmp.lean).toBe('swap');
    expect(cmp.headline).toContain('Lean swap: +20% Fire Res outweighs losing 55 Life');
  });

  it('leans keep when the loss outweighs the gain, and lists the biggest difference first', () => {
    const cmp = compareFor('playstyle_phys_melee', lifeBoots, fullBoots('Thin Boots', '+10 to maximum Life', '+28% to Fire Resistance'));
    expect(cmp.lean).toBe('keep');
    expect(cmp.headline).toContain('Lean keep: losing 60 Life outweighs +18% Fire Res');
    expect(cmp.deltas[0].key).toBe('life');
    expect(cmp.deltas[0].core).toBe(true);
  });

  it('never leans swap past a meaningful loss of a resistance marked as needed', () => {
    const cold = fullBoots('Cold Boots', '+30 to maximum Life', '+30% to Cold Resistance');
    const cmp = compareFor('playstyle_phys_melee', cold, fullBoots('Big Boots', '+48 to maximum Life', '+18% to Cold Resistance'), { needColdRes: true });
    expect(cmp.lean).toBe('keep');
    expect(cmp.headline).toContain("you'd lose 12% Cold Resistance, which you marked as needed");
  });

  it('calls a small strict improvement not worth a swap on its own', () => {
    const base = fullBoots('Base Boots', '+40 to maximum Life', '+20% to Fire Resistance');
    const cmp = compareFor('playstyle_phys_melee', base, fullBoots('Same Boots', '+40 to maximum Life', '+24% to Fire Resistance'));
    expect(cmp.lean).toBe('keep');
    expect(cmp.headline).toContain('only slightly better (+4% Fire Res)');
    expect(cmp.deltas.every((d) => !d.core)).toBe(true);
  });

  it('keeps a Spirit build on its Spirit in a close call, and warns on any Spirit loss', () => {
    const spirit = fullAmulet('Spirit Amulet', '+20 to Spirit', '+20 to maximum Life');
    const close = compareFor('playstyle_minion_army', spirit, fullAmulet('Lifey Amulet', '+17 to Spirit', '+26 to maximum Life'));
    expect(close.lean).toBe('keep');
    expect(close.headline).toContain("you'd lose 3 Spirit, which can switch off a minion or aura");

    const better = compareFor('playstyle_minion_army', spirit, fullAmulet('Tanky Amulet', '+18 to Spirit', '+28 to maximum Life'));
    expect(better.verdict).toBe('Upgrade');
    expect(better.warnings).toContain('Loses 2 Spirit — check your minions and auras still fit.');
  });

  it("checks Spirit against the ascendancy's weights, not only the playstyle's", () => {
    const caster = getProfileById('playstyle_ele_caster');
    const priorities = at(30);
    const weights = resolveEffectiveWeights(caster, 'Infernalist').weights;
    expect(caster.weights.spirit).toBeLessThan(0.6);
    expect(weights.spirit).toBeGreaterThanOrEqual(0.6);
    const opts = { benchmarkLevel: 30 };
    const cmp = compareEvaluations(
      evaluateItem(fullAmulet('Spirit Amulet', '+20 to Spirit', '+20 to maximum Life'), caster, priorities, 'Infernalist', undefined, opts),
      evaluateItem(fullAmulet('Lifey Amulet', '+17 to Spirit', '+26 to maximum Life'), caster, priorities, 'Infernalist', undefined, opts),
      caster,
      priorities,
      { weights }
    );
    expect(cmp.warnings).toContain('Loses 3 Spirit — check your minions and auras still fit.');
    expect(cmp.lean ?? 'keep').toBe('keep');
  });

  it('counts skill levels and speed on offhands as their own factors', () => {
    const offhand = (itemClass: string, base: string, mods: string[]) =>
      parse(['Item Class: ' + itemClass, 'Rarity: Magic', base, '--------', 'Requires: Level 30', '--------', 'Item Level: 32', '--------', ...mods].join('\n'));
    const quiver = evaluateItem(
      offhand('Quivers', 'Lunar Quiver', ['+2 to Level of all Projectile Skills', '11% increased Attack Speed']),
      getProfileById('playstyle_ele_bow'),
      at(30)
    );
    expect(quiver.scoreParts?.skillLevels).toBeGreaterThan(0);
    expect(quiver.scoreParts?.speed).toBeGreaterThan(0);
    const focus = evaluateItem(
      offhand('Foci', 'Twig Focus', ['50% increased Spell Damage', '20% increased Cast Speed']),
      getProfileById('playstyle_ele_caster'),
      at(30)
    );
    expect(focus.scoreParts?.speed).toBeGreaterThan(0);
  });

  it('never calls a candidate that scores lower "better on paper" when a needed loss caps it', () => {
    // Four mods leave room to craft, so the candidate is Craft Potential before the cap.
    const cold = boots('Cold Boots', '+30 to maximum Life\n+30% to Cold Resistance\n25% increased Movement Speed');
    const ca = boots('Big Boots', '+60 to maximum Life\n+10% to Cold Resistance\n25% increased Movement Speed');
    const cmp = compareFor('playstyle_phys_melee', cold, ca, { needColdRes: true });
    expect(cmp.verdict).toBe('Trade-off');
    expect(cmp.scoreDelta).toBeLessThan(0);
    expect(cmp.headline).toBe('Could pull ahead once crafted, but you lose 20% Cold Resistance — cover it elsewhere first.');
  });
});

describe('Minion damage on attack weapons', () => {
  const talisman = (implicit: string[]) =>
    parse(
      [
        'Item Class: Talismans', 'Rarity: Normal', 'Familial Talisman', '--------', 'Physical Damage: 20-34',
        'Critical Hit Chance: 8.00%', 'Attacks per Second: 1.25', '--------', 'Requires: Level 16, 21 Str, 16 Int',
        '--------', 'Item Level: 23', ...(implicit.length ? ['--------', ...implicit] : []),
      ].join('\n')
    );
  const withMinions = talisman(['{ Implicit Modifier — Damage, Minion }', 'Minions deal 43(30-50)% increased Damage']);
  const plain = talisman([]);

  it("scores a talisman's minion implicit for playstyles that value minions, and shows it in the comparison", () => {
    const general = getProfileById('playstyle_general');
    const prio = at(23);
    const cmp = compareEvaluations(
      evaluateItem(plain, general, prio),
      evaluateItem(withMinions, general, prio),
      general,
      prio
    );
    expect(cmp.scoreDelta).toBeGreaterThan(0);
    expect(cmp.deltas.find((d) => d.key === 'minionDmg')).toMatchObject({ delta: 43, sentiment: 'upgrade' });
    expect(cmp.deltas.find((d) => d.key === 'pDps')).toBeUndefined();

    const noMinions = getProfileById('playstyle_phys_melee');
    expect(evaluateItem(withMinions, noMinions, prio).score).toBe(evaluateItem(plain, noMinions, prio).score);
  });
});
