import { EquippedSlotKey, ParsedItem, WeaponSet } from './item';

export type DamageStyle =
  | 'physical_attack'
  | 'elemental_attack'
  | 'spell_caster'
  | 'minion'
  | 'dot_chaos'
  | 'hybrid_melee_ele';

export type DefenseStyle = 'armour' | 'evasion' | 'energy_shield' | 'hybrid';

export type SkillTag = 'melee' | 'projectile' | 'spell' | 'minion';

export type PoE2Class =
  | 'Any'
  | 'Warrior'
  | 'Ranger'
  | 'Huntress'
  | 'Mercenary'
  | 'Witch'
  | 'Sorceress'
  | 'Monk'
  | 'Druid'
  | 'Shadow'
  | 'Duelist';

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

export interface CharacterLoadout {
  id: string;
  name: string;
  poeClass: PoE2Class;
  ascendancy: string; // '' means None / Pre-Ascendancy
  profileId: string;
  priorities: LevelingPriorities;
  activeWeaponSet: WeaponSet;
  equipped: Partial<Record<EquippedSlotKey, ParsedItem>>;
}

export interface AscendancyWeightNudge {
  key: keyof StatWeights;
  delta: number; // -0.5 to +0.5
}

export interface AscendancyOverride {
  weightDeltas: AscendancyWeightNudge[];
  fireResMultiplier?: number;
  bodyEsAsLife?: boolean;
  highlightNormalBody?: boolean;
  highlightChaosRes?: boolean;
  highlightMana?: boolean;
  highlightAttributes?: boolean;
  highlightSpirit?: boolean;
}

export type AscendancyOverrideMap = Record<string, AscendancyOverride>;

export interface BuildProfile {
  id: string;
  name: string;
  description: string;
  damageStyle: DamageStyle;
  defenseStyle: DefenseStyle;
  preferredWeapons: string[]; // empty = any weapon allowed without penalty
  skillTags: SkillTag[];      // empty = all +Skill Level mods count
  weights: StatWeights;
  suggestedClass?: PoE2Class;
  suggestedAscendancy?: string;
  disableAscendancyModifiers?: boolean;
  isCustom?: boolean;
}
