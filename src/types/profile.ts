export type DamageStyle =
  | 'physical_attack'
  | 'elemental_attack'
  | 'spell_caster'
  | 'minion'
  | 'dot_chaos'
  | 'hybrid_melee_ele';

export type DefenseStyle = 'armour' | 'evasion' | 'energy_shield' | 'hybrid';

export type PoE2Class =
  | 'Warrior'
  | 'Ranger'
  | 'Huntress'
  | 'Mercenary'
  | 'Witch'
  | 'Sorceress'
  | 'Monk'
  | 'Druid'
  | 'Shadow'
  | 'Duelist'
  | 'Any';

export interface StatWeights {
  pDps: number;
  eDps: number;
  cDps: number;
  spellDamage: number;
  castSpeed: number;
  attackSpeed: number;
  crit: number;
  plusSkillLevels: number;
  minionDamage: number;
  spirit: number;
  life: number;
  mana: number;
  armour: number;
  evasion: number;
  energyShield: number;
  elementalRes: number;
  chaosRes: number;
  movementSpeed: number;
  attributes: number;
  leechAndSustain: number;
}

export interface LevelingPriorities {
  characterLevel: number;
  needFireRes: boolean;
  needColdRes: boolean;
  needLightningRes: boolean;
  needChaosRes: boolean;
  prioritizeSurvivability: boolean;
  prioritizeMovementSpeed: boolean;
}

import { EquippedSlotKey, ParsedItem, WeaponSet } from './item';

export interface CharacterLoadout {
  id: string;
  name: string;
  profileId: string;
  priorities: LevelingPriorities;
  activeWeaponSet: WeaponSet;
  equipped: Partial<Record<EquippedSlotKey, ParsedItem>>;
}

export interface BuildProfile {
  id: string;
  name: string;
  poeClass: PoE2Class;
  ascendancyHint: string;
  description: string;
  damageStyle: DamageStyle;
  defenseStyle: DefenseStyle;
  preferredWeapons: string[];
  primarySkillTag: 'melee' | 'projectile' | 'spell' | 'minion' | 'any';
  weights: StatWeights;
  isCustom?: boolean;
}
