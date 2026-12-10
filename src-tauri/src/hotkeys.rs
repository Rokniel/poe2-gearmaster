use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{
    Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutEvent, ShortcutState,
};

/// Event emitted whenever one or more hotkeys fail to register at runtime (e.g. when scoped
/// hotkeys activate for the first time and another app already holds one of the combos).
pub const HOTKEY_FAILURES_EVENT: &str = "hotkey-failures";

const HOTKEYS_FILE_NAME: &str = "hotkeys.json";

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
const POE2_EXE_PREFIX: &str = "pathofexile";
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
const POE2_WINDOW_TITLE: &str = "Path of Exile 2";

/// Single authoritative blocklist of shortcuts that GearMaster refuses to bind.
const BLOCKED_COMBOS: &[(&str, &str)] = &[
    ("Ctrl+C", "Ctrl+C copies items in Path of Exile 2."),
    (
        "Ctrl+Alt+C",
        "Ctrl+Alt+C copies advanced item info in Path of Exile 2.",
    ),
    ("Ctrl+V", "Ctrl+V is reserved for Paste."),
    ("Ctrl+X", "Ctrl+X is reserved for Cut."),
    ("Alt+F4", "Alt+F4 closes the active window."),
    (
        "Alt+Tab",
        "Alt+Tab is reserved by Windows for switching windows.",
    ),
    (
        "Alt+Esc",
        "Alt+Esc is reserved by Windows for cycling windows.",
    ),
    (
        "Ctrl+Esc",
        "Ctrl+Esc is reserved by Windows for the Start menu.",
    ),
    ("Ctrl+Alt+Delete", "Ctrl+Alt+Delete is reserved by Windows."),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum HotkeyAction {
    Inspect,
    PinEquipped,
    ToggleMode,
    ToggleVisibility,
}

impl HotkeyAction {
    pub const ALL: [Self; 4] = [
        Self::Inspect,
        Self::PinEquipped,
        Self::ToggleMode,
        Self::ToggleVisibility,
    ];

    pub fn id(self) -> &'static str {
        match self {
            Self::Inspect => "inspectItem",
            Self::PinEquipped => "pinEquipped",
            Self::ToggleMode => "toggleMode",
            Self::ToggleVisibility => "toggleVisibility",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|action| action.id() == id)
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Inspect => "Inspect item",
            Self::PinEquipped => "Pin as equipped",
            Self::ToggleMode => "Toggle overlay / companion",
            Self::ToggleVisibility => "Show / hide window",
        }
    }

    pub fn default_combo(self) -> &'static str {
        match self {
            Self::Inspect => "Alt+D",
            Self::PinEquipped => "Alt+E",
            Self::ToggleMode => "Alt+Shift+M",
            Self::ToggleVisibility => "Alt+G",
        }
    }

    pub fn scope(self) -> HotkeyScope {
        match self {
            Self::Inspect | Self::PinEquipped | Self::ToggleMode => HotkeyScope::Scoped,
            Self::ToggleVisibility => HotkeyScope::Always,
        }
    }

    pub fn event_name(self) -> &'static str {
        match self {
            Self::Inspect => "hotkey-inspect",
            Self::PinEquipped => "hotkey-pin-equipped",
            Self::ToggleMode => "hotkey-toggle-mode",
            Self::ToggleVisibility => "hotkey-toggle-visibility",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HotkeyScope {
    /// Registered for the whole lifetime of the app (show/hide from anywhere).
    Always,
    /// Registered only while Path of Exile 2 or GearMaster is the foreground window.
    Scoped,
}

#[derive(Debug, Clone)]
pub struct HotkeyBinding {
    pub action: HotkeyAction,
    pub combo: String,
    pub shortcut: Shortcut,
    pub scope: HotkeyScope,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyEntry {
    pub action: String,
    pub combo: String,
    pub default_combo: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SetHotkeyResult {
    pub applied: bool,
    pub error: Option<String>,
    pub bindings: Vec<HotkeyEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ResetHotkeysResult {
    pub bindings: Vec<HotkeyEntry>,
    pub failed: Vec<String>,
}

fn default_binding_for(action: HotkeyAction) -> HotkeyBinding {
    let combo = action.default_combo();
    HotkeyBinding {
        action,
        combo: combo.to_string(),
        shortcut: combo
            .parse::<Shortcut>()
            .expect("default hotkey combo must parse"),
        scope: action.scope(),
    }
}

fn default_bindings() -> Vec<HotkeyBinding> {
    HotkeyAction::ALL
        .into_iter()
        .map(default_binding_for)
        .collect()
}

fn entries_from_bindings(bindings: &[HotkeyBinding]) -> Vec<HotkeyEntry> {
    bindings
        .iter()
        .map(|b| HotkeyEntry {
            action: b.action.id().to_string(),
            combo: b.combo.clone(),
            default_combo: b.action.default_combo().to_string(),
        })
        .collect()
}

fn blocked_combo_reason(shortcut: &Shortcut) -> Option<&'static str> {
    BLOCKED_COMBOS.iter().find_map(|(combo, reason)| {
        combo
            .parse::<Shortcut>()
            .ok()
            .filter(|blocked| blocked.id() == shortcut.id())
            .map(|_| *reason)
    })
}

/// Keys whose Windows virtual key in `global-hotkey` duplicates another `Code`, which would
/// bypass `Shortcut::id()` duplicate checks and collide in `RegisterHotKey`.
fn windows_vk_alias_reason(code: Code) -> Option<&'static str> {
    match code {
        Code::NumpadEnter => Some("Use Enter instead of NumpadEnter."),
        Code::NumpadEqual => Some("NumpadEqual is not supported on Windows."),
        Code::MediaPause => Some("Use Pause instead of MediaPause."),
        _ => None,
    }
}

/// Validates a standalone shortcut string (syntax, modifier rules, no Win/Meta, no Windows VK
/// alias, not blocklisted) and returns the trimmed string alongside its parsed `Shortcut`.
pub(crate) fn validate_combo(raw: &str) -> Result<(String, Shortcut), String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Shortcut cannot be empty.".to_string());
    }

    if trimmed.split('+').any(|token| {
        matches!(
            token.trim().to_ascii_uppercase().as_str(),
            "WIN" | "WINDOWS" | "META" | "SUPER" | "CMD" | "COMMAND"
        )
    }) {
        return Err("Windows/Meta key cannot be used in hotkeys.".to_string());
    }

    let shortcut = trimmed
        .parse::<Shortcut>()
        .map_err(|_| format!("Invalid hotkey combination: {trimmed}."))?;

    if shortcut.mods.intersects(Modifiers::SUPER | Modifiers::META) {
        return Err("Windows/Meta key cannot be used in hotkeys.".to_string());
    }

    let allowed = Modifiers::CONTROL | Modifiers::ALT | Modifiers::SHIFT;
    if !(shortcut.mods - allowed).is_empty() {
        return Err("Only Ctrl, Alt, and Shift modifiers are supported.".to_string());
    }
    if (shortcut.mods & allowed).is_empty() {
        return Err("Include at least one modifier key (Ctrl, Alt, or Shift).".to_string());
    }

    if let Some(reason) = windows_vk_alias_reason(shortcut.key) {
        return Err(reason.to_string());
    }

    if let Some(reason) = blocked_combo_reason(&shortcut) {
        return Err(reason.to_string());
    }

    Ok((trimmed.to_string(), shortcut))
}

