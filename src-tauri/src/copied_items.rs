//! Opt-in log of the raw text of items the player copies in game, kept so parser problems can be
//! reported with the exact item text. It is written only to `COPIED_ITEMS_FILE_NAME` in the app's
//! local data folder.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub(crate) const COPIED_ITEMS_FILE_NAME: &str = "copied-items.txt";

/// Appending stops before the log would pass this size, so it never grows without bound.
pub(crate) const MAX_LOG_BYTES: u64 = 5 * 1024 * 1024;

/// Even the longest real item copy is a few kilobytes; anything far larger is not one.
pub(crate) const MAX_ENTRY_BYTES: usize = 64 * 1024;

/// Rapid copies append one at a time, so the size check and the write stay together.
static APPEND_LOCK: Mutex<()> = Mutex::new(());

/// Appends one entry: a separator line with `stamp`, the text exactly as copied, then a blank line.
pub(crate) fn append_entry(path: &Path, text: &str, stamp: &str) -> Result<(), String> {
    let entry = format!("===== {stamp} =====\n{text}\n\n");
    if text.len() > MAX_ENTRY_BYTES {
        return Err("Too long to be an item copy.".to_string());
    }
    let _guard = APPEND_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    if size + entry.len() as u64 > MAX_LOG_BYTES {
        return Err("The copied item log is full.".to_string());
    }
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("Failed to prepare data folder: {e}"))?;
    }
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|e| format!("Failed to open copied item log: {e}"))?;
    file.write_all(entry.as_bytes())
        .map_err(|e| format!("Failed to write copied item log: {e}"))
}

/// The current time as an ISO 8601 UTC timestamp, e.g. `2026-12-11T09:30:00Z`.
pub(crate) fn utc_timestamp_now() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    utc_timestamp(secs)
}

fn utc_timestamp(unix_secs: u64) -> String {
    let days = (unix_secs / 86_400) as i64;
    let secs_of_day = unix_secs % 86_400;
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        secs_of_day / 3600,
        secs_of_day / 60 % 60,
        secs_of_day % 60
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_utc_timestamps() {
        assert_eq!(utc_timestamp(0), "1970-01-01T00:00:00Z");
        assert_eq!(utc_timestamp(951_782_400), "2000-02-29T00:00:00Z");
        assert_eq!(utc_timestamp(1_796_983_199), "2026-12-11T09:59:59Z");
    }

    #[test]
    fn appends_entries_and_stops_at_the_size_cap() {
        let dir = std::env::temp_dir().join(format!("poe2gm_copied_items_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let path = dir.join(COPIED_ITEMS_FILE_NAME);

        append_entry(
            &path,
            "Item Class: Rings\r\nRarity: Rare",
            "2026-12-11T09:00:00Z",
        )
        .unwrap();
        append_entry(&path, "second", "2026-12-11T09:00:01Z").unwrap();
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            "===== 2026-12-11T09:00:00Z =====\nItem Class: Rings\r\nRarity: Rare\n\n\
             ===== 2026-12-11T09:00:01Z =====\nsecond\n\n"
        );

        // An entry that would carry the log past the cap is refused whole.
        fs::write(&path, vec![b'x'; MAX_LOG_BYTES as usize - 10]).unwrap();
        assert!(append_entry(&path, "too late", "2026-12-11T09:00:02Z").is_err());
        assert_eq!(fs::metadata(&path).unwrap().len(), MAX_LOG_BYTES - 10);
        assert!(append_entry(
            &dir.join("other.txt"),
            &"x".repeat(MAX_ENTRY_BYTES + 1),
            "t"
        )
        .is_err());

        let _ = fs::remove_dir_all(&dir);
    }
}
