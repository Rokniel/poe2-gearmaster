use base64::Engine;
use minisign_verify::{PublicKey, Signature};
use semver::Version;
use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::fs::{self, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Compile-time override for testing against a pre-release manifest; release builds never set it and the signature check still applies.
pub const MANIFEST_URL: &str = match option_env!("POE2GM_TEST_MANIFEST_URL") {
    Some(url) => url,
    None => "https://github.com/Rokniel/poe2-gearmaster/releases/latest/download/latest.json",
};

const UPDATER_PUBLIC_KEY_B64: &str = include_str!("../updater-public.key");
const CHECK_TIMEOUT: Duration = Duration::from_secs(15);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(120);
const MAX_MANIFEST_BYTES: u64 = 256 * 1024;
const MAX_EXE_BYTES: u64 = 128 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct UpdateManifest {
    pub version: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub pub_date: Option<String>,
    pub url: String,
    pub signature: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AvailableUpdate {
    pub version: String,
    pub notes: String,
    pub pub_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub update: Option<AvailableUpdate>,
}

struct TempFileGuard {
    path: PathBuf,
    active: bool,
}

impl TempFileGuard {
    fn new(path: PathBuf) -> Self {
        Self { path, active: true }
    }

    fn path(&self) -> &Path {
        &self.path
    }

    fn disarm(&mut self) {
        self.active = false;
    }
}

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        if self.active {
            let _ = fs::remove_file(&self.path);
        }
    }
}

pub fn old_exe_path(exe_path: &Path) -> PathBuf {
    let mut os = OsString::from(exe_path.as_os_str());
    os.push(".old");
    PathBuf::from(os)
}

/// Best-effort cleanup of a leftover `<exe>.old` from a previous in-app update. Right after an
/// update the previous process may still be exiting and holding the file, so keep retrying for a
/// few seconds on a background thread.
pub fn cleanup_old_executable() {
    if let Ok(current_exe) = std::env::current_exe() {
        std::thread::spawn(move || {
            remove_old_executable(&current_exe, 40, Duration::from_millis(250));
        });
    }
}

/// Deletes `<exe>.old`, trying up to `attempts` times. Returns true once the file is gone.
fn remove_old_executable(exe_path: &Path, attempts: u32, delay: Duration) -> bool {
    let old_path = old_exe_path(exe_path);
    for attempt in 1..=attempts {
        if fs::remove_file(&old_path).is_ok() || !old_path.exists() {
            return true;
        }
        if attempt < attempts {
            std::thread::sleep(delay);
        }
    }
    false
}

/// Swaps `new_exe` into `target_exe` within the same folder.
/// Moves `target_exe` to `<target_exe>.old` first; if moving `new_exe` into place fails,
/// restores `<target_exe>.old` back to `target_exe` so the app is never left without a working exe.
pub fn replace_executable_with_rollback(target_exe: &Path, new_exe: &Path) -> io::Result<()> {
    let old_path = old_exe_path(target_exe);
    if old_path.exists() {
        let _ = fs::remove_file(&old_path);
    }

    fs::rename(target_exe, &old_path)?;
    if let Err(err) = fs::rename(new_exe, target_exe) {
        let _ = fs::rename(&old_path, target_exe);
        return Err(err);
    }

    Ok(())
}

fn build_agent(current_version: &Version, timeout: Duration) -> ureq::Agent {
    let user_agent = format!("PoE2-GearMaster/{current_version}");
    let config = ureq::Agent::config_builder()
        .user_agent(user_agent)
        .timeout_global(Some(timeout))
        .build();
    config.into()
}

fn format_http_error(err: ureq::Error, action: &str) -> String {
    match err {
        ureq::Error::Timeout(_) => {
            format!("Timed out while {action}. Check your internet connection and try again.")
        }
        ureq::Error::HostNotFound | ureq::Error::ConnectionFailed | ureq::Error::Io(_) => {
            format!(
                "Could not reach GitHub while {action}. Check your internet connection and try again."
            )
        }
        ureq::Error::StatusCode(404) => {
            format!("No release file was found on GitHub while {action} (HTTP 404).")
        }
        ureq::Error::StatusCode(code) => {
            format!("GitHub returned HTTP {code} while {action}. Please try again later.")
        }
        other => format!("Network error while {action}: {other}"),
    }
}

