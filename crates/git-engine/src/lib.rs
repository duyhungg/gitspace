pub mod argocd;
pub mod diff;
pub mod env;
pub mod error;
pub mod extras;
pub mod gitflow;
pub mod hosting;
pub mod inspect;
pub mod log;
pub mod ops;
pub mod queue;
pub mod rebase;
pub mod reflog;
pub mod runner;
pub mod status;

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::argocd::{
    argocd_detect_cli_token, argocd_get_application_api, argocd_list_applications_api,
    argocd_login_api, argocd_sync_application_api, ArgoCdAppDetail, ArgoCdAppSummary,
    ArgoCdCliTokenInfo,
};
use crate::diff::{
    build_partial_hunk_patch, parse_unified_diff, DiffHunk, DiffLine, DiffLineKind, FileDiff,
};
use crate::env::GitEnvironment;
use crate::error::{GitError, GitResult};
use crate::extras::{
    append_gitignore_pattern, detect_image_mime, open_external_https_url, open_in_code_editor,
    open_in_os_terminal, parse_lfs_ls_files, reveal_in_os_file_manager, to_data_url,
    ImageDiffPayload, LfsStatusPayload,
};
use crate::gitflow::{parse_gitflow_config, GitFlowConfig, GitFlowKind};
use crate::hosting::{
    cancel_pipeline_api, create_pull_request_api, detect_gh_cli_token, get_pipeline_jobs_api,
    get_pull_request_detail_api, list_pipeline_runs_api, list_pull_requests_api,
    merge_pull_request_api, parse_hosting_remote_url, pr_fetch_refspec, rerun_pipeline_api,
    submit_pr_review_api, HostingProviderKind, HostingRemoteInfo, PipelineJobSummary,
    PipelineRunSummary, PullRequestDetail, PullRequestSummary,
};
use crate::inspect::{
    parse_commit_header_and_files, parse_conflict_markers, parse_diff_tree_name_status_z,
    parse_line_porcelain_blame, BlameLine, CommitDetails, CommitFileDelta, ConflictFileDetails,
    ConflictResolution, COMMIT_DETAIL_HEADER_FORMAT,
};
use crate::log::{parse_log_and_layout_graph, CommitGraphRow, GIT_LOG_FORMAT};
use crate::ops::{
    parse_remotes_verbose, parse_worktree_porcelain, GitIdentity, GraphQueryOptions, RemoteItem,
    ResetMode, SubmoduleItem, TagItem, WorktreeItem,
};
use crate::queue::RepoQueueRegistry;
use crate::rebase::{
    build_rebase_todo_script, to_git_sh_path, RebaseCommitEntry, RebaseStepInput,
};
use crate::reflog::{parse_reflog_z, ReflogEntry, GIT_REFLOG_FORMAT};
use crate::runner::{CommandLogEntry, CommandOptions, GitRunner};
use crate::status::{
    detect_operation_state, parse_porcelain_v2_z, RepoOperationState, RepoStatusSnapshot,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchItem {
    pub name: String,
    pub is_current: bool,
    pub is_remote: bool,
    pub upstream: Option<String>,
    pub short_oid: String,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StashItem {
    pub index: usize,
    pub reference: String,
    pub message: String,
    pub timestamp: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompareRefsPayload {
    pub base_ref: String,
    pub target_ref: String,
    pub behind_count: usize,
    pub ahead_count: usize,
    pub files: Vec<CommitFileDelta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepositorySummary {
    pub root_path: String,
    pub name: String,
    pub status: RepoStatusSnapshot,
    pub branches: Vec<BranchItem>,
    pub tags: Vec<TagItem>,
    pub remotes: Vec<RemoteItem>,
    pub stashes: Vec<StashItem>,
    pub submodules: Vec<SubmoduleItem>,
    pub worktrees: Vec<WorktreeItem>,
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

    pub fn command_history(&self) -> Vec<CommandLogEntry> {
        self.runner.command_history()
    }

    pub fn clear_command_history(&self) {
        self.runner.clear_command_history();
    }

    // =========================================================================
    // Workspace: Open, Init, Clone & Identity
    // =========================================================================

    pub async fn open_repository(&self, path: &Path) -> GitResult<RepositorySummary> {
        let root = self.runner.resolve_repo_root(path).await?;
        let name = root
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| root.display().to_string());

        let (status, branches, tags, remotes, stashes, submodules, worktrees) = tokio::try_join!(
            self.status(&root),
            self.list_branches(&root),
            self.list_tags(&root),
            self.list_remotes(&root),
            self.list_stashes(&root),
            self.list_submodules(&root),
            self.list_worktrees(&root),
        )?;

        Ok(RepositorySummary {
            root_path: root.display().to_string(),
            name,
            status,
            branches,
            tags,
            remotes,
            stashes,
            submodules,
            worktrees,
        })
    }

    pub async fn init_repository(
        &self,
        path: &Path,
        default_branch: &str,
    ) -> GitResult<RepositorySummary> {
        if !path.exists() {
            tokio::fs::create_dir_all(path).await?;
        }
        let branch = if default_branch.trim().is_empty() {
            "main"
        } else {
            default_branch.trim()
        };
        self.runner
            .exec(
                Some(path),
                ["init", "-b", branch],
                CommandOptions::default(),
            )
            .await?;
        self.open_repository(path).await
    }

    pub async fn clone_repository(
        &self,
        url: &str,
        destination_path: &Path,
    ) -> GitResult<RepositorySummary> {
        let trimmed_url = url.trim();
        if trimmed_url.is_empty() {
            return Err(GitError::ParseError(
                "Repository clone URL cannot be empty".to_string(),
            ));
        }
        if let Some(parent) = destination_path.parent() {
            if !parent.exists() {
                tokio::fs::create_dir_all(parent).await?;
            }
        }
        let dest_str = destination_path.display().to_string();
        self.runner
            .exec(
                None,
                ["clone", "--recurse-submodules", trimmed_url, &dest_str],
                CommandOptions::network(),
            )
            .await?;
        self.open_repository(destination_path).await
    }

    pub async fn get_identity(&self, repo_root: &Path) -> GitResult<GitIdentity> {
        let name_out = self
            .runner
            .exec(
                Some(repo_root),
                ["config", "--get", "user.name"],
                CommandOptions {
                    read_only: true,
                    allowed_exit_codes: vec![0, 1],
                    ..CommandOptions::default()
                },
            )
            .await?;
        let email_out = self
            .runner
            .exec(
                Some(repo_root),
                ["config", "--get", "user.email"],
                CommandOptions {
                    read_only: true,
                    allowed_exit_codes: vec![0, 1],
                    ..CommandOptions::default()
                },
            )
            .await?;

        Ok(GitIdentity {
            user_name: name_out.stdout_lossy().trim().to_string(),
            user_email: email_out.stdout_lossy().trim().to_string(),
        })
    }

    pub async fn set_identity(
        &self,
        repo_root: &Path,
        user_name: &str,
        user_email: &str,
        global: bool,
    ) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let name = user_name.trim().to_string();
        let email = user_email.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                let scope = if global { "--global" } else { "--local" };
                runner
                    .exec(
                        Some(&root),
                        ["config", scope, "user.name", &name],
                        CommandOptions::default(),
                    )
                    .await?;
                runner
                    .exec(
                        Some(&root),
                        ["config", scope, "user.email", &email],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    // =========================================================================
    // Status & Repository Metadata Queries
    // =========================================================================

    pub async fn status(&self, repo_root: &Path) -> GitResult<RepoStatusSnapshot> {
        let (out, git_dir) = tokio::try_join!(
            self.runner.exec(
                Some(repo_root),
                [
                    "status",
                    "--porcelain=v2",
                    "--branch",
                    "--untracked-files=all",
                    "-z",
                ],
                CommandOptions::read_only(),
            ),
            self.runner.resolve_git_dir(repo_root),
        )?;

        let mut snapshot = parse_porcelain_v2_z(&repo_root.display().to_string(), &out.stdout)?;
        snapshot.operation_state = detect_operation_state(&git_dir);
        Ok(snapshot)
    }

    pub async fn list_branches(&self, repo_root: &Path) -> GitResult<Vec<BranchItem>> {
        let (out, notes_out) = tokio::try_join!(
            self.runner.exec(
                Some(repo_root),
                [
                    "for-each-ref",
                    "--format=%(HEAD)%00%(refname:short)%00%(refname)%00%(upstream:short)%00%(objectname:short)",
                    "refs/heads",
                    "refs/remotes",
                ],
                CommandOptions::read_only(),
            ),
            self.runner.exec(
                Some(repo_root),
                [
                    "config",
                    "--local",
                    "--null",
                    "--get-regexp",
                    r"^branch\..*\.description$",
                ],
                CommandOptions {
                    read_only: true,
                    allowed_exit_codes: vec![0, 1],
                    ..CommandOptions::default()
                },
            ),
        )?;

        let mut notes_map: std::collections::HashMap<String, String> =
            std::collections::HashMap::new();
        let notes_raw = notes_out.stdout_lossy();
        for entry in notes_raw.split('\0') {
            if entry.is_empty() {
                continue;
            }
            if let Some((key, val)) = entry.split_once('\n') {
                if let Some(branch_name) = key
                    .strip_prefix("branch.")
                    .and_then(|s| s.strip_suffix(".description"))
                {
                    let trimmed = val.trim();
                    if !trimmed.is_empty() {
                        notes_map.insert(branch_name.to_string(), trimmed.to_string());
                    }
                }
            }
        }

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
            let is_remote = full_ref.starts_with("refs/remotes/");
            let note = if is_remote {
                None
            } else {
                notes_map.get(&name).cloned()
            };
            branches.push(BranchItem {
                name,
                is_current: cols[0] == "*",
                is_remote,
                upstream: (!cols[3].is_empty()).then(|| cols[3].to_string()),
                short_oid: cols[4].to_string(),
                note,
            });
        }

        Ok(branches)
    }

    pub async fn list_tags(&self, repo_root: &Path) -> GitResult<Vec<TagItem>> {
        let out = self
            .runner
            .exec(
                Some(repo_root),
                [
                    "for-each-ref",
                    "--sort=-creatordate",
                    "--format=%(refname:short)%00%(objectname:short)%00%(creatordate:unix)%00%(contents:subject)",
                    "refs/tags",
                ],
                CommandOptions::read_only(),
            )
            .await?;

        let text = out.stdout_lossy();
        let mut tags = Vec::new();
        for line in text.lines() {
            if line.trim().is_empty() {
                continue;
            }
            let cols: Vec<&str> = line.split('\0').collect();
            if cols.len() < 4 {
                continue;
            }
            let msg = cols[3].trim();
            tags.push(TagItem {
                name: cols[0].to_string(),
                short_oid: cols[1].to_string(),
                timestamp: cols[2].parse::<i64>().ok(),
                message: (!msg.is_empty()).then(|| msg.to_string()),
            });
        }
        Ok(tags)
    }

    pub async fn list_remotes(&self, repo_root: &Path) -> GitResult<Vec<RemoteItem>> {
        let out = self
            .runner
            .exec(
                Some(repo_root),
                ["remote", "-v"],
                CommandOptions::read_only(),
            )
            .await?;
        Ok(parse_remotes_verbose(&out.stdout_lossy()))
    }

    pub async fn list_stashes(&self, repo_root: &Path) -> GitResult<Vec<StashItem>> {
        let out = self
            .runner
            .exec(
                Some(repo_root),
                ["stash", "list", "--format=%gd%x1f%ct%x1f%gs"],
                CommandOptions::read_only(),
            )
            .await?;

        let text = out.stdout_lossy();
        let mut items = Vec::new();
        for (idx, line) in text.lines().enumerate() {
            let parts: Vec<&str> = line.splitn(3, '\x1f').collect();
            if parts.len() == 3 {
                items.push(StashItem {
                    index: idx,
                    reference: parts[0].to_string(),
                    timestamp: parts[1].parse::<i64>().unwrap_or(0),
                    message: parts[2].to_string(),
                });
            }
        }
        Ok(items)
    }

    pub async fn list_submodules(&self, repo_root: &Path) -> GitResult<Vec<SubmoduleItem>> {
        if !repo_root.join(".gitmodules").exists() {
            return Ok(Vec::new());
        }
        let res = self
            .runner
            .exec(
                Some(repo_root),
                ["submodule", "status"],
                CommandOptions::read_only(),
            )
            .await;

        let Ok(out) = res else {
            return Ok(Vec::new());
        };

        let mut items = Vec::new();
        for line in out.stdout_lossy().lines() {
            if line.len() < 3 {
                continue;
            }
            let status_char = line.chars().next().unwrap_or(' ');
            let rest = line[1..].trim();
            let mut tokens = rest.split_whitespace();
            let Some(oid) = tokens.next() else { continue };
            let Some(path) = tokens.next() else { continue };
            let status = match status_char {
                '-' => "uninitialized",
                '+' => "modified",
                'U' => "conflicted",
                _ => "clean",
            };
            items.push(SubmoduleItem {
                path: path.to_string(),
                short_oid: oid.chars().take(7).collect(),
                status: status.to_string(),
            });
        }
        Ok(items)
    }

    pub async fn list_worktrees(&self, repo_root: &Path) -> GitResult<Vec<WorktreeItem>> {
        let res = self
            .runner
            .exec(
                Some(repo_root),
                ["worktree", "list", "--porcelain"],
                CommandOptions::read_only(),
            )
            .await;

        match res {
            Ok(out) => Ok(parse_worktree_porcelain(&out.stdout_lossy())),
            Err(_) => Ok(Vec::new()),
        }
    }

    // =========================================================================
    // Commit Graph, Commit Inspector, Diffs & Blame
    // =========================================================================

    pub async fn commit_graph(
        &self,
        repo_root: &Path,
        query: GraphQueryOptions,
    ) -> GitResult<Vec<CommitGraphRow>> {
        let limit = query.limit.unwrap_or(300).clamp(1, 2500);
        let skip = query.skip.unwrap_or(0);

        let mut args: Vec<String> = vec![
            "log".to_string(),
            "--topo-order".to_string(),
            "--decorate=short".to_string(),
            "-z".to_string(),
            format!("--max-count={}", limit),
            format!("--skip={}", skip),
            format!("--pretty=format:{}", GIT_LOG_FORMAT),
        ];

        if let Some(branch) = query.branch.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty() && *s != "ALL") {
            args.push(branch.to_string());
        } else {
            args.push("--all".to_string());
        }

        if let Some(search) = query.search.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
            args.push("-i".to_string());
            args.push(format!("--grep={}", search));
        }

        if let Some(author) = query.author.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
            args.push("-i".to_string());
            args.push(format!("--author={}", author));
        }

        if let Some(code) = query.code_search.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
            let mode = query.code_search_mode.as_deref().unwrap_or("string");
            if mode == "regex" {
                args.push(format!("-G{}", code));
            } else {
                args.push(format!("-S{}", code));
            }
        }

        if let Some(file_p) = query.file_path.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
            args.push("--follow".to_string());
            args.push("--".to_string());
            args.push(file_p.to_string());
        }

        let result = self
            .runner
            .exec(Some(repo_root), args, CommandOptions::read_only())
            .await;

        match result {
            Ok(out) => Ok(parse_log_and_layout_graph(&out.stdout)),
            Err(GitError::CommandFailed { stderr, .. })
                if stderr.contains("does not have any commits yet") =>
            {
                Ok(Vec::new())
            }
            Err(err) => Err(err),
        }
    }

    pub async fn get_reflog(
        &self,
        repo_root: &Path,
        ref_name: Option<&str>,
        limit: Option<usize>,
    ) -> GitResult<Vec<ReflogEntry>> {
        let target_ref = ref_name
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or("HEAD");
        let max_count = limit.unwrap_or(200).clamp(1, 1000);
        let format_arg = format!("--format={}", GIT_REFLOG_FORMAT);
        let limit_arg = format!("-n{}", max_count);

        let result = self
            .runner
            .exec(
                Some(repo_root),
                ["reflog", "show", target_ref, &limit_arg, "-z", &format_arg],
                CommandOptions::read_only(),
            )
            .await;

        match result {
            Ok(out) => Ok(parse_reflog_z(&out.stdout)),
            Err(GitError::CommandFailed { stderr, .. })
                if stderr.contains("does not have any commits yet")
                    || stderr.contains("unknown revision") =>
            {
                Ok(Vec::new())
            }
            Err(err) => Err(err),
        }
    }

    pub async fn commit_details(&self, repo_root: &Path, oid: &str) -> GitResult<CommitDetails> {
        let format_arg = format!("--format={}", COMMIT_DETAIL_HEADER_FORMAT);
        let (header_out, files_out) = tokio::try_join!(
            self.runner.exec(
                Some(repo_root),
                ["show", "--no-patch", &format_arg, oid],
                CommandOptions::read_only(),
            ),
            self.runner.exec(
                Some(repo_root),
                [
                    "diff-tree",
                    "--root",
                    "--no-commit-id",
                    "--name-status",
                    "-r",
                    "-z",
                    "-M",
                    oid,
                ],
                CommandOptions::read_only(),
            ),
        )?;

        Ok(parse_commit_header_and_files(
            &header_out.stdout_lossy(),
            &files_out.stdout,
        ))
    }

    pub async fn commit_file_diff(
        &self,
        repo_root: &Path,
        oid: &str,
        file_path: &str,
    ) -> GitResult<Option<FileDiff>> {
        let out = self
            .runner
            .exec(
                Some(repo_root),
                [
                    "show",
                    "--no-color",
                    "--no-ext-diff",
                    "--unified=3",
                    "--format=",
                    "-M",
                    oid,
                    "--",
                    file_path,
                ],
                CommandOptions::read_only(),
            )
            .await?;

        let mut parsed = parse_unified_diff(&out.stdout_lossy());
        Ok(parsed.pop())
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

        let mut args = vec!["diff", "--no-color", "--no-ext-diff", "--unified=3"];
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

    pub async fn blame_file(&self, repo_root: &Path, rel_path: &str) -> GitResult<Vec<BlameLine>> {
        let out = self
            .runner
            .exec(
                Some(repo_root),
                ["blame", "--line-porcelain", "--", rel_path],
                CommandOptions::read_only(),
            )
            .await?;

        Ok(parse_line_porcelain_blame(&out.stdout_lossy()))
    }

    // =========================================================================
    // Working Copy: Stage, Unstage, Discard, Interactive Patching & Commit
    // =========================================================================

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
                runner
                    .exec(Some(&root), args, CommandOptions::default())
                    .await?;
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
                let res = runner
                    .exec(Some(&root), args, CommandOptions::default())
                    .await;
                if res.is_err() {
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

    pub async fn discard_files(
        &self,
        repo_root: &Path,
        tracked_paths: &[String],
        untracked_paths: &[String],
    ) -> GitResult<()> {
        if tracked_paths.is_empty() && untracked_paths.is_empty() {
            return Ok(());
        }
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let tracked = tracked_paths.to_vec();
        let untracked = untracked_paths.to_vec();

        self.queues
            .run_exclusive(repo_root, move || async move {
                if !tracked.is_empty() {
                    let mut args = vec![
                        "restore".to_string(),
                        "--worktree".to_string(),
                        "--".to_string(),
                    ];
                    args.extend(tracked.clone());
                    if runner
                        .exec(Some(&root), args, CommandOptions::default())
                        .await
                        .is_err()
                    {
                        let mut fallback = vec!["checkout".to_string(), "--".to_string()];
                        fallback.extend(tracked);
                        runner
                            .exec(Some(&root), fallback, CommandOptions::default())
                            .await?;
                    }
                }

                for rel in untracked {
                    if rel.contains("..") {
                        continue;
                    }
                    let target = root.join(&rel);
                    if target.is_dir() {
                        let _ = tokio::fs::remove_dir_all(&target).await;
                    } else if target.exists() {
                        let _ = tokio::fs::remove_file(&target).await;
                    }
                }
                Ok(())
            })
            .await
    }

    /// Stage, unstage, or discard a single hunk or selected lines inside a hunk.
    pub async fn apply_hunk_or_lines(
        &self,
        repo_root: &Path,
        rel_path: &str,
        hunk_index: usize,
        selected_lines: Option<Vec<usize>>,
        unstage: bool,
        discard_worktree: bool,
    ) -> GitResult<()> {
        let is_reverse = unstage || discard_worktree;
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
            is_reverse,
        )?;

        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();

        self.queues
            .run_exclusive(repo_root, move || async move {
                let mut args = vec!["apply", "--unidiff-zero"];
                if !discard_worktree {
                    args.push("--cached");
                }
                if is_reverse {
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
        signoff: bool,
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
                if signoff {
                    args.push("--signoff");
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

    // =========================================================================
    // Branches, Tags, Merge, Rebase & History Rewriting
    // =========================================================================

    pub async fn checkout_ref(
        &self,
        repo_root: &Path,
        target_ref: &str,
        is_remote_branch: bool,
    ) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let target = target_ref.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                if is_remote_branch {
                    // e.g. `origin/feature/login` -> checkout local tracking branch `feature/login`
                    if let Some((_, local_name)) = target.split_once('/') {
                        let existing = runner
                            .exec(
                                Some(&root),
                                [
                                    "show-ref",
                                    "--verify",
                                    "--quiet",
                                    &format!("refs/heads/{}", local_name),
                                ],
                                CommandOptions {
                                    read_only: true,
                                    allowed_exit_codes: vec![0, 1, 128],
                                    ..CommandOptions::default()
                                },
                            )
                            .await?;
                        if existing.status_code == Some(0) {
                            runner
                                .exec(
                                    Some(&root),
                                    ["checkout", local_name],
                                    CommandOptions::default(),
                                )
                                .await?;
                        } else {
                            runner
                                .exec(
                                    Some(&root),
                                    ["checkout", "--track", &target],
                                    CommandOptions::default(),
                                )
                                .await?;
                        }
                        return Ok(());
                    }
                }

                runner
                    .exec(
                        Some(&root),
                        ["checkout", &target],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn create_branch(
        &self,
        repo_root: &Path,
        name: &str,
        start_point: Option<&str>,
        checkout: bool,
        note: Option<&str>,
    ) -> GitResult<()> {
        let branch_name = name.trim().to_string();
        if branch_name.is_empty() {
            return Err(GitError::ParseError("Branch name cannot be empty".to_string()));
        }
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let start = start_point.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        let note_text = note.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());

        self.queues
            .run_exclusive(repo_root, move || async move {
                let mut args = if checkout {
                    vec!["checkout".to_string(), "-b".to_string(), branch_name.clone()]
                } else {
                    vec!["branch".to_string(), branch_name.clone()]
                };
                if let Some(sp) = start {
                    args.push(sp);
                }
                runner
                    .exec(Some(&root), args, CommandOptions::default())
                    .await?;
                if let Some(desc) = note_text {
                    let key = format!("branch.{branch_name}.description");
                    runner
                        .exec(
                            Some(&root),
                            ["config", "--local", &key, &desc],
                            CommandOptions::default(),
                        )
                        .await?;
                }
                Ok(())
            })
            .await
    }

    pub async fn set_branch_note(
        &self,
        repo_root: &Path,
        branch_name: &str,
        note: Option<&str>,
    ) -> GitResult<()> {
        let bname = branch_name.trim().to_string();
        if bname.is_empty() {
            return Err(GitError::ParseError("Branch name cannot be empty".to_string()));
        }
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let note_text = note.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());

        self.queues
            .run_exclusive(repo_root, move || async move {
                let key = format!("branch.{bname}.description");
                if let Some(desc) = note_text {
                    runner
                        .exec(
                            Some(&root),
                            ["config", "--local", &key, &desc],
                            CommandOptions::default(),
                        )
                        .await?;
                } else {
                    runner
                        .exec(
                            Some(&root),
                            ["config", "--local", "--unset", &key],
                            CommandOptions {
                                allowed_exit_codes: vec![0, 5],
                                ..CommandOptions::default()
                            },
                        )
                        .await?;
                }
                Ok(())
            })
            .await
    }

    pub async fn delete_branch(
        &self,
        repo_root: &Path,
        name: &str,
        force: bool,
    ) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let branch_name = name.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                let flag = if force { "-D" } else { "-d" };
                runner
                    .exec(
                        Some(&root),
                        ["branch", flag, &branch_name],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn rename_branch(
        &self,
        repo_root: &Path,
        old_name: &str,
        new_name: &str,
    ) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let old_b = old_name.trim().to_string();
        let new_b = new_name.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                runner
                    .exec(
                        Some(&root),
                        ["branch", "-m", &old_b, &new_b],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    // =========================================================================
    // Native Git Flow (Init / Start / Finish — 100% System Git)
    // =========================================================================

    pub async fn get_gitflow_config(&self, repo_root: &Path) -> GitResult<GitFlowConfig> {
        let out = self
            .runner
            .exec(
                Some(repo_root),
                ["config", "--local", "--get-regexp", r"^gitflow\."],
                CommandOptions {
                    read_only: true,
                    allowed_exit_codes: vec![0, 1],
                    ..CommandOptions::default()
                },
            )
            .await?;
        Ok(parse_gitflow_config(&out.stdout_lossy()))
    }

    pub async fn gitflow_init(
        &self,
        repo_root: &Path,
        config: GitFlowConfig,
    ) -> GitResult<GitFlowConfig> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let main_b = if config.main_branch.trim().is_empty() {
            "main".to_string()
        } else {
            config.main_branch.trim().to_string()
        };
        let dev_b = if config.develop_branch.trim().is_empty() {
            "develop".to_string()
        } else {
            config.develop_branch.trim().to_string()
        };
        let f_pre = config.feature_prefix.trim().to_string();
        let r_pre = config.release_prefix.trim().to_string();
        let h_pre = config.hotfix_prefix.trim().to_string();
        let v_pre = config.version_tag_prefix.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                let pairs = [
                    ("gitflow.branch.master", main_b.as_str()),
                    ("gitflow.branch.develop", dev_b.as_str()),
                    ("gitflow.prefix.feature", f_pre.as_str()),
                    ("gitflow.prefix.release", r_pre.as_str()),
                    ("gitflow.prefix.hotfix", h_pre.as_str()),
                    ("gitflow.prefix.versiontag", v_pre.as_str()),
                ];
                for (k, v) in pairs {
                    runner
                        .exec(Some(&root), ["config", "--local", k, v], CommandOptions::default())
                        .await?;
                }

                // Ensure develop branch exists locally
                let dev_ref = format!("refs/heads/{}", dev_b);
                let check_dev = runner
                    .exec(
                        Some(&root),
                        ["show-ref", "--verify", "--quiet", &dev_ref],
                        CommandOptions {
                            read_only: true,
                            allowed_exit_codes: vec![0, 1, 128],
                            ..CommandOptions::default()
                        },
                    )
                    .await?;
                if check_dev.status_code != Some(0) {
                    let main_ref = format!("refs/heads/{}", main_b);
                    let check_main = runner
                        .exec(
                            Some(&root),
                            ["show-ref", "--verify", "--quiet", &main_ref],
                            CommandOptions {
                                read_only: true,
                                allowed_exit_codes: vec![0, 1, 128],
                                ..CommandOptions::default()
                            },
                        )
                        .await?;
                    if check_main.status_code == Some(0) {
                        runner
                            .exec(
                                Some(&root),
                                ["branch", &dev_b, &main_b],
                                CommandOptions::default(),
                            )
                            .await?;
                    } else {
                        runner
                            .exec(Some(&root), ["branch", &dev_b], CommandOptions::default())
                            .await?;
                    }
                }
                Ok::<(), GitError>(())
            })
            .await?;

        self.get_gitflow_config(repo_root).await
    }

    pub async fn gitflow_start(
        &self,
        repo_root: &Path,
        kind: GitFlowKind,
        name: &str,
    ) -> GitResult<String> {
        let cfg = self.get_gitflow_config(repo_root).await?;
        if !cfg.initialized {
            return Err(GitError::ParseError(
                "Git Flow is not initialized in this repository yet.".to_string(),
            ));
        }
        let clean = name.trim();
        if clean.is_empty() {
            return Err(GitError::ParseError(
                "Git Flow branch name cannot be empty.".to_string(),
            ));
        }
        let (full_branch, _) = cfg.normalize_branch_name(kind, clean);
        let base_branch = cfg.base_branch_for(kind).to_string();
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let created = full_branch.clone();

        self.queues
            .run_exclusive(repo_root, move || async move {
                runner
                    .exec(
                        Some(&root),
                        ["checkout", "-b", &full_branch, &base_branch],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok::<(), GitError>(())
            })
            .await?;

        Ok(created)
    }

    pub async fn gitflow_finish(
        &self,
        repo_root: &Path,
        kind: GitFlowKind,
        name: &str,
        delete_branch: bool,
        tag_message: Option<&str>,
    ) -> GitResult<()> {
        let cfg = self.get_gitflow_config(repo_root).await?;
        if !cfg.initialized {
            return Err(GitError::ParseError(
                "Git Flow is not initialized in this repository yet.".to_string(),
            ));
        }
        let clean = name.trim();
        if clean.is_empty() {
            return Err(GitError::ParseError(
                "Git Flow branch name cannot be empty.".to_string(),
            ));
        }
        let (full_branch, short_name) = cfg.normalize_branch_name(kind, clean);
        let main_b = cfg.main_branch.clone();
        let dev_b = cfg.develop_branch.clone();
        let tag_name = format!("{}{}", cfg.version_tag_prefix, short_name);
        let tag_msg = tag_message
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();

        self.queues
            .run_exclusive(repo_root, move || async move {
                match kind {
                    GitFlowKind::Feature => {
                        runner
                            .exec(Some(&root), ["checkout", &dev_b], CommandOptions::default())
                            .await?;
                        runner
                            .exec(
                                Some(&root),
                                ["merge", "--no-ff", &full_branch],
                                CommandOptions::default(),
                            )
                            .await?;
                    }
                    GitFlowKind::Release | GitFlowKind::Hotfix => {
                        runner
                            .exec(Some(&root), ["checkout", &main_b], CommandOptions::default())
                            .await?;
                        runner
                            .exec(
                                Some(&root),
                                ["merge", "--no-ff", &full_branch],
                                CommandOptions::default(),
                            )
                            .await?;
                        if let Some(msg) = tag_msg {
                            runner
                                .exec(
                                    Some(&root),
                                    ["tag", "-a", &tag_name, "-m", &msg],
                                    CommandOptions::default(),
                                )
                                .await?;
                        } else {
                            runner
                                .exec(Some(&root), ["tag", &tag_name], CommandOptions::default())
                                .await?;
                        }
                        runner
                            .exec(Some(&root), ["checkout", &dev_b], CommandOptions::default())
                            .await?;
                        runner
                            .exec(
                                Some(&root),
                                ["merge", "--no-ff", &main_b],
                                CommandOptions::default(),
                            )
                            .await?;
                    }
                }

                if delete_branch {
                    runner
                        .exec(
                            Some(&root),
                            ["branch", "-d", &full_branch],
                            CommandOptions::default(),
                        )
                        .await?;
                }
                Ok(())
            })
            .await
    }

    // =========================================================================
    // GitHub / GitLab Pull Requests & Code Review
    // =========================================================================

    pub async fn detect_hosting_provider(&self, repo_root: &Path) -> GitResult<HostingRemoteInfo> {
        let remotes = self.list_remotes(repo_root).await?;
        let chosen = remotes
            .iter()
            .find(|r| r.name == "origin")
            .or_else(|| remotes.first());
        let Some(remote) = chosen else {
            return Ok(HostingRemoteInfo {
                provider: HostingProviderKind::Unknown,
                host: String::new(),
                owner: String::new(),
                repo: String::new(),
                project_path: String::new(),
                remote_url: String::new(),
                has_cli_token: false,
            });
        };
        let mut info = parse_hosting_remote_url(&remote.fetch_url);
        if info.provider == HostingProviderKind::Github {
            info.has_cli_token = detect_gh_cli_token().await.is_some();
        }
        Ok(info)
    }

    pub async fn list_pull_requests(
        &self,
        repo_root: &Path,
        state: Option<&str>,
        token: Option<&str>,
    ) -> GitResult<Vec<PullRequestSummary>> {
        let info = self.detect_hosting_provider(repo_root).await?;
        list_pull_requests_api(&info, state.unwrap_or("open"), token).await
    }

    pub async fn get_pull_request_detail(
        &self,
        repo_root: &Path,
        number: u64,
        token: Option<&str>,
    ) -> GitResult<PullRequestDetail> {
        let info = self.detect_hosting_provider(repo_root).await?;
        get_pull_request_detail_api(&info, number, token).await
    }

    pub async fn create_pull_request(
        &self,
        repo_root: &Path,
        title: &str,
        body: &str,
        head_branch: &str,
        base_branch: &str,
        draft: bool,
        token: Option<&str>,
    ) -> GitResult<PullRequestSummary> {
        let info = self.detect_hosting_provider(repo_root).await?;
        create_pull_request_api(&info, title, body, head_branch, base_branch, draft, token).await
    }

    pub async fn submit_pr_review(
        &self,
        repo_root: &Path,
        number: u64,
        event: &str,
        body: &str,
        token: Option<&str>,
    ) -> GitResult<()> {
        let info = self.detect_hosting_provider(repo_root).await?;
        submit_pr_review_api(&info, number, event, body, token).await
    }

    pub async fn merge_pull_request(
        &self,
        repo_root: &Path,
        number: u64,
        method: &str,
        token: Option<&str>,
    ) -> GitResult<()> {
        let info = self.detect_hosting_provider(repo_root).await?;
        merge_pull_request_api(&info, number, method, token).await
    }

    pub async fn checkout_pr_branch(
        &self,
        repo_root: &Path,
        number: u64,
        head_branch: Option<&str>,
    ) -> GitResult<String> {
        let info = self.detect_hosting_provider(repo_root).await?;
        let remotes = self.list_remotes(repo_root).await?;
        let remote_name = remotes
            .iter()
            .find(|r| r.name == "origin")
            .or_else(|| remotes.first())
            .map(|r| r.name.clone())
            .unwrap_or_else(|| "origin".to_string());

        let local_branch = head_branch
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(|s| format!("pr-{}-{}", number, s.replace('/', "-")))
            .unwrap_or_else(|| format!("pr-{}", number));

        let refspec = pr_fetch_refspec(&info.provider, number, &local_branch);
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let out_branch = local_branch.clone();

        self.queues
            .run_exclusive(repo_root, move || async move {
                runner
                    .exec(
                        Some(&root),
                        ["fetch", &remote_name, &refspec, "--force"],
                        CommandOptions::network(),
                    )
                    .await?;
                runner
                    .exec(
                        Some(&root),
                        ["checkout", &local_branch],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok::<(), GitError>(())
            })
            .await?;

        Ok(out_branch)
    }

    // =========================================================================
    // Hardening: Stale .git/index.lock Recovery
    // =========================================================================

    pub async fn clear_index_lock(&self, repo_root: &Path) -> GitResult<bool> {
        let git_dir = self.runner.resolve_git_dir(repo_root).await?;
        let lock_path = git_dir.join("index.lock");
        if lock_path.exists() {
            tokio::fs::remove_file(&lock_path).await?;
            Ok(true)
        } else {
            Ok(false)
        }
    }

    // =========================================================================
    // GitHub Actions & GitLab CI/CD Pipelines
    // =========================================================================

    pub async fn list_pipeline_runs(
        &self,
        repo_root: &Path,
        branch_filter: Option<&str>,
        token: Option<&str>,
    ) -> GitResult<Vec<PipelineRunSummary>> {
        let info = self.detect_hosting_provider(repo_root).await?;
        let mut runs = list_pipeline_runs_api(&info, branch_filter, token).await?;

        // GitLab's lightweight `/pipelines` list endpoint often omits `user`.
        // Enrich missing `actor` names from local Git commit metadata in one fast call.
        if runs.iter().any(|r| r.actor.is_empty() && !r.short_sha.is_empty()) {
            if let Ok(out) = self
                .runner
                .exec(
                    Some(repo_root),
                    ["log", "--all", "-n", "300", "--format=%H\t%an"],
                    CommandOptions {
                        read_only: true,
                        allowed_exit_codes: vec![0, 128],
                        ..CommandOptions::default()
                    },
                )
                .await
            {
                let mut author_by_short: std::collections::HashMap<String, String> =
                    std::collections::HashMap::new();
                for line in out.stdout_lossy().lines() {
                    if let Some((full_sha, author)) = line.split_once('\t') {
                        let short: String = full_sha.trim().chars().take(7).collect();
                        let clean_author = author.trim();
                        if !short.is_empty() && !clean_author.is_empty() {
                            author_by_short
                                .entry(short)
                                .or_insert_with(|| clean_author.to_string());
                        }
                    }
                }
                for run in &mut runs {
                    if run.actor.is_empty() {
                        if let Some(author) = author_by_short.get(&run.short_sha) {
                            run.actor = author.clone();
                        }
                    }
                }
            }
        }

        Ok(runs)
    }

    pub async fn get_pipeline_jobs(
        &self,
        repo_root: &Path,
        run_id: u64,
        token: Option<&str>,
    ) -> GitResult<Vec<PipelineJobSummary>> {
        let info = self.detect_hosting_provider(repo_root).await?;
        get_pipeline_jobs_api(&info, run_id, token).await
    }

    pub async fn rerun_pipeline(
        &self,
        repo_root: &Path,
        run_id: u64,
        failed_only: bool,
        token: Option<&str>,
    ) -> GitResult<()> {
        let info = self.detect_hosting_provider(repo_root).await?;
        rerun_pipeline_api(&info, run_id, failed_only, token).await
    }

    pub async fn cancel_pipeline(
        &self,
        repo_root: &Path,
        run_id: u64,
        token: Option<&str>,
    ) -> GitResult<()> {
        let info = self.detect_hosting_provider(repo_root).await?;
        cancel_pipeline_api(&info, run_id, token).await
    }

    // =========================================================================
    // Compare Any Two Refs (Branches / Commits / Tags) & 1-Click Undo Commit
    // =========================================================================

    pub async fn compare_refs(
        &self,
        repo_root: &Path,
        base_ref: &str,
        target_ref: &str,
    ) -> GitResult<CompareRefsPayload> {
        let base = base_ref.trim().to_string();
        let target = target_ref.trim().to_string();
        if base.is_empty() || target.is_empty() {
            return Err(GitError::ParseError(
                "Both base and target refs are required.".to_string(),
            ));
        }
        let range_spec = format!("{}...{}", base, target);

        let (diff_out, count_out) = tokio::try_join!(
            self.runner.exec(
                Some(repo_root),
                ["diff", "--name-status", "-z", "-M", &base, &target],
                CommandOptions::read_only(),
            ),
            self.runner.exec(
                Some(repo_root),
                ["rev-list", "--left-right", "--count", &range_spec],
                CommandOptions {
                    read_only: true,
                    allowed_exit_codes: vec![0, 128],
                    ..CommandOptions::default()
                },
            ),
        )?;

        let files = parse_diff_tree_name_status_z(&diff_out.stdout);
        let counts_text = count_out.stdout_lossy();
        let mut parts = counts_text.split_whitespace();
        let behind_count = parts.next().and_then(|s| s.parse::<usize>().ok()).unwrap_or(0);
        let ahead_count = parts.next().and_then(|s| s.parse::<usize>().ok()).unwrap_or(0);

        Ok(CompareRefsPayload {
            base_ref: base,
            target_ref: target,
            behind_count,
            ahead_count,
            files,
        })
    }

    pub async fn compare_file_diff(
        &self,
        repo_root: &Path,
        base_ref: &str,
        target_ref: &str,
        file_path: &str,
    ) -> GitResult<FileDiff> {
        let out = self
            .runner
            .exec(
                Some(repo_root),
                [
                    "diff",
                    "--unified=3",
                    "--no-color",
                    "-M",
                    base_ref.trim(),
                    target_ref.trim(),
                    "--",
                    file_path,
                ],
                CommandOptions::read_only(),
            )
            .await?;
        let parsed = parse_unified_diff(&out.stdout_lossy())
            .into_iter()
            .next()
            .unwrap_or(FileDiff {
                old_path: file_path.to_string(),
                new_path: file_path.to_string(),
                is_binary: false,
                header_lines: Vec::new(),
                hunks: Vec::new(),
            });
        Ok(parsed)
    }

    pub async fn undo_last_commit(&self, repo_root: &Path) -> GitResult<String> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();

        self.queues
            .run_exclusive(repo_root, move || async move {
                let msg_out = runner
                    .exec(
                        Some(&root),
                        ["log", "-1", "--pretty=%B", "HEAD"],
                        CommandOptions::read_only(),
                    )
                    .await?;
                let prev_message = msg_out.stdout_lossy().trim().to_string();

                let parent_check = runner
                    .exec(
                        Some(&root),
                        ["rev-parse", "--verify", "--quiet", "HEAD~1"],
                        CommandOptions {
                            read_only: true,
                            allowed_exit_codes: vec![0, 1],
                            ..CommandOptions::default()
                        },
                    )
                    .await?;

                if parent_check.status_code == Some(0) {
                    runner
                        .exec(
                            Some(&root),
                            ["reset", "--soft", "HEAD~1"],
                            CommandOptions::default(),
                        )
                        .await?;
                } else {
                    runner
                        .exec(
                            Some(&root),
                            ["update-ref", "-d", "HEAD"],
                            CommandOptions::default(),
                        )
                        .await?;
                }

                Ok::<String, GitError>(prev_message)
            })
            .await
    }

    pub async fn merge_branch(
        &self,
        repo_root: &Path,
        source_branch: &str,
        no_ff: bool,
    ) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let src = source_branch.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                let mut args = vec!["merge".to_string()];
                if no_ff {
                    args.push("--no-ff".to_string());
                }
                args.push(src);
                runner
                    .exec(Some(&root), args, CommandOptions::default())
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn rebase_onto(&self, repo_root: &Path, upstream: &str) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let target = upstream.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                runner
                    .exec(
                        Some(&root),
                        ["rebase", &target],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn cherry_pick(&self, repo_root: &Path, oid: &str) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let target = oid.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                runner
                    .exec(
                        Some(&root),
                        ["cherry-pick", &target],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn revert_commit(&self, repo_root: &Path, oid: &str) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let target = oid.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                runner
                    .exec(
                        Some(&root),
                        ["revert", "--no-edit", &target],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn reset_to_commit(
        &self,
        repo_root: &Path,
        oid: &str,
        mode: ResetMode,
    ) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let target = oid.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                runner
                    .exec(
                        Some(&root),
                        ["reset", mode.as_git_flag(), &target],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn continue_or_abort_operation(
        &self,
        repo_root: &Path,
        abort: bool,
    ) -> GitResult<()> {
        let git_dir = self.runner.resolve_git_dir(repo_root).await?;
        let op_state = detect_operation_state(&git_dir);
        if op_state == RepoOperationState::Normal {
            return Ok(());
        }

        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();

        self.queues
            .run_exclusive(repo_root, move || async move {
                let subcmd = match op_state {
                    RepoOperationState::Merging => "merge",
                    RepoOperationState::Rebasing => "rebase",
                    RepoOperationState::CherryPicking => "cherry-pick",
                    RepoOperationState::Reverting => "revert",
                    RepoOperationState::Normal => return Ok(()),
                };
                let action = if abort { "--abort" } else { "--continue" };
                // `-c core.editor=true` prevents `--continue` from hanging on interactive Vim
                runner
                    .exec(
                        Some(&root),
                        ["-c", "core.editor=true", subcmd, action],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn create_tag(
        &self,
        repo_root: &Path,
        name: &str,
        target_oid: Option<&str>,
        message: Option<&str>,
    ) -> GitResult<()> {
        let tag_name = name.trim().to_string();
        if tag_name.is_empty() {
            return Err(GitError::ParseError("Tag name cannot be empty".to_string()));
        }
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let target = target_oid.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        let msg = message.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());

        self.queues
            .run_exclusive(repo_root, move || async move {
                let mut args = vec!["tag".to_string()];
                if let Some(m) = msg {
                    args.push("-a".to_string());
                    args.push(tag_name);
                    args.push("-m".to_string());
                    args.push(m);
                } else {
                    args.push(tag_name);
                }
                if let Some(t) = target {
                    args.push(t);
                }
                runner
                    .exec(Some(&root), args, CommandOptions::default())
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn delete_tag(&self, repo_root: &Path, name: &str) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let tag_name = name.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                runner
                    .exec(
                        Some(&root),
                        ["tag", "-d", &tag_name],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    // =========================================================================
    // Remotes: Fetch, Pull, Push & Remote Management
    // =========================================================================

    pub async fn add_remote(&self, repo_root: &Path, name: &str, url: &str) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let remote_name = name.trim().to_string();
        let remote_url = url.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                runner
                    .exec(
                        Some(&root),
                        ["remote", "add", &remote_name, &remote_url],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn remove_remote(&self, repo_root: &Path, name: &str) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let remote_name = name.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                runner
                    .exec(
                        Some(&root),
                        ["remote", "remove", &remote_name],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn fetch(
        &self,
        repo_root: &Path,
        remote: Option<&str>,
        prune: bool,
    ) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let remote_opt = remote.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());

        self.queues
            .run_exclusive(repo_root, move || async move {
                let mut args = vec!["fetch".to_string(), "--tags".to_string()];
                if prune {
                    args.push("--prune".to_string());
                }
                if let Some(r) = remote_opt {
                    args.push(r);
                } else {
                    args.push("--all".to_string());
                }
                runner
                    .exec(Some(&root), args, CommandOptions::network())
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn pull(
        &self,
        repo_root: &Path,
        remote: Option<&str>,
        branch: Option<&str>,
        rebase: bool,
    ) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let r_opt = remote.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        let b_opt = branch.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());

        self.queues
            .run_exclusive(repo_root, move || async move {
                let mut args = vec!["pull".to_string()];
                if rebase {
                    args.push("--rebase".to_string());
                }
                if let Some(r) = r_opt {
                    args.push(r);
                    if let Some(b) = b_opt {
                        args.push(b);
                    }
                }
                runner
                    .exec(Some(&root), args, CommandOptions::network())
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn push(
        &self,
        repo_root: &Path,
        remote: Option<&str>,
        branch: Option<&str>,
        set_upstream: bool,
        force_with_lease: bool,
        push_tags: bool,
    ) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let r_name = remote
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "origin".to_string());
        let b_opt = branch.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());

        self.queues
            .run_exclusive(repo_root, move || async move {
                let mut args = vec!["push".to_string()];
                if set_upstream {
                    args.push("--set-upstream".to_string());
                }
                if force_with_lease {
                    args.push("--force-with-lease".to_string());
                }
                if push_tags {
                    args.push("--tags".to_string());
                }
                args.push(r_name);
                if let Some(b) = b_opt {
                    args.push(b);
                }
                runner
                    .exec(Some(&root), args, CommandOptions::network())
                    .await?;
                Ok(())
            })
            .await
    }

    // =========================================================================
    // Stash Manager
    // =========================================================================

    pub async fn create_stash(
        &self,
        repo_root: &Path,
        message: Option<&str>,
        include_untracked: bool,
        keep_index: bool,
    ) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let msg = message.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());

        self.queues
            .run_exclusive(repo_root, move || async move {
                let mut args = vec!["stash".to_string(), "push".to_string()];
                if include_untracked {
                    args.push("--include-untracked".to_string());
                }
                if keep_index {
                    args.push("--keep-index".to_string());
                }
                if let Some(m) = msg {
                    args.push("-m".to_string());
                    args.push(m);
                }
                runner
                    .exec(Some(&root), args, CommandOptions::default())
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn stash_diff(
        &self,
        repo_root: &Path,
        stash_ref: &str,
    ) -> GitResult<Vec<FileDiff>> {
        let out = self
            .runner
            .exec(
                Some(repo_root),
                [
                    "stash",
                    "show",
                    "-p",
                    "--include-untracked",
                    "--no-color",
                    "--unified=3",
                    stash_ref,
                ],
                CommandOptions::read_only(),
            )
            .await;

        let raw = match out {
            Ok(o) => o.stdout_lossy(),
            Err(_) => {
                // Fallback for Git versions where `stash show --include-untracked` fails on stashes without untracked commits
                self.runner
                    .exec(
                        Some(repo_root),
                        ["stash", "show", "-p", "--no-color", "--unified=3", stash_ref],
                        CommandOptions::read_only(),
                    )
                    .await?
                    .stdout_lossy()
            }
        };

        Ok(parse_unified_diff(&raw))
    }

    pub async fn apply_stash(
        &self,
        repo_root: &Path,
        stash_ref: &str,
        pop: bool,
    ) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let target = stash_ref.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                let action = if pop { "pop" } else { "apply" };
                runner
                    .exec(
                        Some(&root),
                        ["stash", action, &target],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn drop_stash(&self, repo_root: &Path, stash_ref: &str) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let target = stash_ref.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                runner
                    .exec(
                        Some(&root),
                        ["stash", "drop", &target],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    // =========================================================================
    // 3-Way Merge Conflict Inspector & Resolver + Submodules
    // =========================================================================

    pub async fn conflict_details(
        &self,
        repo_root: &Path,
        rel_path: &str,
    ) -> GitResult<ConflictFileDetails> {
        let read_stage = |stage: u8| {
            let spec = format!(":{}:{}", stage, rel_path);
            let runner = self.runner.clone();
            let root = repo_root.to_path_buf();
            async move {
                runner
                    .exec(Some(&root), ["show", &spec], CommandOptions::read_only())
                    .await
                    .ok()
                    .map(|o| o.stdout_lossy())
            }
        };

        let (base_content, ours_content, theirs_content) =
            tokio::join!(read_stage(1), read_stage(2), read_stage(3));

        let full_path = repo_root.join(rel_path);
        let working_bytes = tokio::fs::read(&full_path).await.unwrap_or_default();
        let working_content = String::from_utf8_lossy(&working_bytes).into_owned();
        let chunks = parse_conflict_markers(&working_content);

        Ok(ConflictFileDetails {
            file_path: rel_path.to_string(),
            base_content,
            ours_content,
            theirs_content,
            working_content,
            chunks,
        })
    }

    pub async fn resolve_conflict(
        &self,
        repo_root: &Path,
        rel_path: &str,
        resolution: ConflictResolution,
    ) -> GitResult<()> {
        if rel_path.contains("..") {
            return Err(GitError::ParseError("Invalid relative file path".to_string()));
        }
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let path_owned = rel_path.to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                match resolution {
                    ConflictResolution::Ours => {
                        runner
                            .exec(
                                Some(&root),
                                ["checkout", "--ours", "--", &path_owned],
                                CommandOptions::default(),
                            )
                            .await?;
                    }
                    ConflictResolution::Theirs => {
                        runner
                            .exec(
                                Some(&root),
                                ["checkout", "--theirs", "--", &path_owned],
                                CommandOptions::default(),
                            )
                            .await?;
                    }
                    ConflictResolution::Manual(merged_text) => {
                        let target = root.join(&path_owned);
                        tokio::fs::write(&target, merged_text.as_bytes()).await?;
                    }
                }

                runner
                    .exec(
                        Some(&root),
                        ["add", "--", &path_owned],
                        CommandOptions::default(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn update_submodules(&self, repo_root: &Path) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();

        self.queues
            .run_exclusive(repo_root, move || async move {
                runner
                    .exec(
                        Some(&root),
                        ["submodule", "update", "--init", "--recursive"],
                        CommandOptions::network(),
                    )
                    .await?;
                Ok(())
            })
            .await
    }

    // =========================================================================
    // v1.0 Power Features: Interactive Rebase, Worktree CRUD, LFS, .gitignore,
    // Image Diff & OS Desktop Integration
    // =========================================================================

    /// List commits in `<base_oid>..HEAD` ordered oldest-first (`--reverse`), suitable for Interactive Rebase.
    pub async fn list_interactive_rebase_commits(
        &self,
        repo_root: &Path,
        base_oid: &str,
    ) -> GitResult<Vec<RebaseCommitEntry>> {
        let range = format!("{}..HEAD", base_oid.trim());
        let out = self
            .runner
            .exec(
                Some(repo_root),
                [
                    "log",
                    "--reverse",
                    "--no-merges",
                    "-z",
                    "--pretty=format:%H%x1f%h%x1f%an%x1f%at%x1f%s",
                    &range,
                ],
                CommandOptions::read_only(),
            )
            .await?;

        let mut commits = Vec::new();
        for rec in out.stdout.split(|b| *b == 0) {
            if rec.is_empty() {
                continue;
            }
            let text = String::from_utf8_lossy(rec);
            let fields: Vec<&str> = text.splitn(5, '\x1f').collect();
            if fields.len() < 5 {
                continue;
            }
            commits.push(RebaseCommitEntry {
                oid: fields[0].trim().to_string(),
                short_oid: fields[1].trim().to_string(),
                author_name: fields[2].to_string(),
                author_timestamp: fields[3].parse::<i64>().unwrap_or(0),
                subject: fields[4].to_string(),
            });
        }
        Ok(commits)
    }

    /// Execute a zero-Vim headless Interactive Rebase (`git rebase -i <base_oid>`).
    pub async fn run_interactive_rebase(
        &self,
        repo_root: &Path,
        base_oid: &str,
        steps: Vec<RebaseStepInput>,
    ) -> GitResult<()> {
        let git_dir = self.runner.resolve_git_dir(repo_root).await?;
        let scratch_dir = git_dir.join("gitspace-rebase");
        let (todo_script, message_files) = build_rebase_todo_script(&steps, &scratch_dir)?;

        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let base = base_oid.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                if scratch_dir.exists() {
                    let _ = tokio::fs::remove_dir_all(&scratch_dir).await;
                }
                tokio::fs::create_dir_all(&scratch_dir).await?;

                let todo_file = scratch_dir.join("git-rebase-todo-plan");
                tokio::fs::write(&todo_file, todo_script.as_bytes()).await?;
                for (msg_path, msg_body) in &message_files {
                    tokio::fs::write(msg_path, msg_body.as_bytes()).await?;
                }

                let seq_editor = format!("cp \"{}\"", to_git_sh_path(&todo_file));
                let rebase_res = runner
                    .exec(
                        Some(&root),
                        ["-c", "core.editor=true", "rebase", "-i", &base],
                        CommandOptions {
                            extra_envs: vec![
                                ("GIT_SEQUENCE_EDITOR".to_string(), seq_editor),
                                ("GIT_EDITOR".to_string(), "true".to_string()),
                            ],
                            ..CommandOptions::default()
                        },
                    )
                    .await;

                // Clean scratch folder if rebase finished without pausing for conflict
                if rebase_res.is_ok() {
                    let _ = tokio::fs::remove_dir_all(&scratch_dir).await;
                }
                rebase_res?;
                Ok(())
            })
            .await
    }

    pub async fn add_gitignore_rule(&self, repo_root: &Path, pattern: &str) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let pat = pattern.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                append_gitignore_pattern(&root, &pat).await
            })
            .await
    }

    pub async fn add_worktree(
        &self,
        repo_root: &Path,
        worktree_path: &str,
        branch_name: &str,
        create_new_branch: bool,
    ) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let wt_path = worktree_path.trim().to_string();
        let branch = branch_name.trim().to_string();

        if wt_path.is_empty() || branch.is_empty() {
            return Err(GitError::ParseError(
                "Worktree path and branch name are required".to_string(),
            ));
        }

        self.queues
            .run_exclusive(repo_root, move || async move {
                let mut args = vec!["worktree".to_string(), "add".to_string()];
                if create_new_branch {
                    args.push("-b".to_string());
                    args.push(branch);
                    args.push(wt_path);
                } else {
                    args.push(wt_path);
                    args.push(branch);
                }
                runner
                    .exec(Some(&root), args, CommandOptions::default())
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn remove_worktree(
        &self,
        repo_root: &Path,
        worktree_path: &str,
        force: bool,
    ) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();
        let wt_path = worktree_path.trim().to_string();

        self.queues
            .run_exclusive(repo_root, move || async move {
                let mut args = vec!["worktree".to_string(), "remove".to_string()];
                if force {
                    args.push("--force".to_string());
                }
                args.push(wt_path);
                runner
                    .exec(Some(&root), args, CommandOptions::default())
                    .await?;
                Ok(())
            })
            .await
    }

    pub async fn lfs_status(&self, repo_root: &Path) -> GitResult<LfsStatusPayload> {
        let ver_res = self
            .runner
            .exec(
                Some(repo_root),
                ["lfs", "version"],
                CommandOptions::read_only(),
            )
            .await;

        let Ok(ver_out) = ver_res else {
            return Ok(LfsStatusPayload {
                installed: false,
                version: None,
                files: Vec::new(),
            });
        };

        let version = ver_out
            .stdout_lossy()
            .lines()
            .next()
            .unwrap_or("")
            .trim()
            .to_string();

        let files_out = self
            .runner
            .exec(
                Some(repo_root),
                ["lfs", "ls-files", "-s"],
                CommandOptions::read_only(),
            )
            .await
            .ok();

        let files = files_out
            .map(|o| parse_lfs_ls_files(&o.stdout_lossy()))
            .unwrap_or_default();

        Ok(LfsStatusPayload {
            installed: true,
            version: (!version.is_empty()).then_some(version),
            files,
        })
    }

    pub async fn lfs_pull(&self, repo_root: &Path) -> GitResult<()> {
        let root = repo_root.to_path_buf();
        let runner = self.runner.clone();

        self.queues
            .run_exclusive(repo_root, move || async move {
                runner
                    .exec(Some(&root), ["lfs", "pull"], CommandOptions::network())
                    .await?;
                Ok(())
            })
            .await
    }

    /// Load Before & After Base64 Data URLs for binary image diffs (`.png`, `.jpg`, `.webp`, `.svg`, `.gif`, `.ico`).
    pub async fn image_diff_preview(
        &self,
        repo_root: &Path,
        rel_path: &str,
        staged: bool,
        commit_oid: Option<&str>,
    ) -> GitResult<Option<ImageDiffPayload>> {
        let Some(mime) = detect_image_mime(rel_path) else {
            return Ok(None);
        };

        let read_git_blob = |spec: String| {
            let runner = self.runner.clone();
            let root = repo_root.to_path_buf();
            async move {
                runner
                    .exec(Some(&root), ["show", &spec], CommandOptions::read_only())
                    .await
                    .ok()
                    .map(|o| o.stdout)
                    .filter(|b| !b.is_empty())
            }
        };

        let (old_bytes, new_bytes) = if let Some(oid) = commit_oid {
            let old_spec = format!("{}^:{}", oid, rel_path);
            let new_spec = format!("{}:{}", oid, rel_path);
            tokio::join!(read_git_blob(old_spec), read_git_blob(new_spec))
        } else if staged {
            let old_spec = format!("HEAD:{}", rel_path);
            let new_spec = format!(":0:{}", rel_path);
            tokio::join!(read_git_blob(old_spec), read_git_blob(new_spec))
        } else {
            let old_spec = format!(":0:{}", rel_path);
            let old_b = read_git_blob(old_spec).await;
            let disk_b = tokio::fs::read(repo_root.join(rel_path))
                .await
                .ok()
                .filter(|b| !b.is_empty());
            (old_b, disk_b)
        };

        let old_size_bytes = old_bytes.as_ref().map(|b| b.len()).unwrap_or(0);
        let new_size_bytes = new_bytes.as_ref().map(|b| b.len()).unwrap_or(0);

        Ok(Some(ImageDiffPayload {
            file_path: rel_path.to_string(),
            mime_type: mime.to_string(),
            old_data_url: old_bytes.as_deref().map(|b| to_data_url(mime, b)),
            new_data_url: new_bytes.as_deref().map(|b| to_data_url(mime, b)),
            old_size_bytes,
            new_size_bytes,
        }))
    }

    pub fn reveal_in_finder(&self, repo_root: &Path, rel_path: Option<&str>) -> GitResult<()> {
        let target = match rel_path.filter(|p| !p.is_empty() && !p.contains("..")) {
            Some(rel) => repo_root.join(rel),
            None => repo_root.to_path_buf(),
        };
        reveal_in_os_file_manager(&target)
    }

    pub fn open_in_terminal(&self, repo_root: &Path) -> GitResult<()> {
        open_in_os_terminal(repo_root)
    }

    pub fn open_in_editor(&self, repo_root: &Path, rel_path: Option<&str>) -> GitResult<()> {
        let target = match rel_path.filter(|p| !p.is_empty() && !p.contains("..")) {
            Some(rel) => repo_root.join(rel),
            None => repo_root.to_path_buf(),
        };
        open_in_code_editor(&target, &self.runner.environment().resolved_path_env)
    }

    pub fn open_external_url(&self, url: &str) -> GitResult<()> {
        open_external_https_url(url)
    }

    /// Erase stale HTTPS credentials for `remote_url` and store fresh
    /// credentials into the system Git credential helper (macOS Keychain /
    /// Windows Credential Manager / configured helper).
    pub async fn save_git_credentials(
        &self,
        repo_root: Option<&Path>,
        remote_url: &str,
        username: &str,
        password: &str,
    ) -> GitResult<()> {
        let trimmed_url = remote_url.trim();
        let trimmed_user = username.trim();
        let trimmed_pass = password.trim();

        if trimmed_user.is_empty() || trimmed_pass.is_empty() {
            return Err(GitError::InvalidInput(
                "Username and token/password are required.".into(),
            ));
        }

        let (protocol, rest) = trimmed_url.split_once("://").ok_or_else(|| {
            GitError::InvalidInput("Remote URL must be an HTTP(S) URL.".into())
        })?;
        let protocol_lower = protocol.to_ascii_lowercase();
        if protocol_lower != "https" && protocol_lower != "http" {
            return Err(GitError::InvalidInput(
                "Only HTTP/HTTPS remotes use username & token credentials.".into(),
            ));
        }

        let host_part = rest.split('/').next().unwrap_or("").trim();
        let host = host_part
            .rsplit_once('@')
            .map(|(_, h)| h)
            .unwrap_or(host_part)
            .trim();
        if host.is_empty() {
            return Err(GitError::InvalidInput(
                "Could not determine host from remote URL.".into(),
            ));
        }

        let helper_check = self
            .runner
            .exec(
                repo_root,
                ["config", "--get", "credential.helper"],
                CommandOptions {
                    read_only: true,
                    allowed_exit_codes: vec![0, 1],
                    ..CommandOptions::default()
                },
            )
            .await?;
        if helper_check.status_code != Some(0) || helper_check.stdout_lossy().trim().is_empty() {
            #[cfg(target_os = "macos")]
            let default_helper = "osxkeychain";
            #[cfg(target_os = "windows")]
            let default_helper = "manager";
            #[cfg(not(any(target_os = "macos", target_os = "windows")))]
            let default_helper = "store";

            let _ = self
                .runner
                .exec(
                    None,
                    ["config", "--global", "credential.helper", default_helper],
                    CommandOptions {
                        allowed_exit_codes: vec![0, 1],
                        ..CommandOptions::default()
                    },
                )
                .await;
        }

        // 1. Erase stale credentials for this protocol + host (best-effort)
        let reject_payload = format!("protocol={}\nhost={}\n\n", protocol_lower, host);
        let _ = self
            .runner
            .exec(
                repo_root,
                ["credential", "reject"],
                CommandOptions {
                    stdin_payload: Some(reject_payload.into_bytes()),
                    allowed_exit_codes: vec![0, 1, 128],
                    ..CommandOptions::default()
                },
            )
            .await;

        // 2. Store fresh credentials via `git credential approve` (via stdin, never CLI args)
        let approve_payload = format!(
            "protocol={}\nhost={}\nusername={}\npassword={}\n\n",
            protocol_lower, host, trimmed_user, trimmed_pass
        );
        self.runner
            .exec(
                repo_root,
                ["credential", "approve"],
                CommandOptions {
                    stdin_payload: Some(approve_payload.into_bytes()),
                    ..CommandOptions::default()
                },
            )
            .await?;

        Ok(())
    }

    // =========================================================================
    // Argo CD Delivery Tracking
    // =========================================================================

    pub async fn argocd_login(
        &self,
        server_url: &str,
        username: &str,
        password: &str,
        insecure: bool,
    ) -> GitResult<String> {
        argocd_login_api(server_url, username, password, insecure).await
    }

    pub async fn argocd_detect_cli_token(
        &self,
        server_url: Option<&str>,
    ) -> GitResult<ArgoCdCliTokenInfo> {
        argocd_detect_cli_token(server_url).await
    }

    pub async fn argocd_list_applications(
        &self,
        server_url: &str,
        token: &str,
        insecure: bool,
    ) -> GitResult<Vec<ArgoCdAppSummary>> {
        argocd_list_applications_api(server_url, token, insecure).await
    }

    pub async fn argocd_get_application(
        &self,
        server_url: &str,
        token: &str,
        app_name: &str,
        hard_refresh: bool,
        insecure: bool,
    ) -> GitResult<ArgoCdAppDetail> {
        argocd_get_application_api(server_url, token, app_name, hard_refresh, insecure).await
    }

    pub async fn argocd_sync_application(
        &self,
        server_url: &str,
        token: &str,
        app_name: &str,
        insecure: bool,
    ) -> GitResult<ArgoCdAppDetail> {
        argocd_sync_application_api(server_url, token, app_name, insecure).await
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
