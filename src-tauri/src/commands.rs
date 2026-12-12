use std::path::Path;

use source_space_git_engine::diff::FileDiff;
use source_space_git_engine::env::GitEnvironment;
use source_space_git_engine::error::GitResult;
use source_space_git_engine::log::CommitGraphRow;
use source_space_git_engine::status::RepoStatusSnapshot;
use source_space_git_engine::RepositorySummary;
use tauri::{AppHandle, State};

use crate::state::AppState;

#[tauri::command]
pub async fn get_git_environment(state: State<'_, AppState>) -> GitResult<GitEnvironment> {
    let engine = state.engine()?;
    Ok(engine.environment().clone())
}

#[tauri::command]
pub async fn open_repository(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> GitResult<RepositorySummary> {
    let engine = state.engine()?;
    let summary = engine.open_repository(Path::new(&path)).await?;
    // Start debounced file watcher in background for the canonical repo root
    let _ = state.ensure_watching(&app, &summary.root_path);
    Ok(summary)
}

#[tauri::command]
pub async fn close_repository(state: State<'_, AppState>, repo_path: String) -> GitResult<()> {
    state.stop_watching(&repo_path);
    Ok(())
}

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
    limit: Option<usize>,
    skip: Option<usize>,
) -> GitResult<Vec<CommitGraphRow>> {
    let engine = state.engine()?;
    engine
        .commit_graph(
            Path::new(&repo_path),
            limit.unwrap_or(250),
            skip.unwrap_or(0),
        )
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
pub async fn apply_hunk_or_lines(
    state: State<'_, AppState>,
    repo_path: String,
    file_path: String,
    hunk_index: usize,
    selected_lines: Option<Vec<usize>>,
    unstage: bool,
) -> GitResult<RepoStatusSnapshot> {
    let engine = state.engine()?;
    let root = Path::new(&repo_path);
    engine
        .apply_hunk_or_lines(root, &file_path, hunk_index, selected_lines, unstage)
        .await?;
    engine.status(root).await
}

#[tauri::command]
pub async fn create_commit(
    state: State<'_, AppState>,
    repo_path: String,
    message: String,
    amend: bool,
) -> GitResult<String> {
    let engine = state.engine()?;
    engine
        .create_commit(Path::new(&repo_path), &message, amend)
        .await
}