fn is_permission_denied(err: &io::Error) -> bool {
    err.kind() == io::ErrorKind::PermissionDenied || err.raw_os_error() == Some(5)
}

fn unwritable_folder_message(dir: &Path) -> String {
    format!(
        "Cannot update in {} because this folder is not writable (for example, Program Files). Move PoE2-GearMaster.exe to a writable folder such as your Desktop or Documents folder and try again.",
        dir.display()
    )
}

pub fn parse_version(raw: &str) -> Result<Version, String> {
    let cleaned = raw.trim().trim_start_matches('v');
    Version::parse(cleaned).map_err(|_| format!("Invalid version in update manifest: '{raw}'"))
}

pub fn is_newer_version(current: &Version, candidate_raw: &str) -> Result<bool, String> {
    let candidate = parse_version(candidate_raw)?;
    Ok(candidate > *current)
}

pub fn parse_manifest(json: &str) -> Result<UpdateManifest, String> {
    let manifest: UpdateManifest = serde_json::from_str(json)
        .map_err(|e| format!("Invalid update manifest from GitHub: {e}"))?;

    parse_version(&manifest.version)?;

    let url = manifest.url.trim();
    if !url.starts_with("https://") {
        return Err("Update manifest download URL must use HTTPS.".to_string());
    }

    if manifest.signature.trim().is_empty() {
        return Err("Update manifest is missing its signature.".to_string());
    }

    Ok(manifest)
}

fn decode_tauri_base64(encoded: &str, label: &str) -> Result<String, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded.trim())
        .map_err(|_| format!("Invalid base64 encoding for {label}."))?;
    String::from_utf8(bytes).map_err(|_| format!("Invalid UTF-8 content in {label}."))
}

fn decode_public_key(public_key_b64: &str) -> Result<PublicKey, String> {
    let decoded = decode_tauri_base64(public_key_b64, "updater public key")?;
    PublicKey::decode(&decoded).map_err(|_| "Invalid embedded updater public key.".to_string())
}

fn decode_signature(signature_b64: &str) -> Result<Signature, String> {
    let decoded = decode_tauri_base64(signature_b64, "update signature")?;
    Signature::decode(&decoded)
        .map_err(|_| "Update signature is malformed; update aborted.".to_string())
}

/// Extracts the `version:<semver>` field from a verified minisign trusted comment
/// (produced by `npx tauri signer sign --app-version <version>`).
pub fn parse_signed_version(trusted_comment: &str) -> Result<Version, String> {
    let mut found: Option<&str> = None;
    for field in trusted_comment.split('\t') {
        if let Some(raw) = field.strip_prefix("version:") {
            if found.is_some() {
                return Err(
                    "Update signature contains duplicate version metadata; update aborted."
                        .to_string(),
                );
            }
            found = Some(raw);
        }
    }

    let raw = found.ok_or_else(|| {
        "Update signature is missing an authenticated app version; update aborted.".to_string()
    })?;
    parse_version(raw).map_err(|_| {
        format!("Update signature contains an invalid version '{raw}'; update aborted.")
    })
}

