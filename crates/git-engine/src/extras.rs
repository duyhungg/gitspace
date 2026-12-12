use std::path::Path;
use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::error::{GitError, GitResult};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LfsFileItem {
    pub oid: String,
    pub downloaded: bool,
    pub path: String,
    pub size_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LfsStatusPayload {
    pub installed: bool,
    pub version: Option<String>,
    pub files: Vec<LfsFileItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageDiffPayload {
    pub file_path: String,
    pub mime_type: String,
    pub old_data_url: Option<String>,
    pub new_data_url: Option<String>,
    pub old_size_bytes: usize,
    pub new_size_bytes: usize,
}

/// Detect MIME type for supported image extensions.
pub fn detect_image_mime(file_path: &str) -> Option<&'static str> {
    let lower = file_path.to_ascii_lowercase();
    if lower.ends_with(".png") {
        Some("image/png")
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        Some("image/jpeg")
    } else if lower.ends_with(".gif") {
        Some("image/gif")
    } else if lower.ends_with(".webp") {
        Some("image/webp")
    } else if lower.ends_with(".svg") {
        Some("image/svg+xml")
    } else if lower.ends_with(".ico") {
        Some("image/x-icon")
    } else if lower.ends_with(".bmp") {
        Some("image/bmp")
    } else {
        None
    }
}

/// Minimal dependency-free RFC 4648 Base64 encoder for embedding image diff data URLs.
pub fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);

    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;

        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }

    out
}

pub fn to_data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{};base64,{}", mime, encode_base64(bytes))
}

/// Parse output of `git lfs ls-files -s` (e.g. `1a2b3c4d5e * assets/banner.png (1.2 MB)`).
pub fn parse_lfs_ls_files(raw: &str) -> Vec<LfsFileItem> {
    let mut items = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        // Format: `<oid> <*|-> <path> (<size>)`
        let mut parts = trimmed.splitn(3, ' ');
        let Some(oid) = parts.next() else { continue };
        let Some(flag) = parts.next() else { continue };
        let Some(rest) = parts.next() else { continue };

        let (path, size_label) = if let Some(paren_idx) = rest.rfind(" (") {
            if rest.ends_with(')') {
                (
                    rest[..paren_idx].to_string(),
                    rest[paren_idx + 2..rest.len() - 1].to_string(),
                )
            } else {
                (rest.to_string(), String::new())
            }
        } else {
            (rest.to_string(), String::new())
        };

        items.push(LfsFileItem {
            oid: oid.to_string(),
            downloaded: flag == "*",
            path,
            size_label,
        });
    }
    items
}

/// Append a pattern cleanly to `<repo_root>/.gitignore` if not already present.
pub async fn append_gitignore_pattern(repo_root: &Path, pattern: &str) -> GitResult<()> {
    let trimmed = pattern.trim();
    if trimmed.is_empty() {
        return Err(GitError::ParseError(
            "Ignore pattern cannot be empty".to_string(),
        ));
    }

    let ignore_path = repo_root.join(".gitignore");
    let existing = tokio::fs::read_to_string(&ignore_path)
        .await
        .unwrap_or_default();

    if existing.lines().any(|line| line.trim() == trimmed) {
        return Ok(());
    }

    let mut updated = existing;
    if !updated.is_empty() && !updated.ends_with('\n') {
        updated.push('\n');
    }
    updated.push_str(trimmed);
    updated.push('\n');

    tokio::fs::write(&ignore_path, updated.as_bytes()).await?;
    Ok(())
}

// ============================================================================
// OS Desktop Launchers (Finder / Explorer, Terminal, VS Code / Cursor / Zed, Browser)
// ============================================================================

pub fn reveal_in_os_file_manager(target: &Path) -> GitResult<()> {
    #[cfg(target_os = "macos")]
    {
        if target.is_file() {
            Command::new("open").arg("-R").arg(target).spawn()?;
        } else {
            Command::new("open").arg(target).spawn()?;
        }
        Ok(())
    }

    #[cfg(windows)]
    {
        let mut cmd = Command::new("explorer.exe");
        if target.is_file() {
            cmd.arg(format!("/select,{}", target.display()));
        } else {
            cmd.arg(target);
        }
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.spawn()?;
        Ok(())
    }

    #[cfg(all(not(target_os = "macos"), not(windows)))]
    {
        let dir = if target.is_file() {
            target.parent().unwrap_or(target)
        } else {
            target
        };
        Command::new("xdg-open").arg(dir).spawn()?;
        Ok(())
    }
}

