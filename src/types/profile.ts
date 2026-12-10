import { EquippedSlotKey, ParsedItem, WeaponSet } from './item';

export type DamageStyle =
  | 'physical_attack'
  | 'elemental_attack'
  | 'spell_caster'
  | 'minion'
  | 'dot_chaos'
  | 'hybrid_melee_ele'
  | 'hybrid_attack_spell';

/** How a build deals its damage. A hybrid scores both attack and spell gear. */
export type Delivery = 'attack' | 'spell' | 'minion' | 'hybrid';
/** What its damage is. Minion builds ignore it. */
export type DamageType = 'physical' | 'elemental' | 'physical_elemental' | 'chaos';

/** A character's changes to its playstyle's weapons, delivery and damage type; unset means the playstyle's own. */
export interface BuildSetup {
  /** Weapon classes the build uses; an empty list means any weapon. */
  weapons?: string[];
  delivery?: Delivery;
  damageType?: DamageType;
}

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
  strength: number;
  dexterity: number;
  intelligence: number;
  lifeRecovery: number;
  manaRecovery: number;
}

export type FocusKey = keyof StatWeights | 'attributes' | 'leechAndSustain';

export interface LevelingPriorities {
  characterLevel: number;
  needFireRes: boolean;
  needColdRes: boolean;
  needLightningRes: boolean;
  needChaosRes: boolean;
  prioritizeSurvivability: boolean;
  prioritizeMovementSpeed: boolean;
  /** Up to two stats (or stat groups) the build likes, scored as highly as the playstyle's main stats. */
  buildFocus: FocusKey[];
}

export interface CharacterLoadout {
  id: string;
  name: string;
  poeClass: PoE2Class;
  ascendancy: string; // '' means None / Pre-Ascendancy
  profileId: string;
  /** Reset whenever the character picks another playstyle. */
  buildSetup?: BuildSetup;
  priorities: LevelingPriorities;
  activeWeaponSet: WeaponSet;
  equipped: Partial<Record<EquippedSlotKey, ParsedItem>>;
}

/** Bounds of a weight nudge. Weights run 0–1, so −1 removes a stat (Invoker ignores Spirit from gear). */
export const NUDGE_RANGE = { min: -1, max: 1 } as const;

export interface AscendancyWeightNudge {
  key: keyof StatWeights;
  delta: number; // within NUDGE_RANGE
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
  /**
   * Set only on a playstyle with a character's build setup applied, when it differs from what
   * damageStyle implies; never saved. Read them through deliveryOf / damageTypeOf.
   */
  delivery?: Delivery;
  damageType?: DamageType;
  defenseStyle: DefenseStyle;
  preferredWeapons: string[]; // empty = any weapon allowed without penalty
  skillTags: SkillTag[];      // empty = all +Skill Level mods count
  weights: StatWeights;
  suggestedClass?: PoE2Class;
  suggestedAscendancy?: string;
  disableAscendancyModifiers?: boolean;
  isCustom?: boolean;
}
