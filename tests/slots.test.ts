import { describe, expect, it } from 'vitest';
import { parsePoE2Item } from '../src/engine/parser';
import {
  applyEquippedItem,
  pickComparisonSlot,
  resolvePinTargetSlot,
  twoHandKeepsOffhandSlot,
} from '../src/engine/slots';
import { DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';
import { EquippedSlotKey, ParsedItem } from '../src/types/item';

const WAND_A = `Item Class: Wands
Rarity: Rare
Storm Twig
Volatile Wand
--------
Requirements:
Level: 20
Int: 40
--------
Item Level: 22
--------
30% increased Spell Damage`;

const WAND_B = `Item Class: Wands
Rarity: Rare
Frost Rod
Attuned Wand
--------
Requirements:
Level: 22
Int: 44
--------
Item Level: 24
--------
+2 to Level of all Cold Spell Skills`;

const TWO_HAND_MACE = `Item Class: Two Hand Maces
Rarity: Rare
Bone Breaker
Oak Greathammer
--------
Physical Damage: 60-100 (augmented)
Attacks per Second: 1.10
--------
Requirements:
Level: 24
Str: 60
--------
Item Level: 25
--------
50% increased Physical Damage`;

const FOCUS_OFFHAND = `Item Class: Focuses
Rarity: Rare
Aether Tome
Crystal Focus
--------
Energy Shield: 68 (augmented)
--------
Requirements:
Level: 22
Int: 44
--------
Item Level: 24
--------
40% increased Spell Damage`;

const RING_WEAK = `Item Class: Rings
Rarity: Magic
Iron Ring of the Cloud
--------
Requirements:
Level: 12
--------
Item Level: 14
--------
+8% to Lightning Resistance`;

const RING_STRONG = `Item Class: Rings
Rarity: Rare
Dragon Loop
Ruby Ring
--------
Requirements:
Level: 24
--------
Item Level: 26
--------
+55 to maximum Life
+28% to Fire Resistance
+24% to Cold Resistance`;

const RING_CANDIDATE = `Item Class: Rings
Rarity: Rare
Gale Band
Topaz Ring
--------
Requirements:
Level: 24
--------
Item Level: 26
--------
+45 to maximum Life
+26% to Lightning Resistance`;

describe('Weapon Set I/II, Ring 1/2 & Quick Gear Scan slots', () => {
  it('supports Weapon Set I and Weapon Set II separately (both mainhand and offhand)', () => {
    const wandA = parsePoE2Item(WAND_A)!;
    const wandB = parsePoE2Item(WAND_B)!;
    const focus = parsePoE2Item(FOCUS_OFFHAND)!;

    let eq: Partial<Record<EquippedSlotKey, ParsedItem>> = {};
    const t1 = resolvePinTargetSlot(wandA, 1, eq);
    expect(t1).toBe('weapon1');
    eq = applyEquippedItem(eq, t1!, wandA);

    const tOff1 = resolvePinTargetSlot(focus, 1, eq);
    expect(tOff1).toBe('offhand1');
    eq = applyEquippedItem(eq, tOff1!, focus);

    const t2 = resolvePinTargetSlot(wandB, 2, eq);
    expect(t2).toBe('weapon2');
    eq = applyEquippedItem(eq, t2!, wandB);

    expect(eq.weapon1?.name).toBe('Storm Twig');
    expect(eq.offhand1?.name).toBe('Aether Tome');
    expect(eq.weapon2?.name).toBe('Frost Rod');
    expect(eq.offhand2).toBeUndefined();
  });

  it('automatically clears the matching offhand when pinning a Two-Handed weapon', () => {
    const wandA = parsePoE2Item(WAND_A)!;
    const focus = parsePoE2Item(FOCUS_OFFHAND)!;
    const mace2H = parsePoE2Item(TWO_HAND_MACE)!;

    let eq: Partial<Record<EquippedSlotKey, ParsedItem>> = {};
    eq = applyEquippedItem(eq, 'weapon1', wandA);
    eq = applyEquippedItem(eq, 'offhand1', focus);
    eq = applyEquippedItem(eq, 'offhand2', focus);

    eq = applyEquippedItem(eq, 'weapon1', mace2H);
    expect(eq.weapon1?.name).toBe('Bone Breaker');
    expect(eq.offhand1).toBeUndefined(); // cleared because Set I is now 2H
    expect(eq.offhand2?.name).toBe('Aether Tome'); // Set II untouched!
  });

  it('auto-fills Ring 1 then Ring 2 and dual-wield 1H offhand during Quick Gear Scan', () => {
    const ring1 = parsePoE2Item(RING_WEAK)!;
    const ring2 = parsePoE2Item(RING_STRONG)!;
    const wandA = parsePoE2Item(WAND_A)!;
    const wandB = parsePoE2Item(WAND_B)!;

    let eq: Partial<Record<EquippedSlotKey, ParsedItem>> = {};
    const scanned = new Set<EquippedSlotKey>();

    const r1Slot = resolvePinTargetSlot(ring1, 1, eq, { scannedThisSession: scanned });
    expect(r1Slot).toBe('ring1');
    eq = applyEquippedItem(eq, r1Slot!, ring1);
    scanned.add(r1Slot!);

    const r2Slot = resolvePinTargetSlot(ring2, 1, eq, { scannedThisSession: scanned });
    expect(r2Slot).toBe('ring2');
    eq = applyEquippedItem(eq, r2Slot!, ring2);
    scanned.add(r2Slot!);

    const w1Slot = resolvePinTargetSlot(wandA, 2, eq, { scannedThisSession: scanned });
    expect(w1Slot).toBe('weapon2');
    eq = applyEquippedItem(eq, w1Slot!, wandA);
    scanned.add(w1Slot!);

    const w2Slot = resolvePinTargetSlot(wandB, 2, eq, { scannedThisSession: scanned });
    expect(w2Slot).toBe('offhand2'); // second 1H weapon in same scan set -> offhand2!
  });

  it('compares a candidate ring against the weaker equipped ring by default while exposing both', () => {
    const weak = parsePoE2Item(RING_WEAK)!;
    const strong = parsePoE2Item(RING_STRONG)!;
    const cand = parsePoE2Item(RING_CANDIDATE)!;
    const profile = getProfileById('playstyle_general');

    const eq: Partial<Record<EquippedSlotKey, ParsedItem>> = {
      ring1: strong,
      ring2: weak,
    };

    const pick = pickComparisonSlot(cand, eq, 1, profile, {
      ...DEFAULT_PRIORITIES,
      characterLevel: 24,
    });
    expect(pick.selectedKey).toBe('ring2'); // weaker ring picked automatically!
    expect(pick.availableKeys).toEqual(['ring1', 'ring2']);
  });

  it('respects active Weapon Set when comparing candidate weapons and exposes Set I & II', () => {
    const wandA = parsePoE2Item(WAND_A)!;
    const wandB = parsePoE2Item(WAND_B)!;
    const mace = parsePoE2Item(TWO_HAND_MACE)!;
    const profile = getProfileById('playstyle_ele_caster');

    const eq: Partial<Record<EquippedSlotKey, ParsedItem>> = {
      weapon1: wandA,
      weapon2: wandB,
    };

    const pickSet1 = pickComparisonSlot(mace, eq, 1, profile, DEFAULT_PRIORITIES);
    expect(pickSet1.selectedKey).toBe('weapon1');
    expect(pickSet1.availableKeys).toEqual(['weapon1', 'weapon2']);

    const pickSet2 = pickComparisonSlot(mace, eq, 2, profile, DEFAULT_PRIORITIES);
    expect(pickSet2.selectedKey).toBe('weapon2');
    expect(pickSet2.availableKeys).toEqual(['weapon2', 'weapon1']);
  });
});

describe('Offhand slot beside a two-handed weapon', () => {
  const weapon = (itemClass: string, isTwoHanded: boolean) => ({ itemClass, isTwoHanded }) as ParsedItem;

  it.each([
    ['Bows', true, undefined, true],
    ['Staves', true, 'Disciple of Varashta', true],
    ['Staves', true, 'Invoker', false],
    ['Two Hand Maces', true, undefined, false],
    ['Wands', false, undefined, true],
  ])('%s (two-handed: %s, %s) keeps an offhand slot: %s', (itemClass, twoHanded, ascendancy, expected) => {
    expect(twoHandKeepsOffhandSlot(weapon(itemClass, twoHanded), ascendancy)).toBe(expected);
  });
});