pub(crate) fn validate_rebind(
    action: HotkeyAction,
    raw: &str,
    current_bindings: &[HotkeyBinding],
) -> Result<(String, Shortcut), String> {
    let (combo, shortcut) = validate_combo(raw)?;
    if let Some(conflict) = current_bindings
        .iter()
        .find(|b| b.action != action && b.shortcut.id() == shortcut.id())
    {
        return Err(format!(
            "{combo} is already used by {}.",
            conflict.action.label()
        ));
    }
    Ok((combo, shortcut))
}

/// Builds hotkey bindings from an action-id -> combo lookup with per-action fallback for
/// missing/invalid entries; if the resulting set has any duplicate shortcut, falls back to all defaults.
pub(crate) fn bindings_from_combos<'a>(
    get: impl Fn(&str) -> Option<&'a str>,
) -> Vec<HotkeyBinding> {
    let bindings: Vec<HotkeyBinding> = HotkeyAction::ALL
        .into_iter()
        .map(|action| {
            get(action.id())
                .and_then(|raw| validate_combo(raw).ok())
                .map(|(combo, shortcut)| HotkeyBinding {
                    action,
                    combo,
                    shortcut,
                    scope: action.scope(),
                })
                .unwrap_or_else(|| default_binding_for(action))
        })
        .collect();

    let unique_ids: HashSet<u32> = bindings.iter().map(|b| b.shortcut.id()).collect();
    if unique_ids.len() == bindings.len() {
        bindings
    } else {
        default_bindings()
    }
}

/// Loads hotkey bindings from JSON using `bindings_from_combos`.
pub(crate) fn load_bindings_from_str(contents: &str) -> Vec<HotkeyBinding> {
    match serde_json::from_str::<serde_json::Value>(contents) {
        Ok(serde_json::Value::Object(map)) => {
            bindings_from_combos(|id| map.get(id).and_then(|v| v.as_str()))
        }
        _ => default_bindings(),
    }
}

pub(crate) fn load_bindings_from_path(path: &Path) -> Vec<HotkeyBinding> {
    fs::read_to_string(path)
        .map(|s| load_bindings_from_str(&s))
        .unwrap_or_else(|_| default_bindings())
}

/// Persists bindings atomically using a temporary file in the same directory followed by rename.
pub(crate) fn save_bindings_to_path(path: &Path, bindings: &[HotkeyBinding]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create settings directory: {e}"))?;
    }

    let map: serde_json::Map<String, serde_json::Value> = bindings
        .iter()
        .map(|b| {
            (
                b.action.id().to_string(),
                serde_json::Value::String(b.combo.clone()),
            )
        })
        .collect();
    let payload = serde_json::to_string_pretty(&serde_json::Value::Object(map))
        .map_err(|e| format!("Failed to serialize hotkeys: {e}"))?;

    let tmp_path = path.with_file_name(format!("{HOTKEYS_FILE_NAME}.{}.tmp", std::process::id()));
    {
        let mut file = File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temporary hotkeys file: {e}"))?;
        if let Err(e) = file
            .write_all(payload.as_bytes())
            .and_then(|()| file.sync_all())
        {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("Failed to write hotkeys file: {e}"));
        }
    }

    if let Err(e) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Failed to replace hotkeys file: {e}"));
    }
    Ok(())
}

