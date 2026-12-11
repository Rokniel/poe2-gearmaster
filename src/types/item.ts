export type ItemRarity = 'Normal' | 'Magic' | 'Rare' | 'Unique' | 'Currency' | 'Gem' | 'Unknown';

export type EquipSlot =
  | 'weapon'
  | 'offhand'
  | 'helmet'
  | 'body'
  | 'gloves'
  | 'boots'
  | 'amulet'
  | 'ring'
  | 'belt'
  | 'charm'
  | 'flask'
  | 'jewel'
  | 'other';

export type EquippedSlotKey =
  | 'weapon1'
  | 'offhand1'
  | 'weapon2'
  | 'offhand2'
  | 'helmet'
  | 'body'
  | 'gloves'
  | 'boots'
  | 'amulet'
  | 'ring1'
  | 'ring2'
  | 'belt';

export type WeaponSet = 1 | 2;

export type ModKind =
  | 'implicit'
  | 'explicit'
  | 'rune'
  | 'enchant'
  | 'fractured'
  | 'crafted'
  | 'desecrated';

export type AffixType = 'prefix' | 'suffix' | 'implicit' | 'unknown';

export interface ParsedMod {
  raw: string;
  text: string; // normalized text without (min-max) roll range noise
  kind: ModKind;
  affixType: AffixType;
  tier?: number;
  name?: string;
  /** Ctrl+Alt+C header occurrence this line belongs to (hybrid affixes share one group). */
  groupId?: number;
  tags: string[];
  values: number[];
}

export interface DamageRange {
  min: number;
  max: number;
}

export interface ItemProperties {
  quality: number;
  physicalDamage?: DamageRange;
  elementalDamages: DamageRange[];
  fireDamage?: DamageRange;
  coldDamage?: DamageRange;
  lightningDamage?: DamageRange;
  chaosDamage?: DamageRange;
  critChance?: number;
  attacksPerSecond?: number;
  reloadTime?: number;
  /** Traps: seconds per throw (they have no Attacks per Second line). */
  throwTime?: number;
  /** Belts: number of charm slots. */
  charmSlots?: number;
  armour: number;
  evasion: number;
  energyShield: number;
  blockChance: number;
  spirit: number;
  // Flask & Charm properties
  recoveryAmount?: number;
  recoveryResource?: 'Life' | 'Mana';
  recoveryDuration?: number;
  chargesConsumed?: number;
  chargesMax?: number;
  durationSeconds?: number;
}

export interface UnmetRequirements {
  level: boolean;
  str: boolean;
  dex: boolean;
  int: boolean;
}

export interface ItemRequirements {
  level: number;
  str: number;
  dex: number;
  int: number;
  unmet?: UnmetRequirements;
}

export interface ParsedItem {
  id: string;
  rawText: string;
  itemClass: string;
  slot: EquipSlot;
  isWeapon: boolean;
  isTwoHanded: boolean;
  isCasterWeapon: boolean;
  isArmour: boolean;
  isJewellery: boolean;
  rarity: ItemRarity;
  name: string;
  baseType: string;
  itemLevel: number;
  sockets: number;
  properties: ItemProperties;
  requirements: ItemRequirements;
  mods: ParsedMod[];
  corrupted: boolean;
  /** Mirrored and Sanctified items cannot be modified (like Corrupted, but also no runes). */
  mirrored: boolean;
  sanctified: boolean;
  unidentified: boolean;
  /** False for anything GearMaster does not grade (currency, gems, waystones, tablets, relics...). */
  isGradable: boolean;
  hasAdvancedModInfo: boolean;
  parsedAt: number;
}

export type SkillLevelScope =
  | 'all'
  | 'spell'
  | 'attack'
  | 'melee'
  | 'projectile'
  | 'minion'
  | 'trap'
  | 'other';

export type SkillElement = 'fire' | 'cold' | 'lightning' | 'chaos' | 'physical';

/** One "+N to Level of all ... Skills" line, with the restriction it carries. */
export interface SkillLevelMod {
  levels: number;
  scope: SkillLevelScope;
  element?: SkillElement;
}

