use std::collections::HashMap;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};

use tokio::sync::Mutex;

/// Per-repository execution lock that serializes mutating Git commands
/// (`stage`, `unstage`, `apply`, `commit`, `checkout`, `fetch`, `pull`, `push`)
/// so concurrent UI actions and background watchers never race on `.git/index.lock`.
#[derive(Debug, Default, Clone)]
pub struct RepoQueueRegistry {
    queues: Arc<RwLock<HashMap<PathBuf, Arc<Mutex<()>>>>>,
}

impl RepoQueueRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    fn lock_for(&self, repo_root: &Path) -> Arc<Mutex<()>> {
        let canonical = std::fs::canonicalize(repo_root).unwrap_or_else(|_| repo_root.to_path_buf());

        if let Ok(guard) = self.queues.read() {
            if let Some(existing) = guard.get(&canonical) {
                return Arc::clone(existing);
            }
        }

        let mut write_guard = self.queues.write().expect("RepoQueueRegistry poisoned");
        Arc::clone(
            write_guard
                .entry(canonical)
                .or_insert_with(|| Arc::new(Mutex::new(()))),
        )
    }

    /// Run an exclusive mutating task against `repo_root`.
    pub async fn run_exclusive<F, Fut, T>(&self, repo_root: &Path, task: F) -> T
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = T>,
    {
        let mutex = self.lock_for(repo_root);
        let _permit = mutex.lock().await;
        task().await
    }
}
