import { describe, expect, it } from 'vitest';
import { parsePoE2Item } from '../src/engine/parser';
import { evaluateItem } from '../src/engine/evaluator';
import { attachKeepForOthers } from '../src/engine/crossBuild';
import { DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';
import { BuildSetup, CharacterLoadout } from '../src/types/profile';
import { applyBuildSetup } from '../src/engine/buildSetup';
import { SAMPLE_ITEMS } from './fixtures';

const JUNK_WAND = `Item Class: Wands
Rarity: Rare
Rusty Branch
Volatile Wand
--------
Requires: Level 24, 46 Int
--------
Item Level: 26
--------
+8% to Light Radius
Reflects 4 Physical Damage to Attackers`;

const GREAT_BOW_JEWEL = `Item Class: Jewels
Rarity: Rare
Eagle Eye
Emerald
--------
Item Level: 42
--------
14% increased Bow Damage
8% increased Attack Speed with Bows
15% increased Critical Hit Chance
16% increased Evasion Rating`;

describe('Keep for Trade / Alts Cross-Build Engine', () => {
  it('flags a +2 Minion / High Spirit Sceptre as Keep for Trade / Alts when playing Physical Melee Warrior', () => {
    const sceptreRaw = SAMPLE_ITEMS.find((s) => s.id === 'sceptre_minion')!.rawText;
    const sceptre = parsePoE2Item(sceptreRaw)!;
    const warriorProfile = getProfileById('playstyle_phys_melee');

    const baseEval = evaluateItem(sceptre, warriorProfile, {
      ...DEFAULT_PRIORITIES,
      characterLevel: 35,
    });
    const enhanced = attachKeepForOthers(baseEval, {
      activeCharacterId: 'char-warrior',
      characters: [
        {
          id: 'char-warrior',
          name: 'Slam Warrior',
          poeClass: 'Warrior',
          ascendancy: 'Titan',
          profileId: 'playstyle_phys_melee',
          priorities: { ...DEFAULT_PRIORITIES, characterLevel: 35 },
          activeWeaponSet: 1,
          equipped: {},
        },
      ],
      customProfiles: [],
    });

    expect(enhanced.grade).toBe('D'); // honest for Warrior
    // Required level 26 is a leveling piece: the action comes from the keep result.
    expect(enhanced.verdict).toBe('Wrong Weapon Type — Stash for an Alt');
    expect(enhanced.keepForOthers?.headline).toContain('Good for an Alt');
    expect(enhanced.keepForOthers?.kind).toBe('trade_or_alt');
    expect(enhanced.keepForOthers?.archetypeMatches[0].profileId).toBe('playstyle_minion_army');
  });

  it("asks a character's own playstyle when the character's settings make it a different build", () => {
    const sceptre = parsePoE2Item(SAMPLE_ITEMS.find((s) => s.id === 'sceptre_minion')!.rawText)!;
    const priorities = { ...DEFAULT_PRIORITIES, characterLevel: 35 };
    const keepFor = (buildSetup: BuildSetup) => {
      const profile = applyBuildSetup(getProfileById('playstyle_minion_army'), buildSetup);
      return attachKeepForOthers(evaluateItem(sceptre, profile, priorities), {
        activeCharacterId: 'me',
        characters: [
          { id: 'me', name: 'Me', poeClass: 'Witch', ascendancy: '', profileId: profile.id, buildSetup, priorities, activeWeaponSet: 1, equipped: {} },
        ],
        customProfiles: [],
      }).keepForOthers?.archetypeMatches.map((m) => m.profileId) ?? [];
    };
    expect(keepFor({})).not.toContain('playstyle_minion_army');
    expect(keepFor({ delivery: 'spell' })).toContain('playstyle_minion_army');
  });

  it('highlights a saved Alt character with exact upgrade delta over their equipped slot', () => {
    const rareWandRaw = SAMPLE_ITEMS.find((s) => s.id === 'wand_mediocre_rare')!.rawText;
    const rareWand = parsePoE2Item(rareWandRaw)!;
    // A full leveling wand for her: +2 levels, cast speed and spell damage.
    const magicWand = parsePoE2Item(`Item Class: Wands
Rarity: Rare
Storm Twig
Attuned Wand
--------
Requires: Level 22, 42 Int
--------
Item Level: 25
--------
{ Prefix Modifier "Archmage's" (Tier: 2) — Caster, Gem }
+2 to Level of all Lightning Spell Skills
{ Prefix Modifier "Mage's" (Tier: 6) — Damage, Caster }
45% increased Spell Damage
{ Suffix Modifier "of Alacrity" (Tier: 2) — Caster, Speed }
19% increased Cast Speed`)!;

    const bowChar: CharacterLoadout = {
      id: 'char-bow',
      name: 'Bow Ranger',
      poeClass: 'Ranger',
      ascendancy: 'Deadeye',
      profileId: 'playstyle_ele_bow',
      priorities: { ...DEFAULT_PRIORITIES, characterLevel: 37 },
      activeWeaponSet: 1,
      equipped: {},
    };

    const altSorc: CharacterLoadout = {
      id: 'char-sorc',
      name: 'Frost Sorc',
      poeClass: 'Sorceress',
      ascendancy: 'Stormweaver',
      profileId: 'playstyle_ele_caster',
      priorities: { ...DEFAULT_PRIORITIES, characterLevel: 24 },
      activeWeaponSet: 1,
      equipped: { weapon1: rareWand },
    };

    const baseEval = evaluateItem(magicWand, getProfileById('playstyle_ele_bow'), bowChar.priorities);
    const enhanced = attachKeepForOthers(baseEval, {
      activeCharacterId: bowChar.id,
      characters: [bowChar, altSorc],
      customProfiles: [],
    });

    expect(enhanced.keepForOthers?.kind).toBe('alt_upgrade');
    expect(enhanced.keepForOthers?.altMatches[0].characterName).toBe('Frost Sorc');
    expect(enhanced.keepForOthers?.altMatches[0].upgradeDelta).toBeGreaterThan(15);
    expect(enhanced.verdict).toContain('Stash for Frost Sorc');
  });

  it('does not call a staff an upgrade for an alt when it pushes out their strong focus', () => {
    const wand = parsePoE2Item(SAMPLE_ITEMS.find((s) => s.id === 'wand_mediocre_rare')!.rawText)!;
    const focus = parsePoE2Item(`Item Class: Foci
Rarity: Rare
Ward Eye
Runed Focus
--------
Energy Shield: 40
--------
Requires: Level 24
--------
Item Level: 26
--------
+80 to maximum Life
+30% to Fire Resistance
+30% to Lightning Resistance`)!;
    const staff = parsePoE2Item(`Item Class: Staves
Rarity: Rare
Storm Pillar
Voltaic Staff
--------
Requires: Level 24
--------
Item Level: 26
--------
+3 to Level of all Spell Skills
80% increased Spell Damage
20% increased Cast Speed`)!;

    const bowChar: CharacterLoadout = {
      id: 'char-bow',
      name: 'Bow Ranger',
      poeClass: 'Ranger',
      ascendancy: 'Deadeye',
      profileId: 'playstyle_ele_bow',
      priorities: { ...DEFAULT_PRIORITIES, characterLevel: 30 },
      activeWeaponSet: 1,
      equipped: {},
    };
    const casterAlt: CharacterLoadout = {
      id: 'char-caster',
      name: 'Caster alt',
      poeClass: 'Sorceress',
      ascendancy: 'Stormweaver',
      profileId: 'playstyle_ele_caster',
      priorities: { ...DEFAULT_PRIORITIES, characterLevel: 26 },
      activeWeaponSet: 1,
      equipped: { weapon1: wand, offhand1: focus },
    };

    const keepAdvice = (alt: CharacterLoadout) =>
      attachKeepForOthers(evaluateItem(staff, getProfileById('playstyle_ele_bow'), bowChar.priorities), {
        activeCharacterId: bowChar.id,
        characters: [bowChar, alt],
        customProfiles: [],
      }).keepForOthers;

    expect(keepAdvice({ ...casterAlt, equipped: { weapon1: wand } })?.kind).toBe('alt_upgrade');
    expect(keepAdvice(casterAlt)?.kind).not.toBe('alt_upgrade');
  });

  it('flags a 4/4 Bow Jewel as Keep for Trade / Alts when playing Minion Witch', () => {
    const jewel = parsePoE2Item(GREAT_BOW_JEWEL)!;
    const minionProfile = getProfileById('playstyle_minion_army');

    const baseEval = evaluateItem(jewel, minionProfile, { ...DEFAULT_PRIORITIES, characterLevel: 42 });
    const enhanced = attachKeepForOthers(baseEval, {
      activeCharacterId: 'char-witch',
      characters: [],
      customProfiles: [],
    });

    expect(enhanced.grade).toBe('D');
    expect(enhanced.keepForOthers?.kind).toBe('trade_or_alt');
    expect(
      enhanced.keepForOthers?.archetypeMatches.some((m) => m.profileId === 'playstyle_ele_bow')
    ).toBe(true);
  });

  it('never triggers false alarms on ordinary junk items', () => {
    const junk = parsePoE2Item(JUNK_WAND)!;
    const warrior = getProfileById('playstyle_phys_melee');

    const baseEval = evaluateItem(junk, warrior, { ...DEFAULT_PRIORITIES, characterLevel: 26 });
    const enhanced = attachKeepForOthers(baseEval, {
      activeCharacterId: 'char-warrior',
      characters: [],
      customProfiles: [],
    });

    expect(enhanced.keepForOthers).toBeUndefined();
    expect(enhanced.verdict).toBe('Wrong Weapon Type for This Playstyle');
  });

  it('does not add noisy Trade/Alt banners when the item is already A/S-tier for your active build', () => {
    const sceptreRaw = SAMPLE_ITEMS.find((s) => s.id === 'sceptre_minion')!.rawText;
    const sceptre = parsePoE2Item(sceptreRaw)!;
    const minionProfile = getProfileById('playstyle_minion_army');

    const baseEval = evaluateItem(sceptre, minionProfile, { ...DEFAULT_PRIORITIES, characterLevel: 26 });
    const enhanced = attachKeepForOthers(baseEval, {
      activeCharacterId: 'char-witch',
      characters: [],
      customProfiles: [],
    });

    expect(enhanced.grade === 'S' || enhanced.grade === 'A').toBe(true);
    expect(enhanced.keepForOthers).toBeUndefined();
  });

  it('flags a +3 Melee / 2-socket Magic 2H Mace as Keep for Trade / Alts when playing Elemental Bow', () => {
    const mace = parsePoE2Item(`Item Class: Two Hand Maces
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
+3(2) to Level of all Melee Skills`)!;

    const bowProfile = getProfileById('playstyle_ele_bow');
    const baseEval = evaluateItem(
      mace,
      bowProfile,
      { ...DEFAULT_PRIORITIES, characterLevel: 37 },
      'Deadeye'
    );
    const enhanced = attachKeepForOthers(baseEval, {
      activeCharacterId: 'char-deadeye',
      characters: [],
      customProfiles: [],
    });

    expect(enhanced.grade).toBe('D');
    expect(enhanced.incompatibleReason).toBeDefined();
    expect(enhanced.keepForOthers).toBeDefined();
    expect(enhanced.keepForOthers!.kind).toBe('trade_or_alt');
    expect(enhanced.keepForOthers!.archetypeMatches.some((m) => m.profileId === 'playstyle_phys_melee')).toBe(true);
    expect(enhanced.verdict).toBe('Wrong Weapon Type — Stash for an Alt');
  });
});
