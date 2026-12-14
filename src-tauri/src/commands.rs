use std::path::Path;

use source_space_git_engine::argocd::{
    ArgoCdAppDetail, ArgoCdAppSummary, ArgoCdCliTokenInfo,
};
use source_space_git_engine::diff::FileDiff;
use source_space_git_engine::env::GitEnvironment;
use source_space_git_engine::error::GitResult;
use source_space_git_engine::extras::{ImageDiffPayload, LfsStatusPayload};
use source_space_git_engine::gitflow::{GitFlowConfig, GitFlowKind};
use source_space_git_engine::hosting::{
    HostingRemoteInfo, PipelineJobSummary, PipelineRunSummary, PullRequestDetail,
    PullRequestSummary,
};
use source_space_git_engine::inspect::{
    BlameLine, CommitDetails, ConflictFileDetails, ConflictResolution,
};
use source_space_git_engine::log::CommitGraphRow;
use source_space_git_engine::ops::{GitIdentity, GraphQueryOptions, ResetMode};
use source_space_git_engine::rebase::{RebaseCommitEntry, RebaseStepInput};
use source_space_git_engine::reflog::ReflogEntry;
use source_space_git_engine::runner::CommandLogEntry;
use source_space_git_engine::status::RepoStatusSnapshot;
use source_space_git_engine::{CompareRefsPayload, RepositorySummary};
use tauri::{AppHandle, State};

use crate::state::AppState;

// ============================================================================
// Environment & Command Console Log
// ============================================================================

#[tauri::command]
pub async fn get_git_environment(state: State<'_, AppState>) -> GitResult<GitEnvironment> {
    let engine = state.engine()?;
    Ok(engine.environment().clone())
}

#[tauri::command]
pub async fn get_command_log(state: State<'_, AppState>) -> GitResult<Vec<CommandLogEntry>> {
    let engine = state.engine()?;
    Ok(engine.command_history())
}

#[tauri::command]
pub async fn clear_command_log(state: State<'_, AppState>) -> GitResult<()> {
    let engine = state.engine()?;
    engine.clear_command_history();
    Ok(())
}

// ============================================================================
// Workspace Lifecycle: Open, Init, Clone, Close & Identity
// ============================================================================

#[tauri::command]
pub async fn open_repository(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let summary = engine.open_repository(Path::new(&path)).await?;
    let _ = state.ensure_watching(&app, &summary.root_path);
    Ok(summary)
}

#[tauri::command]
pub async fn init_repository(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    default_branch: String,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let summary = engine
        .init_repository(Path::new(&path), &default_branch)
        .await?;
    let _ = state.ensure_watching(&app, &summary.root_path);
    Ok(summary)
}

#[tauri::command]
pub async fn clone_repository(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    destination: String,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let summary = engine
        .clone_repository(&url, Path::new(&destination))
        .await?;
    let _ = state.ensure_watching(&app, &summary.root_path);
    Ok(summary)
}

#[tauri::command]
pub async fn close_repository(state: State<'_, AppState>, repo_path: String) -> GitResult<()> {
    state.stop_watching(&repo_path);
    Ok(())
}

#[tauri::command]
pub async fn get_git_identity(
    state: State<'_, AppState>,
    repo_path: String,
) -> GitResult<GitIdentity> {
    let engine = state.engine()?;
    engine.get_identity(Path::new(&repo_path)).await
}

#[tauri::command]
pub async fn set_git_identity(
    state: State<'_, AppState>,
    repo_path: String,
    user_name: String,
    user_email: String,
    global: bool,
) -> GitResult<()> {
    let engine = state.engine()?;
    engine
        .set_identity(Path::new(&repo_path), &user_name, &user_email, global)
        .await
}

// ============================================================================
// Status, Graph, Commit Details, Diff & Blame
// ============================================================================

#[tauri::command]
pub async fn get_repo_status(
    state: State<'_, AppState>,
    repo_path: String,
) -> GitResult<RepoStatusSnapshot> {
    let engine = state.engine()?;
    engine.status(Path::new(&repo_path)).await
}

