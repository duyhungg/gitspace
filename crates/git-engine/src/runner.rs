use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use tokio::time::timeout;

use crate::env::GitEnvironment;
use crate::error::{GitError, GitResult};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const MAX_LOG_ENTRIES: usize = 150;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandLogEntry {
    pub id: u64,
    pub timestamp_ms: u64,
    pub repo_path: Option<String>,
    pub command: String,
    pub duration_ms: u64,
    pub exit_code: Option<i32>,
    pub success: bool,
    pub stderr: String,
}

#[derive(Debug, Clone)]
pub struct CommandOptions {
    /// When true, sets `GIT_OPTIONAL_LOCKS=0` so background status/diff commands
    /// never create `.git/index.lock` or block user actions.
    pub read_only: bool,
    /// Optional bytes piped directly to stdin (used by hunk/line `git apply`).
    pub stdin_payload: Option<Vec<u8>>,
    /// Execution timeout in seconds.
    pub timeout_secs: u64,
    /// Acceptable non-zero exit codes (e.g., `git diff --exit-code` returning 1).
    pub allowed_exit_codes: Vec<i32>,
    /// Additional environment variables for specialized commands (e.g., `GIT_SEQUENCE_EDITOR`).
    pub extra_envs: Vec<(String, String)>,
}

impl Default for CommandOptions {
    fn default() -> Self {
        Self {
            read_only: false,
            stdin_payload: None,
            timeout_secs: 60,
            allowed_exit_codes: vec![0],
            extra_envs: Vec::new(),
        }
    }
}

impl CommandOptions {
    pub fn read_only() -> Self {
        Self {
            read_only: true,
            ..Self::default()
        }
    }

    pub fn network() -> Self {
        Self {
            timeout_secs: 300,
            ..Self::default()
        }
    }
}

#[derive(Debug, Clone)]
pub struct GitOutput {
    pub status_code: Option<i32>,
    pub stdout: Vec<u8>,
    pub stderr: String,
}

impl GitOutput {
    pub fn stdout_lossy(&self) -> String {
        String::from_utf8_lossy(&self.stdout).into_owned()
    }
}

#[derive(Debug, Default)]
struct CommandHistoryState {
    next_id: u64,
    entries: VecDeque<CommandLogEntry>,
}

#[derive(Debug, Clone)]
pub struct GitRunner {
    env: GitEnvironment,
    history: Arc<Mutex<CommandHistoryState>>,
}

impl GitRunner {
    pub fn new() -> GitResult<Self> {
        let env = GitEnvironment::detect()?;
        Ok(Self {
            env,
            history: Arc::new(Mutex::new(CommandHistoryState::default())),
        })
    }

    pub fn environment(&self) -> &GitEnvironment {
        &self.env
    }

    pub fn command_history(&self) -> Vec<CommandLogEntry> {
        if let Ok(guard) = self.history.lock() {
            guard.entries.iter().cloned().collect()
        } else {
            Vec::new()
        }
    }

    pub fn clear_command_history(&self) {
        if let Ok(mut guard) = self.history.lock() {
            guard.entries.clear();
        }
    }

