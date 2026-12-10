# PoE2 GearMaster

A lightweight Windows helper for **Path of Exile 2** that grades items and compares upgrades while you level. It runs right on your PC — no account, login, or internet connection needed.

Designed to answer the two hardest questions for me while leveling in PoE 2:
1. **"Wait — is this seemingly mediocre item actually a great leveling stick?"**
2. **"Is this item actually better than the one I'm wearing right now?"**

---

## What It Does

- **Instant gear scoring and comparisons:** Copy an item in game to get a score, a quick verdict, and a side-by-side comparison against what you're wearing.
- **Two display modes (`Alt+Shift+M`):**
  - **Single-Screen Overlay (default):** A transparent card that floats over PoE 2 in *Windowed Fullscreen*, with an opacity slider in Settings. Press `Alt+G` to show or hide it during play (or `Esc` while GearMaster is focused).
  - **Dual-Monitor Companion:** A full window showing all 12 equipped gear slots (Weapon Sets I & II, Armour, and Jewellery, including both Rings), a breakdown of how each stat affects the score, and your recent items.
- **Hands-off with the game:** Only reads the item text you copy with `Ctrl+C` or `Ctrl+Alt+C`, and reads PoE 2's `Client.txt` log to track your current Act, Zone, and Area Level. It never reads game memory, modifies game files, or sends inputs to the game.
- **Flexible build profiles:** Pick your Class, Ascendancy, and one of 12 built-in playstyles (including Weapon Swap setups like Bow + Melee), or build your own in the Profile Editor and share it with a copy-pasteable `POE2GM1:` code.
- **Covers your whole loadout:** Evaluates weapons, armour, offhands, and jewellery — with tips for Rune sockets and open affixes, plus warnings for common traps like boots without Movement Speed. Also grades **Jewels**, **Life/Mana Flasks**, and **Charms**.

> **Game client language:** GearMaster only reads item text from the **English** PoE 2 client. Items copied from other languages won't be recognised.

---

## Install

1. Download `PoE2-GearMaster.exe` from the [Releases](https://github.com/Rokniel/poe2-gearmaster/releases) page.
2. Put it in a folder you can write to — for example, your Desktop, Documents, or a new folder of its own (not `Program Files`, so built-in updates can work).
3. Run `PoE2-GearMaster.exe`. No installer is needed.

If Windows shows **"Windows protected your PC"** the first time you run it, click **More info** and then **Run anyway**.

GearMaster needs Microsoft's WebView2, which Windows 11 already includes (and most Windows 10 PCs already have).

---

## In-Game Hotkeys

| Hotkey | Action |
|---|---|
| `Ctrl+C` or `Ctrl+Alt+C` | Normal PoE 2 item copy. Automatically evaluates the item when Auto-Watch is on (enabled by default). `Ctrl+Alt+C` also shows mod tiers and exact open prefixes/suffixes. |
| `Alt+D` | Evaluate the item currently on your clipboard |
| `Alt+E` | Pin the clipboard item as your equipped gear for that slot |
| `Alt+G` | Show or hide GearMaster |
| `Alt+Shift+M` | Switch between **Single-Screen Overlay** and **Dual-Monitor Companion** mode |
| `Esc` | *Only while GearMaster has focus:* close popups, exit Scan or Crafting mode, or hide the Single-Screen Overlay to the system tray. During play, use `Alt+G`. |

---

## Privacy & Network

GearMaster works offline. Your copied item text and profiles stay on your PC, and the app only goes online in two cases:

- **Updates:** When you click **Check for updates** in Settings — or turn on **Check for updates on start** (off by default) — GearMaster checks GitHub for a newer version. Clicking **Update and restart** downloads the new version and makes sure it's genuine before installing it.
- **Wiki and DB buttons:** Clicking **Wiki** or **DB** on an evaluated item opens your browser at `poe2wiki.net` or `poe2db.tw` with that item's name or base type. They only open when you click them.

---

## Development

### Web Preview & Unit Tests (Node only — no Rust needed)
```bash
npm install
npm test
npm run dev
```

### Native Tauri v2 Desktop App
Requires [Rust (`rustup`)](https://rustup.rs/) and Visual Studio C++ Build Tools (Desktop development with C++):
```bash
npm run tauri dev
npx tauri build --no-bundle
```

End users running the portable `PoE2-GearMaster.exe` do **not** need Rust, Node, or any developer tools installed.

---

## Technical Details

- **Windows SmartScreen:** `PoE2-GearMaster.exe` is not code-signed yet, which is why Windows warns about an unknown publisher on first launch.
- **Verifying a download:** Each release exe is built by GitHub Actions from the tagged source and carries a build provenance attestation, proving the file came directly from this repository's build workflow. You can check it with the [GitHub CLI](https://cli.github.com/):
  ```bash
  gh attestation verify path/to/PoE2-GearMaster.exe --repo Rokniel/poe2-gearmaster
  ```
- **How updates work:** Update checks read `latest.json` from GitHub Releases. Each release exe is signed with the maintainer's key, and the app checks that signature against its embedded public key (and confirms the signed version is newer) before replacing the exe.
- **Local data:** Characters, equipped gear, custom profiles, and settings are stored in `%LOCALAPPDATA%\com.poe2gearmaster.app`.

---

## License
MIT

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
