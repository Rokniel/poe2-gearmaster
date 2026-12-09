---
name: poe2-patch-sync
description: >
  Sync PoE2 GearMaster's offline evaluation engine, Unique knowledge base, classes,
  ascendancies, and clipboard parser with official Grinding Gear Games Path of Exile 2
  patch notes, PoE2 Wiki, and PoE2DB. Use whenever a new PoE 2 patch or league launches,
  when adding reworked/new Uniques, or when verifying mod wording and item classes.
---

# PoE2 GearMaster — Patch Notes & Resource Sync Skill

This skill guides AI coding agents and human contributors through updating **PoE2 GearMaster**'s local evaluation knowledge base whenever Grinding Gear Games releases a new *Path of Exile 2* patch, league, or itemization overhaul.

## Core Principles

1. **Stay 100% PoE 2 accurate (never bleed PoE 1 rules in):** PoE 2 has no Alteration/Scouring orbs or Crafting Bench; Chaos Orbs remove 1 mod and add 1 mod; Essences upgrade Magic → Rare and never apply to Normal items (Perfect Essences replace a mod on a Rare); Runes, Soul Cores and Idols (collectively Augments) go into `S` sockets; corrupted items take no orbs but their empty sockets can still be filled, while mirrored and sanctified items can't be changed at all; Desecrated mods show as their own clipboard tag; Skills are socketed independently of armour links.
2. **Prefer primary sources:** Use official GGG patch notes first, verify exact item/mod wording on `poe2db.tw` and `poe2wiki.net`, and treat third-party blog summaries as secondary. See [references/sources.md](references/sources.md).
3. **Keep defaults lean for new players:** Do not bloat `BUILTIN_PROFILES` with 40+ niche presets. Keep mainstream pick-up-and-go Playstyles (~10–13 max), encode stat-twisting Ascendancies in `src/engine/ascendancies.ts`, and keep Unique knowledge data-driven in `src/data/uniques.json`.
4. **Never guess clipboard formatting:** Whenever GGG changes `Ctrl+C` / `Ctrl+Alt+C` text layout, require a real pasted example and add a regression unit test under `tests/`.

---

## Step-by-Step Patch Sync Workflow

### Step 1: Check Current Sync Baseline
Read `src/data/patchMeta.json` to see which `gameVersion`, `league`, and `lastSyncedAt` the repository currently reflects.

### Step 2: Pull & Filter Relevant Patch Note Sections
Using web search or user-supplied patch note URLs/text, scan the GGG patch notes **only** for sections that affect item evaluation (skip audio, MTX, quest lore, UI/controller fixes, and minor monster tweaks):

1. **New Classes & Ascendancies** (and Ascendancy reworks that change *which stats an item needs*, e.g. Life → Crit, Fire Res → All Res, Body ES → Life, Attributes, Chaos Res, Spirit).
2. **New Item Classes & Weapon/Offhand Types** (e.g., Swords, Daggers, Traps, Flails, Talismans, Bucklers, Foci, Warstaves/Quarterstaves).
3. **Clipboard Format & Modifier Wording Changes** (e.g., `Requires:` syntax, Rune/Soul Core tags, Fracture/Desecrated tags, Flask/Charm property lines).
4. **Core Stat & Scaling Rebalances** (e.g., Crit chance moved from tree/jewels to local weapon rolls; Ailment/Poison/Bleed buffs; Strength-to-Life ratio; Movement Speed tiers; Affix caps on Jewels/Flasks/Charms).
5. **Unique Item Reworks & Iconic Leveling Uniques** (new build-enabling mechanics, reworked leveling staples, or newly added chase Uniques).
6. **Crafting Currency & Socketable Changes** (Runes, Soul Cores, Essences, Orbs, Omens).

### Step 3: Draft a Short Impact Summary Before Editing
Before changing code, list:
- Target PoE 2 patch version & league name
- Exact bullet list of impacted files from [references/file-map.md](references/file-map.md)
- Any ambiguous changes that need verification on `poe2db.tw` / `poe2wiki.net`

### Step 4: Apply Targeted Code & Data Updates
Follow [references/file-map.md](references/file-map.md) to update only the affected modules:
- **Classes / Ascendancies:** `src/engine/classes.ts` and `src/engine/ascendancies.ts`
- **Item Classes / Clipboard Parser:** `src/engine/parser.ts` and `src/engine/calculator.ts`
- **Scoring & Playstyles:** `src/engine/profiles.ts`, `src/engine/evaluator.ts`, `src/engine/specialEvaluators.ts`
- **Unique Items:** `src/data/uniques.json` (curated staples) and `src/engine/uniqueEvaluator.ts` (generic mechanic patterns)
- **Client.txt Area IDs / Acts:** `src-tauri/src/client_log.rs`
- **Version Stamp:** Update `src/data/patchMeta.json` with the new `gameVersion`, `league`, `lastSyncedAt`, and concise `notes`.

### Step 5: Verify & Add Regression Tests
1. Add unit tests in `tests/` covering every new item class, mod wording, ascendancy tweak, or Unique mechanic introduced in the patch.
2. Run the full verification suite:
   ```bash
   npm test
   npm run typecheck
   npm run build
   cargo check --offline --manifest-path src-tauri/Cargo.toml
   ```
3. Commit changes with a clear conventional commit message such as:
   `feat(data): sync offline rules and uniques for PoE2 v1.X.0`
