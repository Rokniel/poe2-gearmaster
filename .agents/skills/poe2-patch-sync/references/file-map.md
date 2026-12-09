# Patch Note Category → Repository File Map

Use this table to jump straight to the exact files affected by a Path of Exile 2 patch:

| Patch Note Change | Files to Update | What to Check / Add |
|---|---|---|
| **Version / League Launch** | `src/data/patchMeta.json` | Update `gameVersion`, `league`, `launchDate`, `lastSyncedAt`, and `notes`. |
| **New Class or Ascendancy** | `src/engine/classes.ts` | Add class to `POE2_CLASSES` and ascendancy names to `ascendancies[]`. |
| **Ascendancy Gear-Scaling Twist** | `src/engine/ascendancies.ts`<br>`src/engine/evaluator.ts` | Add/update `ASCENDANCY_MODIFIERS` (only for ascendancies that genuinely alter item stat weights or special mechanics). |
| **New Weapon / Offhand / Item Class** | `src/engine/parser.ts`<br>`src/engine/classes.ts`<br>`src/engine/profiles.ts` | Add internal `Item Class:` string to `WEAPON_CLASSES`, `TWO_HAND_CLASSES`, `CASTER_WEAPON_CLASSES`, or `ARMOUR_CLASSES`, plus `ALL_WEAPON_CLASSES` and relevant Playstyles. |
| **Clipboard Layout / Header / `Requires:` Change** | `src/engine/parser.ts`<br>`src-tauri/src/lib.rs` | Update `parsePoE2Item`, `isPropertySection`, `isMetaLine`, and `looks_like_poe2_item`. Add a real clipboard fixture test in `tests/engine.test.ts`. |
| **New Mod Text or Stat Scaling Shift** (e.g., Ailments, Crit, Traps, Flat Attack Dmg, Block) | `src/types/item.ts`<br>`src/engine/calculator.ts`<br>`src/engine/evaluator.ts` | Extract stat in `calculateDerivedStats`, score & emit callouts in `evaluateItem`, and add metric chip in `src/components/EvalCard.tsx` if helpful. |
| **New or Reworked Uniques** | `src/data/uniques.json`<br>`src/engine/uniqueEvaluator.ts` | Add notable leveling/build-defining Uniques to `uniques.json`; add reusable mechanic regexes to `UNIQUE_MECHANIC_PATTERNS` so unknown Uniques are handled automatically. |
| **Jewel, Flask, or Charm Changes** | `src/engine/specialEvaluators.ts`<br>`src/engine/calculator.ts` | Update affix caps, recovery curves, charm roles, or jewel mod weights. Add tests in `tests/specialItems.test.ts`. |
| **New Campaign Acts / Zone Area IDs** | `src-tauri/src/client_log.rs` | Update `infer_act_from_area_id` if GGG adds new Act or Endgame area prefixes. |
| **Regression Tests** | `tests/engine.test.ts`<br>`tests/slots.test.ts`<br>`tests/profiles.test.ts`<br>`tests/ascendancy.test.ts`<br>`tests/specialItems.test.ts`<br>`tests/uniques.test.ts` | Ensure every new rule or format quirk has a deterministic unit test. |
