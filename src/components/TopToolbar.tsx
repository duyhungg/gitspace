import React from "react";
import {
  Activity,
  Archive,
  ArrowDownToLine,
  ArrowUpFromLine,
  Code2,
  Command,
  DownloadCloud,
  FileDiff,
  FolderGit2,
  FolderOpen,
  FolderTree,
  GitBranch,
  GitFork,
  GitPullRequest,
  History,
  LayoutGrid,
  Loader2,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Sun,
  Tag,
  Terminal,
  TerminalSquare,
  Workflow,
} from "lucide-react";
import { APP_VERSION, usePreferences } from "../lib/i18n";
import type {
  AppUpdateInfo,
  GitEnvironment,
  RepositorySummary,
} from "../types/git";

export type WorkspaceViewMode =
  | "working-copy"
  | "history"
  | "smart-unified"
  | "pull-requests"
  | "pipelines"
  | "stash";

interface TopToolbarProps {
  repositories: RepositorySummary[];
  activeRepoPath: string | null;
  gitEnv: GitEnvironment | null;
  updateInfo: AppUpdateInfo | null;
  viewMode: WorkspaceViewMode;
  consoleOpen: boolean;
  isBusy: boolean;
  busyLabel?: string | null;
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
  onOpenWorktreeLfsModal: () => void;
  onOpenReflogModal: () => void;
  onOpenGitFlowModal: () => void;
  onOpenInTerminal: () => void;
  onOpenInEditor: () => void;
  onRevealInFinder: () => void;
  onDownloadUpdate: () => void;
  onOpenSettingsModal: () => void;
  onOpenCommandPalette: () => void;
  onToggleConsole: () => void;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  repositories,
  activeRepoPath,
  gitEnv,
  updateInfo,
  viewMode,
  consoleOpen,
  isBusy,
  busyLabel,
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
  onOpenWorktreeLfsModal,
  onOpenReflogModal,
  onOpenGitFlowModal,
  onOpenInTerminal,
  onOpenInEditor,
  onRevealInFinder,
  onDownloadUpdate,
  onOpenSettingsModal,
  onOpenCommandPalette,
  onToggleConsole,
}) => {
  const { locale, theme, t, toggleLocale, toggleTheme } = usePreferences();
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
                <FolderGit2
                  size={13}
                  color={isActive ? "var(--accent)" : undefined}
                />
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
            title={t.open}
          >
            <Plus size={13} />
            <span>{t.open}</span>
          </button>
          <button
            type="button"
            className="repo-tab"
            onClick={onOpenCloneModal}
            title={t.cloneInit}
          >
            <GitFork size={13} />
            <span>{t.cloneInit}</span>
          </button>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            paddingBottom: 4,
            paddingLeft: 8,
            flexShrink: 0,
          }}
        >
          {updateInfo && (
            <button
              type="button"
              className="btn btn-xs btn-success"
              onClick={onDownloadUpdate}
              title={`Download Git Space ${updateInfo.tag}`}
            >
              <Sparkles size={11} />
              <span>
                {t.updateAvailable} {updateInfo.tag}
              </span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-xs"
            onClick={toggleLocale}
            title="Switch Vietnamese / English"
          >
            {locale.toUpperCase()}
          </button>

          <button
            type="button"
            className="btn btn-xs btn-icon"
            onClick={toggleTheme}
            title="Toggle Dark / Light Theme"
          >
            {theme === "dark" ? <Sun size={12} /> : <Moon size={12} />}
          </button>

          {gitEnv && (
            <span
              className="env-pill"
              title={`Git Space v${APP_VERSION} · ${gitEnv.gitPath}`}
            >
              <Terminal size={11} />
              <span>
                v{APP_VERSION} · Git {gitEnv.version}
              </span>
            </span>
          )}
        </div>
      </div>

      <div className="toolbar">
        <div className="toolbar-group">
          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onRefresh}
            title="Refresh Repository Status (⌘R / Ctrl+R)"
          >
            <RefreshCw size={13} className={isBusy ? "ci-spin" : undefined} />
          </button>

          {isBusy && (
            <span className="busy-pill">
              <Loader2 size={11} className="ci-spin" />
              <span>{busyLabel || "Working…"}</span>
            </span>
          )}

          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onFetch}
          >
            <DownloadCloud size={13} />
            <span>{t.fetch}</span>
          </button>

          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onOpenPullModal}
          >
            <ArrowDownToLine size={13} />
            <span>{t.pull}</span>
            {activeRepo && activeRepo.status.branch.behind > 0 && (
              <span className="badge-count">
                ↓{activeRepo.status.branch.behind}
              </span>
            )}
          </button>

          <button
            type="button"
            className="btn btn-primary"
            disabled={!activeRepo || isBusy}
            onClick={onOpenPushModal}
          >
            <ArrowUpFromLine size={13} />
            <span>{t.push}</span>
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
            <span>{t.branch}</span>
          </button>

          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onOpenTagModal}
          >
            <Tag size={13} />
            <span>{t.tag}</span>
          </button>

          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onOpenStashModal}
          >
            <Archive size={13} />
            <span>{t.stash}</span>
          </button>

          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onOpenWorktreeLfsModal}
            title="Manage Linked Git Worktrees & Git LFS"
          >
            <FolderTree size={13} />
            <span>{t.lfsWorktrees}</span>
          </button>

          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onOpenReflogModal}
            title="Inspect Git Reflog & Recover Lost Commits"
          >
            <History size={13} />
            <span>Reflog</span>
          </button>

          <button
            type="button"
            className="btn"
            disabled={!activeRepo || isBusy}
            onClick={onOpenGitFlowModal}
            title="Git Flow (Init / Start & Finish Feature, Release, Hotfix)"
          >
            <Workflow size={13} />
            <span>Git Flow</span>
          </button>

          <span className="toolbar-divider" />

          {/* External OS Tools: Editor, Terminal, Finder/Explorer */}
          <button
            type="button"
            className="btn"
            disabled={!activeRepo}
            onClick={onOpenInEditor}
            title="Open Repository in VS Code / Cursor / Zed"
          >
            <Code2 size={13} />
            <span>{t.editor}</span>
          </button>

          <button
            type="button"
            className="btn"
            disabled={!activeRepo}
            onClick={onOpenInTerminal}
            title="Open Terminal in Repository Root"
          >
            <TerminalSquare size={13} />
            <span>{t.terminal}</span>
          </button>

          <button
            type="button"
            className="btn btn-icon"
            disabled={!activeRepo}
            onClick={onRevealInFinder}
            title="Reveal Repository in Finder / Explorer"
          >
            <FolderOpen size={13} />
          </button>
        </div>

        {/* Layout Switcher & Command Tools */}
        <div className="toolbar-group">
          {activeRepo && (
            <div className="segmented-control">
              <button
                type="button"
                className={`segmented-btn ${
                  viewMode === "working-copy" ? "active" : ""
                }`}
                onClick={() => onChangeViewMode("working-copy")}
                title="⌘1"
              >
                <FileDiff size={12} />
                <span>{t.workingCopy}</span>
              </button>
              <button
                type="button"
                className={`segmented-btn ${
                  viewMode === "history" ? "active" : ""
                }`}
                onClick={() => onChangeViewMode("history")}
                title="⌘2"
              >
                <History size={12} />
                <span>{t.logGraph}</span>
              </button>
              <button
                type="button"
                className={`segmented-btn ${
                  viewMode === "smart-unified" ? "active" : ""
                }`}
                onClick={() => onChangeViewMode("smart-unified")}
                title="⌘3"
              >
                <LayoutGrid size={12} />
                <span>{t.smartAllInOne}</span>
              </button>
              <button
                type="button"
                className={`segmented-btn ${
                  viewMode === "pull-requests" ? "active" : ""
                }`}
                onClick={() => onChangeViewMode("pull-requests")}
                title="Pull / Merge Requests (⌘4)"
              >
                <GitPullRequest size={12} />
                <span>PRs</span>
              </button>
              <button
                type="button"
                className={`segmented-btn ${
                  viewMode === "pipelines" ? "active" : ""
                }`}
                onClick={() => onChangeViewMode("pipelines")}
                title="GitHub Actions / GitLab Pipelines (⌘5)"
              >
                <Activity size={12} />
                <span>CI/CD</span>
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
            title="Git Command Output Console"
          >
            <Terminal size={13} />
          </button>

          <button
            type="button"
            className="btn btn-icon"
            disabled={!activeRepo}
            onClick={onOpenSettingsModal}
            title="Repository Remotes & Git Identity"
          >
            <Settings size={13} />
          </button>
        </div>
      </div>
    </header>
  );
};
