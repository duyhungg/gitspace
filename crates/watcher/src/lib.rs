use std::path::{Path, PathBuf};
use std::time::Duration;

use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::sync::mpsc;

#[derive(Debug, Error)]
pub enum WatcherError {
    #[error("File system watcher error: {0}")]
    Notify(#[from] notify::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoChangedEvent {
    pub repo_path: String,
    pub git_metadata_changed: bool,
    pub working_tree_changed: bool,
}

/// Active watcher handle; dropping this handle automatically stops watching the repository.
pub struct RepoWatcherHandle {
    _watcher: RecommendedWatcher,
    shutdown_tx: Option<tokio::sync::oneshot::Sender<()>>,
}

impl Drop for RepoWatcherHandle {
    fn drop(&mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
    }
}

/// Start a debounced, noise-filtered file system watcher for a Git repository.
/// Coalesces bursts of thousands of file events (`npm install`, `cargo build`, `git checkout`)
/// into a single `RepoChangedEvent` after `debounce_ms` of quiet or max interval.
pub fn spawn_repo_watcher<F>(
    repo_root: &Path,
    debounce_ms: u64,
    on_change: F,
) -> Result<RepoWatcherHandle, WatcherError>
where
    F: Fn(RepoChangedEvent) + Send + Sync + 'static,
{
    let root_owned: PathBuf = repo_root.to_path_buf();
    let root_for_filter = root_owned.clone();
    let (raw_tx, mut raw_rx) = mpsc::unbounded_channel::<(bool, bool)>();

    let mut watcher = RecommendedWatcher::new(
        move |res: Result<Event, notify::Error>| {
            if let Ok(event) = res {
                let mut meta_changed = false;
                let mut worktree_changed = false;

                for path in &event.paths {
                    match classify_repo_path(&root_for_filter, path) {
                        PathInterest::Ignore => {}
                        PathInterest::GitMetadata => meta_changed = true,
                        PathInterest::WorkingTree => worktree_changed = true,
                    }
                }

                if meta_changed || worktree_changed {
                    let _ = raw_tx.send((meta_changed, worktree_changed));
                }
            }
        },
        Config::default(),
    )?;

    watcher.watch(&root_owned, RecursiveMode::Recursive)?;

    let (shutdown_tx, mut shutdown_rx) = tokio::sync::oneshot::channel::<()>();
    let repo_str = root_owned.display().to_string();

    tokio::spawn(async move {
        let debounce = Duration::from_millis(debounce_ms.max(100));

        loop {
            tokio::select! {
                _ = &mut shutdown_rx => break,
                first = raw_rx.recv() => {
                    let Some((mut meta, mut work)) = first else {
                        break;
                    };

                    // Coalesce subsequent events within the debounce window
                    let deadline = tokio::time::sleep(debounce);
                    tokio::pin!(deadline);

                    loop {
                        tokio::select! {
                            _ = &mut deadline => break,
                            next = raw_rx.recv() => {
                                match next {
                                    Some((m, w)) => {
                                        meta |= m;
                                        work |= w;
                                    }
                                    None => break,
                                }
                            }
                        }
                    }

                    on_change(RepoChangedEvent {
                        repo_path: repo_str.clone(),
                        git_metadata_changed: meta,
                        working_tree_changed: work,
                    });
                }
            }
        }
    });

    Ok(RepoWatcherHandle {
        _watcher: watcher,
        shutdown_tx: Some(shutdown_tx),
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PathInterest {
    Ignore,
    GitMetadata,
    WorkingTree,
}

fn classify_repo_path(repo_root: &Path, event_path: &Path) -> PathInterest {
    let rel = event_path.strip_prefix(repo_root).unwrap_or(event_path);
    let components: Vec<String> = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect();

    let Some(first) = components.first().map(|s| s.as_str()) else {
        return PathInterest::Ignore;
    };

    // Ignore transient lockfiles anywhere
    if components
        .last()
        .map(|name| name.ends_with(".lock") || name == ".DS_Store" || name == "Thumbs.db")
        .unwrap_or(false)
    {
        return PathInterest::Ignore;
    }

    if first == ".git" {
        // Only react to meaningful Git state transitions (`HEAD`, `index`, `MERGE_HEAD`, `refs/*`, `packed-refs`).
        // Ignore `.git/objects/*` and `.git/logs/*` to avoid feedback loops during `git status` or `git fetch`.
        return match components.get(1).map(|s| s.as_str()) {
            Some("HEAD" | "index" | "packed-refs" | "MERGE_HEAD" | "REBASE_HEAD" | "CHERRY_PICK_HEAD" | "refs") => {
                PathInterest::GitMetadata
            }
            _ => PathInterest::Ignore,
        };
    }

    // Ignore heavy build/dependency directories by default to prevent File Storms
    if matches!(first, "node_modules" | "target" | "dist" | ".next" | ".turbo") {
        return PathInterest::Ignore;
    }

    PathInterest::WorkingTree
}
