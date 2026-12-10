import { describe, expect, it } from 'vitest';
import { parsePoE2Item } from '../src/engine/parser';
import { evaluateItem } from '../src/engine/evaluator';
import { DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';
import { describePlaystyleValues, focusAddsNothing, resolveEffectiveWeights } from '../src/engine/ascendancies';
import { exportProfileToString, importProfileFromString } from '../src/engine/profileCodec';

const FIRE_RES_RING = `Item Class: Rings
Rarity: Rare
Ember Band
Ruby Ring
--------
Requires: Level 24
--------
Item Level: 26
--------
+32% to Fire Resistance
+30 to maximum Life`;

const HIGH_ES_BODY = `Item Class: Body Armours
Rarity: Rare
Crimson Shroud
Silk Robe
--------
Energy Shield: 115 (augmented)
--------
Requires: Level 26, 48 Int
--------
Item Level: 28
--------
+45 to maximum Energy Shield
+22% to Cold Resistance`;

describe('Ascendancy Modifier Layer', () => {
  it('boosts Fire Resistance items for Smith of Kitava (Coal Stoker) and emits synergy callout', () => {
    const profile = getProfileById('playstyle_phys_melee');
    const ring = parsePoE2Item(FIRE_RES_RING)!;
    const prio = { ...DEFAULT_PRIORITIES, characterLevel: 26 };

    const baseEval = evaluateItem(ring, profile, prio, '');
    const smithEval = evaluateItem(ring, profile, prio, 'Smith of Kitava');

    expect(smithEval.score).toBeGreaterThan(baseEval.score);
    expect(smithEval.callouts.some((c) => c.title.includes('Smith of Kitava'))).toBe(true);
  });

  it('scores high Energy Shield Body Armour higher for Blood Mage (Crimson Power)', () => {
    const profile = getProfileById('playstyle_ele_caster');
    const body = parsePoE2Item(HIGH_ES_BODY)!;
    const prio = { ...DEFAULT_PRIORITIES, characterLevel: 26 };

    const baseEval = evaluateItem(body, profile, prio, '');
    const bloodEval = evaluateItem(body, profile, prio, 'Blood Mage');

    expect(bloodEval.score).toBeGreaterThan(baseEval.score);
    expect(bloodEval.callouts.some((c) => c.title.includes('Blood Mage'))).toBe(true);
  });

  it('respects disableAscendancyModifiers toggle and round-trips it in POE2GM1 export/import', () => {
    const base = getProfileById('playstyle_ele_caster');
    const manualOnly = {
      ...base,
      name: 'Exact Manual Blood Mage',
      disableAscendancyModifiers: true,
      isCustom: true,
    };

    const resolved = resolveEffectiveWeights(manualOnly, 'Blood Mage');
    expect(resolved.modifier).toBeNull();
    expect(resolved.appliedDeltas).toEqual([]);
    expect(resolved.weights).toEqual(manualOnly.weights);

    const code = exportProfileToString(manualOnly);
    const decoded = importProfileFromString(code);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.profile.disableAscendancyModifiers).toBe(true);
    }
  });

  it('supports adding custom positive and negative nudges to any ascendancy (e.g. Deadeye) and exporting them', () => {
    const bowProfile = getProfileById('playstyle_ele_bow');
    const overrides = {
      Deadeye: {
        weightDeltas: [
          { key: 'crit' as const, delta: 0.25 },
          { key: 'armour' as const, delta: -0.15 },
        ],
        highlightChaosRes: true,
      },
    };

    const resolved = resolveEffectiveWeights(bowProfile, 'Deadeye', overrides);
    expect(resolved.modifier?.isCustomOverride).toBe(true);
    expect(resolved.weights.crit).toBeCloseTo(0.85, 2);
    expect(resolved.weights.armour).toBeCloseTo(0.05, 2);
    expect(resolved.modifier?.highlightChaosRes).toBe(true);

    // Round-trip inside POE2GM1 export/import when suggestedAscendancy is set
    const customBow = {
      ...bowProfile,
      name: 'Crit Deadeye Bow',
      suggestedClass: 'Ranger' as const,
      suggestedAscendancy: 'Deadeye',
      isCustom: true,
    };
    const code = exportProfileToString(customBow, overrides.Deadeye);
    const decoded = importProfileFromString(code);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.ascendancyOverride?.weightDeltas).toEqual([
        { key: 'crit', delta: 0.25 },
        { key: 'armour', delta: -0.15 },
      ]);
      expect(decoded.ascendancyOverride?.highlightChaosRes).toBe(true);
    }
  });

  it('allows overriding built-in ascendancy mechanics (e.g. turning off Crimson Power on Blood Mage)', () => {
    const caster = getProfileById('playstyle_ele_caster');
    const body = parsePoE2Item(HIGH_ES_BODY)!;
    const prio = { ...DEFAULT_PRIORITIES, characterLevel: 26 };

    const customOverrides = {
      'Blood Mage': {
        weightDeltas: [{ key: 'life' as const, delta: 0.1 }],
        bodyEsAsLife: false,
      },
    };

    const defaultBlood = evaluateItem(body, caster, prio, 'Blood Mage');
    const customBlood = evaluateItem(body, caster, prio, 'Blood Mage', customOverrides);

    expect(defaultBlood.callouts.some((c) => c.title.includes('Body ES → Life'))).toBe(true);
    expect(customBlood.callouts.some((c) => c.title.includes('Body ES → Life'))).toBe(false);
    expect(customBlood.score).toBeLessThan(defaultBlood.score);
  });

  it('applies split attribute and recovery deltas to Gemling Legionnaire, Blood Mage, and Stormweaver', () => {
    const caster = getProfileById('playstyle_ele_caster');

    const gemling = resolveEffectiveWeights(caster, 'Gemling Legionnaire').weights;
    expect(gemling.strength).toBeCloseTo(caster.weights.strength + 0.45, 2);
    expect(gemling.dexterity).toBeCloseTo(caster.weights.dexterity + 0.45, 2);
    // 0.6 + 0.45 clamps at the 1.0 weight ceiling.
    expect(gemling.intelligence).toBe(1);

    const blood = resolveEffectiveWeights(caster, 'Blood Mage').weights;
    expect(blood.lifeRecovery).toBeCloseTo(caster.weights.lifeRecovery + 0.15, 2);
    expect(blood.manaRecovery).toBe(caster.weights.manaRecovery);

    const storm = resolveEffectiveWeights(caster, 'Stormweaver').weights;
    expect(storm.manaRecovery).toBeCloseTo(caster.weights.manaRecovery + 0.2, 2);
    expect(storm.lifeRecovery).toBe(caster.weights.lifeRecovery);
  });
});

