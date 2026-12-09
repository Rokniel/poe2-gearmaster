import { describe, expect, it } from 'vitest';
import { parsePoE2Item } from '../src/engine/parser';
import { evaluateItem } from '../src/engine/evaluator';
import {
  buildCraftPlan,
  createCraftStep,
  isSameCraftBase,
} from '../src/engine/crafting';
import { DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';

const NORMAL_BOW = `Item Class: Bows
Rarity: Normal
Dualstring Bow
--------
Physical Damage: 22-41
Critical Hit Chance: 5.00%
Attacks per Second: 1.15
--------
Requires: Level 28, 52 Dex
--------
Sockets: S S
--------
Item Level: 32
--------
{ Implicit Modifier — Attack }
+1(50)% Surpassing chance to fire an additional Arrow`;

const MAGIC_1MOD_GOOD_BOW = `Item Class: Bows
Rarity: Magic
Heavy Dualstring Bow
--------
Physical Damage: 36-68 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.15
--------
Requires: Level 28, 52 Dex
--------
Sockets: S S
--------
Item Level: 32
--------
{ Implicit Modifier — Attack }
+1(50)% Surpassing chance to fire an additional Arrow
--------
{ Prefix Modifier "Heavy" (Tier: 6) — Damage, Physical, Attack }
65(60-69)% increased Physical Damage`;

const MAGIC_2MOD_STRONG_BOW = `Item Class: Bows
Rarity: Magic
Heavy Dualstring Bow of Skill
--------
Physical Damage: 36-68 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.32 (augmented)
--------
Requires: Level 28, 52 Dex
--------
Sockets: S S
--------
Item Level: 32
--------
{ Implicit Modifier — Attack }
+1(50)% Surpassing chance to fire an additional Arrow
--------
{ Prefix Modifier "Heavy" (Tier: 6) — Damage, Physical, Attack }
65(60-69)% increased Physical Damage
{ Suffix Modifier "of Skill" (Tier: 4) — Attack, Speed }
15(14-16)% increased Attack Speed`;

const RARE_3MOD_GOOD_BOW = `Item Class: Bows
Rarity: Rare
Storm Song
Dualstring Bow
--------
Physical Damage: 46-84 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.32 (augmented)
--------
Requires: Level 28, 52 Dex
--------
Sockets: S S
--------
Item Level: 32
--------
{ Implicit Modifier — Attack }
+1(50)% Surpassing chance to fire an additional Arrow
--------
{ Prefix Modifier "Heavy" (Tier: 6) — Damage, Physical, Attack }
65(60-69)% increased Physical Damage
{ Prefix Modifier "Polished" (Tier: 6) — Damage, Physical, Attack }
Adds 10(8-11) to 18(16-20) Physical Damage
{ Suffix Modifier "of Skill" (Tier: 4) — Attack, Speed }
15(14-16)% increased Attack Speed`;

const RARE_4MOD_WHIFF1_BOOTS = `Item Class: Boots
Rarity: Rare
Dusk Stride
Steeltoe Boots
--------
Armour: 65
--------
Requires: Level 32, 48 Str
--------
Item Level: 34
--------
+45 to maximum Life
+15% to Fire Resistance
+12% to Cold Resistance
+8% to Light Radius`;

const RARE_5MOD_WHIFF2_BOOTS = `Item Class: Boots
Rarity: Rare
Dusk Stride
Steeltoe Boots
--------
Armour: 65
--------
Requires: Level 32, 48 Str
--------
Item Level: 34
--------
+45 to maximum Life
+15% to Fire Resistance
+12% to Cold Resistance
+8% to Light Radius
4 to 7 Physical Thorns damage`;

const RARE_3MOD_START_BOOTS = `Item Class: Boots
Rarity: Rare
Dusk Stride
Steeltoe Boots
--------
Armour: 65
--------
Requires: Level 32, 48 Str
--------
Item Level: 34
--------
+45 to maximum Life
+15% to Fire Resistance
+12% to Cold Resistance`;

describe('PoE 2 Crafting Mode Engine', () => {
  const bowProfile = getProfileById('playstyle_ele_bow');
  const prio34 = { ...DEFAULT_PRIORITIES, characterLevel: 34 };

  it('tracks a Normal -> Magic (1 mod) -> Magic (2 mod) -> Rare craft across base name changes with PoE 2 currency suggestions', () => {
    const p1 = parsePoE2Item(NORMAL_BOW)!;
    const p2 = parsePoE2Item(MAGIC_1MOD_GOOD_BOW)!;
    const p3 = parsePoE2Item(MAGIC_2MOD_STRONG_BOW)!;
    const p4 = parsePoE2Item(RARE_3MOD_GOOD_BOW)!;

    expect(isSameCraftBase(p1, p2)).toBe(true);
    expect(isSameCraftBase(p2, p3)).toBe(true);
    expect(isSameCraftBase(p3, p4)).toBe(true);

    const s1 = createCraftStep(p1, evaluateItem(p1, bowProfile, prio34));
    const plan1 = buildCraftPlan([s1], bowProfile, prio34);
    expect(plan1.status).toBe('keep_going');
    expect(plan1.suggestions.some((s) => s.currency.includes('Essence'))).toBe(true);
    expect(plan1.suggestions.some((s) => s.currency === 'Orb of Transmutation')).toBe(true);
    // Strict PoE 2 accuracy: never recommend PoE 1 orbs
    expect(JSON.stringify(plan1)).not.toMatch(/Alteration|Scouring|Crafting Bench/i);

    const s2 = createCraftStep(p2, evaluateItem(p2, bowProfile, prio34), s1);
    expect(s2.addedMods.some((m) => m.includes('65% increased Physical Damage'))).toBe(true);
    expect(s2.scoreDelta).toBeGreaterThan(0);
    const plan2 = buildCraftPlan([s1, s2], bowProfile, prio34);
    expect(plan2.status).toBe('keep_going');
    expect(plan2.suggestions[0].currency).toBe('Orb of Augmentation');

    const s3 = createCraftStep(p3, evaluateItem(p3, bowProfile, prio34), s2);
    expect(s3.addedMods.some((m) => m.includes('15% increased Attack Speed'))).toBe(true);
    const plan3 = buildCraftPlan([s1, s2, s3], bowProfile, prio34);
    expect(plan3.status).toBe('keep_going');
    expect(plan3.suggestions.some((s) => s.currency.includes('Greater'))).toBe(true);
    expect(plan3.suggestions.some((s) => s.currency === 'Regal Orb')).toBe(true);

    const s4 = createCraftStep(p4, evaluateItem(p4, bowProfile, prio34), s3);
    expect(s4.scoreDelta).toBeGreaterThan(0);
    const plan4 = buildCraftPlan([s1, s2, s3, s4], bowProfile, prio34);
    expect(plan4.status).toBe('keep_going');
    expect(plan4.suggestions.some((s) => s.currency === 'Exalted Orb')).toBe(true);
    expect(plan4.suggestions.some((s) => s.currency.includes('Runes'))).toBe(true);
  });

  it('tells the player to stop burning Exalted Orbs after two consecutive dead rolls on a weak Rare', () => {
    const melee = getProfileById('playstyle_phys_melee');
    const b1 = parsePoE2Item(RARE_3MOD_START_BOOTS)!;
    const b2 = parsePoE2Item(RARE_4MOD_WHIFF1_BOOTS)!;
    const b3 = parsePoE2Item(RARE_5MOD_WHIFF2_BOOTS)!;

    const s1 = createCraftStep(b1, evaluateItem(b1, melee, prio34));
    const s2 = createCraftStep(b2, evaluateItem(b2, melee, prio34), s1);
    const s3 = createCraftStep(b3, evaluateItem(b3, melee, prio34), s2);

    expect(s2.outcome).toBe('dead_roll');
    expect(s3.outcome).toBe('dead_roll');

    const plan = buildCraftPlan([s1, s2, s3], melee, prio34);
    expect(plan.status).toBe('stop_abandon');
    expect(plan.headline).toMatch(/dead rolls|stop/i);
  });

  it('stops crafting immediately on incompatible weapon bases and outdated low-iLvl bases', () => {
    const mace = parsePoE2Item(`Item Class: Two Hand Maces
Rarity: Magic
Reaver's Leaden Greathammer of Dueling
--------
Physical Damage: 88-119 (augmented)
Attacks per Second: 1.10
--------
Requires: Level 33, 60 (unmet) Str
--------
Item Level: 34
--------
31% increased Physical Damage
+3 to Level of all Melee Skills`)!;

    const maceStep = createCraftStep(mace, evaluateItem(mace, bowProfile, prio34));
    const macePlan = buildCraftPlan([maceStep], bowProfile, prio34);
    expect(macePlan.status).toBe('stop_abandon');
    expect(macePlan.statusLabel).toContain('Wrong Base');

    const outdatedBow = parsePoE2Item(`Item Class: Bows
Rarity: Normal
Shortbow
--------
Physical Damage: 6-11
Attacks per Second: 1.25
--------
Requires: Level 4, 10 Dex
--------
Item Level: 6`)!;
    const oldStep = createCraftStep(outdatedBow, evaluateItem(outdatedBow, bowProfile, prio34));
    const oldPlan = buildCraftPlan([oldStep], bowProfile, prio34);
    expect(oldPlan.status).toBe('stop_abandon');
    expect(oldPlan.statusLabel).toContain('Outdated');
  });

  it('caps Flasks at 2-mod Magic (never suggests Regal Orbs) and locks Corrupted items', () => {
    const magicFlask = parsePoE2Item(`Item Class: Life Flasks
Rarity: Magic
Bubbling Colossal Life Flask of the Brewer
--------
Recovers 450 Life over 3 Seconds
Consumes 10 of 70 Charges on use
--------
Requires: Level 32
--------
Item Level: 34
--------
55% of Recovery applied Instantly
0.20 Charges gained per Second`)!;

    const flaskStep = createCraftStep(magicFlask, evaluateItem(magicFlask, bowProfile, prio34));
    const flaskPlan = buildCraftPlan([flaskStep], bowProfile, prio34);
    expect(flaskPlan.status).toBe('finish_and_equip');
    expect(flaskPlan.suggestions).toHaveLength(0);

    const corruptedBow = parsePoE2Item(`${RARE_3MOD_GOOD_BOW}\n--------\nCorrupted`)!;
    const corrStep = createCraftStep(corruptedBow, evaluateItem(corruptedBow, bowProfile, prio34));
    const corrPlan = buildCraftPlan([corrStep], bowProfile, prio34);
    expect(corrPlan.status).toBe('locked');
  });
});
