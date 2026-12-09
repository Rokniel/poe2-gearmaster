import { EquippedSlotKey, ParsedItem } from '../types/item';
import { twoHandKeepsOffhandSlot, weaponSetKeys } from '../engine/slots';

/** Whether an offhand slot is unusable because its weapon set holds a two-handed weapon that takes both hands. */
export function isOffhandBlockedByTwoHand(
  slot: EquippedSlotKey,
  equipped: Partial<Record<EquippedSlotKey, ParsedItem>>,
  ascendancy?: string
): boolean {
  const keys = weaponSetKeys(slot);
  if (!keys || slot !== keys.off) return false;
  const weapon = equipped[keys.main];
  return Boolean(weapon && !twoHandKeepsOffhandSlot(weapon, ascendancy));
}
