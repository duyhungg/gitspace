use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use tokio::time::timeout;

use crate::env::GitEnvironment;
use crate::error::{GitError, GitResult};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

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
}

impl Default for CommandOptions {
    fn default() -> Self {
        Self {
            read_only: false,
            stdin_payload: None,
            timeout_secs: 60,
            allowed_exit_codes: vec![0],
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

#[derive(Debug, Clone)]
pub struct GitRunner {
    env: GitEnvironment,
}

impl GitRunner {
    pub fn new() -> GitResult<Self> {
        let env = GitEnvironment::detect()?;
        Ok(Self { env })
    }

    pub fn environment(&self) -> &GitEnvironment {
        &self.env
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
        let output = timeout(Duration::from_secs(options.timeout_secs), wait_future)
            .await
            .map_err(|_| GitError::Timeout {
                command: display_cmd.clone(),
                seconds: options.timeout_secs,
            })??;

        let code = output.status.code();
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();

        let is_allowed = code
            .map(|c| options.allowed_exit_codes.contains(&c))
            .unwrap_or(false);

        if !output.status.success() && !is_allowed {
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
}