/// Verifies the minisign signature over `reader`, then checks that:
/// 1. `manifest_version_raw` is strictly newer than `current_version`, and
/// 2. the authenticated `version:` inside the signature's trusted comment equals the manifest version.
pub fn verify_update_reader<R: Read>(
    public_key_b64: &str,
    signature_b64: &str,
    current_version: &Version,
    manifest_version_raw: &str,
    reader: &mut R,
) -> Result<Version, String> {
    let manifest_version = parse_version(manifest_version_raw)?;
    if manifest_version <= *current_version {
        return Err(format!(
            "Update version v{manifest_version} is not newer than the running version v{current_version}."
        ));
    }

    let pk = decode_public_key(public_key_b64)?;
    let sig = decode_signature(signature_b64)?;
    let mut verifier = pk.verify_stream(&sig).map_err(|_| {
        "Update signature verification failed. The downloaded file may be corrupted or tampered with; the update was aborted.".to_string()
    })?;

    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("Failed to read downloaded update for verification: {e}"))?;
        if n == 0 {
            break;
        }
        verifier.update(&buf[..n]);
    }

    verifier.finalize().map_err(|_| {
        "Update signature verification failed. The downloaded file may be corrupted or tampered with; the update was aborted.".to_string()
    })?;

    let signed_version = parse_signed_version(sig.trusted_comment())?;
    if signed_version != manifest_version {
        return Err(format!(
            "Update signature version (v{signed_version}) does not match manifest version (v{manifest_version}); update aborted."
        ));
    }

    Ok(signed_version)
}

pub fn verify_update_file(
    public_key_b64: &str,
    signature_b64: &str,
    current_version: &Version,
    manifest_version_raw: &str,
    path: &Path,
) -> Result<Version, String> {
    let mut file = fs::File::open(path)
        .map_err(|e| format!("Failed to read downloaded update for verification: {e}"))?;
    verify_update_reader(
        public_key_b64,
        signature_b64,
        current_version,
        manifest_version_raw,
        &mut file,
    )
}

pub fn fetch_manifest(current_version: &Version) -> Result<UpdateManifest, String> {
    let agent = build_agent(current_version, CHECK_TIMEOUT);
    let mut response = agent
        .get(MANIFEST_URL)
        .call()
        .map_err(|e| format_http_error(e, "checking for updates"))?;

    let body = response
        .body_mut()
        .with_config()
        .limit(MAX_MANIFEST_BYTES)
        .read_to_string()
        .map_err(|e| format_http_error(e, "reading update manifest"))?;

    parse_manifest(&body)
}

pub fn check_for_update_blocking(
    current_version: &Version,
) -> Result<(UpdateCheckResult, Option<UpdateManifest>), String> {
    let manifest = fetch_manifest(current_version)?;
    if is_newer_version(current_version, &manifest.version)? {
        let available = AvailableUpdate {
            version: parse_version(&manifest.version)?.to_string(),
            notes: manifest.notes.clone(),
            pub_date: manifest.pub_date.clone(),
        };
        Ok((
            UpdateCheckResult {
                current_version: current_version.to_string(),
                update: Some(available),
            },
            Some(manifest),
        ))
    } else {
        Ok((
            UpdateCheckResult {
                current_version: current_version.to_string(),
                update: None,
            },
            None,
        ))
    }
}

fn create_sibling_temp_file(exe_dir: &Path) -> Result<(fs::File, TempFileGuard), String> {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();

    for attempt in 0..8u32 {
        let filename = format!(".poe2-gearmaster-update-{pid}-{stamp}-{attempt}.tmp");
        let path = exe_dir.join(filename);
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(file) => return Ok((file, TempFileGuard::new(path))),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) if is_permission_denied(&e) => return Err(unwritable_folder_message(exe_dir)),
            Err(e) => {
                return Err(format!(
                    "Could not create temporary update file in {}: {e}",
                    exe_dir.display()
                ));
            }
        }
    }

    Err(format!(
        "Could not create a unique temporary update file in {}.",
        exe_dir.display()
    ))
}

fn copy_bounded<R: Read, W: Write>(
    reader: &mut R,
    writer: &mut W,
    max_bytes: u64,
) -> Result<u64, String> {
    let mut total: u64 = 0;
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("Failed while downloading update: {e}"))?;
        if n == 0 {
            break;
        }
        total += n as u64;
        if total > max_bytes {
            return Err("Downloaded update exceeded the maximum allowed size.".to_string());
        }
        writer
            .write_all(&buf[..n])
            .map_err(|e| format!("Failed to write temporary update file: {e}"))?;
    }
    writer
        .flush()
        .map_err(|e| format!("Failed to flush temporary update file: {e}"))?;
    Ok(total)
}

