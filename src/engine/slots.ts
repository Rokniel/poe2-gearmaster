import {
  EquipSlot,
  EquippedSlotKey,
  ItemEvaluation,
  ParsedItem,
  WeaponSet,
} from '../types/item';
import { AscendancyOverrideMap, BuildProfile, LevelingPriorities } from '../types/profile';
import { comparisonLevel, evaluateItem } from './evaluator';

export interface SlotMetadata {
  key: EquippedSlotKey;
  label: string;
  shortLabel: string;
  group: 'set1' | 'set2' | 'armour' | 'jewellery';
  baseSlot: EquipSlot;
}

export const ALL_EQUIPPED_SLOTS: SlotMetadata[] = [
  { key: 'weapon1', label: 'Weapon Set I — Main Hand', shortLabel: 'Wep I', group: 'set1', baseSlot: 'weapon' },
  { key: 'offhand1', label: 'Weapon Set I — Offhand', shortLabel: 'Off I', group: 'set1', baseSlot: 'offhand' },
  { key: 'weapon2', label: 'Weapon Set II — Main Hand', shortLabel: 'Wep II', group: 'set2', baseSlot: 'weapon' },
  { key: 'offhand2', label: 'Weapon Set II — Offhand', shortLabel: 'Off II', group: 'set2', baseSlot: 'offhand' },
  { key: 'helmet', label: 'Helmet', shortLabel: 'Helm', group: 'armour', baseSlot: 'helmet' },
  { key: 'body', label: 'Body Armour', shortLabel: 'Body', group: 'armour', baseSlot: 'body' },
  { key: 'gloves', label: 'Gloves', shortLabel: 'Gloves', group: 'armour', baseSlot: 'gloves' },
  { key: 'boots', label: 'Boots', shortLabel: 'Boots', group: 'armour', baseSlot: 'boots' },
  { key: 'amulet', label: 'Amulet', shortLabel: 'Amulet', group: 'jewellery', baseSlot: 'amulet' },
  { key: 'ring1', label: 'Ring 1 (Left)', shortLabel: 'Ring 1', group: 'jewellery', baseSlot: 'ring' },
  { key: 'ring2', label: 'Ring 2 (Right)', shortLabel: 'Ring 2', group: 'jewellery', baseSlot: 'ring' },
  { key: 'belt', label: 'Belt', shortLabel: 'Belt', group: 'jewellery', baseSlot: 'belt' },
];

export function getSlotLabel(key: EquippedSlotKey): string {
  return ALL_EQUIPPED_SLOTS.find((s) => s.key === key)?.label ?? key;
}

export function getSlotShortLabel(key: EquippedSlotKey): string {
  return ALL_EQUIPPED_SLOTS.find((s) => s.key === key)?.shortLabel ?? key;
}

/**
 * Checks whether an item can validly go into a specific EquippedSlotKey
 * (e.g. a one-handed weapon can go into offhand1/offhand2 for dual-wielding).
 */
export function isItemCompatibleWithSlot(item: ParsedItem, target: EquippedSlotKey): boolean {
  switch (target) {
    case 'weapon1':
    case 'weapon2':
      return item.slot === 'weapon';
    case 'offhand1':
    case 'offhand2':
      return item.slot === 'offhand' || (item.slot === 'weapon' && !item.isTwoHanded);
    case 'ring1':
    case 'ring2':
      return item.slot === 'ring';
    default:
      return item.slot === target;
  }
}

/**
 * Resolves which EquippedSlotKey an item should be pinned into during Quick Gear Scan or Alt+E.
 * - Respects an explicit `forcedTarget` if compatible.
 * - During a Quick Scan, tracks `scannedThisSession` so sweeping Ring 1 then Ring 2, or
 *   Main Hand (1H) then Offhand (1H dual-wield) fills both slots seamlessly without overwriting.
 */
