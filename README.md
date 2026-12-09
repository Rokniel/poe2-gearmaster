# PoE2 GearMaster

A lightweight, **ToS-safe** leveling & gear evaluator for **Path of Exile 2** built with **Tauri v2** (Rust + Windows WebView2 + React + TypeScript).

Designed to answer the two hardest questions while leveling in PoE 2:
1. **"Wait—is this seemingly mediocre item actually a god-tier leveling stick?"**
2. **"Is Item B actually better than the Item A I'm wearing right now?"**

---

## Key Features

- **Ultra-Lightweight Desktop Shell (Tauri v2):** Uses Windows' built-in Edge WebView2 instead of bundling Chromium (~5–10 MB installer, ~35–55 MB RAM).
- **Toggleable Display Modes (`Alt+Shift+M`):**
  - **Single-Screen Overlay (Default):** Frameless, per-pixel transparent HUD card that stays hidden until needed and floats cleanly over PoE 2 (*Windowed Fullscreen*). Press `Esc` to dismiss.
  - **Dual-Monitor Companion Mode:** Full 3-column dashboard with pinned equipped gear slots, detailed modifier impact breakdowns, build priority toggles, and item history.
- **100% Passive & GGG ToS-Safe:** Reads Path of Exile 2's built-in `Ctrl+C` / `Ctrl+Alt+C` clipboard text only. Zero memory reading, zero game file modification, zero automated gameplay macros.
- **Instant Offline Evaluation Engine (<10ms):**
  - Calculates real Weapon `pDPS` / `eDPS` / `cDPS` / Total DPS, effective Life (`flat + 2×Str`), combined Resistances, Movement Speed, Spirit, `+Skill Levels`, empty Rune sockets, and open Prefix/Suffix headroom.
  - Benchmarks items relative to your character level.
  - Flags **"Secret Magic Leveling Gems"**, **Craft Candidates**, and **Leveling Traps** (like high-res boots with 0% Movement Speed or flashy Rares with low DPS).
  - Supports **all 10 PoE 2 classes** + a General Leveling profile.
- **Hybrid AI "Veteran Coach" (Optional, `Alt+Q`):**
  - **Offline Only** (zero network calls)
  - **Local LLM** (free & private via **Ollama** or **LM Studio**, with model auto-detection)
  - **Sign in with ChatGPT** (Official OpenAI OAuth 2.0 + PKCE flow for Plus/Pro/Team subscriptions)
  - **BYOK Cloud APIs** (OpenAI, Google Gemini, Anthropic Claude) — stored encrypted in **Windows Credential Manager** (OS Keyring).

---

## In-Game Hotkeys

| Hotkey | Action |
|---|---|
| `Ctrl+C` or `Ctrl+Alt+C` | Native PoE 2 copy (auto-evaluates when Auto-Watch is enabled; `Ctrl+Alt+C` adds mod tiers & exact open prefixes/suffixes) |
| `Alt+D` | Evaluate current clipboard item |
| `Alt+E` | Pin clipboard item as your **Equipped Gear (Item A)** for that slot |
| `Alt+Q` | Ask the **AI Veteran Coach** to explain the item / comparison |
| `Alt+Shift+M` | Toggle between **Single-Screen Overlay** and **Dual-Monitor Companion** mode |
| `Esc` | Hide the Single-Screen Overlay to the system tray |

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
