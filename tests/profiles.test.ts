import { describe, expect, it } from 'vitest';
import { BUILTIN_PROFILES, DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';
import {
  exportProfileToString,
  importProfileFromString,
  PROFILE_CODE_PREFIX,
} from '../src/engine/profileCodec';
import { ASCENDANCY_MODIFIERS, describePlaystyleValues, getDefaultOverrideForAscendancy } from '../src/engine/ascendancies';
import { parsePoE2Item } from '../src/engine/parser';
import { evaluateItem, getRelevantSkillLevels, isItemCompatibleWithProfile } from '../src/engine/evaluator';
import { calculateDerivedStats } from '../src/engine/calculator';
import { applyBuildSetup, damageTypeOf, deliveryOf, withPlaystyle } from '../src/engine/buildSetup';
import { BuildProfile, CharacterLoadout } from '../src/types/profile';
import {
  ALL_WEAPON_CLASSES,
  formatClassIdentity,
  getAscendanciesForClass,
} from '../src/engine/classes';

describe('Decoupled Profiles, Class/Ascendancy, and Export/Import Codec', () => {
  it('round-trips a custom BuildProfile cleanly through POE2GM1 export/import strings', () => {
    const base = getProfileById('playstyle_hybrid_bow_melee');
    const custom = {
      ...base,
      name: 'Deadeye Bow + Quarterstaff Swap',
      description: 'Bow for clear, Quarterstaff for stun/bosses',
      suggestedClass: 'Ranger' as const,
      suggestedAscendancy: 'Deadeye',
      isCustom: true,
    };

    const code = exportProfileToString(custom);
    expect(code.startsWith(PROFILE_CODE_PREFIX)).toBe(true);
    expect(code).not.toMatch(/[+/=\s]/); // URL & copy-paste safe

    const decoded = importProfileFromString(code);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    expect(decoded.profile.name).toBe('Deadeye Bow + Quarterstaff Swap');
    expect(decoded.profile.preferredWeapons).toEqual(custom.preferredWeapons);
    expect(decoded.profile.skillTags).toEqual(['projectile', 'melee']);
    expect(decoded.profile.suggestedClass).toBe('Ranger');
    expect(decoded.profile.suggestedAscendancy).toBe('Deadeye');
    expect(decoded.profile.weights.eDps).toBe(custom.weights.eDps);
    expect(decoded.profile.isCustom).toBe(true);
  });

  it.each(Object.keys(ASCENDANCY_MODIFIERS))('round-trips the built-in %s modifiers unchanged', (ascendancy) => {
    const profile = { ...getProfileById('playstyle_ele_caster'), suggestedAscendancy: ascendancy };
    const override = getDefaultOverrideForAscendancy(ascendancy);
    const decoded = importProfileFromString(exportProfileToString(profile, override));
    expect(decoded.ok && decoded.ascendancyOverride).toEqual(override);
  });

  it('rejects invalid or truncated import strings with helpful error messages', () => {
    const badPrefix = importProfileFromString('NOT_A_CODE');
    expect(badPrefix.ok).toBe(false);

    const badB64 = importProfileFromString('POE2GM1:%%%notbase64%%%');
    expect(badB64.ok).toBe(false);
  });

  it.each([
    ['Bows', 'Recurve Bow', 'Projectile'],
    ['Quarterstaves', 'Long Quarterstaff', 'Melee'],
  ])('accepts %s under Hybrid Bow + Melee and counts its skill levels', (itemClass, base, skills) => {
    const item = parsePoE2Item(`Item Class: ${itemClass}
Rarity: Rare
Oblivion Mast
${base}
--------
Physical Damage: 9-18
Critical Hit Chance: 5.00%
Attacks per Second: 1.40
--------
Requires: Level 4
--------
Item Level: 7
--------
+2 to Level of all ${skills} Skills`)!;
    const ev = evaluateItem(item, getProfileById('playstyle_hybrid_bow_melee'), { ...DEFAULT_PRIORITIES, characterLevel: 6 });

    expect(ev.incompatibleReason).toBeUndefined();
    expect(ev.modContributions.find((m) => m.text.includes(`${skills} Skills`))?.impact).toBe('high');
  });

  it('provides ascendancy lists per class and formats identity cleanly', () => {
    expect(getAscendanciesForClass('Ranger')).toContain('Deadeye');
    expect(getAscendanciesForClass('Any')).toEqual([]);
    expect(formatClassIdentity('Ranger', 'Deadeye')).toBe('Ranger (Deadeye)');
    expect(formatClassIdentity('Monk', '')).toBe('Monk');
    expect(formatClassIdentity('Any', '')).toBe('');
    expect(BUILTIN_PROFILES.length).toBeGreaterThanOrEqual(9);
  });

  it('offers every weapon class a built-in playstyle uses in the profile editor', () => {
    const used = new Set(BUILTIN_PROFILES.flatMap((p) => p.preferredWeapons));
    for (const weaponClass of used) expect(ALL_WEAPON_CLASSES).toContain(weaponClass);
  });
});

describe('Ascendancy names', () => {
  it('offers the spellings of the official 1.0.0 patch notes', () => {
    expect(getAscendanciesForClass('Mercenary')).toContain('Witch Hunter');
    expect(getAscendanciesForClass('Duelist')).toEqual(['Knight', 'Master at Arms']);
  });

});

const druid = (): CharacterLoadout => ({
  id: 'me',
  name: 'Me',
  poeClass: 'Druid',
  ascendancy: '',
  profileId: 'playstyle_hybrid_caster',
  priorities: DEFAULT_PRIORITIES,
  activeWeaponSet: 1,
  equipped: {},
});

describe('Build setup', () => {
  const lines = (...l: string[]) => l.join('\n');
  // A werewolf's endgame weapon: physical melee attacks with a Talisman.
  const talisman = parsePoE2Item(
    lines(
      'Item Class: Talismans', 'Rarity: Rare', 'Maji Talisman', 'Wolf Talisman', '--------',
      'Physical Damage: 61-114', 'Critical Hit Chance: 8.00%', 'Attacks per Second: 1.25', '--------',
      'Requires: Level 79, 100 Str, 67 Int', '--------', 'Item Level: 81', '--------',
      'Adds 95 to 140 Cold Damage', 'Adds 30 to 55 Physical Damage', '160% increased Physical Damage',
      '+4 to Level of all Melee Skills', '15% increased Attack Speed'
    )
  )!;
  const attackRing = parsePoE2Item(
    lines(
      'Item Class: Rings', 'Rarity: Rare', 'Wolf Band', 'Ruby Ring', '--------', 'Requires: Level 60', '--------',
      'Item Level: 70', '--------', 'Adds 12 to 22 Physical Damage to Attacks', '+60 to maximum Life'
    )
  )!;
  const prio = { ...DEFAULT_PRIORITIES, characterLevel: 80 };
  const melee = getProfileById('playstyle_phys_melee');
  const shapeshift = getProfileById('playstyle_hybrid_caster');

  it('keeps a playstyle unchanged when its settings are left as they are', () => {
    for (const p of BUILTIN_PROFILES) {
      expect(applyBuildSetup(p, {}), p.id).toBe(p);
      expect(applyBuildSetup(p, { delivery: deliveryOf(p), damageType: damageTypeOf(p) }), p.id).toBe(p);
      expect(applyBuildSetup(p, { weapons: [...p.preferredWeapons].reverse() }), p.id).toBe(p);
    }
  });

  it("accepts the character's chosen weapon instead of the playstyle's", () => {
    expect(evaluateItem(talisman, melee, prio).incompatibleReason).toBeDefined();
    const werewolf = applyBuildSetup(melee, { weapons: ['Talismans'] });
    const ev = evaluateItem(talisman, werewolf, prio);
    expect(ev.incompatibleReason).toBeUndefined();
    expect(ev.score).toBeGreaterThan(evaluateItem(talisman, melee, prio).score);
    // Only the chosen weapon fits now.
    expect(isItemCompatibleWithProfile({ ...talisman, itemClass: 'Two Hand Maces' }, werewolf).compatible).toBe(false);
  });

  it('scores attack gear for attack and hybrid builds, never for spell or minion builds', () => {
    const damage = (p: BuildProfile) => evaluateItem(attackRing, p, prio).scoreParts?.damage ?? 0;
    expect(damage(shapeshift)).toBeGreaterThan(0);
    expect(damage(getProfileById('playstyle_ele_caster'))).toBe(0);
    expect(damage(applyBuildSetup(melee, { delivery: 'spell' }))).toBe(0);
    expect(damage(applyBuildSetup(getProfileById('playstyle_ele_caster'), { delivery: 'attack' }))).toBeGreaterThan(0);
  });

  it('values what the chosen delivery and damage type scale', () => {
    const werewolf = applyBuildSetup(shapeshift, { weapons: ['Talismans'], delivery: 'attack', damageType: 'physical' });
    expect(describePlaystyleValues(shapeshift.weights)).toContain('Spell Damage');
    const values = describePlaystyleValues(werewolf.weights);
    expect(values).toContain('Physical DPS');
    expect(values).not.toMatch(/Spell Damage|Cast Speed/);
    expect(werewolf.weights.pDps).toBe(melee.weights.pDps);
  });

  it("counts the skill levels the chosen delivery's skills receive", () => {
    const levels = (mod: string, p: BuildProfile) =>
      getRelevantSkillLevels(
        calculateDerivedStats(
          parsePoE2Item(lines('Item Class: Amulets', 'Rarity: Magic', 'Jade Amulet', '--------', 'Item Level: 40', '--------', mod))!
        ),
        p
      );
    const caster = getProfileById('playstyle_ele_caster');
    const archer = applyBuildSetup(caster, { delivery: 'attack', weapons: ['Bows'] });
    expect(levels('+1 to Level of all Spell Skills', caster)).toBe(1);
    expect(levels('+1 to Level of all Spell Skills', archer)).toBe(0);
    expect(levels('+1 to Level of all Projectile Skills', archer)).toBe(1);
    expect(levels('+2 to Level of all Melee Skills', applyBuildSetup(shapeshift, { weapons: ['Talismans'] }))).toBe(2);
    // A playstyle that counts every skill still narrows to the chosen damage type.
    const general = getProfileById('playstyle_general');
    expect(levels('+2 to Level of all Fire Skills', general)).toBe(2);
    expect(levels('+2 to Level of all Fire Skills', applyBuildSetup(general, { damageType: 'physical' }))).toBe(0);
  });

  it('starts a character on a new playstyle from its own settings, and keeps them on a re-save', () => {
    const character = { ...druid(), buildSetup: { delivery: 'attack' as const } };
    expect(withPlaystyle(character, character.profileId)).toBe(character);
    expect(withPlaystyle(character, 'playstyle_ele_caster')).toMatchObject({ profileId: 'playstyle_ele_caster', buildSetup: {} });
  });

  it.each<
    [
      string,
      string,
      Parameters<typeof applyBuildSetup>[1],
      Partial<BuildProfile['weights']>,
    ]
  >([
    [
      'weapon pick raises its attribute floor without lowering others (caster + Bow)',
      'playstyle_ele_caster',
      { weapons: ['Bows'] },
      { strength: 0.25, dexterity: 0.6, intelligence: 0.6 },
    ],
    [
      'asymmetric weapon pick raises primary to 0.6 and secondary to 0.45 (caster + Spear)',
      'playstyle_ele_caster',
      { weapons: ['Spears'] },
      { strength: 0.45, dexterity: 0.6, intelligence: 0.6 },
    ],
    [
      'symmetric weapon pick raises both attributes to 0.55 without lowering higher ones (caster + Sword)',
      'playstyle_ele_caster',
      { weapons: ['One Hand Swords'] },
      { strength: 0.55, dexterity: 0.55, intelligence: 0.6 },
    ],
    [
      'symmetric weapon pick on melee raises Dex and Int to 0.55 while keeping Str 0.6 (melee + Traps)',
      'playstyle_phys_melee',
      { weapons: ['Traps'] },
      { strength: 0.6, dexterity: 0.55, intelligence: 0.55 },
    ],
    [
      'multi-weapon pick applies the max floor across picked weapons (bow + Mace & Wand)',
      'playstyle_ele_bow',
      { weapons: ['One Hand Maces', 'Wands'] },
      { strength: 0.6, dexterity: 0.6, intelligence: 0.6 },
    ],
    [
      'Talisman applies no weapon floors',
      'playstyle_ele_caster',
      { weapons: ['Talismans'] },
      { strength: 0.25, dexterity: 0.2, intelligence: 0.6 },
    ],
    [
      'Any weapon ([]) applies no weapon floors',
      'playstyle_ele_caster',
      { weapons: [] },
      { strength: 0.25, dexterity: 0.2, intelligence: 0.6 },
    ],
    [
      'delivery changed to spell raises Int, Mana and Mana Recovery floors without lowering Str or Life Recovery',
      'playstyle_phys_melee',
      { delivery: 'spell' },
      { strength: 0.6, intelligence: 0.55, mana: 0.6, lifeRecovery: 0.6, manaRecovery: 0.6 },
    ],
    [
      'delivery changed to minion raises Int floor only',
      'playstyle_phys_melee',
      { delivery: 'minion' },
      { strength: 0.6, intelligence: 0.55, mana: 0.2, manaRecovery: 0.5 },
    ],
    [
      'delivery left at spell (only damageType changed) does not apply spell floors to chaos caster',
      'playstyle_chaos_dot',
      { damageType: 'elemental' },
      { intelligence: 0.6, mana: 0.5, manaRecovery: 0.5 },
    ],
    [
      'delivery changed to attack/hybrid applies no floors and never lowers caster weights',
      'playstyle_ele_caster',
      { delivery: 'attack' },
      { intelligence: 0.6, mana: 0.7, manaRecovery: 0.65 },
    ],
    [
      'preset left at its own delivery and weapons keeps its exact table values',
      'playstyle_phys_melee',
      { delivery: 'attack', weapons: getProfileById('playstyle_phys_melee').preferredWeapons },
      { strength: 0.6, dexterity: 0.35, intelligence: 0.2, lifeRecovery: 0.6, manaRecovery: 0.5 },
    ],
  ])('raise-only floors: %s', (_label, profileId, setup, expected) => {
    const base = getProfileById(profileId);
    const resolved = applyBuildSetup(base, setup);
    expect(resolved.weights).toMatchObject(expected);
  });
});
