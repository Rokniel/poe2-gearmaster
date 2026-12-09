import { describe, expect, it } from 'vitest';
import { resolveManualPinSlot } from '../src/lib/pinSlot';
import { EquippedSlotKey, ParsedItem } from '../src/types/item';

const item = (slot: ParsedItem['slot'], name: string, isTwoHanded = false) =>
  ({ slot, name, isTwoHanded, isGradable: true, unidentified: false }) as ParsedItem;

const ring = (name: string) => item('ring', name);
const wand = (name: string) => item('weapon', name);

describe('Pin Equipped on the inspected item', () => {
  it('replaces the ring it is being compared against', () => {
    const equipped = { ring1: ring('strong'), ring2: ring('weak') };
    expect(resolveManualPinSlot(ring('candidate'), 1, equipped, null, 'ring2')).toBe('ring2');
  });

  it('fills an empty ring slot instead of replacing the compared ring', () => {
    const equipped = { ring1: ring('only') };
    expect(resolveManualPinSlot(ring('candidate'), 1, equipped, null, 'ring1')).toBe('ring2');
  });

  it('uses the slot the user picked over the compared slot', () => {
    const equipped = { ring1: ring('strong'), ring2: ring('weak') };
    expect(resolveManualPinSlot(ring('candidate'), 1, equipped, 'ring1', 'ring2')).toBe('ring1');
  });

  it('falls back to automatic placement with nothing to compare against', () => {
    const equipped = { ring1: ring('a'), ring2: ring('b') };
    expect(resolveManualPinSlot(ring('candidate'), 1, equipped, null, null)).toBe('ring1');
  });

  it('replaces a dual-wielded offhand weapon when that is the comparison', () => {
    const equipped: Partial<Record<EquippedSlotKey, ParsedItem>> = {
      weapon1: wand('main'),
      offhand1: wand('off'),
    };
    expect(resolveManualPinSlot(wand('candidate'), 1, equipped, null, 'offhand1')).toBe('offhand1');
  });

  it('cannot pin items that are not worn gear', () => {
    expect(resolveManualPinSlot(item('jewel', 'jewel'), 1, {}, null, null)).toBeNull();
  });
});