describe('Build focus', () => {
  const minion = getProfileById('playstyle_minion_army');
  const main = Math.max(minion.weights.plusSkillLevels, minion.weights.minionDamage, minion.weights.spirit);

  it("scores a picked stat like the playstyle's main stats, and never lowers one", () => {
    const { weights } = resolveEffectiveWeights(minion, undefined, undefined, ['crit', 'spirit']);
    expect(minion.weights.crit).toBeLessThan(main);
    expect(weights.crit).toBe(main);
    expect(weights.spirit).toBe(minion.weights.spirit);
    // Resistances and Movement Speed have their own toggles, so a stray pick changes nothing.
    expect(resolveEffectiveWeights(minion, undefined, undefined, ['chaosRes']).weights).toEqual(minion.weights);
  });

  it('raises the grade of items with the picked stat', () => {
    const ring = parsePoE2Item(`Item Class: Rings
Rarity: Rare
Keen Band
Ruby Ring
--------
Requires: Level 24
--------
Item Level: 26
--------
+30 to maximum Life
+22% to Critical Damage Bonus
18% increased Critical Hit Chance`)!;
    const prio = { ...DEFAULT_PRIORITIES, characterLevel: 26 };
    const plain = evaluateItem(ring, minion, prio);
    const focused = evaluateItem(ring, minion, { ...prio, buildFocus: ['crit' as const] });
    expect(focused.score).toBeGreaterThan(plain.score);
  });

  it('names the picks beside the values line, not in it', () => {
    const { weights } = resolveEffectiveWeights(minion, undefined, undefined, ['spirit', 'life']);
    const values = describePlaystyleValues(weights, ['spirit', 'life']);
    expect(values).toContain('Minion Damage');
    expect(values).not.toContain('Spirit');
    expect(values).not.toMatch(/\bLife\b/);
    expect(describePlaystyleValues(minion.weights)).toContain('Spirit');
  });

  it('tells which picks would change no weight', () => {
    // The minion playstyle's main stats gain nothing; a stat it ignores does.
    expect(focusAddsNothing(minion.weights, [], 'minionDamage')).toBe(true);
    expect(focusAddsNothing(minion.weights, [], 'crit')).toBe(false);
    // A group counts only when every member is covered, here by the other pick.
    expect(focusAddsNothing(minion.weights, [], 'attributes')).toBe(false);
    expect(focusAddsNothing(minion.weights, ['attributes'], 'strength')).toBe(true);
    expect(focusAddsNothing(minion.weights, ['strength'], 'attributes')).toBe(false);
  });

  it('lifts all members when focusing a group (All Attributes / All Recovery)', () => {
    const { weights } = resolveEffectiveWeights(minion, undefined, undefined, ['attributes', 'leechAndSustain']);
    expect(weights).toMatchObject({
      strength: main,
      dexterity: main,
      intelligence: main,
      lifeRecovery: main,
      manaRecovery: main,
    });
  });
});
