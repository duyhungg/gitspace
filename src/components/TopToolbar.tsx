import React from "react";
import {
  Archive,
  ArrowDownToLine,
  ArrowUpFromLine,
  Command,
  DownloadCloud,
  FileDiff,
  FolderGit2,
  FolderOpen,
  GitBranch,
  GitFork,
  History,
  LayoutGrid,
  Plus,
  RefreshCw,
  Settings,
  Tag,
  Terminal,
} from "lucide-react";
import type { GitEnvironment, RepositorySummary } from "../types/git";

export type WorkspaceViewMode =
  | "working-copy"
  | "history"
  | "smart-unified"
  | "stash";

interface TopToolbarProps {
  repositories: RepositorySummary[];
  activeRepoPath: string | null;
  gitEnv: GitEnvironment | null;
  viewMode: WorkspaceViewMode;
  consoleOpen: boolean;
  isBusy: boolean;
  onChangeViewMode: (mode: WorkspaceViewMode) => void;
  onSelectRepo: (path: string) => void;
  onCloseRepo: (path: string) => void;
  onOpenRepoDialog: () => void;
  onOpenCloneModal: () => void;
  onRefresh: () => void;
  onFetch: () => void;
  onOpenPullModal: () => void;
  onOpenPushModal: () => void;
  onOpenBranchModal: () => void;
  onOpenTagModal: () => void;
  onOpenStashModal: () => void;
  onOpenSettingsModal: () => void;
  onOpenCommandPalette: () => void;
  onToggleConsole: () => void;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  repositories,
  activeRepoPath,
  gitEnv,
  viewMode,
  consoleOpen,
  isBusy,
  onChangeViewMode,
  onSelectRepo,
  onCloseRepo,
  onOpenRepoDialog,
  onOpenCloneModal,
  onRefresh,
  onFetch,
  onOpenPullModal,
  onOpenPushModal,
  onOpenBranchModal,
  onOpenTagModal,
  onOpenStashModal,
  onOpenSettingsModal,
  onOpenCommandPalette,
  onToggleConsole,
}) => {
  const activeRepo =
    repositories.find((r) => r.rootPath === activeRepoPath) ?? null;

  return (
    <header className="top-bar">
      <div className="tab-strip">
        <div className="tab-strip-left">
          {repositories.map((repo) => {
            const isActive = repo.rootPath === activeRepoPath;
            const dirtyCount =
              repo.status.staged.length +
              repo.status.unstaged.length +
              repo.status.conflicted.length;

            return (
              <div
                key={repo.rootPath}
                className={`repo-tab ${isActive ? "active" : ""}`}
                onClick={() => onSelectRepo(repo.rootPath)}
                title={repo.rootPath}
              >
                <FolderGit2 size={13} color={isActive ? "#3b82f6" : undefined} />
                <span>{repo.name}</span>
                {dirtyCount > 0 && (
                  <span className="badge-count">{dirtyCount}</span>
                )}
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
            <Plus size={13} />
            <span>Open</span>
          </button>
          <button
            type="button"
            className="repo-tab"
            onClick={onOpenCloneModal}
            title="Clone Remote URL or Initialize New Repository"
          >
            <GitFork size={13} />
            <span>Clone / Init</span>
          </button>
        </div>

        {gitEnv && (
          <div style={{ paddingBottom: 4, paddingLeft: 8, flexShrink: 0 }}>
            <span className="env-pill" title={gitEnv.gitPath}>
              <Terminal size={12} />
              <span>Git {gitEnv.version}</span>
            </span>
          </div>
        )}
      </div>

      <div className="toolbar">
        <div className="toolbar-group">
          <button
            type="button"
            className="btn"
            onClick={onOpenRepoDialog}
            title="Open Local Repository"
          >
            <FolderOpen size={13} />
            <span>Open</span>
          </button>

          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onRefresh}
            title="Refresh Repository Status (⌘R / Ctrl+R)"
          >
            <RefreshCw size={13} />
          </button>

          <span className="toolbar-divider" />

          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onFetch}
            title="Fetch from all remotes with prune"
          >
            <DownloadCloud size={13} />
            <span>Fetch</span>
          </button>

          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onOpenPullModal}
            title="Pull changes from remote (Merge or Rebase)"
          >
            <ArrowDownToLine size={13} />
            <span>Pull</span>
            {activeRepo && activeRepo.status.branch.behind > 0 && (
              <span className="badge-count">↓{activeRepo.status.branch.behind}</span>
            )}
          </button>

          <button
            type="button"
            className="btn btn-primary"
            disabled={!activeRepo || isBusy}
            onClick={onOpenPushModal}
            title="Push commits to remote"
          >
            <ArrowUpFromLine size={13} />
            <span>Push</span>
            {activeRepo && activeRepo.status.branch.ahead > 0 && (
              <span
                className="badge-count"
                style={{ background: "rgba(255,255,255,0.22)", color: "#fff" }}
              >
                ↑{activeRepo.status.branch.ahead}
              </span>
            )}
          </button>

          <span className="toolbar-divider" />

          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onOpenBranchModal}
          >
            <GitBranch size={13} />
            <span>Branch</span>
          </button>

          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onOpenTagModal}
          >
            <Tag size={13} />
            <span>Tag</span>
          </button>

          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onOpenStashModal}
          >
            <Archive size={13} />
            <span>Stash</span>
          </button>
        </div>

        {/* Center / Right: SmartGit + SourceTree Layout Switcher & Tools */}
        <div className="toolbar-group">
          {activeRepo && (
            <div className="segmented-control">
              <button
                type="button"
                className={`segmented-btn ${
                  viewMode === "working-copy" ? "active" : ""
                }`}
                onClick={() => onChangeViewMode("working-copy")}
                title="SourceTree Working Copy Layout (⌘1)"
              >
                <FileDiff size={12} />
                <span>Working Copy</span>
              </button>
              <button
                type="button"
                className={`segmented-btn ${
                  viewMode === "history" ? "active" : ""
                }`}
                onClick={() => onChangeViewMode("history")}
                title="SourceTree Log / Commit Graph Inspector (⌘2)"
              >
                <History size={12} />
                <span>Log / Graph</span>
              </button>
              <button
                type="button"
                className={`segmented-btn ${
                  viewMode === "smart-unified" ? "active" : ""
                }`}
                onClick={() => onChangeViewMode("smart-unified")}
                title="SmartGit Standard All-in-One Window (⌘3)"
              >
                <LayoutGrid size={12} />
                <span>Smart All-in-One</span>
              </button>
            </div>
          )}

          <button
            type="button"
            className="btn"
            onClick={onOpenCommandPalette}
            title="Command Palette (⌘K / Ctrl+K)"
          >
            <Command size={13} />
            <span>⌘K</span>
          </button>

          <button
            type="button"
            className={`btn ${consoleOpen ? "btn-primary" : ""}`}
            onClick={onToggleConsole}
            title="Toggle SmartGit Command Output Console"
          >
            <Terminal size={13} />
            <span>Log</span>
          </button>

          <button
            type="button"
            className="btn btn-icon"
            disabled={!activeRepo}
            onClick={onOpenSettingsModal}
            title="Repository Remotes & Git Identity (user.name / user.email)"
          >
            <Settings size={13} />
          </button>
        </div>
      </div>
    </header>
  );
};
