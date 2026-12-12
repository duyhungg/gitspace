import React, { useCallback, useEffect, useState } from "react";
import { FolderGit2, FolderOpen } from "lucide-react";
import { CommitGraphCanvas } from "./components/CommitGraphCanvas";
import { Sidebar, type WorkspaceViewMode } from "./components/Sidebar";
import { TopToolbar } from "./components/TopToolbar";
import {
  WorkingCopyPane,
  type SelectedDiffTarget,
} from "./components/WorkingCopyPane";
import { gitApi } from "./lib/ipc";
import type {
  CommitGraphRow,
  FileDiff,
  GitEnvironment,
  RepositorySummary,
  RepoStatusSnapshot,
} from "./types/git";

export const App: React.FC = () => {
  const [gitEnv, setGitEnv] = useState<GitEnvironment | null>(null);
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [activeRepoPath, setActiveRepoPath] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<WorkspaceViewMode>("working-copy");

  const [commitsByRepo, setCommitsByRepo] = useState<
    Record<string, CommitGraphRow[]>
  >({});
  const [selectedFile, setSelectedFile] = useState<SelectedDiffTarget | null>(
    null
  );
  const [currentDiff, setCurrentDiff] = useState<FileDiff | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const activeRepo =
    repositories.find((r) => r.rootPath === activeRepoPath) ?? null;

  // Detect System Git on startup; in browser preview mode, pre-open the demo repository
  useEffect(() => {
    void (async () => {
      try {
        const env = await gitApi.getGitEnvironment();
        setGitEnv(env);
        if (!gitApi.isNative()) {
          const demo = await gitApi.openRepository(
            "/Users/Apple/Documents/DuyHung/source-space"
          );
          const graph = await gitApi.getCommitGraph(demo.rootPath);
          setRepositories([demo]);
          setActiveRepoPath(demo.rootPath);
          setCommitsByRepo({ [demo.rootPath]: graph });
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : String(err));
      }
    })();
  }, []);

  const updateRepoStatus = useCallback(
    (repoPath: string, nextStatus: RepoStatusSnapshot) => {
      setRepositories((prev) =>
        prev.map((repo) =>
          repo.rootPath === repoPath ? { ...repo, status: nextStatus } : repo
        )
      );
    },
    []
  );

  const refreshRepo = useCallback(async (repoPath: string) => {
    try {
      const [summary, graph] = await Promise.all([
        gitApi.openRepository(repoPath),
        gitApi.getCommitGraph(repoPath),
      ]);
      setRepositories((prev) => {
        const exists = prev.some((r) => r.rootPath === summary.rootPath);
        return exists
          ? prev.map((r) => (r.rootPath === summary.rootPath ? summary : r))
          : [...prev, summary];
      });
      setCommitsByRepo((prev) => ({ ...prev, [summary.rootPath]: graph }));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  }, []);

  // Subscribe to debounced Rust file watcher events (`repo://changed`)
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void gitApi
      .onRepoChanged((evt) => {
        void refreshRepo(evt.repoPath);
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
    };
  }, [refreshRepo]);

  // Load diff whenever `selectedFile` or active repo status changes
  useEffect(() => {
    if (!activeRepo || !selectedFile) {
      setCurrentDiff(null);
      return;
    }

    const list = selectedFile.staged
      ? activeRepo.status.staged
      : activeRepo.status.unstaged;
    const stillExists = list.find((f) => f.path === selectedFile.path);
    if (!stillExists) {
      setSelectedFile(null);
      setCurrentDiff(null);
      return;
    }

    void (async () => {
      try {
        const diff = await gitApi.getFileDiff(
          activeRepo.rootPath,
          selectedFile.path,
          selectedFile.staged,
          stillExists.kind === "untracked"
        );
        setCurrentDiff(diff);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : String(err));
      }
    })();
  }, [activeRepo, selectedFile]);

  const handleOpenRepoDialog = async () => {
    try {
      const picked = await gitApi.pickRepositoryDirectory();
      if (!picked) return;
      setIsBusy(true);
      setErrorBanner(null);
      const summary = await gitApi.openRepository(picked);
      const graph = await gitApi.getCommitGraph(summary.rootPath);

      setRepositories((prev) => {
        const filtered = prev.filter((r) => r.rootPath !== summary.rootPath);
        return [...filtered, summary];
      });
      setCommitsByRepo((prev) => ({ ...prev, [summary.rootPath]: graph }));
      setActiveRepoPath(summary.rootPath);
      setSelectedFile(null);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleCloseRepo = async (repoPath: string) => {
    await gitApi.closeRepository(repoPath);
    setRepositories((prev) => {
      const remaining = prev.filter((r) => r.rootPath !== repoPath);
      if (activeRepoPath === repoPath) {
        setActiveRepoPath(remaining[0]?.rootPath ?? null);
      }
      return remaining;
    });
  };

  const handleStageFiles = async (paths: string[]) => {
    if (!activeRepo) return;
    try {
      setIsBusy(true);
      setErrorBanner(null);
      const nextStatus = await gitApi.stageFiles(activeRepo.rootPath, paths);
      updateRepoStatus(activeRepo.rootPath, nextStatus);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleUnstageFiles = async (paths: string[]) => {
    if (!activeRepo) return;
    try {
      setIsBusy(true);
      setErrorBanner(null);
      const nextStatus = await gitApi.unstageFiles(activeRepo.rootPath, paths);
      updateRepoStatus(activeRepo.rootPath, nextStatus);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleApplyHunkOrLines = async (
    hunkIndex: number,
    selectedLines: number[] | null,
    unstage: boolean
  ) => {
    if (!activeRepo || !selectedFile) return;
    try {
      setIsBusy(true);
      setErrorBanner(null);
      const nextStatus = await gitApi.applyHunkOrLines(
        activeRepo.rootPath,
        selectedFile.path,
        hunkIndex,
        selectedLines,
        unstage
      );
      updateRepoStatus(activeRepo.rootPath, nextStatus);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleCommit = async (message: string, amend: boolean) => {
    if (!activeRepo) return;
    try {
      setIsBusy(true);
      setErrorBanner(null);
      await gitApi.createCommit(activeRepo.rootPath, message, amend);
      await refreshRepo(activeRepo.rootPath);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="app-shell">
      <TopToolbar
        repositories={repositories}
        activeRepoPath={activeRepoPath}
        gitEnv={gitEnv}
        isBusy={isBusy}
        onSelectRepo={(path) => {
          setActiveRepoPath(path);
          setSelectedFile(null);
        }}
        onCloseRepo={(path) => void handleCloseRepo(path)}
        onOpenRepoDialog={() => void handleOpenRepoDialog()}
        onRefresh={() => activeRepo && void refreshRepo(activeRepo.rootPath)}
      />

      {errorBanner && (
        <div className="error-banner">
          <span>{errorBanner}</span>
          <button
            type="button"
            className="btn btn-xs"
            onClick={() => setErrorBanner(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {!activeRepo ? (
        <div className="empty-state">
          <FolderGit2 size={44} color="#3b82f6" />
          <div style={{ fontSize: 16, fontWeight: 600, color: "var(--text-primary)" }}>
            Welcome to SourceSpace
          </div>
          <div style={{ maxWidth: 440, lineHeight: 1.5 }}>
            Fast, lightweight Git GUI Client for macOS and Windows powered by Rust & System Git.
            Open a local Git repository to inspect your working tree, stage hunks/lines, and browse the commit graph.
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleOpenRepoDialog()}
          >
            <FolderOpen size={15} />
            <span>Open Local Repository…</span>
          </button>
        </div>
      ) : (
        <div className="workspace-body">
          <Sidebar
            repo={activeRepo}
            viewMode={viewMode}
            onChangeViewMode={setViewMode}
          />

          <main style={{ minWidth: 0, minHeight: 0 }}>
            {viewMode === "working-copy" ? (
              <WorkingCopyPane
                status={activeRepo.status}
                selectedFile={selectedFile}
                currentDiff={currentDiff}
                isBusy={isBusy}
                onSelectFile={setSelectedFile}
                onStageFiles={(paths) => void handleStageFiles(paths)}
                onUnstageFiles={(paths) => void handleUnstageFiles(paths)}
                onApplyHunkOrLines={(hunkIdx, lines, unstage) =>
                  void handleApplyHunkOrLines(hunkIdx, lines, unstage)
                }
                onCommit={handleCommit}
              />
            ) : (
              <CommitGraphCanvas
                commits={commitsByRepo[activeRepo.rootPath] ?? []}
              />
            )}
          </main>
        </div>
      )}
    </div>
  );
};
