use std::collections::HashSet;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

/// Event emitted whenever one or more hotkeys fail to register at runtime (e.g. when scoped
/// hotkeys activate for the first time and another app already holds one of the combos).
pub const HOTKEY_FAILURES_EVENT: &str = "hotkey-failures";

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
const POE2_EXE_PREFIX: &str = "pathofexile";
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
const POE2_WINDOW_TITLE: &str = "Path of Exile 2";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum HotkeyAction {
    Inspect,
    PinEquipped,
    ToggleMode,
    ToggleVisibility,
}

impl HotkeyAction {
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

fn default_bindings() -> Vec<HotkeyBinding> {
    let specs = [
        ("Alt+D", HotkeyAction::Inspect, HotkeyScope::Scoped),
        ("Alt+E", HotkeyAction::PinEquipped, HotkeyScope::Scoped),
        ("Alt+Shift+M", HotkeyAction::ToggleMode, HotkeyScope::Scoped),
        ("Alt+G", HotkeyAction::ToggleVisibility, HotkeyScope::Always),
    ];

    specs
        .into_iter()
        .filter_map(|(combo, action, scope)| {
            combo
                .parse::<Shortcut>()
                .ok()
                .map(|shortcut| HotkeyBinding {
                    action,
                    combo: combo.to_string(),
                    shortcut,
                    scope,
                })
        })
        .collect()
}

struct HotkeyState {
    bindings: Vec<HotkeyBinding>,
    scoped_active: bool,
    registered_scoped: HashSet<u32>,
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
                registered_scoped: HashSet::new(),
            }),
        }
    }

    fn scoped_combos(&self) -> Vec<String> {
        self.state
            .lock()
            .map(|state| {
                state
                    .bindings
                    .iter()
                    .filter(|b| b.scope == HotkeyScope::Scoped)
                    .map(|b| b.combo.clone())
                    .collect()
            })
            .unwrap_or_default()
    }

    pub fn action_for_shortcut(&self, shortcut_id: u32) -> Option<HotkeyAction> {
        let guard = self.state.lock().ok()?;
        guard
            .bindings
            .iter()
            .find(|b| b.shortcut.id() == shortcut_id)
            .map(|b| b.action)
    }

    /// Registers hotkeys that remain active regardless of which window is focused.
    /// Must be called on the main thread.
    pub fn register_always(&self, app: &AppHandle) {
        let failed = {
            let Ok(guard) = self.state.lock() else {
                return;
            };
            let gs = app.global_shortcut();
            let mut failed = Vec::new();
            for binding in &guard.bindings {
                if binding.scope != HotkeyScope::Always {
                    continue;
                }
                if gs.register(binding.shortcut).is_err() {
                    failed.push(binding.combo.clone());
                }
            }
            failed
        };

        report_failures(app, failed);
    }

    /// Activates or deactivates scoped hotkeys when the foreground-target state actually changes.
    /// Must be called on the main thread.
    pub fn set_scoped_active(&self, app: &AppHandle, active: bool) {
        let failed = {
            let Ok(mut state) = self.state.lock() else {
                return;
            };
            if state.scoped_active == active {
                return;
            }
            state.scoped_active = active;

            let gs = app.global_shortcut();
            let mut failed = Vec::new();
            if active {
                let to_register: Vec<(Shortcut, String)> = state
                    .bindings
                    .iter()
                    .filter(|b| {
                        b.scope == HotkeyScope::Scoped
                            && !state.registered_scoped.contains(&b.shortcut.id())
                    })
                    .map(|b| (b.shortcut, b.combo.clone()))
                    .collect();

                for (shortcut, combo) in to_register {
                    match gs.register(shortcut) {
                        Ok(()) => {
                            state.registered_scoped.insert(shortcut.id());
                        }
                        Err(_) => {
                            failed.push(combo);
                        }
                    }
                }
            } else {
                let to_unregister: Vec<Shortcut> = state
                    .bindings
                    .iter()
                    .filter(|b| {
                        b.scope == HotkeyScope::Scoped
                            && state.registered_scoped.contains(&b.shortcut.id())
                    })
                    .map(|b| b.shortcut)
                    .collect();

                for shortcut in to_unregister {
                    let _ = gs.unregister(shortcut);
                    state.registered_scoped.remove(&shortcut.id());
                }
            }
            failed
        };

        report_failures(app, failed);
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

/// Registers initial hotkeys and starts foreground-window scoping on Windows.
/// Must be called from Tauri's `setup` hook (main thread).
pub fn initialize(app: &AppHandle) {
    let Some(manager) = app.try_state::<HotkeyManager>() else {
        return;
    };

    manager.register_always(app);

    #[cfg(target_os = "windows")]
    {
        let initial_active = win_foreground::current_foreground_allows_scoped_hotkeys();
        manager.set_scoped_active(app, initial_active);
        win_foreground::start_watcher(app.clone());
    }

    #[cfg(not(target_os = "windows"))]
    {
        manager.set_scoped_active(app, true);
    }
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

    pub fn hwnd_allows_scoped_hotkeys(hwnd: Hwnd) -> bool {
        if hwnd.is_null() {
            return false;
        }

        let mut pid: u32 = 0;
        unsafe {
            GetWindowThreadProcessId(hwnd, &mut pid);
        }
        if pid == std::process::id() {
            return true;
        }

        let image_path = if pid != 0 {
            query_process_image_path(pid)
        } else {
            None
        };
        let exe_name = image_path.as_deref().and_then(extract_exe_file_name);
        if exe_name.is_some() {
            return is_poe2_window(exe_name, None);
        }

        let title = query_window_title(hwnd);
        is_poe2_window(None, title.as_deref())
    }

    pub fn current_foreground_allows_scoped_hotkeys() -> bool {
        let hwnd = unsafe { GetForegroundWindow() };
        hwnd_allows_scoped_hotkeys(hwnd)
    }

    fn dispatch_scoped_state(app: &AppHandle, active: bool) {
        let app_clone = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(manager) = app_clone.try_state::<HotkeyManager>() {
                manager.set_scoped_active(&app_clone, active);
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
        let active = hwnd_allows_scoped_hotkeys(hwnd);
        HOOK_APP.with(|cell| {
            if let Some(app) = cell.borrow().as_ref() {
                dispatch_scoped_state(app, active);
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
                            manager.set_scoped_active(&app_clone, false);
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
                dispatch_scoped_state(&app, current_foreground_allows_scoped_hotkeys());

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
    fn hotkey_failures_deduplicate_across_activations() {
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
        assert_eq!(
            failures.snapshot(),
            vec![
                "Alt+D".to_string(),
                "Alt+E".to_string(),
                "Alt+Shift+M".to_string()
            ]
        );
    }
}
