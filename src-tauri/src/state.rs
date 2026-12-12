use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

use source_space_git_engine::error::{GitError, GitResult};
use source_space_git_engine::GitEngine;
use source_space_watcher::{spawn_repo_watcher, RepoChangedEvent, RepoWatcherHandle};
use tauri::{AppHandle, Emitter};

pub const REPO_CHANGED_EVENT: &str = "repo://changed";

pub struct AppState {
    engine: Mutex<Option<GitEngine>>,
    watchers: Mutex<HashMap<String, RepoWatcherHandle>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}

impl AppState {
    pub fn new() -> Self {
        let initial_engine = GitEngine::new().ok();
        Self {
            engine: Mutex::new(initial_engine),
            watchers: Mutex::new(HashMap::new()),
        }
    }

    pub fn engine(&self) -> GitResult<GitEngine> {
        let mut guard = self.engine.lock().expect("AppState engine mutex poisoned");
        if let Some(existing) = guard.as_ref() {
            return Ok(existing.clone());
        }
        let detected = GitEngine::new()?;
        *guard = Some(detected.clone());
        Ok(detected)
    }

    pub fn ensure_watching(&self, app: &AppHandle, repo_root: &str) -> GitResult<()> {
        let mut guard = self
            .watchers
            .lock()
            .expect("AppState watchers mutex poisoned");

        if guard.contains_key(repo_root) {
            return Ok(());
        }

        let app_handle = app.clone();
        let handle = spawn_repo_watcher(Path::new(repo_root), 350, move |evt: RepoChangedEvent| {
            let _ = app_handle.emit(REPO_CHANGED_EVENT, evt);
        })
        .map_err(|e| GitError::Io(std::io::Error::other(e.to_string())))?;

        guard.insert(repo_root.to_string(), handle);
        Ok(())
    }

    pub fn stop_watching(&self, repo_root: &str) {
        if let Ok(mut guard) = self.watchers.lock() {
            guard.remove(repo_root);
        }
    }
}