export function resolvePinTargetSlot(
  item: ParsedItem,
  activeWeaponSet: WeaponSet,
  equipped: Partial<Record<EquippedSlotKey, ParsedItem>>,
  options?: {
    forcedTarget?: EquippedSlotKey | null;
    scannedThisSession?: Set<EquippedSlotKey>;
  }
): EquippedSlotKey | null {
  // Unidentified items and non-gear are never worn gear.
  if (!item.isGradable || item.unidentified) return null;
  const forced = options?.forcedTarget;
  if (forced && isItemCompatibleWithSlot(item, forced)) {
    return forced;
  }

  const scanned = options?.scannedThisSession;
  const mainKey: EquippedSlotKey = activeWeaponSet === 1 ? 'weapon1' : 'weapon2';
  const offKey: EquippedSlotKey = activeWeaponSet === 1 ? 'offhand1' : 'offhand2';

  switch (item.slot) {
    case 'weapon': {
      // If scanning and main hand was just scanned with a 1H weapon, and this is also a 1H weapon,
      // auto-place into the offhand of the active weapon set (dual wield!).
      if (
        !item.isTwoHanded &&
        scanned?.has(mainKey) &&
        !scanned.has(offKey) &&
        equipped[mainKey] &&
        !equipped[mainKey]!.isTwoHanded
      ) {
        return offKey;
      }
      return mainKey;
    }
    case 'offhand':
      return offKey;
    case 'ring': {
      if (scanned) {
        if (!scanned.has('ring1')) return 'ring1';
        if (!scanned.has('ring2')) return 'ring2';
        return 'ring1';
      }
      if (!equipped.ring1) return 'ring1';
      if (!equipped.ring2) return 'ring2';
      return 'ring1';
    }
    case 'helmet':
    case 'body':
    case 'gloves':
    case 'boots':
    case 'amulet':
    case 'belt':
      return item.slot;
    default:
      return null;
  }
}

/** Offhands a two-handed weapon keeps: a bow keeps its quiver; Disciple of Varashta keeps a focus beside a staff. */
function canPairWithTwoHand(weapon: ParsedItem, offhand: ParsedItem, ascendancy?: string): boolean {
  const w = weapon.itemClass.toLowerCase();
  const o = offhand.itemClass.toLowerCase();
  if (w === 'bows') return o === 'quivers';
  if (ascendancy === 'Disciple of Varashta' && w === 'staves') return o === 'foci' || o === 'focuses';
  return false;
}

/**
 * Whether a two-handed weapon can share its weapon set with any offhand at all (a bow with a quiver,
 * a Disciple of Varashta staff with a focus). One-handed weapons always can.
 */
export function twoHandKeepsOffhandSlot(weapon: ParsedItem, ascendancy?: string): boolean {
  if (!weapon.isTwoHanded) return true;
  const w = weapon.itemClass.toLowerCase();
  return w === 'bows' || (ascendancy === 'Disciple of Varashta' && w === 'staves');
}

/** The weapon set (main hand and offhand keys) a slot belongs to. */
export function weaponSetKeys(target: EquippedSlotKey): { main: EquippedSlotKey; off: EquippedSlotKey } | null {
  if (target === 'weapon1' || target === 'offhand1') return { main: 'weapon1', off: 'offhand1' };
  if (target === 'weapon2' || target === 'offhand2') return { main: 'weapon2', off: 'offhand2' };
  return null;
}

/**
 * The offhand a two-handed candidate would push out of its weapon set, if any.
 */
export function getDisplacedOffhand(
  candidate: ParsedItem,
  target: EquippedSlotKey,
  equipped: Partial<Record<EquippedSlotKey, ParsedItem>>,
  ascendancy?: string
): ParsedItem | undefined {
  const keys = weaponSetKeys(target);
  if (!keys || target !== keys.main || !candidate.isTwoHanded) return undefined;
  const off = equipped[keys.off];
  return off && !canPairWithTwoHand(candidate, off, ascendancy) ? off : undefined;
}

/**
 * Applies a pinned item to the equipped map. The newly pinned item always wins: pinning a
 * two-handed weapon clears an offhand it can't be used with, and pinning an offhand next to such
 * a two-handed weapon clears that weapon.
 */
export function applyEquippedItem(
  equipped: Partial<Record<EquippedSlotKey, ParsedItem>>,
  target: EquippedSlotKey,
  item: ParsedItem,
  ascendancy?: string
): Partial<Record<EquippedSlotKey, ParsedItem>> {
  const next: Partial<Record<EquippedSlotKey, ParsedItem>> = { ...equipped, [target]: item };
  const keys = weaponSetKeys(target);
  if (!keys) return next;
  const main = next[keys.main];
  const off = next[keys.off];
  if (main?.isTwoHanded && off && !canPairWithTwoHand(main, off, ascendancy)) {
    delete next[target === keys.main ? keys.off : keys.main];
  }
  return next;
}

