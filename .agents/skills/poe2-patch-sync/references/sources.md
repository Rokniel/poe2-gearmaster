# Authoritative Path of Exile 2 Reference Sources

When syncing **PoE2 GearMaster** to a new patch, prioritize sources in this exact order of trustworthiness:

## 1. Primary Sources (Source of Truth)
- **Official GGG Patch Notes:** `https://www.pathofexile.com/forum/view-forum/2212`, and posts on `pathofexile2.com/community` (1.0.0: `https://pathofexile2.com/community/post/683`)
  - `pathofexile2.com` posts render with JavaScript only: a plain HTTP fetch returns just the site title. Read them in a browser.
  - When the notes and PoE2DB disagree, the notes win: PoE2DB can lag a patch by days (it still served 0.x data two days before 1.0 launched).
  - Authoritative for every class, ascendancy, balance shift, crafting change, and reworked/new Unique.
  - Patch notes are huge (15,000–40,000 words). Search by section headings:
    - `New Content and Features`
    - `Character Balance` / `Ascendancy`
    - `Item Balance` / `Unique Item Balance`
    - `Crafting` / `Runes` / `Soul Cores`
    - `Jewel` / `Flask` / `Charm`
- **PoE2DB (Datamined Game Data):** `https://poe2db.tw/us/`
  - Authoritative for exact **internal `Item Class:` strings** (e.g., `Quarterstaves`, `Warstaves`, `Foci`, `Talismans`, `Traps`), exact **modifier wording**, affix tier caps, and Unique item mod lines.
  - Useful sub-pages:
    - `https://poe2db.tw/us/Modifiers` (exact mod text patterns for `calculator.ts`)
    - `https://poe2db.tw/us/Unique_item` (exact Unique names & mechanic wording for `uniques.json` and `uniqueEvaluator.ts`)
    - `https://poe2db.tw/us/Runes` and `https://poe2db.tw/us/Soul_Cores`
- **Path of Exile 2 Community Wiki:** `https://www.poe2wiki.net/wiki/Path_of_Exile_2_Wiki`
  - Best for human-readable explanations of mechanics (e.g., how `Coal Stoker`, `Crimson Power`, `Widowhail`, `Ghostwrithe`, or `Necrotic Poison` work in practice) and campaign Act/Zone lists.

## 2. Secondary Sources (Meta Context Only)
- **poe.ninja (PoE 2 Builds):** `https://poe.ninja/` — useful to see which mainstream leveling/early-endgame archetypes players actually run, so `BUILTIN_PROFILES` stays aligned with real player behavior.
- **Maxroll / Mobalytics PoE 2 Leveling Guides:** Useful for sanity-checking campaign leveling priorities (e.g., when resists/flask tiers spike across Acts 1–6). Always cross-check numeric claims against GGG Patch Notes or PoE2DB.

## 3. Common Pitfalls to Avoid
- **Never copy PoE 1 wiki pages (`poewiki.net`)** — PoE 2 uses `poe2wiki.net` and has completely different crafting orbs, skill gem linking, flask/charm mechanics, and `Strength → +2 Life` scaling.
- **Always confirm exact `Ctrl+C` clipboard lines** when GGG adds a new item category or warning header (for example, inactive Weapon Sets prepend `You cannot use this item. Its stats will be ignored` above a `--------` divider before the item name).
