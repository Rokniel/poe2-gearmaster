import { PoE2Class } from '../types/profile';

export interface PoE2ClassInfo {
  id: PoE2Class;
  label: string;
  ascendancies: string[];
  defaultPlaystyleId: string;
}

/**
 * Ascendancy names saved by earlier versions, mapped to the spelling of the official 1.0.0 patch notes.
 * Covers characters, custom profiles and ascendancy overrides stored before 2026-12; safe to drop once
 * those are rare.
 */
const LEGACY_ASCENDANCY_NAMES: Record<string, string> = {
  Witchhunter: 'Witch Hunter',
  'Master-at-Arms': 'Master at Arms',
};

export function migrateAscendancyName(name: string): string {
  return Object.hasOwn(LEGACY_ASCENDANCY_NAMES, name) ? LEGACY_ASCENDANCY_NAMES[name] : name;
}

export const POE2_CLASSES: PoE2ClassInfo[] = [
  {
    id: 'Any',
    label: 'Unset / Any Class',
    ascendancies: [],
    defaultPlaystyleId: 'playstyle_general',
  },
  {
    id: 'Warrior',
    label: 'Warrior',
    ascendancies: ['Titan', 'Warbringer', 'Smith of Kitava'],
    defaultPlaystyleId: 'playstyle_phys_melee',
  },
  {
    id: 'Ranger',
    label: 'Ranger',
    ascendancies: ['Deadeye', 'Pathfinder'],
    defaultPlaystyleId: 'playstyle_ele_bow',
  },
  {
    id: 'Huntress',
    label: 'Huntress',
    ascendancies: ['Amazon', 'Ritualist', 'Spirit Walker'],
    defaultPlaystyleId: 'playstyle_ele_melee',
  },
  {
    id: 'Mercenary',
    label: 'Mercenary',
    ascendancies: ['Witch Hunter', 'Gemling Legionnaire', 'Tactician'],
    defaultPlaystyleId: 'playstyle_ele_bow',
  },
  {
    id: 'Witch',
    label: 'Witch',
    ascendancies: ['Infernalist', 'Blood Mage', 'Lich'],
    defaultPlaystyleId: 'playstyle_minion_army',
  },
  {
    id: 'Sorceress',
    label: 'Sorceress',
    ascendancies: ['Stormweaver', 'Chronomancer', 'Disciple of Varashta'],
    defaultPlaystyleId: 'playstyle_ele_caster',
  },
  {
    id: 'Monk',
    label: 'Monk',
    ascendancies: ['Invoker', 'Acolyte of Chayula', 'Martial Artist'],
    defaultPlaystyleId: 'playstyle_ele_melee',
  },
  {
    id: 'Druid',
    label: 'Druid',
    ascendancies: ['Shaman', 'Oracle'],
    defaultPlaystyleId: 'playstyle_hybrid_caster',
  },
  {
    id: 'Shadow',
    label: 'Shadow',
    ascendancies: ['Assassin', 'Infiltrator'],
    defaultPlaystyleId: 'playstyle_crit_skirmisher',
  },
  {
    id: 'Duelist',
    label: 'Duelist',
    ascendancies: ['Knight', 'Master at Arms'],
    defaultPlaystyleId: 'playstyle_phys_melee',
  },
];

export const ALL_WEAPON_CLASSES: string[] = [
  'Bows',
  'Crossbows',
  'Quarterstaves',
  'Warstaves',
  'Spears',
  'Two Hand Maces',
  'One Hand Maces',
  'Two Hand Swords',
  'One Hand Swords',
  'Two Hand Axes',
  'One Hand Axes',
  'Daggers',
  'Claws',
  'Flails',
  'Wands',
  'Staves',
  'Sceptres',
  'Talismans',
  'Traps',
];

export function getAscendanciesForClass(poeClass: PoE2Class): string[] {
  return POE2_CLASSES.find((c) => c.id === poeClass)?.ascendancies ?? [];
}

export function formatClassIdentity(poeClass: PoE2Class, ascendancy?: string): string {
  if (!poeClass || poeClass === 'Any') return '';
  return ascendancy?.trim() ? `${poeClass} (${ascendancy.trim()})` : poeClass;
}