export interface ComparisonCandidates {
  selectedKey: EquippedSlotKey | null;
  availableKeys: EquippedSlotKey[];
}

/**
 * Determines all pinned equipped slots that make sense to compare a candidate item against,
 * and picks the smartest default slot:
 * - Weapons/Offhands: prefers the active Weapon Set, while exposing Set I & Set II to toggle.
 * - Rings: compares against the WEAKER of Ring 1 / Ring 2 by default (while exposing both).
 * - Other slots: direct 1-to-1 match.
 */
export function pickComparisonSlot(
  candidate: ParsedItem,
  equipped: Partial<Record<EquippedSlotKey, ParsedItem>>,
  activeWeaponSet: WeaponSet,
  profile: BuildProfile,
  priorities: LevelingPriorities,
  overrideKey?: EquippedSlotKey | null,
  ascendancy?: string,
  ascendancyOverrides?: AscendancyOverrideMap
): ComparisonCandidates {
  const candidateKeys: EquippedSlotKey[] = [];

  if (candidate.slot === 'weapon') {
    const order: EquippedSlotKey[] =
      activeWeaponSet === 1
        ? ['weapon1', 'weapon2', 'offhand1', 'offhand2']
        : ['weapon2', 'weapon1', 'offhand2', 'offhand1'];
    for (const k of order) {
      const eq = equipped[k];
      if (!eq || eq.rawText === candidate.rawText) continue;
      // Only include offhands if candidate is 1H and offhand actually holds a weapon
      if ((k === 'offhand1' || k === 'offhand2') && (candidate.isTwoHanded || !eq.isWeapon)) {
        continue;
      }
      candidateKeys.push(k);
    }
  } else if (candidate.slot === 'offhand') {
    const order: EquippedSlotKey[] =
      activeWeaponSet === 1 ? ['offhand1', 'offhand2'] : ['offhand2', 'offhand1'];
    for (const k of order) {
      const eq = equipped[k];
      if (eq && eq.rawText !== candidate.rawText) candidateKeys.push(k);
    }
  } else if (candidate.slot === 'ring') {
    for (const k of ['ring1', 'ring2'] as EquippedSlotKey[]) {
      const eq = equipped[k];
      if (eq && eq.rawText !== candidate.rawText) candidateKeys.push(k);
    }
  } else if (
    candidate.slot === 'helmet' ||
    candidate.slot === 'body' ||
    candidate.slot === 'gloves' ||
    candidate.slot === 'boots' ||
    candidate.slot === 'amulet' ||
    candidate.slot === 'belt'
  ) {
    const eq = equipped[candidate.slot];
    if (eq && eq.rawText !== candidate.rawText) {
      candidateKeys.push(candidate.slot);
    }
  }

  if (candidateKeys.length === 0) {
    return { selectedKey: null, availableKeys: [] };
  }

  if (overrideKey && candidateKeys.includes(overrideKey)) {
    return { selectedKey: overrideKey, availableKeys: candidateKeys };
  }

  // For rings with both slots equipped, default to comparing against the weaker ring!
  if (candidate.slot === 'ring' && candidateKeys.length === 2) {
    const r1 = equipped[candidateKeys[0]]!;
    const r2 = equipped[candidateKeys[1]]!;
    const atLevel = { benchmarkLevel: comparisonLevel(r1, r2, priorities.characterLevel) };
    const e1: ItemEvaluation = evaluateItem(r1, profile, priorities, ascendancy, ascendancyOverrides, atLevel);
    const e2: ItemEvaluation = evaluateItem(r2, profile, priorities, ascendancy, ascendancyOverrides, atLevel);
    const weakerKey = e1.score <= e2.score ? candidateKeys[0] : candidateKeys[1];
    return { selectedKey: weakerKey, availableKeys: candidateKeys };
  }

  return { selectedKey: candidateKeys[0], availableKeys: candidateKeys };
}
