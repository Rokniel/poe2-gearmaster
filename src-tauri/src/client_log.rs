use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GameContext {
    pub log_path: Option<String>,
    pub current_zone: Option<String>,
    pub area_level: Option<u32>,
    pub act_label: Option<String>,
}

/// Scans standard Standalone, Steam (including custom Steam libraries via libraryfolders.vdf),
/// and Epic Games paths for Path of Exile 2's `logs/Client.txt`.
pub fn detect_poe2_client_log() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    for drive in ['C', 'D', 'E', 'F', 'G'] {
        candidates.push(PathBuf::from(format!(
            "{drive}:\\Program Files (x86)\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt"
        )));
        candidates.push(PathBuf::from(format!(
            "{drive}:\\Program Files\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt"
        )));
        candidates.push(PathBuf::from(format!(
            "{drive}:\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt"
        )));
        candidates.push(PathBuf::from(format!(
            "{drive}:\\Program Files (x86)\\Steam\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt"
        )));
        candidates.push(PathBuf::from(format!(
            "{drive}:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt"
        )));
        candidates.push(PathBuf::from(format!(
            "{drive}:\\Games\\Path of Exile 2\\logs\\Client.txt"
        )));
        candidates.push(PathBuf::from(format!(
            "{drive}:\\Program Files\\Epic Games\\PathOfExile2\\logs\\Client.txt"
        )));
    }

    let vdf_paths = [
        PathBuf::from(r"C:\Program Files (x86)\Steam\steamapps\libraryfolders.vdf"),
        PathBuf::from(r"C:\Program Files\Steam\steamapps\libraryfolders.vdf"),
    ];
    for vdf in vdf_paths {
        if let Ok(content) = fs::read_to_string(&vdf) {
            for line in content.lines() {
                let trimmed = line.trim();
                if trimmed.starts_with("\"path\"") {
                    let parts: Vec<&str> = trimmed.split('"').collect();
                    if parts.len() >= 4 {
                        let lib_path = parts[3].replace("\\\\", "\\");
                        candidates.push(
                            PathBuf::from(lib_path)
                                .join("steamapps")
                                .join("common")
                                .join("Path of Exile 2")
                                .join("logs")
                                .join("Client.txt"),
                        );
                    }
                }
            }
        }
    }

    candidates
        .into_iter()
        .filter(|p| p.is_file())
        .max_by_key(|p| fs::metadata(p).and_then(|m| m.modified()).ok())
}

fn infer_act_from_area_id(area_id: &str, area_level: Option<u32>) -> Option<String> {
    let up = area_id.to_uppercase();
    if up.contains("HIDEOUT") {
        return Some("Hideout".to_string());
    }
    if up.starts_with("MAP") || up.contains("ENDGAME") || up.contains("PINNACLE") {
        return Some("Endgame / Maps".to_string());
    }
    if up.starts_with("G1_") || up.starts_with("1_") {
        return Some("Act 1".to_string());
    }
    if up.starts_with("G2_") || up.starts_with("2_") {
        return Some("Act 2".to_string());
    }
    if up.starts_with("G3_") || up.starts_with("3_") {
        return Some("Act 3".to_string());
    }
    if up.starts_with("G4_") || up.starts_with("4_") {
        return Some("Act 4".to_string());
    }
    if up.starts_with("G5_") || up.starts_with("5_") {
        return Some("Act 5".to_string());
    }
    if up.starts_with("G6_") || up.starts_with("6_") {
        return Some("Act 6".to_string());
    }
    if up.starts_with("C_G1_") {
        return Some("Act 1 (Cruel)".to_string());
    }
    if up.starts_with("C_G2_") {
        return Some("Act 2 (Cruel)".to_string());
    }
    if up.starts_with("C_G3_") {
        return Some("Act 3 (Cruel)".to_string());
    }
    if let Some(lvl) = area_level {
        if lvl >= 65 {
            return Some("Endgame / Maps".to_string());
        }
    }
    None
}

/// Parses a single `Client.txt` line for reliable instance info (Act, Zone, Area Level).
/// Deliberately does NOT attempt to guess character level, since PoE 2 logs cannot reliably track character switches.
pub fn apply_log_line(line: &str, ctx: &mut GameContext) -> bool {
    let mut changed = false;

    // 1. Area generation line:
    // ... Generating level 37 area "G3_4" with seed 123456789
    if let Some(idx) = line.find("Generating level ") {
        let rest = &line[idx + "Generating level ".len()..];
        let mut parts = rest.split_whitespace();
        if let Some(lvl_str) = parts.next() {
            if let Ok(lvl) = lvl_str.parse::<u32>() {
                if ctx.area_level != Some(lvl) {
                    ctx.area_level = Some(lvl);
                    changed = true;
                }
            }
        }
        if let Some(q1) = rest.find('"') {
            let after_q1 = &rest[q1 + 1..];
            if let Some(q2) = after_q1.find('"') {
                let area_id = &after_q1[..q2];
                if let Some(act) = infer_act_from_area_id(area_id, ctx.area_level) {
                    if ctx.act_label.as_deref() != Some(act.as_str()) {
                        ctx.act_label = Some(act);
                        changed = true;
                    }
                }
            }
        }
        return changed;
    }

    // 2. Zone entered line:
    // ... [INFO Client 1234] : You have entered Clearfell Encampment.
    if let Some(idx) = line.find("] : You have entered ") {
        let raw_zone = line[idx + "] : You have entered ".len()..].trim();
        let zone = raw_zone.trim_end_matches('.').trim();
        if !zone.is_empty() && ctx.current_zone.as_deref() != Some(zone) {
            ctx.current_zone = Some(zone.to_string());
            changed = true;
        }
        return changed;
    }

    changed
}