struct HotkeyState {
    bindings: Vec<HotkeyBinding>,
    /// Whether the foreground window currently allows scoped hotkeys (PoE 2 or GearMaster).
    /// Updated even while suspended so resuming restores the right scope state.
    scoped_active: bool,
    /// True while Settings is capturing a new hotkey; all OS registrations are removed until
    /// capture ends (via `set_hotkey`, `reset_hotkeys`, or `resume_all`).
    suspended: bool,
    registered: HashMap<u32, Shortcut>,
    storage_path: Option<PathBuf>,
}

/// Reconciles OS registrations with the desired set (empty while suspended; otherwise `Always`
/// bindings plus `Scoped` bindings when `scoped_active`). Unregisters before registering so
/// swaps and resets never clash with our own registrations. Returns combos that failed.
fn sync(state: &mut HotkeyState, app: &AppHandle) -> Vec<String> {
    let desired: Vec<(Shortcut, String)> = if state.suspended {
        Vec::new()
    } else {
        state
            .bindings
            .iter()
            .filter(|b| b.scope == HotkeyScope::Always || state.scoped_active)
            .map(|b| (b.shortcut, b.combo.clone()))
            .collect()
    };
    let desired_ids: HashSet<u32> = desired.iter().map(|(s, _)| s.id()).collect();

    let gs = app.global_shortcut();
    let to_remove: Vec<Shortcut> = state
        .registered
        .iter()
        .filter(|(id, _)| !desired_ids.contains(id))
        .map(|(_, sc)| *sc)
        .collect();
    for sc in to_remove {
        let _ = gs.unregister(sc);
        state.registered.remove(&sc.id());
    }

    let mut failed = Vec::new();
    for (sc, combo) in desired {
        if state.registered.contains_key(&sc.id()) {
            continue;
        }
        match gs.register(sc) {
            Ok(()) => {
                state.registered.insert(sc.id(), sc);
            }
            Err(_) => failed.push(combo),
        }
    }
    failed
}

/// Single owner of active hotkey bindings and scoped registration state.
pub struct HotkeyManager {
    state: Mutex<HotkeyState>,
}

impl Default for HotkeyManager {
    fn default() -> Self {
        Self::new()
    }
}

impl HotkeyManager {
    pub fn new() -> Self {
        Self {
            state: Mutex::new(HotkeyState {
                bindings: default_bindings(),
                scoped_active: false,
                suspended: false,
                registered: HashMap::new(),
                storage_path: None,
            }),
        }
    }

    pub fn entries(&self) -> Vec<HotkeyEntry> {
        self.state
            .lock()
            .map(|s| entries_from_bindings(&s.bindings))
            .unwrap_or_else(|_| entries_from_bindings(&default_bindings()))
    }

    pub fn combo_for(&self, action: HotkeyAction) -> String {
        self.state
            .lock()
            .ok()
            .and_then(|s| {
                s.bindings
                    .iter()
                    .find(|b| b.action == action)
                    .map(|b| b.combo.clone())
            })
            .unwrap_or_else(|| action.default_combo().to_string())
    }

    fn scoped_combos(&self) -> Vec<String> {
        self.state
            .lock()
            .map(|s| {
                s.bindings
                    .iter()
                    .filter(|b| b.scope == HotkeyScope::Scoped)
                    .map(|b| b.combo.clone())
                    .collect()
            })
            .unwrap_or_default()
    }

    pub fn action_for_shortcut(&self, shortcut_id: u32) -> Option<HotkeyAction> {
        self.state
            .lock()
            .ok()?
            .bindings
            .iter()
            .find(|b| b.shortcut.id() == shortcut_id)
            .map(|b| b.action)
    }

    /// Loads persisted bindings from `app_local_data_dir()/hotkeys.json` before registration.
    pub fn load_stored(&self, app: &AppHandle) {
        let storage_path = app
            .path()
            .app_local_data_dir()
            .ok()
            .map(|dir| dir.join(HOTKEYS_FILE_NAME));
        let loaded = storage_path
            .as_deref()
            .map(load_bindings_from_path)
            .unwrap_or_else(default_bindings);
        if let Ok(mut state) = self.state.lock() {
            state.bindings = loaded;
            state.storage_path = storage_path;
        }
    }

    fn update_and_sync(&self, app: &AppHandle, mutate: impl FnOnce(&mut HotkeyState) -> bool) {
        let failed = {
            let Ok(mut state) = self.state.lock() else {
                return;
            };
            if !mutate(&mut state) {
                return;
            }
            sync(&mut state, app)
        };
        report_failures(app, failed);
    }

    /// Activates or deactivates scoped hotkeys when the foreground-target state changes.
    /// Also ends capture suspension whenever another process is in front so hotkeys can never
    /// stay stuck suspended. Must be called on the main thread.
    pub fn set_scoped_active(&self, app: &AppHandle, active: bool, is_self: bool) {
        self.update_and_sync(app, |s| {
            let resumed = s.suspended && !is_self;
            if resumed {
                s.suspended = false;
            }
            let scope_changed = s.scoped_active != active;
            s.scoped_active = active;
            resumed || (scope_changed && !s.suspended)
        });
    }

    /// Temporarily unregisters all hotkeys during Settings key capture. Must run on main thread.
    pub fn suspend_all(&self, app: &AppHandle) {
        self.update_and_sync(app, |s| {
            if s.suspended {
                return false;
            }
            s.suspended = true;
            true
        });
    }

