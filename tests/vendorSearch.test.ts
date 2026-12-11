import { describe, expect, it } from 'vitest';
import { BUILTIN_PROFILES, DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';
import { applyBuildFocus } from '../src/engine/ascendancies';
import { applyBuildSetup } from '../src/engine/buildSetup';
import { SEARCH_BOX_LIMIT, buildVendorSearch } from '../src/engine/vendorSearch';

/** The game matches the search against each line of the item text, ignoring case. */
const highlights = (search: string, line: string) => new RegExp(search.slice(1, -1), 'i').test(line);

// Lines every item of a kind has: matching them would highlight everything.
const SHARED_LINES = [
  'Physical Damage: 12-20',
  'Elemental Damage: 5-10 (augmented)',
  'Critical Hit Chance: 5.00%',
  'Attacks per Second: 1.20',
  'Armour: 120',
  'Evasion Rating: 80',
  'Energy Shield: 30',
  'Requires: Level 33, 52 Str',
  'Item Class: Body Armours',
  'Grants Skill: Level 3 Spark',
  '{ Prefix Modifier "Heavy" (Tier: 3) — Damage, Physical, Attack }',
  '{ Suffix Modifier "of the Whelpling" (Tier: 8) — Elemental, Fire, Resistance }',
  '{ Prefix Modifier "Leader\'s" (Tier: 2) — Minion, Speed }',
];

describe('vendor search', () => {
  it.each(BUILTIN_PROFILES.map((p) => [p.id, p] as const))(
    '%s: fits the search box and highlights its stats, not the lines every item has',
    (_, profile) => {
      const { search, stats } = buildVendorSearch(profile, profile.weights, DEFAULT_PRIORITIES);
      expect(search.length).toBeLessThanOrEqual(SEARCH_BOX_LIMIT);
      expect(search).toMatch(/^"[^"]+"$/);
      expect(stats.length).toBeGreaterThan(2);
      expect(highlights(search, '+45 to maximum Life')).toBe(stats.includes('Life'));
      for (const line of SHARED_LINES) expect(highlights(search, line), line).toBe(false);
    }
  );

  it.each([
    // The search box reads the advanced text, rolls and ranges included.
    ['Physical DPS', 'playstyle_phys_melee', ['Adds 2(2-3) to 6(4-6) Physical Damage to Attacks', '40% increased Physical Damage'], []],
    ['Elemental DPS', 'playstyle_ele_bow', ['Adds 2 to 30 Lightning Damage', 'Adds 4(3-4) to 8(5-8) Cold damage to Attacks'], []],
    ['Spell Damage', 'playstyle_ele_caster', ['50% increased Spell Damage', '30% increased Fire Damage', '25% more Lightning Damage', '30% increased Cold Damage (rune)'], ['40% increased Physical Damage', '25% increased Elemental Damage with Attacks']],
    ['+Skill Levels', 'playstyle_ele_caster', ['+2 to Level of all Spell Skills', '+3 to Level of all Lightning Spell Skills', '+1 to Level of all Fire Skills', '+1 to Level of all Skills'], ['+1 to Level of all Melee Skills']],
    ['+Skill Levels', 'playstyle_chaos_dot', ['+2 to Level of all Chaos Spell Skills', '+2 to Level of all Spell Skills'], ['+2 to Level of all Fire Spell Skills']],
    ['Crit', 'playstyle_crit_skirmisher', ['+1.5% to Critical Hit Chance', '30% increased Critical Damage Bonus'], ['30% increased Critical Spell Damage Bonus']],
    ['+Skill Levels', 'playstyle_phys_melee', ['+1 to Level of all Melee Skills', '+1 to Level of all Attack Skills'], ['+2 to Level of all Spell Skills']],
    ['Minion Damage', 'playstyle_minion_army', ['Minions deal 30% increased Damage', '+2 to Level of all Minion Skills', '+40 to Spirit', '20% increased Spirit'], ['Grants Skill: Level 5 Cast on Minion Death']],
    ['Elemental Res', 'playstyle_phys_melee', ['+20% to Fire Resistance', '+10% to Cold and Lightning Resistances', '+8% to all Elemental Resistances'], ['Adds 3 to 5 Fire Damage']],
    ['Movement Speed', 'playstyle_general', ['25% increased Movement Speed'], []],
    ['Life', 'playstyle_general', ['+45 to maximum Life', '8% increased maximum Life'], ['Recovers 70 Life over 3 Seconds']],
  ] as const)('highlights %s lines for %s', (stat, id, yes, no) => {
    const profile = getProfileById(id);
    const { search, stats } = buildVendorSearch(profile, profile.weights, DEFAULT_PRIORITIES);
    expect(stats).toContain(stat);
    for (const line of yes) expect(highlights(search, line), line).toBe(true);
    for (const line of no) expect(highlights(search, line), line).toBe(false);
  });

  it('includes a "Need right now" resistance the playstyle weighs low, and a build focus stat', () => {
    const caster = getProfileById('playstyle_ele_caster');
    const weights = { ...applyBuildFocus(caster.weights, ['lifeRecovery']), elementalRes: 0.3 };
    const { search, stats } = buildVendorSearch(caster, weights, { ...DEFAULT_PRIORITIES, needColdRes: true });
    expect(stats).toContain('Cold Res');
    expect(highlights(search, '+15% to Cold Resistance')).toBe(true);
    expect(highlights(search, '+10% to Fire and Cold Resistances')).toBe(true);
    expect(highlights(search, '+8% to all Elemental Resistances')).toBe(true);
    expect(highlights(search, '+15% to Fire Resistance')).toBe(false);
    expect(stats).toContain('Life Recovery');
    expect(highlights(search, 'Regenerate 1.5 Life per second')).toBe(true);
    // The scoring counts leech and on-hit gains for attacks only.
    expect(highlights(search, 'Leeches 5% of Physical Attack Damage as Life')).toBe(false);
    expect(highlights(search, 'Gain 4 Life per Enemy Hit with Attacks')).toBe(false);
  });

  it('takes Spell Physical Damage for a physical caster, and the Extra Life/Def toggle into account', () => {
    const caster = applyBuildSetup(getProfileById('playstyle_ele_caster'), { damageType: 'physical' });
    expect(highlights(buildVendorSearch(caster, caster.weights, DEFAULT_PRIORITIES).search, '60% increased Spell Physical Damage')).toBe(true);
    const weights = { ...caster.weights, life: 0.2 };
    expect(buildVendorSearch(caster, weights, DEFAULT_PRIORITIES).stats).not.toContain('Life');
    expect(buildVendorSearch(caster, weights, { ...DEFAULT_PRIORITIES, prioritizeSurvivability: true }).stats).toContain('Life');
  });
});
