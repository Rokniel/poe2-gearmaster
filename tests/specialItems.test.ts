import { describe, expect, it } from 'vitest';
import { parsePoE2Item } from '../src/engine/parser';
import { evaluateItem } from '../src/engine/evaluator';
import { DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';

const STRONG_BOW_JEWEL = `Item Class: Jewels
Rarity: Rare
Eagle Eye
Emerald
--------
Item Level: 42
--------
{ Prefix Modifier "Perforating" — Damage, Attack }
15(6-16)% increased Damage with Bows
{ Prefix Modifier "Evasive" — Defences }
19(10-20)% increased Evasion Rating
{ Suffix Modifier "of Alacrity" — Attack, Speed }
4(2-4)% increased Attack Speed
{ Suffix Modifier "of Potency" — Damage, Critical }
19(10-20)% increased Critical Damage Bonus`;

const MAGIC_CASTER_JEWEL = `Item Class: Jewels
Rarity: Magic
Sapphire
--------
Item Level: 35
--------
12% increased Spell Damage
6% increased Cast Speed`;

const GREAT_LIFE_FLASK = `Item Class: Life Flasks
Rarity: Magic
Bubbling Ultimate Life Flask of the Alchemist
--------
Recovers 680 Life over 3.00 Seconds
Consumes 10 of 75 Charges on use
--------
Requires: Level 35
--------
Item Level: 38
--------
50% of Recovery applied Instantly
Gains 0.25 Charges per Second`;

const OUTDATED_LIFE_FLASK = `Item Class: Life Flasks
Rarity: Normal
Lesser Life Flask
--------
Recovers 120 Life over 3.00 Seconds
Consumes 10 of 60 Charges on use
--------
Item Level: 6`;

const THAWING_CHARM = `Item Class: Charms
Rarity: Magic
Perpetual Thawing Charm of the Alchemist
--------
Lasts 3.00 Seconds
Consumes 40 of 80 Charges on use
--------
Requires: Level 12
--------
Item Level: 30
--------
Used when you become Frozen (implicit)
--------
Gains 0.25 Charges per Second
22% reduced Charges used`;

describe('Standalone Jewel, Flask, and Charm Evaluators', () => {
  it('scores a 4-mod matching Rare Jewel with near-top rolls as S-tier for Bow and D-tier for Minions', () => {
    const jewel = parsePoE2Item(STRONG_BOW_JEWEL)!;
    expect(jewel.slot).toBe('jewel');

    const bowProfile = getProfileById('playstyle_ele_bow');
    const minionProfile = getProfileById('playstyle_minion_army');

    const bowEval = evaluateItem(jewel, bowProfile, { ...DEFAULT_PRIORITIES, characterLevel: 40 });
    const minionEval = evaluateItem(jewel, minionProfile, { ...DEFAULT_PRIORITIES, characterLevel: 40 });

    expect(bowEval.grade).toBe('S');
    expect(bowEval.callouts.some((c) => c.title.includes('4/4'))).toBe(true);
    expect(minionEval.grade).toBe('D');
    expect(minionEval.callouts.some((c) => c.severity === 'trap')).toBe(true);
  });

  it('suggests a Regal Orb for a Magic jewel whose two mods both fit the build', () => {
    const jewel = parsePoE2Item(MAGIC_CASTER_JEWEL)!;
    const caster = getProfileById('playstyle_ele_caster');
    const ev = evaluateItem(jewel, caster, { ...DEFAULT_PRIORITIES, characterLevel: 35 });

    // Scored as it is (two modest mods); the craft upside shows in the advice, not the grade.
    expect(ev.grade).toBe('C');
    expect(ev.verdict).toBe('Decent Start — Worth a Regal Orb');
    expect(ev.callouts.some((c) => c.title.includes('Worth a Regal Orb'))).toBe(true);
  });

  it('scores Instant Recovery + Charges/sec Life Flask highly and flags outdated flask tiers', () => {
    const greatFlask = parsePoE2Item(GREAT_LIFE_FLASK)!;
    const oldFlask = parsePoE2Item(OUTDATED_LIFE_FLASK)!;
    const profile = getProfileById('playstyle_general');
    const prio = { ...DEFAULT_PRIORITIES, characterLevel: 37 };

    expect(greatFlask.slot).toBe('flask');
    expect(greatFlask.properties.recoveryAmount).toBe(680);
    expect(greatFlask.properties.chargesConsumed).toBe(10);
    expect(greatFlask.properties.chargesMax).toBe(75);

    const greatEval = evaluateItem(greatFlask, profile, prio);
    const oldEval = evaluateItem(oldFlask, profile, prio);

    expect(greatEval.grade).toBe('S');
    expect(greatEval.callouts.some((c) => c.title.includes('Instant Recovery'))).toBe(true);
    expect(oldEval.grade).toBe('D');
    expect(oldEval.callouts.some((c) => c.title.includes('Outdated Flask Tier'))).toBe(true);
  });

  it('scores an Anti-Freeze Thawing Charm with Charge mods as S-tier', () => {
    const charm = parsePoE2Item(THAWING_CHARM)!;
    expect(charm.slot).toBe('charm');
    expect(charm.properties.durationSeconds).toBe(3);

    const ev = evaluateItem(charm, getProfileById('playstyle_general'), {
      ...DEFAULT_PRIORITIES,
      characterLevel: 37,
    });
    expect(ev.grade).toBe('S');
    expect(ev.callouts.some((c) => c.title.includes('Anti-Freeze'))).toBe(true);
  });
});

describe('Flask tiers and requirements', () => {
  const general = getProfileById('playstyle_general');
  const ultimateMana = parsePoE2Item(`Item Class: Mana Flasks
Rarity: Normal
Ultimate Mana Flask
--------
Recovers 310 Mana over 4.50 Seconds
Consumes 15 of 75 Charges on use
--------
Requires: Level 60
--------
Item Level: 65`)!;

  it('never calls the best mana flask base outdated, however far the character levels past it', () => {
    for (const characterLevel of [60, 70, 80]) {
      const ev = evaluateItem(ultimateMana, general, { ...DEFAULT_PRIORITIES, characterLevel });
      expect(ev.score).toBe(48);
      expect(ev.callouts.some((c) => c.title.startsWith('Outdated'))).toBe(false);
    }
  });

  it('grades a flask at its own required level when the character is below it', () => {
    const ev = evaluateItem(ultimateMana, general, { ...DEFAULT_PRIORITIES, characterLevel: 1 });
    expect(ev.score).toBe(48);
    expect(ev.benchmarkLevel).toBe(60);
  });

  it('marks a flask the character is too low level to use', () => {
    const ev = evaluateItem(ultimateMana, general, { ...DEFAULT_PRIORITIES, characterLevel: 50 });
    expect(ev.verdict).toContain('Needs Lv.60');
    expect(ev.callouts.some((c) => c.title === "Can't use yet — needs Lv.60")).toBe(true);
  });
});

describe('Jewel craft advice', () => {
  it('never suggests a Regal or Exalt for a Rare jewel below grade B', () => {
    const jewel = parsePoE2Item(`Item Class: Jewels
Rarity: Rare
Grim Shard
Sapphire
--------
Item Level: 40
--------
8% increased Spell Damage
4% increased Cast Speed`)!;
    const ev = evaluateItem(jewel, getProfileById('playstyle_ele_caster'), { ...DEFAULT_PRIORITIES, characterLevel: 40 });
    expect(ev.grade).toBe('C');
    expect(ev.verdict).not.toMatch(/Regal|Crafting/);
    expect(ev.callouts.some((c) => c.severity === 'craft')).toBe(false);
  });
});

describe('Jewel mod matching', () => {
  const profileFor = (id: string) =>
    id === 'quarterstaves only'
      ? { ...getProfileById('playstyle_ele_melee'), preferredWeapons: ['Quarterstaves'] }
      : getProfileById(id);

  it.each([
    ['12% increased Damage with Maces', 'quarterstaves only', 'low'],
    ['12% increased Damage with Maces', 'playstyle_phys_melee', 'high'],
    ['12% increased Damage with Quarterstaves', 'quarterstaves only', 'high'],
    ['15% increased Magnitude of Poison you inflict', 'playstyle_ele_caster', 'low'],
    ['15% increased Magnitude of Poison you inflict', 'playstyle_chaos_dot', 'high'],
    ['15% increased Magnitude of Bleeding you inflict', 'playstyle_ele_caster', 'low'],
    ['15% increased Magnitude of Bleeding you inflict', 'playstyle_phys_melee', 'high'],
  ])('rates "%s" for %s as %s impact', (line, profileId, impact) => {
    const jewel = parsePoE2Item(`Item Class: Jewels\nRarity: Magic\nRuby\n--------\nItem Level: 40\n--------\n${line}`)!;
    const ev = evaluateItem(jewel, profileFor(profileId), { ...DEFAULT_PRIORITIES, characterLevel: 40 });
    expect(ev.modContributions[0].impact).toBe(impact);
  });
});

describe('Roll quality', () => {
  const caster = getProfileById('playstyle_ele_caster');
  const prio = { ...DEFAULT_PRIORITIES, characterLevel: 60 };
  const jewel = (lines: string[]) =>
    parsePoE2Item(`Item Class: Jewels
Rarity: Rare
Rune Shard
Sapphire
--------
Item Level: 60
--------
${lines.join('\n')}`)!;

  // A Ctrl+Alt+C copy of three caster affixes, each rolled at `pick` of its shown range.
  const casterJewel = (pick: (min: number, max: number) => number) =>
    jewel(
      [
        ['Mystic', 'Spell Damage', 5, 15],
        ['of Enchanting', 'Cast Speed', 2, 4],
        ['of Potency', 'Critical Damage Bonus', 10, 20],
      ].flatMap(([name, stat, min, max]) => [
        `{ ${String(name).startsWith('of') ? 'Suffix' : 'Prefix'} Modifier "${name}" }`,
        `${pick(Number(min), Number(max))}(${min}-${max})% increased ${stat}`,
      ])
    );

  it('grades the same jewel mods by how well they rolled', () => {
    const min = evaluateItem(casterJewel((min) => min), caster, prio);
    const max = evaluateItem(casterJewel((_, max) => max), caster, prio);
    expect(min.grade).toBe('C');
    expect(max.grade).toBe('A');
    expect(min.modContributions[0].reason).toContain('rolled 5 of 5–15');
  });

  it('counts jewel lines as mid-roll on a plain copy, which shows no range', () => {
    const plain = (spell: number) => evaluateItem(jewel([`${spell}% increased Spell Damage`]), caster, prio);
    expect(plain(5).score).toBe(plain(15).score);
    expect(plain(5).modContributions[0].reason).toContain('copy with Ctrl+Alt+C');
  });

  it('counts a two-line desecrated affix once on a plain copy', () => {
    const ev = evaluateItem(
      jewel(['6% increased Armour (desecrated)', '7% increased Attack Damage (desecrated)']),
      getProfileById('playstyle_phys_melee'),
      prio
    );
    expect(ev.summary).toBe('1 high-impact & 0 utility match(es) out of 1 mod(s)');
    expect(ev.stats.estimatedOpenAffixes).toBe(3);
    expect(ev.modContributions[0].reason).toContain('half weight');
  });

  it('scales charm duration and charge affixes by value', () => {
    const charm = (lines: string[]) =>
      evaluateItem(
        parsePoE2Item(`Item Class: Charms
Rarity: Magic
Thawing Charm
--------
Lasts 3.00 Seconds
Consumes 40 of 40 Charges on use
--------
Requires: Level 12
--------
Item Level: 60
--------
Used when you become Frozen
Grants Immunity to Freeze${lines.length ? `\n--------\n${lines.join('\n')}` : ''}`)!,
        getProfileById('playstyle_general'),
        prio
      );
    const graded = [[], ['16% increased Duration'], ['40% increased Duration'], ['38% increased Duration', 'Gains 0.25 Charges per Second']].map(charm);
    expect(graded.map((ev) => ev.grade)).toEqual(['C', 'B', 'B', 'S']);
    expect(graded[1].score).toBeLessThan(graded[2].score);
    // A wording the table doesn't know is not scaled, whether or not the copy shows a range.
    expect(charm(['40% increased Duration', '20(20-25)% reduced Charges used']).score).toBe(
      charm(['40% increased Duration', '20% reduced Charges used']).score
    );
  });
});