    /// Re-registers active hotkeys after Settings key capture ends. Must run on main thread.
    pub fn resume_all(&self, app: &AppHandle) {
        self.update_and_sync(app, |s| {
            if !s.suspended {
                return false;
            }
            s.suspended = false;
            true
        });
    }

    /// Validates, applies, and persists a single hotkey binding on the main thread.
    /// Clears `suspended` so capture ends cleanly even if validation or registration fails.
    pub fn set_hotkey_on_main_thread(
        &self,
        app: &AppHandle,
        action_id: &str,
        raw_combo: &str,
    ) -> SetHotkeyResult {
        let (result, other_failures, cleared) = {
            let Ok(mut state) = self.state.lock() else {
                return SetHotkeyResult {
                    applied: false,
                    error: Some("Hotkey manager state unavailable.".to_string()),
                    bindings: Vec::new(),
                };
            };

            state.suspended = false;

            let Some(action) = HotkeyAction::from_id(action_id) else {
                let failed = sync(&mut state, app);
                return SetHotkeyResult {
                    applied: false,
                    error: Some(format!("Unknown hotkey action: {action_id}.")),
                    bindings: {
                        let entries = entries_from_bindings(&state.bindings);
                        drop(state);
                        report_failures(app, failed);
                        entries
                    },
                };
            };

            let (combo, new_shortcut) = match validate_rebind(action, raw_combo, &state.bindings) {
                Ok(parsed) => parsed,
                Err(msg) => {
                    let failed = sync(&mut state, app);
                    let entries = entries_from_bindings(&state.bindings);
                    drop(state);
                    report_failures(app, failed);
                    return SetHotkeyResult {
                        applied: false,
                        error: Some(msg),
                        bindings: entries,
                    };
                }
            };

            let idx = state
                .bindings
                .iter()
                .position(|b| b.action == action)
                .expect("all hotkey actions exist in bindings");
            let old_binding = state.bindings[idx].clone();

            state.bindings[idx].combo = combo.clone();
            state.bindings[idx].shortcut = new_shortcut;

            let mut failed = sync(&mut state, app);
            let new_failed = failed.iter().any(|c| c == &combo);
            if new_failed {
                state.bindings[idx] = old_binding;
                let _ = sync(&mut state, app);
                return SetHotkeyResult {
                    applied: false,
                    error: Some(format!("{combo} is already used by another program.")),
                    bindings: entries_from_bindings(&state.bindings),
                };
            }

            if let Some(ref path) = state.storage_path {
                if let Err(err) = save_bindings_to_path(path, &state.bindings) {
                    state.bindings[idx] = old_binding;
                    let _ = sync(&mut state, app);
                    return SetHotkeyResult {
                        applied: false,
                        error: Some(err),
                        bindings: entries_from_bindings(&state.bindings),
                    };
                }
            }

            failed.retain(|c| c != &combo);
            (
                SetHotkeyResult {
                    applied: true,
                    error: None,
                    bindings: entries_from_bindings(&state.bindings),
                },
                failed,
                (old_binding.combo, combo),
            )
        };

        if let Some(failures) = app.try_state::<HotkeyFailures>() {
            failures.remove(&cleared.0);
            failures.remove(&cleared.1);
        }
        report_failures(app, other_failures);
        crate::update_tray_hotkey_labels(app);
        result
    }

    /// Resets all hotkeys to their defaults on the main thread.
    pub fn reset_hotkeys_on_main_thread(
        &self,
        app: &AppHandle,
    ) -> Result<ResetHotkeysResult, String> {
        let (bindings, failed) = {
            let Ok(mut state) = self.state.lock() else {
                return Err("Hotkey manager state unavailable.".to_string());
            };
            let old = state.bindings.clone();
            state.suspended = false;
            state.bindings = default_bindings();
            let failed = sync(&mut state, app);

            if let Some(ref path) = state.storage_path {
                if let Err(err) = save_bindings_to_path(path, &state.bindings) {
                    state.bindings = old;
                    let _ = sync(&mut state, app);
                    return Err(err);
                }
            }
            (entries_from_bindings(&state.bindings), failed)
        };

        if let Some(failures) = app.try_state::<HotkeyFailures>() {
            failures.clear();
        }
        report_failures(app, failed.clone());
        crate::update_tray_hotkey_labels(app);
        Ok(ResetHotkeysResult { bindings, failed })
    }

    /// Replaces the full hotkey set at once on the main thread (used when restoring a backup).
    /// Applies the same validation and default-fallback rules as loading `hotkeys.json`, saves and
    /// syncs once, and reports OS registration conflicts through the existing once-per-run path.
    pub fn replace_hotkeys_on_main_thread(
        &self,
        app: &AppHandle,
        incoming: &HashMap<String, String>,
    ) -> Result<Vec<HotkeyEntry>, String> {
        let (bindings, failed, old_combos) = {
            let Ok(mut state) = self.state.lock() else {
                return Err("Hotkey manager state unavailable.".to_string());
            };
            let old = state.bindings.clone();
            state.suspended = false;
            state.bindings = bindings_from_combos(|id| incoming.get(id).map(String::as_str));
            let failed = sync(&mut state, app);

            if let Some(ref path) = state.storage_path {
                if let Err(err) = save_bindings_to_path(path, &state.bindings) {
                    state.bindings = old;
                    let _ = sync(&mut state, app);
                    return Err(err);
                }
            }
            let old_combos: Vec<String> = old.into_iter().map(|b| b.combo).collect();
            (entries_from_bindings(&state.bindings), failed, old_combos)
        };

        if let Some(failures) = app.try_state::<HotkeyFailures>() {
            for combo in old_combos {
                if !failed.contains(&combo) {
                    failures.remove(&combo);
                }
            }
        }
        report_failures(app, failed);
        crate::update_tray_hotkey_labels(app);
        Ok(bindings)
    }
}

