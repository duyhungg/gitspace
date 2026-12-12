import React from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Plus,
  RefreshCw,
  Terminal,
} from "lucide-react";
import type { GitEnvironment, RepositorySummary } from "../types/git";

interface TopToolbarProps {
  repositories: RepositorySummary[];
  activeRepoPath: string | null;
  gitEnv: GitEnvironment | null;
  isBusy: boolean;
  onSelectRepo: (path: string) => void;
  onCloseRepo: (path: string) => void;
  onOpenRepoDialog: () => void;
  onRefresh: () => void;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  repositories,
  activeRepoPath,
  gitEnv,
  isBusy,
  onSelectRepo,
  onCloseRepo,
  onOpenRepoDialog,
  onRefresh,
}) => {
  const activeRepo = repositories.find((r) => r.rootPath === activeRepoPath) ?? null;

  return (
    <header className="top-bar">
      <div className="tab-strip">
        {repositories.map((repo) => {
          const isActive = repo.rootPath === activeRepoPath;
          return (
            <div
              key={repo.rootPath}
              className={`repo-tab ${isActive ? "active" : ""}`}
              onClick={() => onSelectRepo(repo.rootPath)}
              title={repo.rootPath}
            >
              <FolderGit2 size={14} />
              <span>{repo.name}</span>
              <span
                className="tab-close"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseRepo(repo.rootPath);
                }}
              >
                ×
              </span>
            </div>
          );
        })}
        <button
          type="button"
          className="repo-tab"
          onClick={onOpenRepoDialog}
          title="Open Local Git Repository"
        >
          <Plus size={14} />
          <span>Open Repo</span>
        </button>
      </div>

      <div className="toolbar">
        <div className="toolbar-group">
          <button type="button" className="btn" onClick={onOpenRepoDialog}>
            <FolderOpen size={14} />
            <span>Open…</span>
          </button>
          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onRefresh}
          >
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>

          {activeRepo && (
            <>
              <button type="button" className="btn" disabled title="Phase 3: Remote Fetch / Pull">
                <ArrowDownToLine size={14} />
                <span>
                  Pull{activeRepo.status.branch.behind > 0 ? ` (${activeRepo.status.branch.behind})` : ""}
                </span>
              </button>
              <button type="button" className="btn" disabled title="Phase 3: Remote Push">
                <ArrowUpFromLine size={14} />
                <span>
                  Push{activeRepo.status.branch.ahead > 0 ? ` (${activeRepo.status.branch.ahead})` : ""}
                </span>
              </button>
              <span className="env-pill">
                <GitBranch size={13} />
                <strong>{activeRepo.status.branch.head || "unborn"}</strong>
                {activeRepo.status.branch.upstream && (
                  <span style={{ opacity: 0.75 }}>→ {activeRepo.status.branch.upstream}</span>
                )}
              </span>
            </>
          )}
        </div>

        <div className="toolbar-group">
          {gitEnv && (
            <span className="env-pill" title={gitEnv.gitPath}>
              <Terminal size={13} />
              <span>System Git {gitEnv.version}</span>
            </span>
          )}
        </div>
      </div>
    </header>
  );
};