    fn record_history(
        &self,
        repo_path: Option<&Path>,
        command: String,
        duration_ms: u64,
        exit_code: Option<i32>,
        success: bool,
        stderr: String,
    ) {
        if let Ok(mut guard) = self.history.lock() {
            guard.next_id += 1;
            let id = guard.next_id;
            let timestamp_ms = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);

            guard.entries.push_front(CommandLogEntry {
                id,
                timestamp_ms,
                repo_path: repo_path.map(|p| p.display().to_string()),
                command: format!("git {}", command),
                duration_ms,
                exit_code,
                success,
                stderr,
            });
            while guard.entries.len() > MAX_LOG_ENTRIES {
                guard.entries.pop_back();
            }
        }
    }

    pub async fn exec<I, S>(
        &self,
        repo_path: Option<&Path>,
        args: I,
        options: CommandOptions,
    ) -> GitResult<GitOutput>
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let collected_args: Vec<String> = args
            .into_iter()
            .map(|item| item.as_ref().to_string())
            .collect();
        let display_cmd = collected_args.join(" ");
        let started = Instant::now();

        let mut cmd = Command::new(&self.env.git_path);
        // Prevent octal escaping of Unicode / Vietnamese paths across macOS and Windows.
        cmd.args(["-c", "core.quotepath=false"]);

        if let Some(dir) = repo_path {
            cmd.current_dir(dir);
        }

        cmd.args(&collected_args)
            .env("PATH", &self.env.resolved_path_env)
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("LC_ALL", "C")
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        if options.read_only {
            cmd.env("GIT_OPTIONAL_LOCKS", "0");
        }

        for (k, v) in &options.extra_envs {
            cmd.env(k, v);
        }

        if options.stdin_payload.is_some() {
            cmd.stdin(Stdio::piped());
        } else {
            cmd.stdin(Stdio::null());
        }

        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd.spawn()?;

        if let Some(payload) = options.stdin_payload {
            if let Some(mut stdin) = child.stdin.take() {
                stdin.write_all(&payload).await?;
                stdin.shutdown().await?;
            }
        }

        let wait_future = child.wait_with_output();
        let output = match timeout(Duration::from_secs(options.timeout_secs), wait_future).await {
            Ok(res) => res?,
            Err(_) => {
                let elapsed = started.elapsed().as_millis() as u64;
                self.record_history(
                    repo_path,
                    display_cmd.clone(),
                    elapsed,
                    None,
                    false,
                    format!("Timed out after {}s", options.timeout_secs),
                );
                return Err(GitError::Timeout {
                    command: display_cmd,
                    seconds: options.timeout_secs,
                });
            }
        };

        let elapsed = started.elapsed().as_millis() as u64;
        let code = output.status.code();
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();

        let is_allowed = code
            .map(|c| options.allowed_exit_codes.contains(&c))
            .unwrap_or(false);
        let ok = output.status.success() || is_allowed;

        if !options.read_only || !ok {
            self.record_history(
                repo_path,
                display_cmd.clone(),
                elapsed,
                code,
                ok,
                stderr.clone(),
            );
        }

        if !ok {
            return Err(GitError::CommandFailed {
                command: display_cmd,
                code,
                stderr,
            });
        }

        Ok(GitOutput {
            status_code: code,
            stdout: output.stdout,
            stderr,
        })
    }

    /// Resolve the top-level working tree directory of a Git repository.
    pub async fn resolve_repo_root(&self, path: &Path) -> GitResult<PathBuf> {
        if !path.exists() {
            return Err(GitError::InvalidRepository(path.display().to_string()));
        }

        let out = self
            .exec(
                Some(path),
                ["rev-parse", "--show-toplevel"],
                CommandOptions::read_only(),
            )
            .await
            .map_err(|_| GitError::InvalidRepository(path.display().to_string()))?;

        let root_str = out.stdout_lossy();
        let trimmed = root_str.trim();
        if trimmed.is_empty() {
            return Err(GitError::InvalidRepository(path.display().to_string()));
        }

        let canonical = std::fs::canonicalize(trimmed).unwrap_or_else(|_| PathBuf::from(trimmed));
        Ok(canonical)
    }

    /// Resolve the `.git` metadata directory (works for both standard repos and linked worktrees).
    pub async fn resolve_git_dir(&self, repo_root: &Path) -> GitResult<PathBuf> {
        let out = self
            .exec(
                Some(repo_root),
                ["rev-parse", "--git-dir"],
                CommandOptions::read_only(),
            )
            .await?;
        let raw = out.stdout_lossy();
        let p = Path::new(raw.trim());
        if p.is_absolute() {
            Ok(p.to_path_buf())
        } else {
            Ok(repo_root.join(p))
        }
    }
}
