pub mod diff;
pub mod env;
pub mod error;
pub mod log;
pub mod queue;
pub mod runner;
pub mod status;

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::diff::{
    build_partial_hunk_patch, parse_unified_diff, DiffHunk, DiffLine, DiffLineKind, FileDiff,
};
use crate::env::GitEnvironment;
use crate::error::{GitError, GitResult};
use crate::log::{parse_log_and_layout_graph, CommitGraphRow, GIT_LOG_FORMAT};
use crate::queue::RepoQueueRegistry;
use crate::runner::{CommandOptions, GitRunner};
use crate::status::{parse_porcelain_v2_z, RepoStatusSnapshot};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchItem {
    pub name: String,
    pub is_current: bool,
    pub is_remote: bool,
    pub upstream: Option<String>,
    pub short_oid: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StashItem {
    pub index: usize,
    pub reference: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepositorySummary {
    pub root_path: String,
    pub name: String,
    pub status: RepoStatusSnapshot,
    pub branches: Vec<BranchItem>,
    pub stashes: Vec<StashItem>,
}

/// Thread-safe facade coordinating System Git CLI execution and per-repo command locking.
#[derive(Debug, Clone)]
pub struct GitEngine {
    runner: GitRunner,
    queues: RepoQueueRegistry,
}

impl GitEngine {
    pub fn new() -> GitResult<Self> {
        Ok(Self {
            runner: GitRunner::new()?,
            queues: RepoQueueRegistry::new(),
        })
    }

    pub fn environment(&self) -> &GitEnvironment {
        self.runner.environment()
    }

    pub async fn open_repository(&self, path: &Path) -> GitResult<RepositorySummary> {
        let root = self.runner.resolve_repo_root(path).await?;
        let name = root
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| root.display().to_string());

        let (status, branches, stashes) = tokio::try_join!(
            self.status(&root),
            self.list_branches(&root),
            self.list_stashes(&root),
        )?;

        Ok(RepositorySummary {
            root_path: root.display().to_string(),
            name,
            status,
            branches,
            stashes,
        })
    }

    pub async fn status(&self, repo_root: &Path) -> GitResult<RepoStatusSnapshot> {
        let out = self
            .runner
            .exec(
                Some(repo_root),
                [
                    "status",
                    "--porcelain=v2",
                    "--branch",
                    "--untracked-files=all",
                    "-z",
                ],
                CommandOptions::read_only(),
            )
            .await?;

        parse_porcelain_v2_z(&repo_root.display().to_string(), &out.stdout)
    }

    pub async fn list_branches(&self, repo_root: &Path) -> GitResult<Vec<BranchItem>> {
        let out = self
            .runner
            .exec(
                Some(repo_root),
                [
                    "for-each-ref",
                    "--format=%(HEAD)%00%(refname:short)%00%(refname)%00%(upstream:short)%00%(objectname:short)",
                    "refs/heads",
                    "refs/remotes",
                ],
                CommandOptions::read_only(),
            )
            .await?;

        let text = out.stdout_lossy();
        let mut branches = Vec::new();

        for line in text.lines() {
            if line.trim().is_empty() {
                continue;
            }
            let cols: Vec<&str> = line.split('\0').collect();
            if cols.len() < 5 {
                continue;
            }
            let name = cols[1].to_string();
            if name.ends_with("/HEAD") {
                continue;
            }
            let full_ref = cols[2];
            branches.push(BranchItem {
                name,
                is_current: cols[0] == "*",
                is_remote: full_ref.starts_with("refs/remotes/"),
                upstream: (!cols[3].is_empty()).then(|| cols[3].to_string()),
                short_oid: cols[4].to_string(),
            });
        }

        Ok(branches)
    }

    pub async fn list_stashes(&self, repo_root: &Path) -> GitResult<Vec<StashItem>> {
        let out = self
            .runner
            .exec(
                Some(repo_root),
                ["stash", "list", "--format=%gd%x1f%gs"],
                CommandOptions::read_only(),
            )
            .await?;

        let text = out.stdout_lossy();
        let mut items = Vec::new();
        for (idx, line) in text.lines().enumerate() {
            if let Some((reference, message)) = line.split_once('\x1f') {
                items.push(StashItem {
                    index: idx,
                    reference: reference.to_string(),
                    message: message.to_string(),
                });
            }
        }
        Ok(items)
    }

    pub async fn commit_graph(
        &self,
        repo_root: &Path,
        limit: usize,
        skip: usize,
    ) -> GitResult<Vec<CommitGraphRow>> {
        let max_count_arg = format!("--max-count={}", limit.clamp(1, 2000));
        let skip_arg = format!("--skip={}", skip);
        let format_arg = format!("--pretty=format:{}", GIT_LOG_FORMAT);

        let result = self
            .runner
            .exec(
                Some(repo_root),
                [
                    "log",
                    "--all",
                    "--topo-order",
                    "--decorate=short",
                    "-z",
                    &max_count_arg,
                    &skip_arg,
                    &format_arg,
                ],
                CommandOptions::read_only(),
            )
            .await;

        match result {
            Ok(out) => Ok(parse_log_and_layout_graph(&out.stdout)),
            // Unborn repository with zero commits yet
            Err(GitError::CommandFailed { stderr, .. })
                if stderr.contains("does not have any commits yet") =>
            {
                Ok(Vec::new())
            }
            Err(err) => Err(err),
        }
    }

    pub async fn file_diff(
        &self,
        repo_root: &Path,
        rel_path: &str,
        staged: bool,
        untracked: bool,
    ) -> GitResult<Option<FileDiff>> {
        if untracked && !staged {
            return synthesize_untracked_diff(repo_root, rel_path).await;
        }

        let mut args = vec![
            "diff",
            "--no-color",
            "--no-ext-diff",
            "--unified=3",
        ];
        if staged {
            args.push("--cached");
        }
        args.push("--");
        args.push(rel_path);

        let out = self
            .runner
            .exec(Some(repo_root), args, CommandOptions::read_only())
            .await?;

        let mut parsed = parse_unified_diff(&out.stdout_lossy());
        Ok(parsed.pop())
    }

    pub async fn stage_files(&self, repo_root: &Path, paths: &[String]) -> GitResult<()> {
        if paths.is_empty() {
            return Ok(());
        }
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let owned_paths = paths.to_vec();

        self.queues
            .run_exclusive(repo_root, move || async move {
                let mut args = vec!["add".to_string(), "--".to_string()];
                args.extend(owned_paths);
                runner.exec(Some(&root), args, CommandOptions::default()).await?;
                Ok(())
            })
            .await
    }

    pub async fn unstage_files(&self, repo_root: &Path, paths: &[String]) -> GitResult<()> {
        if paths.is_empty() {
            return Ok(());
        }
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let owned_paths = paths.to_vec();

        self.queues
            .run_exclusive(repo_root, move || async move {
                let mut args = vec![
                    "restore".to_string(),
                    "--staged".to_string(),
                    "--".to_string(),
                ];
                args.extend(owned_paths.clone());
                let res = runner.exec(Some(&root), args, CommandOptions::default()).await;
                if res.is_err() {
                    // Fallback for unborn HEAD (initial commit before HEAD exists)
                    let mut rm_args = vec![
                        "rm".to_string(),
                        "--cached".to_string(),
                        "-r".to_string(),
                        "--".to_string(),
                    ];
                    rm_args.extend(owned_paths);
                    runner
                        .exec(Some(&root), rm_args, CommandOptions::default())
                        .await?;
                }
                Ok(())
            })
            .await
    }

    /// Stage or unstage a single hunk or selected lines inside a hunk using `git apply --cached --unidiff-zero`.
    pub async fn apply_hunk_or_lines(
        &self,
        repo_root: &Path,
        rel_path: &str,
        hunk_index: usize,
        selected_lines: Option<Vec<usize>>,
        unstage: bool,
    ) -> GitResult<()> {
        let Some(diff) = self.file_diff(repo_root, rel_path, unstage, false).await? else {
            return Err(GitError::ParseError(format!(
                "No diff found for path '{}'",
                rel_path
            )));
        };

        let patch = build_partial_hunk_patch(
            &diff,
            hunk_index,
            selected_lines.as_deref(),
            unstage,
        )?;

        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();

        self.queues
            .run_exclusive(repo_root, move || async move {
                let mut args = vec!["apply", "--cached", "--unidiff-zero"];
                if unstage {
                    args.push("--reverse");
                }
                args.push("-");

                runner
                    .exec(
                        Some(&root),
                        args,
                        CommandOptions {
                            stdin_payload: Some(patch.into_bytes()),
                            ..CommandOptions::default()
                        },
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn create_commit(
        &self,
        repo_root: &Path,
        message: &str,
        amend: bool,
    ) -> GitResult<String> {
        let trimmed = message.trim();
        if trimmed.is_empty() {
            return Err(GitError::ParseError(
                "Commit message cannot be empty".to_string(),
            ));
        }

        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let msg = trimmed.to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                let mut args = vec!["commit", "-F", "-"];
                if amend {
                    args.push("--amend");
                }
                runner
                    .exec(
                        Some(&root),
                        args,
                        CommandOptions {
                            stdin_payload: Some(msg.into_bytes()),
                            ..CommandOptions::default()
                        },
                    )
                    .await?;

                let head = runner
                    .exec(
                        Some(&root),
                        ["rev-parse", "--short", "HEAD"],
                        CommandOptions::read_only(),
                    )
                    .await?;
                Ok(head.stdout_lossy().trim().to_string())
            })
            .await
    }
}

async fn synthesize_untracked_diff(
    repo_root: &Path,
    rel_path: &str,
) -> GitResult<Option<FileDiff>> {
    let full_path: PathBuf = repo_root.join(rel_path);
    let bytes = match tokio::fs::read(&full_path).await {
        Ok(b) => b,
        Err(_) => return Ok(None),
    };

    // Detect binary file via NUL byte in the first 8 KiB (matches Git's buffer_is_binary heuristic)
    let sample_len = bytes.len().min(8192);
    let is_binary = bytes[..sample_len].contains(&0);

    if is_binary {
        return Ok(Some(FileDiff {
            old_path: "/dev/null".to_string(),
            new_path: rel_path.to_string(),
            is_binary: true,
            header_lines: vec![format!("diff --git a/{0} b/{0}", rel_path)],
            hunks: Vec::new(),
        }));
    }

    let text = String::from_utf8_lossy(&bytes);
    let raw_lines: Vec<&str> = text.lines().collect();
    let lines: Vec<DiffLine> = raw_lines
        .iter()
        .enumerate()
        .map(|(idx, content)| DiffLine {
            index: idx,
            kind: DiffLineKind::Addition,
            old_lineno: None,
            new_lineno: Some((idx + 1) as u32),
            content: content.strip_suffix('\r').unwrap_or(content).to_string(),
            has_newline: true,
        })
        .collect();

    let count = lines.len() as u32;
    let hunk = DiffHunk {
        index: 0,
        header: format!("@@ -0,0 +1,{} @@", count),
        old_start: 0,
        old_lines: 0,
        new_start: 1,
        new_lines: count,
        lines,
    };

    Ok(Some(FileDiff {
        old_path: "/dev/null".to_string(),
        new_path: rel_path.to_string(),
        is_binary: false,
        header_lines: vec![
            format!("diff --git a/{0} b/{0}", rel_path),
            "new file mode 100644".to_string(),
            "--- /dev/null".to_string(),
            format!("+++ b/{}", rel_path),
        ],
        hunks: if count > 0 { vec![hunk] } else { Vec::new() },
    }))
}