#[tauri::command]
pub async fn get_commit_graph(
    state: State<'_, AppState>,
    repo_path: String,
    query: Option<GraphQueryOptions>,
) -> GitResult<Vec<CommitGraphRow>> {
    let engine = state.engine()?;
    engine
        .commit_graph(Path::new(&repo_path), query.unwrap_or_default())
        .await
}

#[tauri::command]
pub async fn get_reflog(
    state: State<'_, AppState>,
    repo_path: String,
    ref_name: Option<String>,
    limit: Option<usize>,
) -> GitResult<Vec<ReflogEntry>> {
    let engine = state.engine()?;
    engine
        .get_reflog(Path::new(&repo_path), ref_name.as_deref(), limit)
        .await
}

#[tauri::command]
pub async fn get_commit_details(
    state: State<'_, AppState>,
    repo_path: String,
    oid: String,
) -> GitResult<CommitDetails> {
    let engine = state.engine()?;
    engine.commit_details(Path::new(&repo_path), &oid).await
}

#[tauri::command]
pub async fn get_commit_file_diff(
    state: State<'_, AppState>,
    repo_path: String,
    oid: String,
    file_path: String,
) -> GitResult<Option<FileDiff>> {
    let engine = state.engine()?;
    engine
        .commit_file_diff(Path::new(&repo_path), &oid, &file_path)
        .await
}

#[tauri::command]
pub async fn get_file_diff(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
    staged: bool,
    untracked: bool,
) -> GitResult<Option<FileDiff>> {
    let engine = state.engine()?;
    engine
        .file_diff(Path::new(&repo_path), &file_path, staged, untracked)
        .await
}

#[tauri::command]
pub async fn get_file_blame(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
) -> GitResult<Vec<BlameLine>> {
    let engine = state.engine()?;
    engine.blame_file(Path::new(&repo_path), &file_path).await
}

// ============================================================================
// Working Tree Mutations & Commit
// ============================================================================

#[tauri::command]
pub async fn stage_files(
    state: State<'_, AppState>,
    repo_path: String,
    paths: Vec<String>,
) -> GitResult<RepoStatusSnapshot> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.stage_files(root, &paths).await?;
    engine.status(root).await
}

#[tauri::command]
pub async fn unstage_files(
    state: State<'_, AppState>,
    repo_path: String,
    paths: Vec<String>,
) -> GitResult<RepoStatusSnapshot> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.unstage_files(root, &paths).await?;
    engine.status(root).await
}

#[tauri::command]
pub async fn discard_files(
    state: State<'_, AppState>,
    repo_path: String,
    tracked_paths: Vec<String>,
    untracked_paths: Vec<String>,
) -> GitResult<RepoStatusSnapshot> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine
        .discard_files(root, &tracked_paths, &untracked_paths)
        .await?;
    engine.status(root).await
}

#[tauri::command]
pub async fn apply_hunk_or_lines(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
    hunk_index: usize,
    selected_lines: Option<Vec<usize>>,
    unstage: bool,
    discard_worktree: Option<bool>,
) -> GitResult<RepoStatusSnapshot> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine
        .apply_hunk_or_lines(
            root,
            &file_path,
            hunk_index,
            selected_lines,
            unstage,
            discard_worktree.unwrap_or(false),
        )
        .await?;
    engine.status(root).await
}

#[tauri::command]
pub async fn create_commit(
    state: State<'_, AppState>,
    repo_path: String,
    message: String,
    amend: bool,
    signoff: Option<bool>,
) -> GitResult<String> {
    let engine = state.engine()?;
    engine
        .create_commit(
            Path::new(&repo_path),
            &message,
            amend,
            signoff.unwrap_or(false),
        )
        .await
}

// ============================================================================
// Branches, Tags, Merge, Rebase, Cherry-Pick, Revert, Reset
// ============================================================================

