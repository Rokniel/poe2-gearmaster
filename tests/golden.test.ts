/**
 * Golden regression suite: real-format PoE 2 clipboard pastes (tests/golden/*.txt) covering every
 * weapon family, offhand, armour and jewellery slot, flasks, charms, jewels, uniques and edge cases,
 * from Act 1 to endgame.
 *
 * Each paste has a reviewed grade for the playstyle and level it would drop for. A grade change
 * here is a calibration change: review it, then update the table in the same commit.
 * The second half checks invariants that must hold for every paste and every same-slot pair.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { parsePoE2Item } from '../src/engine/parser';
import { comparisonLevel, evaluateItem } from '../src/engine/evaluator';
import { compareEvaluations } from '../src/engine/comparator';
import { attachKeepForOthers } from '../src/engine/crossBuild';
import { buildCraftPlan, createCraftStep } from '../src/engine/crafting';
import { resolvePinTargetSlot } from '../src/engine/slots';
import { DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';
import { Grade, ParsedItem, UpgradeVerdict } from '../src/types/item';
import { CharacterLoadout } from '../src/types/profile';

interface GoldenCase {
  file: string;
  profile: string;
  level: number;
  itemClass: string;
  slot: ParsedItem['slot'];
  grade: Grade;
  twoHanded?: boolean;
}

const CASES: GoldenCase[] = [
  // Weapons
  { file: 'weapon_two_hand_mace_normal_act1', profile: 'playstyle_phys_melee', level: 7, itemClass: 'Two Hand Maces', slot: 'weapon', twoHanded: true, grade: 'D' },
  { file: 'weapon_dagger_magic_act1', profile: 'playstyle_crit_skirmisher', level: 6, itemClass: 'Daggers', slot: 'weapon', grade: 'C' },
  { file: 'weapon_one_hand_mace_rare_act2', profile: 'playstyle_phys_melee', level: 14, itemClass: 'One Hand Maces', slot: 'weapon', grade: 'D' },
  { file: 'weapon_quarterstaff_rare_act2', profile: 'playstyle_ele_melee', level: 18, itemClass: 'Quarterstaves', slot: 'weapon', twoHanded: true, grade: 'B' },
  { file: 'weapon_claw_rare_act3', profile: 'playstyle_crit_skirmisher', level: 22, itemClass: 'Claws', slot: 'weapon', grade: 'D' },
  { file: 'weapon_sceptre_minion_magic_act3', profile: 'playstyle_minion_army', level: 22, itemClass: 'Sceptres', slot: 'weapon', grade: 'B' },
  { file: 'weapon_trap_rare_act3', profile: 'playstyle_trap_hazard', level: 28, itemClass: 'Traps', slot: 'weapon', twoHanded: true, grade: 'A' },
  { file: 'weapon_two_hand_axe_rare_act3', profile: 'playstyle_phys_melee', level: 29, itemClass: 'Two Hand Axes', slot: 'weapon', twoHanded: true, grade: 'C' },
  { file: 'weapon_staff_rare_act3', profile: 'playstyle_ele_caster', level: 31, itemClass: 'Staves', slot: 'weapon', twoHanded: true, grade: 'B' },
  { file: 'weapon_spear_rare_act4', profile: 'playstyle_ele_melee', level: 33, itemClass: 'Spears', slot: 'weapon', grade: 'C' },
  { file: 'weapon_one_hand_sword_rare_act4', profile: 'playstyle_crit_skirmisher', level: 36, itemClass: 'One Hand Swords', slot: 'weapon', grade: 'D' },
  { file: 'weapon_crossbow_rare_act4', profile: 'playstyle_phys_poison_ranged', level: 38, itemClass: 'Crossbows', slot: 'weapon', twoHanded: true, grade: 'C' },
  // Chaos damage on a chaos caster's wand counts like elemental damage on an elemental one.
  { file: 'weapon_wand_chaos_rare_act4', profile: 'playstyle_chaos_dot', level: 40, itemClass: 'Wands', slot: 'weapon', grade: 'A' },
  { file: 'weapon_flail_rare_act5', profile: 'playstyle_ele_melee', level: 43, itemClass: 'Flails', slot: 'weapon', grade: 'D' },
  { file: 'weapon_bow_rare_act5', profile: 'playstyle_ele_bow', level: 46, itemClass: 'Bows', slot: 'weapon', twoHanded: true, grade: 'B' },
  { file: 'weapon_wand_rare_act6', profile: 'playstyle_ele_caster', level: 54, itemClass: 'Wands', slot: 'weapon', grade: 'A' },
  { file: 'weapon_two_hand_sword_rare_maps', profile: 'playstyle_phys_melee', level: 68, itemClass: 'Two Hand Swords', slot: 'weapon', twoHanded: true, grade: 'B' },
  // Endgame weapons for a level-90 character: a good crafted weapon grades A, mirror-tier S, and a
  // weak one that would pass at level 80 drops to D. Provisional: built from typical 0.4-0.5 endgame
  // numbers, to recalibrate against real 1.0 items.
  { file: 'weapon_two_hand_mace_rare_endgame', profile: 'playstyle_phys_melee', level: 90, itemClass: 'Two Hand Maces', slot: 'weapon', twoHanded: true, grade: 'A' },
  { file: 'weapon_two_hand_mace_rare_endgame_weak', profile: 'playstyle_phys_melee', level: 90, itemClass: 'Two Hand Maces', slot: 'weapon', twoHanded: true, grade: 'D' },
  { file: 'weapon_quarterstaff_rare_endgame', profile: 'playstyle_ele_melee', level: 90, itemClass: 'Quarterstaves', slot: 'weapon', twoHanded: true, grade: 'A' },
  { file: 'weapon_bow_rare_endgame_mirror', profile: 'playstyle_ele_bow', level: 90, itemClass: 'Bows', slot: 'weapon', twoHanded: true, grade: 'S' },
  { file: 'weapon_wand_rare_endgame_mirror', profile: 'playstyle_ele_caster', level: 90, itemClass: 'Wands', slot: 'weapon', grade: 'S' },
  { file: 'weapon_wand_rare_endgame_weak', profile: 'playstyle_ele_caster', level: 90, itemClass: 'Wands', slot: 'weapon', grade: 'D' },
  { file: 'weapon_sceptre_rare_endgame', profile: 'playstyle_minion_army', level: 90, itemClass: 'Sceptres', slot: 'weapon', grade: 'S' },
  // Offhands
  { file: 'offhand_buckler_magic_act2', profile: 'playstyle_crit_skirmisher', level: 13, itemClass: 'Bucklers', slot: 'offhand', grade: 'C' },
  { file: 'offhand_quiver_magic_act2', profile: 'playstyle_ele_bow', level: 15, itemClass: 'Quivers', slot: 'offhand', grade: 'C' },
  { file: 'offhand_focus_rare_act3', profile: 'playstyle_ele_caster', level: 26, itemClass: 'Foci', slot: 'offhand', grade: 'B' },
  { file: 'offhand_shield_rare_act4', profile: 'playstyle_phys_melee', level: 35, itemClass: 'Shields', slot: 'offhand', grade: 'S' },
  // Armour
  { file: 'armour_helmet_rare_act3', profile: 'playstyle_phys_melee', level: 29, itemClass: 'Helmets', slot: 'helmet', grade: 'A' },
  { file: 'armour_boots_speed_rare_act4', profile: 'playstyle_ele_bow', level: 38, itemClass: 'Boots', slot: 'boots', grade: 'S' },
  { file: 'armour_boots_no_speed_rare_act4', profile: 'playstyle_phys_melee', level: 38, itemClass: 'Boots', slot: 'boots', grade: 'B' },
  { file: 'armour_gloves_rare_act5', profile: 'playstyle_phys_melee', level: 45, itemClass: 'Gloves', slot: 'gloves', grade: 'B' },
  { file: 'armour_body_es_rare_maps', profile: 'playstyle_ele_caster', level: 70, itemClass: 'Body Armours', slot: 'body', grade: 'B' },
  // Jewellery
  { file: 'jewellery_belt_rare_act3', profile: 'playstyle_phys_melee', level: 24, itemClass: 'Belts', slot: 'belt', grade: 'B' },
  { file: 'jewellery_ring_rare_act4', profile: 'playstyle_phys_melee', level: 34, itemClass: 'Rings', slot: 'ring', grade: 'A' },
  { file: 'jewellery_amulet_rare_act5', profile: 'playstyle_ele_caster', level: 42, itemClass: 'Amulets', slot: 'amulet', grade: 'B' },
  // Flasks, charms, jewels
  { file: 'flask_mana_normal_act2', profile: 'playstyle_ele_caster', level: 12, itemClass: 'Mana Flasks', slot: 'flask', grade: 'C' },
  { file: 'flask_life_magic_act4', profile: 'playstyle_general', level: 32, itemClass: 'Life Flasks', slot: 'flask', grade: 'A' },
  { file: 'charm_thawing_magic_act3', profile: 'playstyle_general', level: 24, itemClass: 'Charms', slot: 'charm', grade: 'B' },
  // A, not S: a plain copy shows no roll ranges and 1.0 has no published jewel range table, so
  // every line counts as mid-roll. Two Handed attack speed is a legacy (pre-1.0) jewel mod,
  // graded as it is.
  { file: 'jewel_ruby_rare_act6', profile: 'playstyle_phys_melee', level: 58, itemClass: 'Jewels', slot: 'jewel', grade: 'A' },
  // Uniques
  { file: 'unique_wanderlust', profile: 'playstyle_general', level: 15, itemClass: 'Boots', slot: 'boots', grade: 'S' },
  { file: 'unique_unknown_ring', profile: 'playstyle_crit_skirmisher', level: 30, itemClass: 'Rings', slot: 'ring', grade: 'D' },
  // Edge cases
  { file: 'edge_advanced_copy_gloves', profile: 'playstyle_phys_melee', level: 35, itemClass: 'Gloves', slot: 'gloves', grade: 'B' },
  { file: 'edge_rune_socketed_body', profile: 'playstyle_phys_melee', level: 30, itemClass: 'Body Armours', slot: 'body', grade: 'A' },
  { file: 'edge_corrupted_helmet_socket', profile: 'playstyle_phys_melee', level: 24, itemClass: 'Helmets', slot: 'helmet', grade: 'A' },
  { file: 'edge_mirrored_amulet', profile: 'playstyle_phys_melee', level: 33, itemClass: 'Amulets', slot: 'amulet', grade: 'A' },
  { file: 'edge_unmet_requirements_bow', profile: 'playstyle_ele_bow', level: 40, itemClass: 'Bows', slot: 'weapon', twoHanded: true, grade: 'D' },
  { file: 'edge_unidentified_rare', profile: 'playstyle_general', level: 23, itemClass: 'Gloves', slot: 'gloves', grade: '—' },
  { file: 'edge_currency', profile: 'playstyle_general', level: 30, itemClass: 'Stackable Currency', slot: 'other', grade: '—' },
  { file: 'edge_skill_gem', profile: 'playstyle_general', level: 30, itemClass: 'Skill Gems', slot: 'other', grade: '—' },
];

const read = (file: string): ParsedItem => {
  const item = parsePoE2Item(readFileSync(`tests/golden/${file}.txt`, 'utf8'));
  if (!item) throw new Error(`${file} did not parse`);
  return item;
};
const prioAt = (level: number) => ({ ...DEFAULT_PRIORITIES, characterLevel: level });
const evaluate = (c: GoldenCase, item = read(c.file)) => evaluateItem(item, getProfileById(c.profile), prioAt(c.level));

describe('Golden pastes', () => {
  it.each(CASES)('$file reads as $itemClass and grades $grade for its playstyle', (c) => {
    const item = read(c.file);
    expect(item.itemClass).toBe(c.itemClass);
    expect(item.slot).toBe(c.slot);
    expect(item.isTwoHanded).toBe(c.twoHanded ?? false);
    expect(evaluate(c, item).grade).toBe(c.grade);
  });

  it('judges weapons against endgame weapons from level 80 to 90, and other gear against level 80', () => {
    const at = (file: string, profile: string, level: number) =>
      evaluateItem(read(file), getProfileById(profile), prioAt(level)).score;
    const weakMace = [80, 85, 90].map((l) => at('weapon_two_hand_mace_rare_endgame_weak', 'playstyle_phys_melee', l));
    expect(weakMace[0]).toBeGreaterThan(weakMace[1]);
    expect(weakMace[1]).toBeGreaterThan(weakMace[2]);
    const weakWand = [80, 85, 90].map((l) => at('weapon_wand_rare_endgame_weak', 'playstyle_ele_caster', l));
    expect(weakWand[0]).toBeGreaterThan(weakWand[1]);
    expect(weakWand[1]).toBeGreaterThan(weakWand[2]);
    expect(at('armour_body_es_rare_maps', 'playstyle_ele_caster', 90)).toBe(at('armour_body_es_rare_maps', 'playstyle_ele_caster', 80));
  });

  it('keeps fractured and desecrated mods from an advanced copy, with exact open affixes', () => {
    const gloves = read('edge_advanced_copy_gloves');
    expect(gloves.mods.map((m) => m.kind)).toEqual(['fractured', 'desecrated', 'explicit']);
    const ev = evaluate(CASES.find((c) => c.file === 'edge_advanced_copy_gloves')!, gloves);
    expect([ev.stats.openPrefixes, ev.stats.openSuffixes]).toEqual([2, 1]);
  });

  it('names every requirement the character does not meet', () => {
    const ev = evaluate(CASES.find((c) => c.file === 'edge_unmet_requirements_bow')!);
    expect(ev.verdict).toContain('Needs Lv.42, 79 Dex');
  });
});

describe('Golden invariants', () => {
  const graded = CASES.filter((c) => c.grade !== '—');
  const POSITIVE: UpgradeVerdict[] = ['Strong Upgrade', 'Upgrade', 'Craft Potential'];

  it('gives ungraded items no grade, keep flag, craft plan or equipped slot', () => {
    for (const c of CASES.filter((c) => c.grade === '—')) {
      const item = read(c.file);
      const ev = attachKeepForOthers(evaluate(c, item), {
        activeCharacterId: 'main',
        characters: [],
        customProfiles: [],
      });
      expect(ev.assessment, c.file).toBeDefined();
      expect(ev.keepForOthers, c.file).toBeUndefined();
      const plan = buildCraftPlan([createCraftStep(item, ev)], getProfileById(c.profile), prioAt(c.level));
      expect(plan.suggestions.some((s) => /Orb of (Transmutation|Augmentation)|Regal|Exalted|Essence/.test(s.currency)), c.file).toBe(false);
      expect(resolvePinTargetSlot(item, 1, {}), c.file).toBeNull();
    }
  });

  it('scores every paste the same way twice, within 0–100', () => {
    for (const c of graded) {
      const a = evaluate(c);
      const b = evaluate(c);
      expect(a.score, c.file).toBe(b.score);
      expect(a.score, c.file).toBeGreaterThanOrEqual(0);
      expect(a.score, c.file).toBeLessThanOrEqual(100);
    }
  });

  it('splits every gear score into parts that add up to it', () => {
    for (const c of graded.filter((c) => !['flask', 'charm', 'jewel'].includes(c.slot))) {
      const ev = evaluate(c);
      if (ev.item.rarity === 'Unique') continue; // curated uniques adjust the score after scoring
      const sum = Object.values(ev.scoreParts ?? {}).reduce((s, v) => s + (v ?? 0), 0);
      const rounded = Math.round(Math.min(100, Math.max(0, sum)));
      // Boots without Movement Speed are capped after scoring.
      expect([rounded, Math.min(rounded, 67)], c.file).toContain(ev.score);
    }
  });

  it('never plans an Exalted Orb above the grade, or any orb on an item that cannot change', () => {
    for (const c of graded) {
      const item = read(c.file);
      const ev = evaluate(c, item);
      const plan = buildCraftPlan([createCraftStep(item, ev)], getProfileById(c.profile), prioAt(c.level));
      const recommended = plan.suggestions.filter((s) => s.role === 'recommended').map((s) => s.currency);
      if (recommended.includes('Exalted Orb')) expect(['S', 'A', 'B'], c.file).toContain(ev.grade);
      if (item.corrupted || item.mirrored || item.sanctified) {
        expect(plan.suggestions.every((s) => s.currency.startsWith('Runes')), c.file).toBe(true);
      }
      if (item.rarity === 'Normal') expect(plan.suggestions.some((s) => s.currency.includes('Essence')), c.file).toBe(false);
    }
  });

  it('never pairs a keep flag with vendor advice', () => {
    const alts: CharacterLoadout[] = graded.map((c, i) => ({
      id: `alt-${i}`,
      name: `Alt ${i}`,
      poeClass: 'Any',
      ascendancy: '',
      profileId: c.profile,
      priorities: prioAt(c.level),
      activeWeaponSet: 1,
      equipped: {},
    }));
    const main: CharacterLoadout = { ...alts[0], id: 'main', profileId: 'playstyle_general' };
    for (const c of graded) {
      const ev = attachKeepForOthers(evaluate({ ...c, profile: 'playstyle_ele_caster' }), {
        activeCharacterId: main.id,
        characters: [main, ...alts],
        customProfiles: [],
      });
      if (ev.keepForOthers) expect(ev.verdict, c.file).not.toMatch(/vendor/i);
    }
  });

  describe('same-slot comparisons', () => {
    const pairs: [GoldenCase, GoldenCase][] = [];
    for (const a of graded) {
      for (const b of graded) {
        if (a.file < b.file && a.slot === b.slot && !['flask', 'charm', 'jewel'].includes(a.slot)) pairs.push([a, b]);
      }
    }

    const compareAs = (owner: GoldenCase, eq: ParsedItem, ca: ParsedItem) => {
      const profile = getProfileById(owner.profile);
      const prio = prioAt(owner.level);
      const opts = { benchmarkLevel: comparisonLevel(eq, ca, owner.level) };
      return compareEvaluations(
        evaluateItem(eq, profile, prio, undefined, undefined, opts),
        evaluateItem(ca, profile, prio, undefined, undefined, opts),
        profile,
        prio
      );
    };

    it('scores a swap as the exact opposite of the swap back', () => {
      for (const [a, b] of pairs) {
        const [ia, ib] = [read(a.file), read(b.file)];
        const there = compareAs(a, ia, ib).scoreDelta;
        const back = compareAs(a, ib, ia).scoreDelta;
        expect(there + back, `${a.file} vs ${b.file}`).toBe(0);
      }
    });

    it('never calls a swap an upgrade while warning about a major loss', () => {
      for (const [a, b] of pairs) {
        for (const [eq, ca] of [[a, b], [b, a]] as const) {
          const cmp = compareAs(a, read(eq.file), read(ca.file));
          const label = `${eq.file} -> ${ca.file}`;
          if (POSITIVE.includes(cmp.verdict)) {
            expect(cmp.cappedBy, label).toBeUndefined();
            expect(cmp.warnings.join(' '), label).not.toMatch(/Significant resistance drop|Slower boots \(−([1-9]\d)%/);
          }
          if (cmp.verdict === 'Trade-off') expect(cmp.headline, label).toContain(cmp.cappedBy!);
        }
      }
    });

    it('gives every close call a lean, never leaning swap toward a lower score', () => {
      for (const [a, b] of pairs) {
        for (const [eq, ca] of [[a, b], [b, a]] as const) {
          const cmp = compareAs(a, read(eq.file), read(ca.file));
          const label = `${eq.file} -> ${ca.file}`;
          expect(cmp.lean !== undefined, label).toBe(cmp.verdict === 'Sidegrade / Situational');
          if (cmp.lean === 'swap') expect(cmp.scoreDelta, label).toBeGreaterThanOrEqual(0);
        }
      }
    });
  });
});