export interface DerivedStats {
  pDps: number;
  eDps: number;
  cDps: number;
  totalDps: number;
  totalDefense: number;
  totalLife: number; // flat life + life from strength (2 per str in PoE 2)
  flatLife: number;
  flatMana: number;
  totalMana: number; // flat mana + mana from intelligence (2 per int in PoE 2)
  flatSpirit: number;
  spiritPct: number; // global % increased Spirit (only when item has no displayed Spirit property)
  effectiveSpirit: number; // flatSpirit + spiritPct * 1.2 (shared by scoring and comparison checks)
  flatArmour: number; // global flat defences on non-armour items (armour pieces already include local defences in properties)
  flatEvasion: number;
  flatEnergyShield: number;
  armourPct: number; // global % defences on non-armour items
  evasionPct: number;
  energyShieldPct: number;
  fireRes: number;
  coldRes: number;
  lightningRes: number;
  chaosRes: number;
  totalElementalRes: number;
  movementSpeed: number;
  attackSpeedPct: number; // global attack speed only (weapon-local speed is already in APS)
  castSpeedPct: number;
  spellDamagePct: number;
  elementalDamagePct: number;
  chaosDamagePct: number;
  physicalDamagePct: number; // global non-local % Physical Damage and Gain as Extra Physical
  spellPhysicalDamagePct: number; // "% increased Spell Physical Damage"
  minionDamagePct: number; // minions and "Allies in your Presence"
  minionLifePct: number;
  minionSpeedPct: number; // minion/ally attack and cast speed
  attackDamagePct: number; // damage that only applies to attacks ("... with Attacks")
  moreSpellDamagePct: number; // 1.0 caster prefixes on staves/wands/foci ("% more ... Damage")
  critChancePct: number; // global crit only (weapon-local crit is already in the displayed value)
  critBonusPct: number;
  spellCritBonusPct: number; // spell-only Critical Damage Bonus ("Critical Spell Damage Bonus" / "for Spells")
  attackCritBonusPct: number; // attack-only Critical Damage Bonus ("for Attack Damage")
  /** Best single-skill level gain from this item (restrictions do not stack across elements). */
  plusSkillLevels: number;
  skillLevelMods: SkillLevelMod[];
  plusSpellLevels: number;
  plusMeleeLevels: number;
  plusProjectileLevels: number;
  plusMinionLevels: number;
  totalAttributes: number;
  strength: number;
  dexterity: number;
  intelligence: number;
  lifeRegen: number;
  /** "Regenerate #% of maximum Life per second". */
  lifeRegenPct: number;
  lifeOnKill: number;
  manaOnKill: number;
  lifeOnHit: number;
  manaOnHit: number;
  manaRegenPct: number;
  lifeLeechPct: number;
  manaLeechPct: number;
  flatAddedAttackDmg: number; // average flat added attack dmg on Quivers, Rings, Gloves, Amulets
  bowAndProjDamagePct: number;
  ailmentDamagePct: number;
  trapAndCooldownPct: number;
  blockChance: number;
  accuracy: number;
  extraArrows: number; // expected additional arrows (chance lines count as chance / 100)
  openPrefixes: number | null; // null when cannot determine
  openSuffixes: number | null;
  estimatedOpenAffixes: number;
  explicitCount: number;
  maxExplicitAffixes: number;
  emptySockets: number;
}

/** '—' means not graded (unidentified items, non-gear). */
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D' | '—';

export type CalloutSeverity = 'gem' | 'good' | 'craft' | 'warning' | 'trap';

export interface EvalCallout {
  severity: CalloutSeverity;
  title: string;
  detail: string;
}

export interface ModContribution {
  text: string;
  impact: 'high' | 'medium' | 'low' | 'neutral';
  reason: string;
  score: number;
  /** No scoring rule reads this line, so it counts for nothing (often a wording the app doesn't know yet). */
  unread?: boolean;
}

export interface AltMatch {
  characterId: string;
  characterName: string;
  characterLevel: number;
  profileName: string;
  score: number;
  grade: Grade;
  upgradeDelta?: number; // as-is score delta vs the alt's equipped item, at one level
  slotLabel?: string; // the alt's slot that delta is against
  reason: string;
}

export interface ArchetypeMatch {
  profileId: string;
  profileName: string;
  score: number;
  grade: Grade;
  reason: string;
}

export interface KeepForOthersRecommendation {
  kind: 'alt_upgrade' | 'trade_or_alt';
  headline: string;
  detail: string;
  altMatches: AltMatch[];
  archetypeMatches: ArchetypeMatch[];
}

/** What a gear score is made of, so comparisons can say which differences matter. */
export type ScoreFactor =
  | 'damage'
  | 'skillLevels'
  | 'spirit'
  | 'minions'
  | 'speed'
  | 'crit'
  | 'life'
  | 'resistances'
  | 'defences'
  | 'movementSpeed'
  | 'utility';

export type ScoreParts = Partial<Record<ScoreFactor, number>>;

export interface ItemEvaluation {
  item: ParsedItem;
  stats: DerivedStats;
  profileId: string;
  profileName: string;
  score: number; // 0 - 100, the item as it is (craft upside never adds points)
  grade: Grade;
  /** Set when the item is not graded at all. */
  assessment?: 'unidentified' | 'unsupported';
  verdict: string;
  summary: string;
  levelBenchmarkLabel: string;
  /** Level the score was benchmarked at (0 when not graded). */
  benchmarkLevel: number;
  callouts: EvalCallout[];
  modContributions: ModContribution[];
  craftingAdvice: string[];
  relevantSkillLevels?: number;
  incompatibleReason?: string;
  keepForOthers?: KeepForOthersRecommendation;
  /** Points per factor before rounding and caps; absent for jewels, flasks, charms and ungraded items. */
  scoreParts?: ScoreParts;
}

export interface StatDelta {
  key: string;
  label: string;
  equippedValue: number;
  candidateValue: number;
  delta: number;
  deltaPct?: number;
  unit?: string;
  sentiment: 'upgrade' | 'downgrade' | 'neutral';
  /** The stat is a large part of what this slot gives the playstyle. */
  core?: boolean;
}

export type UpgradeVerdict =
  | 'Strong Upgrade'
  | 'Upgrade'
  | 'Sidegrade / Situational'
  | 'Trade-off' // better on paper, capped by a major loss named in the headline
  | 'Craft Potential'
  | 'Downgrade'
  | 'Incompatible';

export interface ComparisonResult {
  equipped: ItemEvaluation;
  candidate: ItemEvaluation;
  scoreDelta: number;
  verdict: UpgradeVerdict;
  headline: string;
  /** The major loss that capped an otherwise positive verdict at Trade-off. */
  cappedBy?: string;
  /** Ordered by how much each difference moves the score. */
  deltas: StatDelta[];
  warnings: string[];
  highlights: string[];
  /** For close calls: which way the differences tip. */
  lean?: 'swap' | 'keep';
}
