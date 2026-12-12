use std::env;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

use crate::error::{GitError, GitResult};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitEnvironment {
    pub git_path: PathBuf,
    pub version: String,
    pub resolved_path_env: String,
    pub platform: String,
}

static CACHED_ENV: OnceLock<GitEnvironment> = OnceLock::new();

impl GitEnvironment {
    /// Discover and cache the user's System Git installation across macOS and Windows.
    pub fn detect() -> GitResult<GitEnvironment> {
        if let Some(env) = CACHED_ENV.get() {
            return Ok(env.clone());
        }

        let resolved_path_env = resolve_user_path_env();
        let candidates = candidate_git_binaries(&resolved_path_env);

        for candidate in candidates {
            if let Ok(version) = probe_git_version(&candidate, &resolved_path_env) {
                let detected = GitEnvironment {
                    git_path: candidate,
                    version,
                    resolved_path_env,
                    platform: env::consts::OS.to_string(),
                };
                let _ = CACHED_ENV.set(detected.clone());
                return Ok(detected);
            }
        }

        Err(GitError::GitNotFound)
    }
}

/// GUI apps launched from Finder / Dock on macOS do not inherit the user's `.zshrc` / `.bash_profile`
/// `$PATH`, which breaks Homebrew Git, Git LFS, GPG, and Node-based Husky hooks.
fn resolve_user_path_env() -> String {
    let current_path = env::var("PATH").unwrap_or_default();

    #[cfg(target_os = "macos")]
    {
        let shell = env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
        if let Ok(output) = Command::new(&shell)
            .args(["-ilc", "printf '%s' \"$PATH\""])
            .output()
        {
            if output.status.success() {
                let shell_path = String::from_utf8_lossy(&output.stdout).trim().to_string();
                if !shell_path.is_empty() {
                    return shell_path;
                }
            }
        }
        format!(
            "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:{}",
            current_path
        )
    }

    #[cfg(not(target_os = "macos"))]
    {
        current_path
    }
}

fn candidate_git_binaries(path_env: &str) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    let binary_name = if cfg!(windows) { "git.exe" } else { "git" };

    if let Ok(override_git) = env::var("SOURCESPACE_GIT_PATH") {
        candidates.push(PathBuf::from(override_git));
    }

    for dir in env::split_paths(path_env) {
        let full = dir.join(binary_name);
        if full.is_file() {
            candidates.push(full);
        }
    }

    #[cfg(target_os = "macos")]
    {
        for fallback in [
            "/opt/homebrew/bin/git",
            "/usr/local/bin/git",
            "/usr/bin/git",
        ] {
            let p = PathBuf::from(fallback);
            if p.is_file() && !candidates.contains(&p) {
                candidates.push(p);
            }
        }
    }

    #[cfg(windows)]
    {
        let mut win_fallbacks = vec![
            PathBuf::from(r"C:\Program Files\Git\cmd\git.exe"),
            PathBuf::from(r"C:\Program Files\Git\bin\git.exe"),
            PathBuf::from(r"C:\Program Files (x86)\Git\cmd\git.exe"),
        ];
        if let Ok(local_app_data) = env::var("LOCALAPPDATA") {
            win_fallbacks.push(
                Path::new(&local_app_data)
                    .join("Programs")
                    .join("Git")
                    .join("cmd")
                    .join("git.exe"),
            );
        }
        for p in win_fallbacks {
            if p.is_file() && !candidates.contains(&p) {
                candidates.push(p);
            }
        }
    }

    if candidates.is_empty() {
        candidates.push(PathBuf::from(binary_name));
    }

    candidates
}

fn probe_git_version(git_bin: &Path, path_env: &str) -> GitResult<String> {
    let mut cmd = Command::new(git_bin);
    cmd.arg("--version").env("PATH", path_env);

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd.output()?;
    if !output.status.success() {
        return Err(GitError::GitNotFound);
    }

    let raw = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let cleaned = raw
        .strip_prefix("git version ")
        .unwrap_or(&raw)
        .trim()
        .to_string();
    Ok(cleaned)
}
