mod client_log;
mod updater;

use client_log::{detect_poe2_client_log, poll_log_updates, read_initial_context, GameContext};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalSize, Manager, State,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_opener::OpenerExt;
use updater::{
    check_for_update_blocking, cleanup_old_executable, download_verify_and_replace,
    UpdateCheckResult, UpdateManifest,
};

struct AppRuntimeState {
    auto_watch_clipboard: Arc<AtomicBool>,
    game_context: Arc<Mutex<GameContext>>,
    custom_log_path: Arc<Mutex<Option<PathBuf>>>,
}

/// Default hotkeys that failed to register at startup, usually because another app holds them.
struct HotkeyFailures(Vec<String>);

/// Latest update manifest fetched by `check_for_update`, kept in Rust so the webview cannot
/// supply arbitrary download URLs or signatures to `install_update`.
struct PendingUpdate(Mutex<Option<UpdateManifest>>);

/// Localized "Item Class:" / "Rarity:" header labels of the official non-English PoE 2 clients.
/// Kept in sync with `OTHER_LANGUAGE_ITEM_HEADER_LABELS` in `src/engine/parser.ts`.
const OTHER_LANGUAGE_ITEM_HEADER_LABELS: &[&str] = &[
    // German
    "Gegenstandsklasse:",
    "Seltenheit:",
    // French
    "Classe d'objet:",
    "Rareté:",
    // Spanish
    "Clase de objeto:",
    "Rareza:",
    // Portuguese (BR)
    "Classe do Item:",
    "Raridade:",
    // Russian
    "Класс предмета:",
    "Редкость:",
    // Korean
    "아이템 종류:",
    "아이템 희귀도:",
    // Japanese
    "アイテムクラス:",
    "レアリティ:",
    // Traditional Chinese
    "物品種類:",
    // Simplified Chinese
    "物品类别:",
    // Traditional & Simplified Chinese
    "稀有度:",
];

fn looks_like_poe2_item(text: &str) -> bool {
    text.len() >= 20
        && text.contains("--------")
        && ((text.contains("Item Class:") || text.contains("Rarity:"))
            || looks_like_other_language_header(text))
}

/// A non-English client starts its copy with the item class or rarity line, so only the first two
/// lines are checked: a label in ordinary prose must not count.
fn looks_like_other_language_header(text: &str) -> bool {
    text.trim_start().lines().take(2).any(|line| {
        OTHER_LANGUAGE_ITEM_HEADER_LABELS
            .iter()
            .any(|label| line.starts_with(label))
    })
}

fn filter_poe2_item_text(text: Option<String>) -> Option<String> {
    text.filter(|t| looks_like_poe2_item(t))
}

/// Exported playstyle profile strings share this prefix (`PROFILE_CODE_PREFIX` in
/// `src/engine/profileCodec.ts`).
const PROFILE_CODE_PREFIX: &str = "POE2GM1:";

fn filter_profile_code_text(text: Option<String>) -> Option<String> {
    // Like JavaScript's trim(), also drop a leading byte-order mark.
    text.filter(|t| {
        t.trim_start_matches('\u{feff}')
            .trim()
            .starts_with(PROFILE_CODE_PREFIX)
    })
}

#[cfg(target_os = "windows")]
#[link(name = "user32")]
extern "system" {
    fn GetClipboardSequenceNumber() -> u32;
    fn RegisterClipboardFormatW(lpsz_format: *const u16) -> u32;
    fn IsClipboardFormatAvailable(format: u32) -> i32;
}

