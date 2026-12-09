export interface SampleItem {
  id: string;
  label: string;
  description: string;
  recommendedProfileId: string;
  role: 'equipped' | 'candidate';
  rawText: string;
}

export const SAMPLE_ITEMS: SampleItem[] = [
  {
    id: 'wand_mediocre_rare',
    label: 'Shiny Rare Wand (Equipped)',
    description: 'Looks nice because it is Rare with 5 mods, but lacks +Skill Levels.',
    recommendedProfileId: 'sorceress_ele_caster',
    role: 'equipped',
    rawText: `Item Class: Wands
Rarity: Rare
Blight Weaver
Volatile Wand
--------
Requirements:
Level: 24
Int: 46
--------
Item Level: 26
--------
Grants Skill: Level 7 Volatile Dead
--------
38% increased Spell Damage
+22 to maximum Mana
11% increased Critical Hit Chance for Spells
+14% to Cold Resistance
+9 to Intelligence`,
  },
  {
    id: 'wand_secret_gem_magic',
    label: 'Secret Magic "Leveling Stick" Wand (Candidate)',
    description: 'Only a blue Magic wand — looks mediocre at a glance, actually crushes the Rare!',
    recommendedProfileId: 'sorceress_ele_caster',
    role: 'candidate',
    rawText: `Item Class: Wands
Rarity: Magic
Archmage's Attuned Wand of Alacrity
--------
Requirements:
Level: 22
Int: 42
--------
Item Level: 25
--------
{ Prefix Modifier "Archmage's" (Tier: 2) — Caster, Gem }
+2 to Level of all Lightning Spell Skills
{ Suffix Modifier "of Alacrity" (Tier: 2) — Caster, Speed }
19(17-20)% increased Cast Speed`,
  },
  {
    id: 'mace_equipped',
    label: 'Act 2 Rare 2H Mace (Equipped)',
    description: 'Solid early campaign mace.',
    recommendedProfileId: 'warrior_phys_slam',
    role: 'equipped',
    rawText: `Item Class: Two Hand Maces
Rarity: Rare
Skull Crusher
Felled Greatclub
--------
Physical Damage: 52-88 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.05
--------
Requirements:
Level: 24
Str: 62
--------
Sockets: S
--------
Item Level: 25
--------
20% increased Physical Damage (rune)
--------
44% increased Physical Damage
Adds 6 to 12 Physical Damage
+18 to Strength
+14% to Fire Resistance`,
  },
  {
    id: 'mace_candidate_sockets',
    label: 'High-Roll 2H Mace w/ 2 Empty Sockets (Candidate)',
    description: 'Higher raw DPS AND 2 empty rune sockets + open affix for crafting.',
    recommendedProfileId: 'warrior_phys_slam',
    role: 'candidate',
    rawText: `Item Class: Two Hand Maces
Rarity: Rare
Grim Maul
Oak Greathammer
--------
Physical Damage: 68-114 (augmented)
Elemental Damage: 12-24 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.15 (augmented)
--------
Requirements:
Level: 26
Str: 66
--------
Sockets: S S
--------
Item Level: 28
--------
{ Prefix Modifier "Heavy" (Tier: 3) — Damage, Physical }
68(65-79)% increased Physical Damage
{ Prefix Modifier "Glinting" (Tier: 4) — Damage, Physical }
Adds 10(8-12) to 21(18-24) Physical Damage
{ Suffix Modifier "of Skill" (Tier: 3) — Attack, Speed }
11(10-13)% increased Attack Speed`,
  },
  {
    id: 'boots_no_ms_trap',
    label: 'High-Res Boots WITHOUT Move Speed (Trap)',
    description: 'Great life & resists, but 0% Movement Speed.',
    recommendedProfileId: 'general_leveling',
    role: 'candidate',
    rawText: `Item Class: Boots
Rarity: Rare
Iron Treads
Rough Greaves
--------
Armour: 145 (augmented)
--------
Requirements:
Level: 25
Str: 44
--------
Item Level: 27
--------
+56 to maximum Life
+26% to Fire Resistance
+24% to Lightning Resistance
+14 to Strength`,
  },
  {
    id: 'sceptre_minion',
    label: 'Minion Sceptre (+2 Minions & High Spirit)',
    description: 'Classic Witch leveling jackpot.',
    recommendedProfileId: 'witch_minions',
    role: 'candidate',
    rawText: `Item Class: Sceptres
Rarity: Rare
Soul Shepherd
Rattling Sceptre
--------
Spirit: 148 (augmented)
--------
Requirements:
Level: 26
Str: 28
Int: 46
--------
Item Level: 28
--------
Grants Skill: Level 8 Skeletal Warrior
--------
48% increased Spirit
+2 to Level of all Minion Skills
Minions deal 34% increased Damage
+18% to Cold Resistance`,
  },
];
