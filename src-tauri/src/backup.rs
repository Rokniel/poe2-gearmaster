use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

fn is_valid_date_stamp(date: &str) -> bool {
    let bytes = date.as_bytes();
    bytes.len() == 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes[..4].iter().all(u8::is_ascii_digit)
        && bytes[5..7].iter().all(u8::is_ascii_digit)
        && bytes[8..10].iter().all(u8::is_ascii_digit)
}

pub(crate) fn backup_stem(kind: &str, date: &str) -> Result<String, String> {
    let prefix = match kind {
        "backup" => "poe2-gearmaster-backup",
        "before-import" => "poe2-gearmaster-before-import",
        _ => return Err(format!("Unknown backup kind: {kind}")),
    };
    if !is_valid_date_stamp(date) {
        return Err(format!("Invalid backup date: {date}"));
    }
    Ok(format!("{prefix}-{date}"))
}

/// Writes `contents` to `{dir}/{stem}.json`, adding `-2`, `-3`, … if the file already exists.
/// Uses `create_new` so an existing file is never overwritten.
pub(crate) fn write_unique_backup(
    dir: &Path,
    stem: &str,
    contents: &str,
) -> Result<PathBuf, String> {
    fs::create_dir_all(dir).map_err(|e| format!("Failed to prepare Downloads folder: {e}"))?;

    for suffix in 1u32..=9999 {
        let file_name = if suffix == 1 {
            format!("{stem}.json")
        } else {
            format!("{stem}-{suffix}.json")
        };
        let path = dir.join(file_name);
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                if let Err(e) = file
                    .write_all(contents.as_bytes())
                    .and_then(|()| file.sync_all())
                {
                    let _ = fs::remove_file(&path);
                    return Err(format!("Failed to write backup file: {e}"));
                }
                return Ok(path);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("Failed to create backup file: {e}")),
        }
    }

    Err("Too many backup files with today's date in Downloads.".to_string())
}

/// Confirms `target` is an existing file inside `downloads_dir` before revealing it in Explorer.
pub(crate) fn validate_reveal_path(downloads_dir: &Path, target: &Path) -> Result<PathBuf, String> {
    if !target.is_file() {
        return Err("Backup file not found.".to_string());
    }
    let canon_dir = fs::canonicalize(downloads_dir)
        .map_err(|e| format!("Could not access Downloads folder: {e}"))?;
    let canon_target =
        fs::canonicalize(target).map_err(|e| format!("Could not access backup file: {e}"))?;
    if !canon_target.starts_with(&canon_dir) {
        return Err("Only backup files in the Downloads folder can be revealed.".to_string());
    }
    Ok(target.to_path_buf())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_valid_stems_and_rejects_bad_kind_or_date() {
        assert_eq!(
            backup_stem("backup", "2026-12-10").unwrap(),
            "poe2-gearmaster-backup-2026-12-10"
        );
        assert_eq!(
            backup_stem("before-import", "2026-12-10").unwrap(),
            "poe2-gearmaster-before-import-2026-12-10"
        );
        assert!(backup_stem("other", "2026-12-10").is_err());
        assert!(backup_stem("backup", "../evil").is_err());
        assert!(backup_stem("backup", "2026-1-1").is_err());
    }

    #[test]
    fn uniquifies_backup_names_without_overwriting() {
        let dir = std::env::temp_dir().join(format!("poe2gm_backup_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);

        let p1 = write_unique_backup(&dir, "poe2-gearmaster-backup-2026-12-10", "first").unwrap();
        let p2 = write_unique_backup(&dir, "poe2-gearmaster-backup-2026-12-10", "second").unwrap();
        let p3 = write_unique_backup(&dir, "poe2-gearmaster-backup-2026-12-10", "third").unwrap();

        assert_eq!(
            p1.file_name().unwrap(),
            "poe2-gearmaster-backup-2026-12-10.json"
        );
        assert_eq!(
            p2.file_name().unwrap(),
            "poe2-gearmaster-backup-2026-12-10-2.json"
        );
        assert_eq!(
            p3.file_name().unwrap(),
            "poe2-gearmaster-backup-2026-12-10-3.json"
        );
        assert_eq!(fs::read_to_string(&p1).unwrap(), "first");
        assert_eq!(fs::read_to_string(&p2).unwrap(), "second");
        assert_eq!(fs::read_to_string(&p3).unwrap(), "third");

        assert!(validate_reveal_path(&dir, &p1).is_ok());
        assert!(validate_reveal_path(&dir, &dir.join("missing.json")).is_err());

        let outside =
            std::env::temp_dir().join(format!("poe2gm_outside_{}.json", std::process::id()));
        fs::write(&outside, "{}").unwrap();
        assert!(validate_reveal_path(&dir, &outside).is_err());
        let _ = fs::remove_file(&outside);
        let _ = fs::remove_dir_all(&dir);
    }
}