pub fn download_verify_and_replace(
    current_version: &Version,
    stored_manifest: Option<UpdateManifest>,
) -> Result<(), String> {
    let manifest = match stored_manifest {
        Some(m) => m,
        None => fetch_manifest(current_version)?,
    };

    let manifest_version = parse_version(&manifest.version)?;
    if manifest_version <= *current_version {
        return Err(format!(
            "No newer update is available (running v{current_version}, latest v{manifest_version})."
        ));
    }

    let trimmed_url = manifest.url.trim();
    if !trimmed_url.starts_with("https://") {
        return Err("Update download URL must use HTTPS.".to_string());
    }
    if manifest.signature.trim().is_empty() {
        return Err("Update signature is missing; update aborted.".to_string());
    }
    // Validate key and signature syntax before downloading.
    decode_public_key(UPDATER_PUBLIC_KEY_B64)?;
    decode_signature(&manifest.signature)?;

    let current_exe = std::env::current_exe()
        .map_err(|e| format!("Could not locate the running executable: {e}"))?;
    let exe_dir = current_exe
        .parent()
        .ok_or_else(|| "Could not determine the application folder.".to_string())?;

    // Create the temp file next to the running exe (same volume) before downloading,
    // so unwritable folders like Program Files fail immediately with clear guidance.
    let (mut temp_file, mut temp_guard) = create_sibling_temp_file(exe_dir)?;

    let agent = build_agent(current_version, DOWNLOAD_TIMEOUT);
    let response = agent
        .get(trimmed_url)
        .call()
        .map_err(|e| format_http_error(e, "downloading the update"))?;

    let mut reader = response.into_body().into_reader();
    let written = copy_bounded(&mut reader, &mut temp_file, MAX_EXE_BYTES)?;
    if written == 0 {
        return Err("Downloaded update file was empty.".to_string());
    }
    drop(temp_file);

    // Never replace the executable unless the minisign signature verifies cleanly
    // AND its authenticated trusted-comment version matches the newer manifest version.
    verify_update_file(
        UPDATER_PUBLIC_KEY_B64,
        &manifest.signature,
        current_version,
        &manifest.version,
        temp_guard.path(),
    )?;

    replace_executable_with_rollback(&current_exe, temp_guard.path()).map_err(|e| {
        if is_permission_denied(&e) {
            unwritable_folder_message(exe_dir)
        } else {
            format!("Failed to replace executable: {e}")
        }
    })?;

    temp_guard.disarm();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Public half of a throwaway key that signed the fixtures below. Never the release key.
    const TEST_PUBLIC_KEY_B64: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEM4QzBEQzU1RjVGRUMxNjMKUldSandmNzFWZHpBeUkrKzU2RDBFUit5QzVzTmhVU0d3NVcweVJoeDNwalF2QytsU3Fza0Z4TkUK";
    #[test]
    fn embedded_release_key_is_a_valid_public_key() {
        decode_public_key(UPDATER_PUBLIC_KEY_B64)
            .expect("updater-public.key must hold the release public key");
    }

    /// Run by the release workflow on the signed release exe: proves the signing key
    /// in CI pairs with the public key embedded in the app, so shipped updates verify.
    #[test]
    #[ignore = "needs RELEASE_EXE, RELEASE_SIG and RELEASE_VERSION from the release workflow"]
    fn release_artifact_verifies_with_embedded_key() {
        let var = |name: &str| std::env::var(name).unwrap_or_else(|_| panic!("{name} is not set"));
        let signature = fs::read_to_string(var("RELEASE_SIG")).expect("read signature");
        let version = var("RELEASE_VERSION");
        let signed = verify_update_file(
            UPDATER_PUBLIC_KEY_B64,
            signature.trim(),
            &Version::new(0, 0, 0),
            &version,
            Path::new(&var("RELEASE_EXE")),
        )
        .expect("release exe must verify with the embedded updater key");
        assert_eq!(signed, parse_version(&version).unwrap());
    }

    const TEST_PAYLOAD: &[u8] = b"poe2-gearmaster-test-payload";
    const TEST_SIG_030_B64: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSandmNzFWZHpBeU9iM21DbmVLeVg5UFA2ZWpVaDgzNzlCdmNjdWVsYklzencrNTV0WER3S1FzREpENzAwVi9PTElkcFpRMkVyd3RhZUlqTUEwVWZjU3hCV3hBLzQ4b2drPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk2ODU4NzM1CWZpbGU6cG9lMi1nbS1maXh0dXJlLmJpbgl2ZXJzaW9uOjAuMy4wClUzQTV4Y2tCUk1DSHh1WldEc3RoeWF1YkVENDROWHU3M24yMyttUytnTXh6d0E3ZTBQdlhWdm0yeVF4ZVkreEI1NnhCeUJMa3J0WkphQ1JGUEhYWUFBPT0K";
    const TEST_SIG_020_B64: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSandmNzFWZHpBeUlVelAza2s5T0xWM3QrQlRZUTlBQnpXNTVEVmpSMURkZjhzRHdTc0hXdzZLY1NFTmxpM1ZLTHFONEp1V0RLNXY1Slp1dEpudVU5VktoaVhoQUU4TlFjPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk2ODU4NzM3CWZpbGU6cG9lMi1nbS1maXh0dXJlLmJpbgl2ZXJzaW9uOjAuMi4wCnFTSkhRZXVKUC9vTEdQRldlMEtUTEoyTzEyT2ZKRy9aaHg1S3pjQlNSNDJKaEJ5RGNFVUxnOGc2Vm9kbnpuQWt5WXUrcHRmUm45bFo3MkwyWFUzc0JBPT0K";
    const TEST_SIG_NOVER_B64: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSandmNzFWZHpBeUU0Nk9RaUUzQ2pZNitDTnlxQVl6ZlVJWFVza1U1SzNpZitZS1ptK3VITXRXbVMzcmNaM2E3U3pXanpvTzBOOFdZZEIwRjhaZzhYL3pvbElSWkMwdWd3PQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk2ODU4NzQwCWZpbGU6cG9lMi1nbS1maXh0dXJlLmJpbgpIeWh4ZUhvejd1REFUQUh6L2dzRHA4aWZ6MWhoUkx3K0xmUVNyaGhhU21sV3hYRFRlbHVaUUI2ODBvb1Y0bGVjZU8rVXQ5S0w1WGJGaWYramw5djlCUT09Cg==";
    const WRONG_PUBLIC_KEY_B64: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEJCQjUxN0VGNEE0MjhBN0EKUldSNmlrSks3eGUxdS9KY2RBa1BLWWV2WjEwZmJESGdtUS9rYjdqWUtmaEhNTER5dzV3MnQxcFYK";

    fn unique_test_dir(tag: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir =
            std::env::temp_dir().join(format!("poe2-gm-{tag}-{}-{stamp}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn parses_valid_manifest() {
        let raw = r#"{
            "version": "0.3.0",
            "notes": "Portable exe and in-app updater.",
            "pub_date": "2026-12-10T00:00:00Z",
            "url": "https://github.com/Rokniel/poe2-gearmaster/releases/download/v0.3.0/PoE2-GearMaster.exe",
            "signature": "dGVzdA=="
        }"#;
        let manifest = parse_manifest(raw).expect("manifest should parse");
        assert_eq!(manifest.version, "0.3.0");
        assert_eq!(manifest.notes, "Portable exe and in-app updater.");
        assert_eq!(manifest.pub_date.as_deref(), Some("2026-12-10T00:00:00Z"));
        assert!(manifest.url.starts_with("https://"));
        assert_eq!(manifest.signature, "dGVzdA==");
    }

    #[test]
    fn rejects_invalid_manifests() {
        let http_url = r#"{
            "version": "0.3.0",
            "notes": "",
            "url": "http://example.com/PoE2-GearMaster.exe",
            "signature": "dGVzdA=="
        }"#;
        assert!(parse_manifest(http_url).is_err());

        let bad_ver = r#"{
            "version": "not-a-version",
            "notes": "",
            "url": "https://github.com/Rokniel/poe2-gearmaster/releases/download/v0.3.0/PoE2-GearMaster.exe",
            "signature": "dGVzdA=="
        }"#;
        assert!(parse_manifest(bad_ver).is_err());

        let empty_sig = r#"{
            "version": "0.3.0",
            "notes": "",
            "url": "https://github.com/Rokniel/poe2-gearmaster/releases/download/v0.3.0/PoE2-GearMaster.exe",
            "signature": "   "
        }"#;
        assert!(parse_manifest(empty_sig).is_err());
    }

    #[test]
    fn compares_semver_versions() {
        let current = Version::parse("0.2.0").unwrap();
        assert!(is_newer_version(&current, "0.3.0").unwrap());
        assert!(is_newer_version(&current, "v0.2.1").unwrap());
        assert!(is_newer_version(&current, "1.0.0").unwrap());
        assert!(!is_newer_version(&current, "0.2.0").unwrap());
        assert!(!is_newer_version(&current, "0.1.9").unwrap());
        assert!(!is_newer_version(&current, "0.2.0-beta.1").unwrap());
        assert!(is_newer_version(&current, "invalid").is_err());
    }

    #[test]
    fn verifies_valid_newer_signed_update() {
        let current = Version::parse("0.2.0").unwrap();
        let mut cursor = TEST_PAYLOAD;
        let verified = verify_update_reader(
            TEST_PUBLIC_KEY_B64,
            TEST_SIG_030_B64,
            &current,
            "0.3.0",
            &mut cursor,
        )
        .expect("valid newer signed update should verify");
        assert_eq!(verified, Version::parse("0.3.0").unwrap());

        let path =
            std::env::temp_dir().join(format!("poe2-gm-sig-test-{}.bin", std::process::id()));
        {
            let guard = TempFileGuard::new(path.clone());
            fs::write(&path, TEST_PAYLOAD).unwrap();
            let file_ver = verify_update_file(
                TEST_PUBLIC_KEY_B64,
                TEST_SIG_030_B64,
                &current,
                "0.3.0",
                guard.path(),
            )
            .expect("valid file signature should verify");
            assert_eq!(file_ver, Version::parse("0.3.0").unwrap());
        }
        assert!(!path.exists(), "temp file guard should clean up on drop");
    }

    #[test]
    fn rejects_older_or_equal_validly_signed_payload() {
        // Older validly signed payload (0.2.0) when running 0.3.0
        let running_newer = Version::parse("0.3.0").unwrap();
        let mut cursor = TEST_PAYLOAD;
        assert!(verify_update_reader(
            TEST_PUBLIC_KEY_B64,
            TEST_SIG_020_B64,
            &running_newer,
            "0.2.0",
            &mut cursor,
        )
        .is_err());

        // Same validly signed payload (0.2.0) when running 0.2.0
        let running_same = Version::parse("0.2.0").unwrap();
        let mut cursor = TEST_PAYLOAD;
        assert!(verify_update_reader(
            TEST_PUBLIC_KEY_B64,
            TEST_SIG_020_B64,
            &running_same,
            "0.2.0",
            &mut cursor,
        )
        .is_err());
    }

    #[test]
    fn rejects_signed_version_mismatch_or_missing_version() {
        let current = Version::parse("0.1.0").unwrap();

        // Payload validly signed for 0.2.0 paired with a manifest claiming 0.3.0
        let mut cursor = TEST_PAYLOAD;
        let err = verify_update_reader(
            TEST_PUBLIC_KEY_B64,
            TEST_SIG_020_B64,
            &current,
            "0.3.0",
            &mut cursor,
        )
        .unwrap_err();
        assert!(
            err.contains("does not match manifest version"),
            "unexpected error: {err}"
        );

        // Payload validly signed without --app-version (no version: in trusted comment)
        let mut cursor = TEST_PAYLOAD;
        let err = verify_update_reader(
            TEST_PUBLIC_KEY_B64,
            TEST_SIG_NOVER_B64,
            &current,
            "0.3.0",
            &mut cursor,
        )
        .unwrap_err();
        assert!(
            err.contains("missing an authenticated app version"),
            "unexpected error: {err}"
        );
    }

    #[test]
    fn rejects_tampered_payload_and_wrong_key() {
        let current = Version::parse("0.2.0").unwrap();
        let mut tampered = TEST_PAYLOAD.to_vec();
        tampered[0] ^= 0xFF;
        let mut tampered_slice = tampered.as_slice();
        assert!(verify_update_reader(
            TEST_PUBLIC_KEY_B64,
            TEST_SIG_030_B64,
            &current,
            "0.3.0",
            &mut tampered_slice,
        )
        .is_err());

        let path =
            std::env::temp_dir().join(format!("poe2-gm-sig-tampered-{}.bin", std::process::id()));
        {
            let guard = TempFileGuard::new(path.clone());
            fs::write(&path, &tampered).unwrap();
            assert!(verify_update_file(
                TEST_PUBLIC_KEY_B64,
                TEST_SIG_030_B64,
                &current,
                "0.3.0",
                guard.path(),
            )
            .is_err());
        }
        assert!(
            !path.exists(),
            "temp file guard should clean up after failed verification"
        );

        // Valid payload + valid signature, but wrong public key
        let mut valid_slice = TEST_PAYLOAD;
        assert!(verify_update_reader(
            WRONG_PUBLIC_KEY_B64,
            TEST_SIG_030_B64,
            &current,
            "0.3.0",
            &mut valid_slice,
        )
        .is_err());
    }

    #[test]
    fn swaps_executable_and_cleans_up_old() {
        let dir = unique_test_dir("swap-ok");
        let target = dir.join("PoE2-GearMaster.exe");
        let staged = dir.join(".poe2-gearmaster-update.tmp");
        let old = old_exe_path(&target);

        fs::write(&target, b"old-binary-v0.2.0").unwrap();
        fs::write(&staged, b"new-binary-v0.3.0").unwrap();

        replace_executable_with_rollback(&target, &staged).expect("swap should succeed");

        assert_eq!(fs::read(&target).unwrap(), b"new-binary-v0.3.0");
        assert_eq!(fs::read(&old).unwrap(), b"old-binary-v0.2.0");
        assert!(!staged.exists());

        assert!(remove_old_executable(&target, 1, Duration::ZERO));
        assert!(!old.exists(), "startup cleanup should remove .old file");

        let _ = fs::remove_dir_all(&dir);
    }

    /// After an update the new process starts while the old one is still exiting and holds
    /// `<exe>.old`; the cleanup must keep trying until the file is released.
    #[cfg(windows)]
    #[test]
    fn removes_old_executable_once_the_exiting_process_releases_it() {
        use std::os::windows::fs::OpenOptionsExt;

        let dir = unique_test_dir("cleanup-retry");
        let target = dir.join("PoE2-GearMaster.exe");
        let old = old_exe_path(&target);
        fs::write(&old, b"old-binary").unwrap();

        // Share mode 0: nobody else may delete the file while this handle is open.
        let held = OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&old)
            .unwrap();
        assert!(!remove_old_executable(&target, 1, Duration::ZERO));

        let cleanup = {
            let target = target.clone();
            std::thread::spawn(move || {
                remove_old_executable(&target, 40, Duration::from_millis(25))
            })
        };
        std::thread::sleep(Duration::from_millis(100));
        drop(held);

        assert!(cleanup.join().unwrap());
        assert!(!old.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn restores_original_executable_when_swap_fails() {
        let dir = unique_test_dir("swap-rollback");
        let target = dir.join("PoE2-GearMaster.exe");
        let missing_staged = dir.join(".missing-update.tmp");
        let old = old_exe_path(&target);

        fs::write(&target, b"original-working-binary").unwrap();

        let err = replace_executable_with_rollback(&target, &missing_staged);
        assert!(err.is_err(), "swap must fail when new file is missing");
        assert_eq!(
            fs::read(&target).unwrap(),
            b"original-working-binary",
            "original exe must be restored after failed swap"
        );
        assert!(
            !old.exists(),
            ".old backup should be renamed back to original path"
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
