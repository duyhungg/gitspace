import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  Archive,
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronDown,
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
  Wrench,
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
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement | null>(null);
  const activeRepo =
    repositories.find((r) => r.rootPath === activeRepoPath) ?? null;

  useEffect(() => {
    if (!toolsOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setToolsOpen(false);
    };
    window.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onKey);
    };
  }, [toolsOpen]);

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
        {/* Left: Sync + Core Git Actions + Tools Dropdown */}
        <div className="toolbar-group">
          <button
            type="button"
            className="tb-btn tb-btn-icon"
            disabled={!activeRepo || isBusy}
            onClick={onRefresh}
            title="Refresh Repository Status (⌘R / Ctrl+R)"
          >
            <RefreshCw size={14} className={isBusy ? "ci-spin" : undefined} />
          </button>

          <button
            type="button"
            className="tb-btn"
            disabled={!activeRepo || isBusy}
            onClick={onFetch}
            title="Fetch all remotes (--prune)"
          >
            <DownloadCloud size={14} />
            <span>{t.fetch}</span>
          </button>

          <button
            type="button"
            className="tb-btn"
            disabled={!activeRepo || isBusy}
            onClick={onOpenPullModal}
            title="Pull from remote"
          >
            <ArrowDownToLine size={14} />
            <span>{t.pull}</span>
            {activeRepo && activeRepo.status.branch.behind > 0 && (
              <span className="badge-count">
                ↓{activeRepo.status.branch.behind}
              </span>
            )}
          </button>

          <button
            type="button"
            className="tb-btn tb-btn-primary"
            disabled={!activeRepo || isBusy}
            onClick={onOpenPushModal}
            title="Push to remote"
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
            className="tb-btn"
            disabled={!activeRepo || isBusy}
            onClick={onOpenBranchModal}
            title="Create New Branch"
          >
            <GitBranch size={13} />
            <span>{t.branch}</span>
          </button>

          <button
            type="button"
            className="tb-btn"
            disabled={!activeRepo || isBusy}
            onClick={onOpenTagModal}
            title="Create Tag"
          >
            <Tag size={13} />
            <span>{t.tag}</span>
          </button>

          <button
            type="button"
            className="tb-btn"
            disabled={!activeRepo || isBusy}
            onClick={onOpenStashModal}
            title="Stash Changes"
          >
            <Archive size={13} />
            <span>{t.stash}</span>
          </button>

          {/* Compact Tools Dropdown (Worktree & LFS, Reflog, Git Flow) */}
          <div className="tb-dropdown-wrap" ref={toolsRef}>
            <button
              type="button"
              className={`tb-btn ${toolsOpen ? "tb-btn-active" : ""}`}
              disabled={!activeRepo || isBusy}
              onClick={() => setToolsOpen((o) => !o)}
              title="Advanced Git Tools (Reflog, Git Flow, Worktrees & LFS)"
            >
              <Wrench size={13} />
              <span>Tools</span>
              <ChevronDown size={11} style={{ opacity: 0.7 }} />
            </button>

            {toolsOpen && (
              <div className="tb-dropdown-menu">
                <button
                  type="button"
                  className="tb-dropdown-item"
                  onClick={() => {
                    setToolsOpen(false);
                    onOpenReflogModal();
                  }}
                >
                  <History size={14} color="var(--accent)" />
                  <div>
                    <div className="tb-dropdown-item-title">Reflog &amp; Recovery</div>
                    <div className="tb-dropdown-item-sub">Restore lost commits or resets</div>
                  </div>
                </button>
                <button
                  type="button"
                  className="tb-dropdown-item"
                  onClick={() => {
                    setToolsOpen(false);
                    onOpenGitFlowModal();
                  }}
                >
                  <Workflow size={14} color="var(--purple)" />
                  <div>
                    <div className="tb-dropdown-item-title">Git Flow</div>
                    <div className="tb-dropdown-item-sub">Start &amp; finish feature, release, hotfix</div>
                  </div>
                </button>
                <button
                  type="button"
                  className="tb-dropdown-item"
                  onClick={() => {
                    setToolsOpen(false);
                    onOpenWorktreeLfsModal();
                  }}
                >
                  <FolderTree size={14} color="var(--green)" />
                  <div>
                    <div className="tb-dropdown-item-title">{t.lfsWorktrees}</div>
                    <div className="tb-dropdown-item-sub">Manage linked worktrees &amp; Git LFS</div>
                  </div>
                </button>
              </div>
            )}
          </div>

          {isBusy && (
            <span className="busy-pill" style={{ marginLeft: 4 }}>
              <Loader2 size={11} className="ci-spin" />
              <span>{busyLabel || "Working…"}</span>
            </span>
          )}
        </div>

        {/* Right: Compact View Switcher + OS Launchers + Utilities */}
        <div className="toolbar-group">
          {activeRepo && (
            <div className="segmented-control">
              <button
                type="button"
                className={`segmented-btn ${
                  viewMode === "working-copy" ? "active" : ""
                }`}
                onClick={() => onChangeViewMode("working-copy")}
                title={`${t.workingCopy} (⌘1)`}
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
                title={`${t.logGraph} (⌘2)`}
              >
                <History size={12} />
                <span>Graph</span>
              </button>
              <button
                type="button"
                className={`segmented-btn ${
                  viewMode === "smart-unified" ? "active" : ""
                }`}
                onClick={() => onChangeViewMode("smart-unified")}
                title={`${t.smartAllInOne} (⌘3)`}
              >
                <LayoutGrid size={12} />
                <span>All-in-One</span>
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

          <span className="toolbar-divider" />

          {/* External OS Tools: sleek icon-only ghost buttons */}
          <button
            type="button"
            className="tb-btn tb-btn-icon"
            disabled={!activeRepo}
            onClick={onOpenInEditor}
            title="Open Repository in VS Code / Cursor / Zed"
          >
            <Code2 size={14} />
          </button>

          <button
            type="button"
            className="tb-btn tb-btn-icon"
            disabled={!activeRepo}
            onClick={onOpenInTerminal}
            title="Open Terminal in Repository Root"
          >
            <TerminalSquare size={14} />
          </button>

          <button
            type="button"
            className="tb-btn tb-btn-icon"
            disabled={!activeRepo}
            onClick={onRevealInFinder}
            title="Reveal Repository in Finder / Explorer"
          >
            <FolderOpen size={14} />
          </button>

          <span className="toolbar-divider" />

          <button
            type="button"
            className="tb-btn"
            onClick={onOpenCommandPalette}
            title="Command Palette (⌘K / Ctrl+K)"
            style={{ fontFamily: "var(--font-mono)", fontSize: 11 }}
          >
            <Command size={12} />
            <span>⌘K</span>
          </button>

          <button
            type="button"
            className={`tb-btn tb-btn-icon ${consoleOpen ? "tb-btn-active" : ""}`}
            onClick={onToggleConsole}
            title="Git Command Output Console"
          >
            <Terminal size={14} />
          </button>

          <button
            type="button"
            className="tb-btn tb-btn-icon"
            disabled={!activeRepo}
            onClick={onOpenSettingsModal}
            title="Repository Remotes & Git Identity"
          >
            <Settings size={14} />
          </button>
        </div>
      </div>
    </header>
  );
};