/// Reads the last 512 KB of `Client.txt` to initialize current zone / act / area level.
pub fn read_initial_context(path: &Path) -> (GameContext, u64) {
    let mut ctx = GameContext {
        log_path: Some(path.to_string_lossy().to_string()),
        ..Default::default()
    };

    let Ok(mut file) = File::open(path) else {
        return (ctx, 0);
    };
    let Ok(meta) = file.metadata() else {
        return (ctx, 0);
    };
    let len = meta.len();
    const TAIL_BYTES: u64 = 512 * 1024;
    let start = len.saturating_sub(TAIL_BYTES);
    if file.seek(SeekFrom::Start(start)).is_err() {
        return (ctx, len);
    }

    let mut buf = Vec::new();
    if file.read_to_end(&mut buf).is_err() {
        return (ctx, len);
    }
    let consumed = complete_records_len(&buf);
    let text = String::from_utf8_lossy(&buf[..consumed]);
    let mut lines = text.lines();
    if start > 0 {
        let _ = lines.next();
    }
    for line in lines {
        apply_log_line(line, &mut ctx);
    }

    (ctx, start + consumed as u64)
}

/// Length of the leading part of `buf` made of complete, newline-terminated records.
/// The game may be midway through writing the last line; that tail is left for the next read.
fn complete_records_len(buf: &[u8]) -> usize {
    buf.iter().rposition(|&b| b == b'\n').map_or(0, |i| i + 1)
}

/// Reads the complete lines appended since `offset`, updates `ctx`, and advances `offset`
/// past them. An unfinished final line stays unread until the game completes it.
pub fn poll_log_updates(path: &Path, offset: &mut u64, ctx: &mut GameContext) -> bool {
    let Ok(mut file) = File::open(path) else {
        return false;
    };
    let Ok(meta) = file.metadata() else {
        return false;
    };
    let len = meta.len();

    if len < *offset {
        *offset = 0;
    }
    if len == *offset {
        return false;
    }

    if file.seek(SeekFrom::Start(*offset)).is_err() {
        return false;
    }

    let mut buf = Vec::new();
    if file.read_to_end(&mut buf).is_err() {
        return false;
    }
    let consumed = complete_records_len(&buf);
    *offset += consumed as u64;

    let text = String::from_utf8_lossy(&buf[..consumed]);
    let mut changed = false;
    for line in text.lines() {
        if apply_log_line(line, ctx) {
            changed = true;
        }
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn append(path: &Path, text: &str) {
        let mut file = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
            .unwrap();
        file.write_all(text.as_bytes()).unwrap();
    }

    #[test]
    fn half_written_log_line_is_applied_once_complete() {
        let path =
            std::env::temp_dir().join(format!("gearmaster-client-log-{}.txt", std::process::id()));
        let _ = fs::remove_file(&path);
        let entered = "2026/01/01 12:00:00 1 2 [INFO Client 1] : You have entered ";

        // Startup read catches a zone line mid-write.
        append(
            &path,
            &format!("{entered}Clearfell Encampment.\n{entered}The Grel"),
        );
        let (mut ctx, mut offset) = read_initial_context(&path);
        assert_eq!(ctx.current_zone.as_deref(), Some("Clearfell Encampment"));
        assert!(!poll_log_updates(&path, &mut offset, &mut ctx));

        append(&path, "ling Fields.\n");
        assert!(poll_log_updates(&path, &mut offset, &mut ctx));
        assert_eq!(ctx.current_zone.as_deref(), Some("The Grelling Fields"));

        // A later poll catches another zone line mid-write.
        append(&path, &format!("{entered}The Mud"));
        assert!(!poll_log_updates(&path, &mut offset, &mut ctx));
        assert_eq!(ctx.current_zone.as_deref(), Some("The Grelling Fields"));

        append(&path, " Burrow.\n");
        assert!(poll_log_updates(&path, &mut offset, &mut ctx));
        assert_eq!(ctx.current_zone.as_deref(), Some("The Mud Burrow"));

        let _ = fs::remove_file(&path);
    }
}
