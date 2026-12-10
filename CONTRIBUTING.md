# Contributing to PoE2 GearMaster

Thanks for helping keep **PoE2 GearMaster** fast, accurate, and offline-first!

## Quick Start
```bash
npm install
npm test
npm run typecheck
npm run dev          # Fast web preview (no Rust needed)
npm run tauri dev    # Full native desktop overlay (requires Rust + VS C++ Build Tools)
```

CI runs the tests, typecheck and build, then the Rust checks, on every push to `main` and every pull request. To run the Rust checks locally (`npm run build` first, since the Rust build embeds `dist/`):
```bash
npm run build
cd src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

To test the in-app updater against a pre-release, set `POE2GM_TEST_MANIFEST_URL` to that release's `latest.json` URL when building (compile-time only; signature verification still applies).

## Syncing With New PoE 2 Patches (Humans & AI Agents)
This repository includes a standard Agent Skill at [`.agents/skills/poe2-patch-sync/SKILL.md`](.agents/skills/poe2-patch-sync/SKILL.md) (compatible with Antigravity, Claude Code, Codex, Cursor, and Gemini CLI).

Whenever Grinding Gear Games releases a new patch or league:
1. Point your AI coding assistant at `.agents/skills/poe2-patch-sync/SKILL.md` (or follow its checklist manually).
2. Cross-check changes against official GGG patch notes, `poe2db.tw`, and `poe2wiki.net`.
3. Update `src/data/patchMeta.json` and add regression tests under `tests/`.

## Reporting Parser Bugs
If an item from PoE 2 doesn't parse or score as expected, please open an issue containing:
1. The **exact raw text** copied from Path of Exile 2 (`Ctrl+C` or `Ctrl+Alt+C`).
2. Your active **Playstyle Profile**, **Ascendancy**, and **Character Level**.
3. What you expected GearMaster to report.

## Adding a Client Language
GearMaster currently evaluates English client clipboard text only. The engine works in English internally — matching ~250 English text patterns across parser headers, mod lines, base types, and `src/data/` (uniques and roll ranges) — and PoE 2's clipboard text carries no language-neutral stat IDs.

**Intended design (inside the parser):**
1. **Locale-aware structural parsing** — parse headers, rarity, section labels, full-width colons, decimal commas, and `Ctrl+Alt+C` roll ranges according to the detected client language.
2. **Per-mod-line mapping** — map each parsed mod line to its canonical English template for scoring while keeping the original localized text for display. Source translation tables from game data (e.g., `poe2db.tw` publishes item and mod text per client language).
3. **Do not pre-translate raw clipboard text** before parsing — replacing strings across the whole block breaks section boundaries, item names, and numeric ranges.

**Where to start:**
- Header labels used to detect non-English items live in `OTHER_LANGUAGE_ITEM_HEADER_LABELS`, in both `src/engine/parser.ts` and `src-tauri/src/lib.rs`. A copy counts only when one of its first two lines starts with a label.

**Client log catch:**
- Zone tracking in `src-tauri/src/client_log.rs` looks for `"You have entered"` in `Client.txt`, which is likely localized, so zone names would stay empty on non-English clients without locale patterns. Area level and act come from `"Generating level"`, which is likely English on all clients (unverified).

## Rules & Philosophy
- **100% GGG ToS-Safe:** Strictly passive clipboard (`Ctrl+C`) and local `Client.txt` log reading. Never submit PRs that read game memory, inject into the client, or automate keypresses/macros.
- **Offline-First Core:** Core item parsing, scoring, and comparisons must always work locally with zero required external APIs or telemetry. Any optional integrations (e.g., reference lookups or future official GGG OAuth sync) must stay strictly opt-in.
