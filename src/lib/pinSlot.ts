import { EquippedSlotKey, ParsedItem, WeaponSet } from '../types/item';
import { resolvePinTargetSlot } from '../engine/slots';

/**
 * The slot a "Pin Equipped" click on the inspected item fills: the slot the user picked, else
 * the empty slot automatic placement finds, else the slot the item is being compared against,
 * so pinning replaces the item the comparison was shown for.
 */
export function resolveManualPinSlot(
  item: ParsedItem,
  activeWeaponSet: WeaponSet,
  equipped: Partial<Record<EquippedSlotKey, ParsedItem>>,
  explicitSlot: EquippedSlotKey | null | undefined,
  comparedSlot: EquippedSlotKey | null
): EquippedSlotKey | null {
  const automatic = resolvePinTargetSlot(item, activeWeaponSet, equipped);
  const preferred = explicitSlot ?? (automatic && equipped[automatic] ? comparedSlot : null);
  return resolvePinTargetSlot(item, activeWeaponSet, equipped, { forcedTarget: preferred });
}