/// True when the clipboard carries Windows' `ExcludeClipboardContentFromMonitorProcessing`
/// marker (set by password managers to tell clipboard monitors not to read the content).
/// If the format can't be registered, the content is treated as excluded.
fn clipboard_is_excluded_from_monitoring() -> bool {
    #[cfg(target_os = "windows")]
    {
        static EXCLUDE_FORMAT: std::sync::OnceLock<u32> = std::sync::OnceLock::new();
        let format = match EXCLUDE_FORMAT.get() {
            Some(format) => *format,
            None => {
                let wide: Vec<u16> = "ExcludeClipboardContentFromMonitorProcessing\0"
                    .encode_utf16()
                    .collect();
                let format = unsafe { RegisterClipboardFormatW(wide.as_ptr()) };
                if format == 0 {
                    return true;
                }
                *EXCLUDE_FORMAT.get_or_init(|| format)
            }
        };
        unsafe { IsClipboardFormatAvailable(format) != 0 }
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

fn read_system_clipboard() -> Option<String> {
    let sequence = current_clipboard_sequence();
    if clipboard_is_excluded_from_monitoring() {
        return None;
    }
    let mut cb = arboard::Clipboard::new().ok()?;
    let text = cb.get_text().ok()?;
    // If the clipboard changed while it was being read, the new content was never checked for
    // the marker: drop it rather than risk keeping excluded text.
    if current_clipboard_sequence() != sequence || clipboard_is_excluded_from_monitoring() {
        return None;
    }
    Some(text)
}

fn read_poe2_item_from_clipboard() -> Option<String> {
    filter_poe2_item_text(read_system_clipboard())
}

fn current_clipboard_sequence() -> Option<u32> {
    #[cfg(target_os = "windows")]
    {
        Some(unsafe { GetClipboardSequenceNumber() })
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

#[tauri::command]
fn read_clipboard_item() -> Option<String> {
    read_poe2_item_from_clipboard()
}

#[tauri::command]
fn read_clipboard_profile_code() -> Option<String> {
    filter_profile_code_text(read_system_clipboard())
}

#[tauri::command]
fn set_auto_watch_clipboard(enabled: bool, state: State<AppRuntimeState>) {
    state.auto_watch_clipboard.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn get_game_context(state: State<AppRuntimeState>) -> GameContext {
    state
        .game_context
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default()
}

#[tauri::command]
fn set_client_log_path(
    app: AppHandle,
    path: String,
    state: State<AppRuntimeState>,
) -> Result<GameContext, String> {
    let trimmed = path.trim();
    let target = if trimmed.is_empty() {
        detect_poe2_client_log()
    } else {
        let pb = PathBuf::from(trimmed);
        if !pb.is_file() {
            return Err(format!("File not found: {trimmed}"));
        }
        Some(pb)
    };

    if let Ok(mut guard) = state.custom_log_path.lock() {
        *guard = target.clone();
    }

    let fresh = match target {
        Some(p) => read_initial_context(&p).0,
        None => GameContext::default(),
    };

    if let Ok(mut ctx_guard) = state.game_context.lock() {
        *ctx_guard = fresh.clone();
    }
    let _ = app.emit("poe2-game-context", fresh.clone());
    Ok(fresh)
}

#[tauri::command]
fn set_display_mode(app: AppHandle, mode: String) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;

    if mode == "companion" {
        win.set_ignore_cursor_events(false)
            .map_err(|e| e.to_string())?;
        win.set_always_on_top(false).map_err(|e| e.to_string())?;
        win.set_decorations(true).map_err(|e| e.to_string())?;
        win.set_min_size(Some(LogicalSize::new(560.0, 560.0)))
            .map_err(|e| e.to_string())?;
        win.set_size(LogicalSize::new(1120.0, 760.0))
            .map_err(|e| e.to_string())?;
        win.show().map_err(|e| e.to_string())?;
        let _ = win.set_focus();
    } else {
        win.set_decorations(false).map_err(|e| e.to_string())?;
        win.set_always_on_top(true).map_err(|e| e.to_string())?;
        win.set_min_size(Some(LogicalSize::new(380.0, 420.0)))
            .map_err(|e| e.to_string())?;
        win.set_size(LogicalSize::new(440.0, 660.0))
            .map_err(|e| e.to_string())?;
        win.show().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn hide_window(app: AppHandle) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    win.hide().map_err(|e| e.to_string())
}

#[tauri::command]
fn get_hotkey_failures(failures: State<HotkeyFailures>) -> Vec<String> {
    failures.0.clone()
}

#[tauri::command]
fn open_reference_url(app: AppHandle, url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://www.poe2wiki.net/")
        || trimmed.starts_with("https://poe2db.tw/"))
    {
        return Err("Only PoE2 Wiki and PoE2DB reference links are allowed.".to_string());
    }
    app.opener()
        .open_url(trimmed, None::<&str>)
        .map_err(|e| format!("Failed to open browser: {e}"))
}

#[tauri::command]
async fn check_for_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<UpdateCheckResult, String> {
    let current_version = app.package_info().version.clone();
    let (result, manifest) =
        tauri::async_runtime::spawn_blocking(move || check_for_update_blocking(&current_version))
            .await
            .map_err(|e| format!("Update check failed: {e}"))??;

    if let Ok(mut guard) = pending.0.lock() {
        *guard = manifest;
    }

    Ok(result)
}

#[tauri::command]
async fn install_update(app: AppHandle, pending: State<'_, PendingUpdate>) -> Result<(), String> {
    let current_version = app.package_info().version.clone();
    let stored = pending.0.lock().ok().and_then(|guard| guard.clone());

    tauri::async_runtime::spawn_blocking(move || {
        download_verify_and_replace(&current_version, stored)
    })
    .await
    .map_err(|e| format!("Update installation failed: {e}"))??;

    if let Ok(mut guard) = pending.0.lock() {
        *guard = None;
    }

    app.restart();
}

/// Registers the default global hotkeys and returns the combinations that failed to register.
fn register_default_hotkeys(app: &AppHandle) -> Vec<String> {
    let shortcuts = [
        ("Alt+D", "hotkey-inspect"),
        ("Alt+E", "hotkey-pin-equipped"),
        ("Alt+Shift+M", "hotkey-toggle-mode"),
        ("Alt+G", "hotkey-toggle-visibility"),
    ];

    let mut failures = Vec::new();
    for (combo, event_name) in shortcuts {
        let evt = event_name.to_string();
        let registered =
            app.global_shortcut()
                .on_shortcut(combo, move |app_handle, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        if evt == "hotkey-toggle-visibility" {
                            if let Some(win) = app_handle.get_webview_window("main") {
                                if win.is_visible().unwrap_or(false) {
                                    let _ = win.hide();
                                } else {
                                    let _ = win.show();
                                }
                            }
                            return;
                        }

                        if evt == "hotkey-toggle-mode" {
                            let _ = app_handle.emit(&evt, Option::<String>::None);
                            return;
                        }

                        let clipboard_item = read_poe2_item_from_clipboard();
                        // A pin request for an item from another client language is refused with a
                        // message, so the window must be visible to show it.
                        let refused_pin = evt == "hotkey-pin-equipped"
                            && clipboard_item
                                .as_deref()
                                .is_some_and(looks_like_other_language_header);
                        if evt == "hotkey-inspect" || refused_pin {
                            if let Some(win) = app_handle.get_webview_window("main") {
                                let _ = win.show();
                            }
                        }
                        let _ = app_handle.emit(&evt, clipboard_item);
                    }
                });
        if registered.is_err() {
            failures.push(combo.to_string());
        }
    }
    failures
}

fn start_passive_clipboard_watcher(app: AppHandle, auto_watch: Arc<AtomicBool>) {
    std::thread::spawn(move || {
        let mut last_seq = current_clipboard_sequence();
        #[allow(unused_assignments)]
        let mut last_seen = String::new();
        loop {
            std::thread::sleep(std::time::Duration::from_millis(250));
            if !auto_watch.load(Ordering::Relaxed) {
                last_seq = current_clipboard_sequence();
                continue;
            }

            if let Some(seq) = current_clipboard_sequence() {
                if Some(seq) == last_seq {
                    continue;
                }
                last_seq = Some(seq);
                if let Some(text) = read_poe2_item_from_clipboard() {
                    last_seen = text.clone();
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.show();
                    }
                    let _ = app.emit("poe2-clipboard-item", text);
                }
            } else if let Some(text) = read_poe2_item_from_clipboard() {
                if text != last_seen {
                    last_seen = text.clone();
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.show();
                    }
                    let _ = app.emit("poe2-clipboard-item", text);
                }
            }
        }
    });
}