pub fn open_in_os_terminal(dir: &Path) -> GitResult<()> {
    #[cfg(target_os = "macos")]
    {
        let app = if Path::new("/Applications/iTerm.app").exists() {
            "iTerm"
        } else {
            "Terminal"
        };
        Command::new("open").args(["-a", app]).arg(dir).spawn()?;
        Ok(())
    }

    #[cfg(windows)]
    {
        // Try Windows Terminal (`wt.exe`) first; fallback to classic `cmd.exe`
        if Command::new("wt.exe").arg("-d").arg(dir).spawn().is_err() {
            Command::new("cmd.exe")
                .args(["/C", "start", "cmd.exe", "/K"])
                .current_dir(dir)
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()?;
        }
        Ok(())
    }

    #[cfg(all(not(target_os = "macos"), not(windows)))]
    {
        Command::new("x-terminal-emulator")
            .current_dir(dir)
            .spawn()?;
        Ok(())
    }
}

pub fn open_in_code_editor(target: &Path, resolved_path_env: &str) -> GitResult<()> {
    // 1. Try common editor CLIs on user's resolved PATH (`cursor`, `code`, `zed`)
    for bin in ["cursor", "code", "zed"] {
        let mut cmd = Command::new(bin);
        cmd.arg(target).env("PATH", resolved_path_env);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        if cmd.spawn().is_ok() {
            return Ok(());
        }
    }

    // 2. macOS `/Applications` app bundle fallbacks
    #[cfg(target_os = "macos")]
    {
        for app_bundle in [
            "/Applications/Cursor.app",
            "/Applications/Visual Studio Code.app",
            "/Applications/Zed.app",
            "/Applications/Sublime Text.app",
        ] {
            if Path::new(app_bundle).exists() {
                Command::new("open")
                    .args(["-a", app_bundle])
                    .arg(target)
                    .spawn()?;
                return Ok(());
            }
        }
    }

    // 3. Windows `%LOCALAPPDATA%\Programs` fallbacks
    #[cfg(windows)]
    {
        if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
            let base = Path::new(&local_app).join("Programs");
            for rel in [
                r"cursor\Cursor.exe",
                r"Microsoft VS Code\Code.exe",
            ] {
                let exe = base.join(rel);
                if exe.is_file() {
                    Command::new(exe)
                        .arg(target)
                        .creation_flags(CREATE_NO_WINDOW)
                        .spawn()?;
                    return Ok(());
                }
            }
        }
    }

    // Final fallback: reveal in system file manager
    reveal_in_os_file_manager(target)
}

pub fn open_external_https_url(url: &str) -> GitResult<()> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") && !trimmed.starts_with("http://") {
        return Err(GitError::ParseError(
            "Only http:// and https:// URLs can be opened externally".to_string(),
        ));
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(trimmed).spawn()?;
        Ok(())
    }

    #[cfg(windows)]
    {
        Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", trimmed])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()?;
        Ok(())
    }

    #[cfg(all(not(target_os = "macos"), not(windows)))]
    {
        Command::new("xdg-open").arg(trimmed).spawn()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_base64_and_parses_lfs_files() {
        assert_eq!(encode_base64(b"Git Space"), "R2l0IFNwYWNl");
        assert_eq!(detect_image_mime("icons/logo.PNG"), Some("image/png"));

        let lfs_sample = "4b825dc642 * assets/hero.png (2.4 MB)\n9f8e7d6c5b - assets/video.mp4 (18 MB)\n";
        let items = parse_lfs_ls_files(lfs_sample);
        assert_eq!(items.len(), 2);
        assert!(items[0].downloaded);
        assert_eq!(items[0].path, "assets/hero.png");
        assert_eq!(items[0].size_label, "2.4 MB");
        assert!(!items[1].downloaded);
    }
}
