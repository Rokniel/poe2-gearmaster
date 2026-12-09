# PoE2 GearMaster

A lightweight, **offline-first**, **ToS-safe** leveling & gear evaluator for **Path of Exile 2** built with **Tauri v2** (Rust + Windows WebView2 + React + TypeScript).

Designed to answer the two hardest questions while leveling in PoE 2:
1. **"Wait — is this seemingly mediocre item actually a great leveling stick?"**
2. **"Is Item B actually better than the Item A I'm wearing right now?"**

---

## Key Features

- **Ultra-Lightweight Desktop Shell (Tauri v2):** Uses Windows' built-in Edge WebView2 instead of bundling Chromium (~5–10 MB installer, ~35–55 MB RAM).
- **Local, Instant Evaluation Engine:** Every item score, comparison, and crafting tip runs locally (<10ms) using transparent, deterministic math and rules — no accounts, API keys, or external servers required to evaluate gear.
- **Toggleable Display Modes (`Alt+Shift+M`):**
  - **Single-Screen Overlay (Default):** Frameless, per-pixel transparent HUD card with live opacity control that floats cleanly over PoE 2 (*Windowed Fullscreen*). Press `Esc` to hide or `Alt+G` to toggle.
  - **Dual-Monitor Companion Mode:** Responsive dashboard with all 12 worn gear slots (Weapon Set I & II, Ring 1 & 2), detailed modifier impact breakdowns, collapsible narrow-screen sections, and recent item history.
- **100% Passive & GGG ToS-Safe:** Reads Path of Exile 2's built-in `Ctrl+C` / `Ctrl+Alt+C` clipboard text and passively tails `logs/Client.txt` for live Act, Zone, and Area Level tracking. Zero memory reading, zero game file modification, zero automated macros.
- **Decoupled Class → Ascendancy → Playstyle Profiles + Sharing:**
  - 11 pick-up-and-go Playstyles supporting multi-weapon setups (including Bow + Melee Weapon Swap), plus an automatic & customizable **Ascendancy Modifier Layer**.
  - Built-in **Profile Editor** and copy-pasteable **`POE2GM1:`** export/import strings for sharing custom leveling profiles.
- **Full Item Coverage:**
  - Weapons, Armour, Offhands & Jewellery with A vs. B slot comparison, Rune socket & open affix crafting tips, and **"Secret Magic Leveling Gem"** / **Trap** callouts.
  - Dedicated standalone evaluators for **Jewels**, **Life/Mana Flasks**, and **Charms**.

> **Game client language:** the clipboard parser reads item text from the **English** game client only. Items copied from other client languages are not recognised.

---

## In-Game Hotkeys

| Hotkey | Action |
|---|---|
| `Ctrl+C` or `Ctrl+Alt+C` | Native PoE 2 copy (auto-evaluates when Auto-Watch is enabled; `Ctrl+Alt+C` adds mod tiers & exact open prefixes/suffixes) |
| `Alt+D` | Evaluate current clipboard item |
| `Alt+E` | Pin clipboard item as your **Equipped Gear (Item A)** for that slot |
| `Alt+G` | Toggle Show / Hide Overlay |
| `Alt+Shift+M` | Toggle between **Single-Screen Overlay** and **Dual-Monitor Companion** mode |
| `Esc` | Hide the Single-Screen Overlay to the system tray (or exit Scan Mode / modals) |

---

## Development

### Web Preview & Unit Tests (Node only — no Rust needed)
```bash
npm install
npm test
npm run dev
```

### Native Tauri v2 Desktop App & Windows Installer
Requires [Rust (`rustup`)](https://rustup.rs/) and Visual Studio C++ Build Tools (Desktop development with C++):
```bash
npm run tauri dev
npm run tauri build
```

End users running the compiled `.msi` / `.exe` installer do **not** need Rust, Node, or any developer tools installed.

---

## License
MIT
