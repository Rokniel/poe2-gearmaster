import { describe, expect, it } from 'vitest';
import { isOffhandBlockedByTwoHand } from '../src/lib/offhandSlot';
import { EquippedSlotKey, ParsedItem } from '../src/types/item';

const weapon = (itemClass: string, isTwoHanded: boolean) => ({ itemClass, isTwoHanded }) as ParsedItem;

describe('Offhand slot shown as blocked by a two-handed weapon', () => {
  it.each([
    ['Two Hand Maces', true, undefined, true],
    ['Bows', true, undefined, false],
    ['Staves', true, 'Disciple of Varashta', false],
    ['Staves', true, 'Invoker', true],
    ['Wands', false, undefined, false],
  ])('%s (two-handed: %s, %s) blocks its offhand: %s', (itemClass, twoHanded, ascendancy, expected) => {
    const equipped = { weapon2: weapon(itemClass, twoHanded) };
    expect(isOffhandBlockedByTwoHand('offhand2', equipped, ascendancy)).toBe(expected);
  });

  it('only looks at the weapon in the same set', () => {
    const equipped = { weapon1: weapon('Two Hand Maces', true) };
    expect(isOffhandBlockedByTwoHand('offhand1', equipped)).toBe(true);
    expect(isOffhandBlockedByTwoHand('offhand2', equipped)).toBe(false);
  });

  it.each<EquippedSlotKey>(['weapon1', 'ring1', 'helmet'])('never blocks the non-offhand slot %s', (slot) => {
    const equipped = { weapon1: weapon('Two Hand Maces', true) };
    expect(isOffhandBlockedByTwoHand(slot, equipped)).toBe(false);
  });

  it('does not block an offhand with no weapon in its set', () => {
    expect(isOffhandBlockedByTwoHand('offhand1', {})).toBe(false);
  });
});