#[tauri::command]
pub async fn checkout_ref(
    state: State<'_, AppState>,
    repo_path: String,
    target_ref: String,
    is_remote_branch: bool,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine
        .checkout_ref(root, &target_ref, is_remote_branch)
        .await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn create_branch(
    state: State<'_, AppState>,
    repo_path: String,
    name: String,
    start_point: Option<String>,
    checkout: bool,
    note: Option<String>,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine
        .create_branch(root, &name, start_point.as_deref(), checkout, note.as_deref())
        .await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn set_branch_note(
    state: State<'_, AppState>,
    repo_path: String,
    branch_name: String,
    note: Option<String>,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine
        .set_branch_note(root, &branch_name, note.as_deref())
        .await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn delete_branch(
    state: State<'_, AppState>,
    repo_path: String,
    name: String,
    force: bool,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.delete_branch(root, &name, force).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn rename_branch(
    state: State<'_, AppState>,
    repo_path: String,
    old_name: String,
    new_name: String,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.rename_branch(root, &old_name, &new_name).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn get_gitflow_config(
    state: State<'_, AppState>,
    repo_path: String,
) -> GitResult<GitFlowConfig> {
    let engine = state.engine()?;
    engine.get_gitflow_config(Path::new(&repo_path)).await
}

#[tauri::command]
pub async fn gitflow_init(
    state: State<'_, AppState>,
    repo_path: String,
    config: GitFlowConfig,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.gitflow_init(root, config).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn gitflow_start(
    state: State<'_, AppState>,
    repo_path: String,
    kind: GitFlowKind,
    name: String,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.gitflow_start(root, kind, &name).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn gitflow_finish(
    state: State<'_, AppState>,
    repo_path: String,
    kind: GitFlowKind,
    name: String,
    delete_branch: bool,
    tag_message: Option<String>,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine
        .gitflow_finish(root, kind, &name, delete_branch, tag_message.as_deref())
        .await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn detect_hosting_provider(
    state: State<'_, AppState>,
    repo_path: String,
) -> GitResult<HostingRemoteInfo> {
    let engine = state.engine()?;
    engine.detect_hosting_provider(Path::new(&repo_path)).await
}

#[tauri::command]
pub async fn list_pull_requests(
    state: State<'_, AppState>,
    repo_path: String,
    state_filter: Option<String>,
    token: Option<String>,
) -> GitResult<Vec<PullRequestSummary>> {
    let engine = state.engine()?;
    engine
        .list_pull_requests(
            Path::new(&repo_path),
            state_filter.as_deref(),
            token.as_deref(),
        )
        .await
}

#[tauri::command]
pub async fn get_pull_request_detail(
    state: State<'_, AppState>,
    repo_path: String,
    number: u64,
    token: Option<String>,
) -> GitResult<PullRequestDetail> {
    let engine = state.engine()?;
    engine
        .get_pull_request_detail(Path::new(&repo_path), number, token.as_deref())
        .await
}

#[tauri::command]
pub async fn create_pull_request(
    state: State<'_, AppState>,
    repo_path: String,
    title: String,
    body: String,
    head_branch: String,
    base_branch: String,
    draft: bool,
    token: Option<String>,
) -> GitResult<PullRequestSummary> {
    let engine = state.engine()?;
    engine
        .create_pull_request(
            Path::new(&repo_path),
            &title,
            &body,
            &head_branch,
            &base_branch,
            draft,
            token.as_deref(),
        )
        .await
}

#[tauri::command]
pub async fn submit_pr_review(
    state: State<'_, AppState>,
    repo_path: String,
    number: u64,
    event: String,
    body: String,
    token: Option<String>,
) -> GitResult<()> {
    let engine = state.engine()?;
    engine
        .submit_pr_review(
            Path::new(&repo_path),
            number,
            &event,
            &body,
            token.as_deref(),
        )
        .await
}

#[tauri::command]
pub async fn merge_pull_request(
    state: State<'_, AppState>,
    repo_path: String,
    number: u64,
    method: String,
    token: Option<String>,
) -> GitResult<()> {
    let engine = state.engine()?;
    engine
        .merge_pull_request(Path::new(&repo_path), number, &method, token.as_deref())
        .await
}

#[tauri::command]
pub async fn checkout_pr_branch(
    state: State<'_, AppState>,
    repo_path: String,
    number: u64,
    head_branch: Option<String>,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine
        .checkout_pr_branch(root, number, head_branch.as_deref())
        .await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn clear_index_lock(
    state: State<'_, AppState>,
    repo_path: String,
) -> GitResult<bool> {
    let engine = state.engine()?;
    engine.clear_index_lock(Path::new(&repo_path)).await
}

#[tauri::command]
pub async fn list_pipeline_runs(
    state: State<'_, AppState>,
    repo_path: String,
    branch_filter: Option<String>,
    token: Option<String>,
) -> GitResult<Vec<PipelineRunSummary>> {
    let engine = state.engine()?;
    engine
        .list_pipeline_runs(
            Path::new(&repo_path),
            branch_filter.as_deref(),
            token.as_deref(),
        )
        .await
}

#[tauri::command]
pub async fn get_pipeline_jobs(
    state: State<'_, AppState>,
    repo_path: String,
    run_id: u64,
    token: Option<String>,
) -> GitResult<Vec<PipelineJobSummary>> {
    let engine = state.engine()?;
    engine
        .get_pipeline_jobs(Path::new(&repo_path), run_id, token.as_deref())
        .await
}

#[tauri::command]
pub async fn rerun_pipeline(
    state: State<'_, AppState>,
    repo_path: String,
    run_id: u64,
    failed_only: bool,
    token: Option<String>,
) -> GitResult<()> {
    let engine = state.engine()?;
    engine
        .rerun_pipeline(Path::new(&repo_path), run_id, failed_only, token.as_deref())
        .await
}

#[tauri::command]
pub async fn cancel_pipeline(
    state: State<'_, AppState>,
    repo_path: String,
    run_id: u64,
    token: Option<String>,
) -> GitResult<()> {
    let engine = state.engine()?;
    engine
        .cancel_pipeline(Path::new(&repo_path), run_id, token.as_deref())
        .await
}

#[tauri::command]
pub async fn compare_refs(
    state: State<'_, AppState>,
    repo_path: String,
    base_ref: String,
    target_ref: String,
) -> GitResult<CompareRefsPayload> {
    let engine = state.engine()?;
    engine
        .compare_refs(Path::new(&repo_path), &base_ref, &target_ref)
        .await
}

#[tauri::command]
pub async fn compare_file_diff(
    state: State<'_, AppState>,
    repo_path: String,
    base_ref: String,
    target_ref: String,
    file_path: String,
) -> GitResult<FileDiff> {
    let engine = state.engine()?;
    engine
        .compare_file_diff(Path::new(&repo_path), &base_ref, &target_ref, &file_path)
        .await
}

#[tauri::command]
pub async fn undo_last_commit(
    state: State<'_, AppState>,
    repo_path: String,
) -> GitResult<String> {
    let engine = state.engine()?;
    engine.undo_last_commit(Path::new(&repo_path)).await
}

#[tauri::command]
pub async fn merge_branch(
    state: State<'_, AppState>,
    repo_path: String,
    source_branch: String,
    no_ff: bool,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.merge_branch(root, &source_branch, no_ff).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn rebase_onto(
    state: State<'_, AppState>,
    repo_path: String,
    upstream: String,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.rebase_onto(root, &upstream).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn cherry_pick_commit(
    state: State<'_, AppState>,
    repo_path: String,
    oid: String,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.cherry_pick(root, &oid).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn revert_commit(
    state: State<'_, AppState>,
    repo_path: String,
    oid: String,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.revert_commit(root, &oid).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn reset_to_commit(
    state: State<'_, AppState>,
    repo_path: String,
    oid: String,
    mode: ResetMode,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.reset_to_commit(root, &oid, mode).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn continue_or_abort_operation(
    state: State<'_, AppState>,
    repo_path: String,
    abort: bool,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.continue_or_abort_operation(root, abort).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn create_tag(
    state: State<'_, AppState>,
    repo_path: String,
    name: String,
    target_oid: Option<String>,
    message: Option<String>,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine
        .create_tag(root, &name, target_oid.as_deref(), message.as_deref())
        .await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn delete_tag(
    state: State<'_, AppState>,
    repo_path: String,
    name: String,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.delete_tag(root, &name).await?;
    engine.open_repository(root).await
}

// ============================================================================
// Remotes: Fetch, Pull, Push & Remote Management
// ============================================================================

#[tauri::command]
pub async fn add_remote(
    state: State<'_, AppState>,
    repo_path: String,
    name: String,
    url: String,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.add_remote(root, &name, &url).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn remove_remote(
    state: State<'_, AppState>,
    repo_path: String,
    name: String,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.remove_remote(root, &name).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn fetch_remote(
    state: State<'_, AppState>,
    repo_path: String,
    remote: Option<String>,
    prune: bool,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.fetch(root, remote.as_deref(), prune).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn pull_remote(
    state: State<'_, AppState>,
    repo_path: String,
    remote: Option<String>,
    branch: Option<String>,
    rebase: bool,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine
        .pull(root, remote.as_deref(), branch.as_deref(), rebase)
        .await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn push_remote(
    state: State<'_, AppState>,
    repo_path: String,
    remote: Option<String>,
    branch: Option<String>,
    set_upstream: bool,
    force_with_lease: bool,
    push_tags: bool,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine
        .push(
            root,
            remote.as_deref(),
            branch.as_deref(),
            set_upstream,
            force_with_lease,
            push_tags,
        )
        .await?;
    engine.open_repository(root).await
}

// ============================================================================
// Stashes, 3-Way Conflicts & Submodules
// ============================================================================

#[tauri::command]
pub async fn create_stash(
    state: State<'_, AppState>,
    repo_path: String,
    message: Option<String>,
    include_untracked: bool,
    keep_index: bool,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine
        .create_stash(root, message.as_deref(), include_untracked, keep_index)
        .await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn get_stash_diff(
    state: State<'_, AppState>,
    repo_path: String,
    stash_ref: String,
) -> GitResult<Vec<FileDiff>> {
    let engine = state.engine()?;
    engine.stash_diff(Path::new(&repo_path), &stash_ref).await
}

#[tauri::command]
pub async fn apply_stash(
    state: State<'_, AppState>,
    repo_path: String,
    stash_ref: String,
    pop: bool,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.apply_stash(root, &stash_ref, pop).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn drop_stash(
    state: State<'_, AppState>,
    repo_path: String,
    stash_ref: String,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.drop_stash(root, &stash_ref).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn get_conflict_details(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
) -> GitResult<ConflictFileDetails> {
    let engine = state.engine()?;
    engine
        .conflict_details(Path::new(&repo_path), &file_path)
        .await
}

#[tauri::command]
pub async fn resolve_conflict(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
    resolution: ConflictResolution,
) -> GitResult<RepoStatusSnapshot> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.resolve_conflict(root, &file_path, resolution).await?;
    engine.status(root).await
}

#[tauri::command]
pub async fn update_submodules(
    state: State<'_, AppState>,
    repo_path: String,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.update_submodules(root).await?;
    engine.open_repository(root).await
}

// ============================================================================
// v1.0 Power Tools: Interactive Rebase, .gitignore, Worktrees, LFS, Image Diff & OS Openers
// ============================================================================

#[tauri::command]
pub async fn list_rebase_commits(
    state: State<'_, AppState>,
    repo_path: String,
    base_oid: String,
) -> GitResult<Vec<RebaseCommitEntry>> {
    let engine = state.engine()?;
    engine
        .list_interactive_rebase_commits(Path::new(&repo_path), &base_oid)
        .await
}

#[tauri::command]
pub async fn run_interactive_rebase(
    state: State<'_, AppState>,
    repo_path: String,
    base_oid: String,
    steps: Vec<RebaseStepInput>,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine
        .run_interactive_rebase(root, &base_oid, steps)
        .await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn add_gitignore_rule(
    state: State<'_, AppState>,
    repo_path: String,
    pattern: String,
) -> GitResult<RepoStatusSnapshot> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.add_gitignore_rule(root, &pattern).await?;
    engine.status(root).await
}

#[tauri::command]
pub async fn add_worktree(
    state: State<'_, AppState>,
    repo_path: String,
    worktree_path: String,
    branch_name: String,
    create_new_branch: bool,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine
        .add_worktree(root, &worktree_path, &branch_name, create_new_branch)
        .await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn remove_worktree(
    state: State<'_, AppState>,
    repo_path: String,
    worktree_path: String,
    force: bool,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.remove_worktree(root, &worktree_path, force).await?;
    engine.open_repository(root).await
}

#[tauri::command]
pub async fn get_lfs_status(
    state: State<'_, AppState>,
    repo_path: String,
) -> GitResult<LfsStatusPayload> {
    let engine = state.engine()?;
    engine.lfs_status(Path::new(&repo_path)).await
}

#[tauri::command]
pub async fn pull_lfs(
    state: State<'_, AppState>,
    repo_path: String,
) -> GitResult<LfsStatusPayload> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine.lfs_pull(root).await?;
    engine.lfs_status(root).await
}

#[tauri::command]
pub async fn get_image_diff(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
    staged: bool,
    commit_oid: Option<String>,
) -> GitResult<Option<ImageDiffPayload>> {
    let engine = state.engine()?;
    engine
        .image_diff_preview(
            Path::new(&repo_path),
            &file_path,
            staged,
            commit_oid.as_deref(),
        )
        .await
}

#[tauri::command]
pub async fn reveal_in_finder(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: Option<String>,
) -> GitResult<()> {
    let engine = state.engine()?;
    engine.reveal_in_finder(Path::new(&repo_path), file_path.as_deref())
}

#[tauri::command]
pub async fn open_in_terminal(
    state: State<'_, AppState>,
    repo_path: String,
) -> GitResult<()> {
    let engine = state.engine()?;
    engine.open_in_terminal(Path::new(&repo_path))
}

#[tauri::command]
pub async fn open_in_editor(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: Option<String>,
) -> GitResult<()> {
    let engine = state.engine()?;
    engine.open_in_editor(Path::new(&repo_path), file_path.as_deref())
}

#[tauri::command]
pub async fn open_external_url(
    state: State<'_, AppState>,
    url: String,
) -> GitResult<()> {
    let engine = state.engine()?;
    engine.open_external_url(&url)
}

#[tauri::command]
pub async fn save_git_credentials(
    state: State<'_, AppState>,
    repo_path: Option<String>,
    remote_url: String,
    username: String,
    password: String,
) -> GitResult<()> {
    let engine = state.engine()?;
    engine
        .save_git_credentials(
            repo_path.as_deref().map(Path::new),
            &remote_url,
            &username,
            &password,
        )
        .await
}

#[tauri::command]
pub async fn argocd_login(
    state: State<'_, AppState>,
    server_url: String,
    username: String,
    password: String,
    insecure: bool,
) -> GitResult<String> {
    let engine = state.engine()?;
    engine
        .argocd_login(&server_url, &username, &password, insecure)
        .await
}

#[tauri::command]
pub async fn argocd_detect_cli_token(
    state: State<'_, AppState>,
    server_url: Option<String>,
) -> GitResult<ArgoCdCliTokenInfo> {
    let engine = state.engine()?;
    engine.argocd_detect_cli_token(server_url.as_deref()).await
}

#[tauri::command]
pub async fn argocd_list_applications(
    state: State<'_, AppState>,
    server_url: String,
    token: String,
    insecure: bool,
) -> GitResult<Vec<ArgoCdAppSummary>> {
    let engine = state.engine()?;
    engine
        .argocd_list_applications(&server_url, &token, insecure)
        .await
}

#[tauri::command]
pub async fn argocd_get_application(
    state: State<'_, AppState>,
    server_url: String,
    token: String,
    app_name: String,
    hard_refresh: bool,
    insecure: bool,
) -> GitResult<ArgoCdAppDetail> {
    let engine = state.engine()?;
    engine
        .argocd_get_application(&server_url, &token, &app_name, hard_refresh, insecure)
        .await
}

#[tauri::command]
pub async fn argocd_sync_application(
    state: State<'_, AppState>,
    server_url: String,
    token: String,
    app_name: String,
    insecure: bool,
) -> GitResult<ArgoCdAppDetail> {
    let engine = state.engine()?;
    engine
        .argocd_sync_application(&server_url, &token, &app_name, insecure)
        .await
}