/// Hotkeys that failed to register during this run, usually because another app holds them.
#[derive(Default)]
pub struct HotkeyFailures(Mutex<Vec<String>>);

impl HotkeyFailures {
    pub fn snapshot(&self) -> Vec<String> {
        self.0.lock().map(|g| g.clone()).unwrap_or_default()
    }

    /// Records any combos not already tracked and returns only the newly added ones so callers
    /// report each failing combo at most once per run.
    pub fn record_new(&self, combos: Vec<String>) -> Vec<String> {
        let Ok(mut guard) = self.0.lock() else {
            return Vec::new();
        };
        let mut added = Vec::new();
        for combo in combos {
            if !guard.contains(&combo) {
                guard.push(combo.clone());
                added.push(combo);
            }
        }
        added
    }

    pub fn remove(&self, combo: &str) {
        if let Ok(mut guard) = self.0.lock() {
            guard.retain(|c| c != combo);
        }
    }

    pub fn clear(&self) {
        if let Ok(mut guard) = self.0.lock() {
            guard.clear();
        }
    }
}

fn report_failures(app: &AppHandle, failed: Vec<String>) {
    if failed.is_empty() {
        return;
    }
    let Some(state) = app.try_state::<HotkeyFailures>() else {
        return;
    };
    let newly_failed = state.record_new(failed);
    if !newly_failed.is_empty() {
        let _ = app.emit(HOTKEY_FAILURES_EVENT, newly_failed);
    }
}

/// Single global-shortcut handler attached once when building `tauri-plugin-global-shortcut`.
pub fn handle_shortcut_event(app: &AppHandle, shortcut: &Shortcut, event: ShortcutEvent) {
    if event.state != ShortcutState::Pressed {
        return;
    }

    let action = app
        .try_state::<HotkeyManager>()
        .and_then(|manager| manager.action_for_shortcut(shortcut.id()));

    let Some(action) = action else {
        return;
    };

    match action {
        HotkeyAction::ToggleVisibility => {
            if let Some(win) = app.get_webview_window("main") {
                if win.is_visible().unwrap_or(false) {
                    let _ = win.hide();
                } else {
                    let _ = win.show();
                }
            }
        }
        HotkeyAction::ToggleMode => {
            let _ = app.emit(action.event_name(), Option::<String>::None);
        }
        HotkeyAction::Inspect | HotkeyAction::PinEquipped => {
            let clipboard_item = crate::read_poe2_item_from_clipboard();
            // A pin request for an item from another client language is refused with a
            // message, so the window must be visible to show it.
            let refused_pin = action == HotkeyAction::PinEquipped
                && clipboard_item
                    .as_deref()
                    .is_some_and(crate::looks_like_other_language_header);
            if action == HotkeyAction::Inspect || refused_pin {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                }
            }
            let _ = app.emit(action.event_name(), clipboard_item);
        }
    }
}

/// Loads persisted hotkeys from disk so labels and registration see user bindings at startup.
pub fn load_stored(app: &AppHandle) {
    if let Some(manager) = app.try_state::<HotkeyManager>() {
        manager.load_stored(app);
    }
}

/// Registers initial hotkeys and starts foreground-window scoping on Windows.
/// Must be called from Tauri's `setup` hook (main thread) after `load_stored`.
pub fn initialize(app: &AppHandle) {
    let Some(manager) = app.try_state::<HotkeyManager>() else {
        return;
    };

    #[cfg(target_os = "windows")]
    let initial_active = win_foreground::current_foreground_status().0;
    #[cfg(not(target_os = "windows"))]
    let initial_active = true;

    manager.update_and_sync(app, |s| {
        s.scoped_active = initial_active;
        true
    });

    #[cfg(target_os = "windows")]
    win_foreground::start_watcher(app.clone());
}

/// Extracts the file name from a Windows or POSIX full process image path.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) fn extract_exe_file_name(path: &str) -> Option<&str> {
    let name = path.rsplit(['\\', '/']).next()?.trim();
    if name.is_empty() {
        None
    } else {
        Some(name)
    }
}

/// Returns `true` when the foreground window belongs to Path of Exile 2.
///
/// Matches by process executable file name first (case-insensitive `"PathOfExile*.exe"`,
/// covering Standalone, Steam, Epic Games Store, and regional Kakao clients). Falls back to
/// the exact `"Path of Exile 2"` window title only when the executable name could not be
/// queried, so a browser tab or Explorer folder titled `"Path of Exile 2"` never matches.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) fn is_poe2_window(exe_file_name: Option<&str>, window_title: Option<&str>) -> bool {
    if let Some(name) = exe_file_name.map(str::trim).filter(|s| !s.is_empty()) {
        let lower = name.to_ascii_lowercase();
        return lower.starts_with(POE2_EXE_PREFIX) && lower.ends_with(".exe");
    }

    window_title
        .map(str::trim)
        .is_some_and(|title| title.eq_ignore_ascii_case(POE2_WINDOW_TITLE))
}