fn start_client_log_watcher(
    app: AppHandle,
    shared_ctx: Arc<Mutex<GameContext>>,
    custom_path: Arc<Mutex<Option<PathBuf>>>,
) {
    std::thread::spawn(move || {
        let mut active_path: Option<PathBuf> = None;
        let mut offset: u64 = 0;

        loop {
            let desired_path = custom_path
                .lock()
                .ok()
                .and_then(|g| g.clone())
                .or_else(detect_poe2_client_log);

            if desired_path != active_path {
                active_path = desired_path.clone();
                if let Some(ref p) = active_path {
                    let (initial, new_offset) = read_initial_context(p);
                    offset = new_offset;
                    if let Ok(mut g) = shared_ctx.lock() {
                        *g = initial.clone();
                    }
                    let _ = app.emit("poe2-game-context", initial);
                }
            } else if let Some(ref p) = active_path {
                let mut current = shared_ctx.lock().map(|g| g.clone()).unwrap_or_default();
                if poll_log_updates(p, &mut offset, &mut current) {
                    if let Ok(mut g) = shared_ctx.lock() {
                        *g = current.clone();
                    }
                    let _ = app.emit("poe2-game-context", current);
                }
            }

            std::thread::sleep(std::time::Duration::from_millis(600));
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    cleanup_old_executable();

    let auto_watch = Arc::new(AtomicBool::new(true));
    let game_context = Arc::new(Mutex::new(GameContext::default()));
    let custom_log_path = Arc::new(Mutex::new(None));

    let runtime_state = AppRuntimeState {
        auto_watch_clipboard: Arc::clone(&auto_watch),
        game_context: Arc::clone(&game_context),
        custom_log_path: Arc::clone(&custom_log_path),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .manage(runtime_state)
        .manage(PendingUpdate(Mutex::new(None)))
        .setup(move |app| {
            let show_item = MenuItem::with_id(
                app,
                "show",
                "Show / Hide GearMaster (Alt+G)",
                true,
                None::<&str>,
            )?;
            let toggle_mode_item = MenuItem::with_id(
                app,
                "toggle_mode",
                "Toggle Overlay / Companion Mode (Alt+Shift+M)",
                true,
                None::<&str>,
            )?;
            let quit_item =
                MenuItem::with_id(app, "quit", "Quit PoE2 GearMaster", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &toggle_mode_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("PoE2 GearMaster (Alt+G to toggle)")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            if win.is_visible().unwrap_or(false) {
                                let _ = win.hide();
                            } else {
                                let _ = win.show();
                            }
                        }
                    }
                    "toggle_mode" => {
                        let _ = app.emit("hotkey-toggle-mode", Option::<String>::None);
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("main") {
                            if win.is_visible().unwrap_or(false) {
                                let _ = win.hide();
                            } else {
                                let _ = win.show();
                                let _ = win.set_focus();
                            }
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder.build(app)?;

            app.manage(HotkeyFailures(register_default_hotkeys(app.handle())));
            start_passive_clipboard_watcher(app.handle().clone(), Arc::clone(&auto_watch));
            start_client_log_watcher(
                app.handle().clone(),
                Arc::clone(&game_context),
                Arc::clone(&custom_log_path),
            );

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_clipboard_item,
            read_clipboard_profile_code,
            set_auto_watch_clipboard,
            get_game_context,
            set_client_log_path,
            set_display_mode,
            hide_window,
            get_hotkey_failures,
            open_reference_url,
            check_for_update,
            install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running PoE2 GearMaster");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_english_and_localized_poe2_items() {
        let english =
            "Item Class: Rings\nRarity: Rare\nDoom Loop\nRuby Ring\n--------\nItem Level: 24";
        assert!(looks_like_poe2_item(english));

        let localized_samples = [
            "Gegenstandsklasse: Körperrüstungen\nSeltenheit: Selten\nZornesschleier\n--------\nGegenstandsstufe: 30",
            "Classe d'objet: Armures\nRareté: Unique\nTorsesprit\n--------\nNiveau: 11",
            "Clase de objeto: Cascos\nRareza: Único\nMáscara\n--------\nNivel de objeto: 40",
            "Classe do Item: Anéis\nRaridade: Raro\nAnel de Rubi\n--------\nNível do Item: 24",
            "Класс предмета: Кольца\nРедкость: Редкий\nКольцо с рубином\n--------\nУровень предмета: 24",
            "아이템 종류: 반지\n아이템 희귀도: 희귀\n루비 반지\n--------\n아이템 레벨: 24",
            "アイテムクラス: 片手メイス\nレアリティ: レア\nメイス\n--------\nアイテムレベル: 24",
            "物品種類: 戒指\n稀有度: 傳奇\n紅玉戒指\n--------\n物品等級: 24",
            "物品类别: 胸甲\n稀有度: 稀有\n链甲\n--------\n物品等级: 24",
        ];
        for sample in localized_samples {
            assert!(looks_like_poe2_item(sample), "should match: {sample}");
        }
    }

    #[test]
    fn ignores_unrelated_clipboard_text_even_with_separator() {
        let unrelated = "Meeting notes for Friday\n--------\nFollow up on release checklist";
        assert!(!looks_like_poe2_item(unrelated));

        let missing_separator = "Gegenstandsklasse: Ringe\nSeltenheit: Selten\nRubinring";
        assert!(!looks_like_poe2_item(missing_separator));

        assert!(!looks_like_poe2_item("Rarity:\n--------"));

        let german_prose =
            "Keine Seltenheit: Serverausfälle\n--------\nBitte später erneut versuchen.";
        assert!(!looks_like_poe2_item(german_prose));
    }

    #[test]
    fn filters_non_item_clipboard_text_to_none() {
        let english =
            "Item Class: Rings\nRarity: Rare\nDoom Loop\nRuby Ring\n--------\nItem Level: 24";
        let localized =
            "Gegenstandsklasse: Körperrüstungen\nSeltenheit: Selten\nZornesschleier\n--------\nGegenstandsstufe: 30";

        assert_eq!(
            filter_poe2_item_text(Some(english.to_string())),
            Some(english.to_string())
        );
        assert_eq!(
            filter_poe2_item_text(Some(localized.to_string())),
            Some(localized.to_string())
        );
        assert_eq!(
            filter_poe2_item_text(Some("correct-horse-battery-staple".to_string())),
            None
        );
        assert_eq!(
            filter_poe2_item_text(Some(
                "Meeting notes\n--------\nFollow up on release checklist".to_string()
            )),
            None
        );
        assert_eq!(filter_poe2_item_text(None), None);
    }

    #[test]
    fn filters_profile_code_clipboard_text() {
        let code = "POE2GM1:eyJ2IjoxLCJuIjoiVGVzdCJ9";
        let padded = format!("  {code}\n");

        assert_eq!(
            filter_profile_code_text(Some(code.to_string())),
            Some(code.to_string())
        );
        assert_eq!(filter_profile_code_text(Some(padded.clone())), Some(padded));
        let with_bom = format!("\u{feff}{code}");
        assert_eq!(
            filter_profile_code_text(Some(with_bom.clone())),
            Some(with_bom)
        );
        assert_eq!(
            filter_profile_code_text(Some("correct-horse-battery-staple".to_string())),
            None
        );
        assert_eq!(
            filter_profile_code_text(Some(
                "Item Class: Rings\nRarity: Rare\nDoom Loop\n--------\nItem Level: 24".to_string()
            )),
            None
        );
        assert_eq!(filter_profile_code_text(None), None);
    }
}
