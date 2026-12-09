import { describe, expect, it } from 'vitest';
import { BUILTIN_PROFILES, DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';
import {
  exportProfileToString,
  importProfileFromString,
  PROFILE_CODE_PREFIX,
} from '../src/engine/profileCodec';
import { ASCENDANCY_MODIFIERS, getDefaultOverrideForAscendancy } from '../src/engine/ascendancies';
import { parsePoE2Item } from '../src/engine/parser';
import { evaluateItem } from '../src/engine/evaluator';
import {
  ALL_WEAPON_CLASSES,
  formatClassIdentity,
  getAscendanciesForClass,
  migrateAscendancyName,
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

  it('maps legacy v0.1 class-coupled profile IDs cleanly to new decoupled playstyles', () => {
    expect(getProfileById('sorceress_ele_caster').id).toBe('playstyle_ele_caster');
    expect(getProfileById('warrior_phys_slam').id).toBe('playstyle_phys_melee');
    expect(getProfileById('witch_minions').id).toBe('playstyle_minion_army');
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

  // Covers names saved before 2026-12; can go once those saves are rare.
  it('maps names saved by earlier versions to the 1.0 spelling', () => {
    expect(migrateAscendancyName('Witchhunter')).toBe('Witch Hunter');
    expect(migrateAscendancyName('Master-at-Arms')).toBe('Master at Arms');
    expect(migrateAscendancyName('Invoker')).toBe('Invoker');
    expect(migrateAscendancyName('constructor')).toBe('constructor');
  });
});
