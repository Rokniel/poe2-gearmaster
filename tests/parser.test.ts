import { describe, expect, it } from 'vitest';
import { parsePoE2Item, refreshStoredItem } from '../src/engine/parser';

describe('Clipboard parser edge cases', () => {
  it('keeps requirement values marked (augmented) or (unmet) on the single-line Requires', () => {
    const item = parsePoE2Item(`Item Class: Body Armours
Rarity: Rare
Golem Shell
Chain Mail
--------
Armour: 120
--------
Requires: Level 33, 54 (augmented) Str, 60 (unmet) Int
--------
Item Level: 35
--------
+40 to maximum Life`)!;
    expect(item.requirements.level).toBe(33);
    expect(item.requirements.str).toBe(54);
    expect(item.requirements.int).toBe(60);
    expect(item.requirements.unmet?.int).toBe(true);
    expect(item.requirements.unmet?.str).toBe(false);
  });

  it('splits sections even when separators carry trailing spaces', () => {
    const item = parsePoE2Item(
      'Item Class: Rings  \nRarity: Rare\nDoom Loop\nRuby Ring\n-------- \nRequires: Level 20\n--------\t\nItem Level: 24\n-------- \n+30 to maximum Life\n+18% to Fire Resistance'
    )!;
    expect(item.itemLevel).toBe(24);
    expect(item.requirements.level).toBe(20);
    expect(item.mods.map((m) => m.text)).toEqual(['+30 to maximum Life', '+18% to Fire Resistance']);
  });

  it('marks currency, gems and other non-gear as not gradable', () => {
    const orb = parsePoE2Item(`Item Class: Stackable Currency
Rarity: Currency
Divine Orb
--------
Stack Size: 1/20
--------
Randomises the numeric values of the random modifiers on an item`)!;
    const waystone = parsePoE2Item(`Item Class: Waystones
Rarity: Magic
Waystone (Tier 3)
--------
Waystone Tier: 3
--------
Item Level: 66
--------
20% increased Monster Damage`)!;
    expect(orb.isGradable).toBe(false);
    expect(waystone.isGradable).toBe(false);
  });

  it('reads Mirrored, Sanctified and Unidentified flags', () => {
    const base = `Item Class: Rings
Rarity: Rare
Doom Loop
Ruby Ring
--------
Item Level: 24
--------
+30 to maximum Life
--------
`;
    expect(parsePoE2Item(base + 'Mirrored')!.mirrored).toBe(true);
    expect(parsePoE2Item(base + 'Sanctified')!.sanctified).toBe(true);
    const unid = parsePoE2Item(`Item Class: Rings
Rarity: Rare
Ruby Ring
--------
Item Level: 24
--------
Unidentified`)!;
    expect(unid.unidentified).toBe(true);
    expect(unid.mods).toHaveLength(0);
  });

  it('treats every 1.0 shield class (Tower, Crest, Targes, Bucklers) as an armour offhand', () => {
    for (const cls of ['Shields', 'Tower Shields', 'Crest Shields', 'Targes', 'Bucklers']) {
      const item = parsePoE2Item(`Item Class: ${cls}
Rarity: Rare
Bastion
Some Shield
--------
Block chance: 25%
Armour: 60
--------
Item Level: 30
--------
+40 to maximum Life`)!;
      expect(item.slot, cls).toBe('offhand');
      expect(item.isArmour, cls).toBe(true);
      expect(item.isGradable, cls).toBe(true);
    }
  });

  it('parses Traps as two-handed with Throw Time and Detonation Type as properties', () => {
    const trap = parsePoE2Item(`Item Class: Traps
Rarity: Rare
Grim Snare
Spiked Trap
--------
Throw Time: 0.80
Detonation Type: Timed
--------
Requires: Level 20, 28 Dex, 28 Int
--------
Item Level: 22
--------
+2 to Level of all Trap Skills
20% increased Cooldown Recovery Rate`)!;
    expect(trap.isWeapon).toBe(true);
    expect(trap.isTwoHanded).toBe(true);
    expect(trap.properties.throwTime).toBeCloseTo(0.8);
    expect(trap.mods.map((m) => m.text)).toEqual([
      '+2 to Level of all Trap Skills',
      '20% increased Cooldown Recovery Rate',
    ]);
  });

  it('keeps metadata lines (typed quality, charm slots, Split, charges) out of the modifiers', () => {
    const belt = parsePoE2Item(`Item Class: Belts
Rarity: Rare
Golem Cord
Heavy Belt
--------
Quality (Life and Mana Modifiers): +12% (augmented)
Charm Slots: 2
--------
Item Level: 40
--------
{ Implicit Modifier }
+25(20-30) to Strength (implicit)
--------
{ Prefix Modifier "Healthy" (Tier: 6) — Life }
+55(50-59) to maximum Life
--------
Split`)!;
    expect(belt.properties.quality).toBe(12);
    expect(belt.properties.charmSlots).toBe(2);
    expect(belt.mods.map((m) => m.text)).toEqual(['+25 to Strength', '+55 to maximum Life']);
  });

  it('groups a hybrid affix under one header and keeps the base Grants Skill line out of the affixes', () => {
    const wand = parsePoE2Item(`Item Class: Wands
Rarity: Rare
Grim Song
Bone Wand
--------
Requires: Level 30
--------
Item Level: 32
--------
Grants Skill: Level 11 Bone Blast
--------
{ Prefix Modifier "Mage's" (Tier: 5) — Damage, Caster }
40(35-44)% increased Spell Damage
+28(25-30) to maximum Mana
{ Desecrated Suffix Modifier "of the Abyss" (Tier: 2) }
+3 to Level of all Chaos Spell Skills
{ Corrupted Weird Modifier }
Something new in 1.0`)!;
    const grant = wand.mods.find((m) => m.text.startsWith('Grants Skill'))!;
    expect(grant.kind).toBe('implicit');
    const hybrid = wand.mods.filter((m) => m.name === "Mage's");
    expect(hybrid).toHaveLength(2);
    expect(hybrid[0].groupId).toBe(hybrid[1].groupId);
    const desecrated = wand.mods.find((m) => m.text.includes('Chaos Spell'))!;
    expect(desecrated.kind).toBe('desecrated');
    expect(desecrated.affixType).toBe('suffix');
    const unknown = wand.mods.find((m) => m.text === 'Something new in 1.0')!;
    expect(unknown.affixType).toBe('unknown');
    expect(unknown.groupId).not.toBe(desecrated.groupId);
  });
});

describe('Items saved by earlier versions', () => {
  // Covers gear pinned before the 2026-12 audit (no isGradable / mod group ids); can go once those saves are rare.
  it('re-reads saved gear from its clipboard text so new fields are present', () => {
    const fresh = parsePoE2Item(`Item Class: Rings
Rarity: Rare
Rapture Loop
Ruby Ring
--------
Item Level: 34
--------
+44 to maximum Life`)!;
    const { isGradable: _dropped, ...rest } = fresh;
    const legacy = { ...rest, mods: rest.mods.map(({ groupId: _noGroup, ...mod }) => mod) };
    const refreshed = refreshStoredItem(legacy as typeof fresh);
    expect(refreshed.isGradable).toBe(true);
    expect(refreshed.mods[0].groupId).toBeDefined();
  });
});