#[cfg(target_os = "windows")]
mod win_foreground {
    use super::{extract_exe_file_name, is_poe2_window, HotkeyManager};
    use std::cell::RefCell;
    use std::ffi::c_void;
    use tauri::{AppHandle, Manager};

    type Hwnd = *mut c_void;
    type HWinEventHook = *mut c_void;
    type Handle = *mut c_void;
    type HModule = *mut c_void;
    type WinEventProc = unsafe extern "system" fn(
        h_win_event_hook: HWinEventHook,
        event: u32,
        hwnd: Hwnd,
        id_object: i32,
        id_child: i32,
        dw_event_thread: u32,
        dwms_event_time: u32,
    );

    const EVENT_SYSTEM_FOREGROUND: u32 = 0x0003;
    const WINEVENT_OUTOFCONTEXT: u32 = 0x0000;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const ERROR_INSUFFICIENT_BUFFER: i32 = 122;

    #[repr(C)]
    #[derive(Default)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    struct Msg {
        hwnd: Hwnd,
        message: u32,
        w_param: usize,
        l_param: isize,
        time: u32,
        pt: Point,
    }

    impl Default for Msg {
        fn default() -> Self {
            Self {
                hwnd: std::ptr::null_mut(),
                message: 0,
                w_param: 0,
                l_param: 0,
                time: 0,
                pt: Point::default(),
            }
        }
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> Hwnd;
        fn GetWindowThreadProcessId(hwnd: Hwnd, lpdw_process_id: *mut u32) -> u32;
        fn GetWindowTextW(hwnd: Hwnd, lp_string: *mut u16, n_max_count: i32) -> i32;
        fn SetWinEventHook(
            event_min: u32,
            event_max: u32,
            hmod_win_event_proc: HModule,
            pfn_win_event_proc: WinEventProc,
            id_process: u32,
            id_thread: u32,
            dw_flags: u32,
        ) -> HWinEventHook;
        fn UnhookWinEvent(h_win_event_hook: HWinEventHook) -> i32;
        fn GetMessageW(
            lp_msg: *mut Msg,
            hwnd: Hwnd,
            w_msg_filter_min: u32,
            w_msg_filter_max: u32,
        ) -> i32;
        fn TranslateMessage(lp_msg: *const Msg) -> i32;
        fn DispatchMessageW(lp_msg: *const Msg) -> isize;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32)
            -> Handle;
        fn QueryFullProcessImageNameW(
            h_process: Handle,
            dw_flags: u32,
            lp_exe_name: *mut u16,
            lpdw_size: *mut u32,
        ) -> i32;
        fn CloseHandle(h_object: Handle) -> i32;
    }

    struct OwnedHandle(Handle);

    impl Drop for OwnedHandle {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    CloseHandle(self.0);
                }
            }
        }
    }

    thread_local! {
        static HOOK_APP: RefCell<Option<AppHandle>> = const { RefCell::new(None) };
    }

    fn query_process_image_path(pid: u32) -> Option<String> {
        let raw = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if raw.is_null() {
            return None;
        }
        let handle = OwnedHandle(raw);

        let mut capacity = 1024usize;
        loop {
            let mut buf = vec![0u16; capacity];
            let mut size = capacity as u32;
            let ok = unsafe {
                QueryFullProcessImageNameW(handle.0, 0, buf.as_mut_ptr(), &mut size) != 0
            };
            if ok {
                return Some(String::from_utf16_lossy(&buf[..size as usize]));
            }
            if std::io::Error::last_os_error().raw_os_error() == Some(ERROR_INSUFFICIENT_BUFFER)
                && capacity < 32768
            {
                capacity *= 2;
                continue;
            }
            return None;
        }
    }

    fn query_window_title(hwnd: Hwnd) -> Option<String> {
        let mut buf = [0u16; 256];
        let len = unsafe { GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
        if len > 0 {
            Some(String::from_utf16_lossy(&buf[..len as usize]))
        } else {
            None
        }
    }

    /// Returns `(allows_scoped_hotkeys, is_gearmaster_process)` for `hwnd`.
    pub fn hwnd_foreground_status(hwnd: Hwnd) -> (bool, bool) {
        if hwnd.is_null() {
            return (false, false);
        }

        let mut pid: u32 = 0;
        unsafe {
            GetWindowThreadProcessId(hwnd, &mut pid);
        }
        if pid == std::process::id() {
            return (true, true);
        }

        let image_path = if pid != 0 {
            query_process_image_path(pid)
        } else {
            None
        };
        let exe_name = image_path.as_deref().and_then(extract_exe_file_name);
        let is_poe2 = if exe_name.is_some() {
            is_poe2_window(exe_name, None)
        } else {
            let title = query_window_title(hwnd);
            is_poe2_window(None, title.as_deref())
        };
        (is_poe2, false)
    }

    pub fn current_foreground_status() -> (bool, bool) {
        let hwnd = unsafe { GetForegroundWindow() };
        hwnd_foreground_status(hwnd)
    }

    fn dispatch_scoped_state(app: &AppHandle, active: bool, is_self: bool) {
        let app_clone = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(manager) = app_clone.try_state::<HotkeyManager>() {
                manager.set_scoped_active(&app_clone, active, is_self);
            }
        });
    }

    unsafe extern "system" fn win_event_proc(
        _hook: HWinEventHook,
        event: u32,
        hwnd: Hwnd,
        _id_object: i32,
        _id_child: i32,
        _dw_event_thread: u32,
        _dwms_event_time: u32,
    ) {
        if event != EVENT_SYSTEM_FOREGROUND {
            return;
        }
        let (active, is_self) = hwnd_foreground_status(hwnd);
        HOOK_APP.with(|cell| {
            if let Some(app) = cell.borrow().as_ref() {
                dispatch_scoped_state(app, active, is_self);
            }
        });
    }

    pub fn start_watcher(app: AppHandle) {
        let _ = std::thread::Builder::new()
            .name("poe2-foreground-watcher".to_string())
            .spawn(move || {
                HOOK_APP.with(|cell| {
                    *cell.borrow_mut() = Some(app.clone());
                });

                let hook = unsafe {
                    SetWinEventHook(
                        EVENT_SYSTEM_FOREGROUND,
                        EVENT_SYSTEM_FOREGROUND,
                        std::ptr::null_mut(),
                        win_event_proc,
                        0,
                        0,
                        WINEVENT_OUTOFCONTEXT,
                    )
                };

                if hook.is_null() {
                    // Without focus tracking the scoped hotkeys could never be released for other
                    // programs, so turn them off (Alt+G keeps working) and report them.
                    let app_clone = app.clone();
                    let _ = app.run_on_main_thread(move || {
                        if let Some(manager) = app_clone.try_state::<HotkeyManager>() {
                            manager.set_scoped_active(&app_clone, false, false);
                            super::report_failures(&app_clone, manager.scoped_combos());
                        }
                    });
                    HOOK_APP.with(|cell| {
                        *cell.borrow_mut() = None;
                    });
                    return;
                }

                // Re-check once after the hook is installed to close any focus-change race
                // between startup evaluation and hook registration.
                let (active, is_self) = current_foreground_status();
                dispatch_scoped_state(&app, active, is_self);

                let mut msg = Msg::default();
                while unsafe { GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) } > 0 {
                    unsafe {
                        TranslateMessage(&msg);
                        DispatchMessageW(&msg);
                    }
                }

                unsafe {
                    UnhookWinEvent(hook);
                }
                HOOK_APP.with(|cell| {
                    *cell.borrow_mut() = None;
                });
            });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_known_poe2_executables_case_insensitively() {
        let executables = [
            "PathOfExile.exe",
            "PathOfExile_x64.exe",
            "PathOfExileSteam.exe",
            "PathOfExile_x64Steam.exe",
            "PathOfExileEGS.exe",
            "PathOfExile_KG.exe",
            "PathOfExile_x64_KG.exe",
            "pathofexilesteam.exe",
            "PATHOFEXILE_X64.EXE",
            "PathOfExile2.exe",
        ];

        for exe in executables {
            assert!(is_poe2_window(Some(exe), None), "should match exe: {exe}");
        }
    }

    #[test]
    fn rejects_non_poe2_executables_even_if_window_title_matches() {
        assert!(!is_poe2_window(Some("chrome.exe"), Some("Path of Exile 2")));
        assert!(!is_poe2_window(
            Some("explorer.exe"),
            Some("Path of Exile 2")
        ));
        assert!(!is_poe2_window(
            Some("firefox.exe"),
            Some("Path of Exile 2")
        ));
        assert!(!is_poe2_window(
            Some("notepad.exe"),
            Some("Path of Exile 2")
        ));
        assert!(!is_poe2_window(
            Some("PathOfExile.txt"),
            Some("Path of Exile 2")
        ));
    }

    #[test]
    fn falls_back_to_exact_window_title_only_when_exe_unavailable() {
        assert!(is_poe2_window(None, Some("Path of Exile 2")));
        assert!(is_poe2_window(None, Some("path of exile 2")));
        assert!(is_poe2_window(Some(""), Some("Path of Exile 2")));

        assert!(!is_poe2_window(
            None,
            Some("Path of Exile 2 - PoE2 Wiki - Google Chrome")
        ));
        assert!(!is_poe2_window(None, Some("Path of Exile")));
        assert!(!is_poe2_window(None, Some("")));
        assert!(!is_poe2_window(None, None));
    }

    #[test]
    fn extracts_exe_file_name_from_full_paths() {
        assert_eq!(
            extract_exe_file_name(
                r"C:\Program Files (x86)\Steam\steamapps\common\Path of Exile 2\PathOfExileSteam.exe"
            ),
            Some("PathOfExileSteam.exe")
        );
        assert_eq!(
            extract_exe_file_name("PathOfExile.exe"),
            Some("PathOfExile.exe")
        );
        assert_eq!(extract_exe_file_name(""), None);
        assert_eq!(extract_exe_file_name(r"C:\Games\"), None);
    }

    #[test]
    fn default_bindings_parse_with_expected_scopes() {
        let bindings = default_bindings();
        assert_eq!(bindings.len(), 4);

        let scoped: Vec<&str> = bindings
            .iter()
            .filter(|b| b.scope == HotkeyScope::Scoped)
            .map(|b| b.combo.as_str())
            .collect();
        let always: Vec<&str> = bindings
            .iter()
            .filter(|b| b.scope == HotkeyScope::Always)
            .map(|b| b.combo.as_str())
            .collect();

        assert_eq!(scoped, vec!["Alt+D", "Alt+E", "Alt+Shift+M"]);
        assert_eq!(always, vec!["Alt+G"]);

        let unique_ids: HashSet<u32> = bindings.iter().map(|b| b.shortcut.id()).collect();
        assert_eq!(unique_ids.len(), 4);
    }

    #[test]
    fn hotkey_failures_deduplicate_and_remove_cleared_combos() {
        let failures = HotkeyFailures::default();

        assert_eq!(
            failures.record_new(vec!["Alt+D".to_string(), "Alt+E".to_string()]),
            vec!["Alt+D".to_string(), "Alt+E".to_string()]
        );
        assert_eq!(
            failures.record_new(vec!["Alt+D".to_string()]),
            Vec::<String>::new()
        );
        assert_eq!(
            failures.record_new(vec!["Alt+E".to_string(), "Alt+Shift+M".to_string()]),
            vec!["Alt+Shift+M".to_string()]
        );
        failures.remove("Alt+E");
        assert_eq!(
            failures.snapshot(),
            vec!["Alt+D".to_string(), "Alt+Shift+M".to_string()]
        );
        failures.clear();
        assert!(failures.snapshot().is_empty());
    }

    #[test]
    fn validates_syntax_modifiers_win_keys_and_blocklist() {
        for valid in [
            "Alt+Shift+M",
            "Ctrl+F12",
            "Alt+Numpad5",
            "Ctrl+Shift+[",
            "Ctrl+Shift+C",
            "Alt+C",
        ] {
            assert!(validate_combo(valid).is_ok(), "should accept {valid}");
        }

        for invalid in [
            "",
            "Alt+NotAKey",
            "Ctrl+A+B",
            "D",
            "F5",
            "Ctrl",
            "Ctrl+Alt",
            "Win+D",
            "Meta+D",
            "Super+D",
            "Cmd+D",
            "Ctrl+C",
            "ctrl+KeyC",
            "Ctrl+Alt+C",
            "alt+ctrl+c",
            "Ctrl+V",
            "Ctrl+X",
            "Alt+F4",
            "Alt+Tab",
            "Alt+Esc",
            "alt+escape",
            "Ctrl+Esc",
            "Ctrl+Alt+Delete",
            "Ctrl+NumpadEnter",
            "Ctrl+NumEnter",
            "Alt+NumpadEqual",
            "Alt+MediaPause",
        ] {
            assert!(validate_combo(invalid).is_err(), "should reject {invalid}");
        }
    }

    #[test]
    fn rejects_duplicate_with_another_action_and_names_it() {
        let bindings = default_bindings();

        let err = validate_rebind(HotkeyAction::Inspect, "alt+e", &bindings).unwrap_err();
        assert!(err.contains(HotkeyAction::PinEquipped.label()), "{err}");

        assert!(validate_rebind(HotkeyAction::Inspect, "Alt+D", &bindings).is_ok());
        assert!(validate_rebind(HotkeyAction::Inspect, "Alt+Q", &bindings).is_ok());
    }

    #[test]
    fn loads_hotkeys_json_with_fallbacks_and_atomic_round_trip() {
        let combos =
            |bs: Vec<HotkeyBinding>| -> Vec<String> { bs.into_iter().map(|b| b.combo).collect() };
        let defaults = ["Alt+D", "Alt+E", "Alt+Shift+M", "Alt+G"];

        let missing = std::env::temp_dir().join("poe2gm_missing_hotkeys_test.json");
        let _ = fs::remove_file(&missing);
        assert_eq!(combos(load_bindings_from_path(&missing)), defaults);

        let cases: &[(&str, [&str; 4])] = &[
            ("{not json", defaults),
            ("[\"Alt+Q\"]", defaults),
            (
                r#"{"inspectItem":"Alt+Q","pinEquipped":"Ctrl+C","toggleMode":123}"#,
                ["Alt+Q", "Alt+E", "Alt+Shift+M", "Alt+G"],
            ),
            (
                r#"{"inspectItem":"Alt+E","pinEquipped":"Alt+D","toggleMode":"Alt+Shift+M","toggleVisibility":"Alt+G"}"#,
                ["Alt+E", "Alt+D", "Alt+Shift+M", "Alt+G"],
            ),
            (r#"{"inspectItem":"Alt+Q","pinEquipped":"Alt+Q"}"#, defaults),
            (
                r#"{"inspectItem":"alt+q","pinEquipped":"ALT+KeyQ"}"#,
                defaults,
            ),
            (r#"{"inspectItem":"Alt+E","pinEquipped":"bad"}"#, defaults),
            (
                r#"{"inspectItem":"Alt+Q","unknownAction":"Alt+9"}"#,
                ["Alt+Q", "Alt+E", "Alt+Shift+M", "Alt+G"],
            ),
        ];
        for (json, expected) in cases {
            assert_eq!(combos(load_bindings_from_str(json)), *expected, "{json}");
        }

        let dir = std::env::temp_dir().join(format!("poe2gm_hotkeys_rt_{}", std::process::id()));
        let path = dir.join(HOTKEYS_FILE_NAME);
        let mut custom = default_bindings();
        let (combo, sc) = validate_combo("Ctrl+Shift+F6").unwrap();
        custom[0].combo = combo;
        custom[0].shortcut = sc;
        save_bindings_to_path(&path, &custom).unwrap();
        assert_eq!(
            combos(load_bindings_from_path(&path)),
            ["Ctrl+Shift+F6", "Alt+E", "Alt+Shift+M", "Alt+G"]
        );
        let _ = fs::remove_dir_all(&dir);
    }
}
