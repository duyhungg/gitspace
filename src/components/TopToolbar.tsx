import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  Clock,
  Code2,
  Command,
  DownloadCloud,
  FolderGit2,
  FolderOpen,
  FolderTree,
  GitBranch,
  GitCompareArrows,
  GitFork,
  History,
  Loader2,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Star,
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
  consoleOpen: boolean;
  isBusy: boolean;
  busyLabel?: string | null;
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
  onOpenCompareModal: () => void;
  onOpenInTerminal: () => void;
  onOpenInEditor: () => void;
  onRevealInFinder: () => void;
  onDownloadUpdate: () => void;
  onOpenSettingsModal: () => void;
  onOpenCommandPalette: () => void;
  onToggleConsole: () => void;
  onCheckoutBranch: (branchName: string, isRemote: boolean) => void;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  repositories,
  activeRepoPath,
  gitEnv,
  updateInfo,
  consoleOpen,
  isBusy,
  busyLabel,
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
  onOpenCompareModal,
  onOpenInTerminal,
  onOpenInEditor,
  onRevealInFinder,
  onDownloadUpdate,
  onOpenSettingsModal,
  onOpenCommandPalette,
  onToggleConsole,
  onCheckoutBranch,
}) => {
  const { theme, t, toggleTheme } = usePreferences();
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement | null>(null);
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [branchSearch, setBranchSearch] = useState("");
  const branchMenuRef = useRef<HTMLDivElement | null>(null);
  const activeRepo =
    repositories.find((r) => r.rootPath === activeRepoPath) ?? null;

  const currentBranchName = activeRepo?.status.branch.head || "";

  const pinnedStorageKey = activeRepo
    ? `gitspace.pinnedBranches.${activeRepo.rootPath}`
    : null;
  const recentStorageKey = activeRepo
    ? `gitspace.recentBranches.${activeRepo.rootPath}`
    : null;

  const [pinnedBranches, setPinnedBranches] = useState<string[]>([]);
  const [recentBranches, setRecentBranches] = useState<string[]>([]);

  useEffect(() => {
    if (!pinnedStorageKey || !recentStorageKey) {
      setPinnedBranches([]);
      setRecentBranches([]);
      return;
    }
    try {
      const pRaw = localStorage.getItem(pinnedStorageKey);
      const pArr = pRaw ? (JSON.parse(pRaw) as unknown) : [];
      setPinnedBranches(
        Array.isArray(pArr)
          ? pArr.filter((x): x is string => typeof x === "string")
          : []
      );
    } catch {
      setPinnedBranches([]);
    }
    try {
      const rRaw = localStorage.getItem(recentStorageKey);
      const rArr = rRaw ? (JSON.parse(rRaw) as unknown) : [];
      setRecentBranches(
        Array.isArray(rArr)
          ? rArr.filter((x): x is string => typeof x === "string")
          : []
      );
    } catch {
      setRecentBranches([]);
    }
  }, [pinnedStorageKey, recentStorageKey]);

  // Automatically record current branch in Recent Branches whenever HEAD changes
  useEffect(() => {
    if (!recentStorageKey || !currentBranchName) return;
    setRecentBranches((prev) => {
      if (prev[0] === currentBranchName) return prev;
      const next = [
        currentBranchName,
        ...prev.filter((b) => b !== currentBranchName),
      ].slice(0, 7);
      try {
        localStorage.setItem(recentStorageKey, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, [recentStorageKey, currentBranchName]);

  const togglePinBranch = (name: string) => {
    if (!pinnedStorageKey) return;
    setPinnedBranches((prev) => {
      const exists = prev.includes(name);
      const next = exists ? prev.filter((b) => b !== name) : [name, ...prev];
      try {
        localStorage.setItem(pinnedStorageKey, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    if (!branchMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        branchMenuRef.current &&
        !branchMenuRef.current.contains(e.target as Node)
      ) {
        setBranchMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBranchMenuOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onEsc);
    };
  }, [branchMenuOpen]);

  const { localBranchSet, pinnedItems, recentItems, otherLocalItems, matchingRemoteItems } =
    useMemo(() => {
      const branches = activeRepo?.branches ?? [];
      const locals = branches.filter((b) => !b.isRemote);
      const remotes = branches.filter((b) => b.isRemote);
      const localSet = new Set(locals.map((b) => b.name));
      const q = branchSearch.trim().toLowerCase();

      const matches = (name: string) => !q || name.toLowerCase().includes(q);

      const pinned = pinnedBranches
        .filter((name) => localSet.has(name) && matches(name))
        .map((name) => locals.find((b) => b.name === name)!)
        .filter(Boolean);
      const pinnedSet = new Set(pinned.map((b) => b.name));

      const recent = recentBranches
        .filter(
          (name) => localSet.has(name) && !pinnedSet.has(name) && matches(name)
        )
        .map((name) => locals.find((b) => b.name === name)!)
        .filter(Boolean);
      const shownSet = new Set([...pinnedSet, ...recent.map((b) => b.name)]);

      const others = locals.filter(
        (b) => !shownSet.has(b.name) && matches(b.name)
      );
      const remoteMatches = q
        ? remotes.filter((b) => matches(b.name)).slice(0, 12)
        : [];

      return {
        localBranchSet: localSet,
        pinnedItems: pinned,
        recentItems: recent,
        otherLocalItems: others,
        matchingRemoteItems: remoteMatches,
      };
    }, [activeRepo?.branches, pinnedBranches, recentBranches, branchSearch]);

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
                    onOpenCompareModal();
                  }}
                >
                  <GitCompareArrows size={14} color="var(--accent)" />
                  <div>
                    <div className="tb-dropdown-item-title">Compare Branches / Commits</div>
                    <div className="tb-dropdown-item-sub">Inspect full diff between any two refs</div>
                  </div>
                </button>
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

        {/* Right: Quick Branch Switcher + OS Launchers + Utilities */}
        <div className="toolbar-group">
          {activeRepo && (
            <div className="tb-dropdown-wrap" ref={branchMenuRef}>
              <button
                type="button"
                className={`tb-btn ${branchMenuOpen ? "tb-btn-active" : ""}`}
                disabled={isBusy}
                onClick={() => {
                  setBranchSearch("");
                  setBranchMenuOpen((v) => !v);
                }}
                title={`Quick Branch Switcher (${currentBranchName || "detached HEAD"})`}
                style={{ maxWidth: 200 }}
              >
                <GitBranch size={13} color="var(--green)" style={{ flexShrink: 0 }} />
                <span
                  style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontFamily: "var(--font-mono)",
                    fontSize: 11.5,
                  }}
                >
                  {currentBranchName || "HEAD"}
                </span>
                <ChevronDown size={11} style={{ opacity: 0.7, flexShrink: 0 }} />
              </button>

              {branchMenuOpen && (
                <div
                  className="tb-dropdown-menu"
                  style={{
                    right: 0,
                    left: "auto",
                    width: 300,
                    maxHeight: 420,
                    display: "flex",
                    flexDirection: "column",
                    padding: 0,
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      padding: 7,
                      borderBottom: "1px solid var(--border)",
                      position: "relative",
                    }}
                  >
                    <Search
                      size={12}
                      color="var(--text-muted)"
                      style={{
                        position: "absolute",
                        left: 15,
                        top: "50%",
                        transform: "translateY(-50%)",
                      }}
                    />
                    <input
                      className="input"
                      autoFocus
                      style={{
                        width: "100%",
                        paddingLeft: 26,
                        height: 26,
                        fontSize: 11.5,
                      }}
                      placeholder="Filter or switch branch…"
                      value={branchSearch}
                      onChange={(e) => setBranchSearch(e.target.value)}
                    />
                  </div>

                  <div style={{ flex: 1, overflowY: "auto", padding: "4px 4px" }}>
                    {pinnedItems.length > 0 && (
                      <>
                        <div
                          style={{
                            padding: "4px 8px 2px",
                            fontSize: 10,
                            fontWeight: 700,
                            textTransform: "uppercase",
                            color: "var(--text-muted)",
                            display: "flex",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          <Star size={10} color="var(--amber)" />
                          <span>Pinned</span>
                        </div>
                        {pinnedItems.map((b) => (
                          <div
                            key={`pin-${b.name}`}
                            className="tb-dropdown-item"
                            style={{
                              justifyContent: "space-between",
                              padding: "5px 8px",
                              cursor: "pointer",
                            }}
                            onClick={() => {
                              setBranchMenuOpen(false);
                              if (!b.isCurrent) onCheckoutBranch(b.name, false);
                            }}
                          >
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                minWidth: 0,
                                overflow: "hidden",
                              }}
                            >
                              {b.isCurrent ? (
                                <Check size={12} color="var(--green)" style={{ flexShrink: 0 }} />
                              ) : (
                                <GitBranch size={12} color="var(--text-muted)" style={{ flexShrink: 0 }} />
                              )}
                              <span
                                style={{
                                  fontFamily: "var(--font-mono)",
                                  fontSize: 11.5,
                                  fontWeight: b.isCurrent ? 700 : 500,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                                title={b.name}
                              >
                                {b.name}
                              </span>
                            </span>
                            <button
                              type="button"
                              className="btn btn-xs btn-icon"
                              style={{ border: "none", background: "transparent" }}
                              title="Unpin branch"
                              onClick={(e) => {
                                e.stopPropagation();
                                togglePinBranch(b.name);
                              }}
                            >
                              <Star size={11} color="var(--amber)" fill="var(--amber)" />
                            </button>
                          </div>
                        ))}
                      </>
                    )}

                    {recentItems.length > 0 && (
                      <>
                        <div
                          style={{
                            padding: "6px 8px 2px",
                            fontSize: 10,
                            fontWeight: 700,
                            textTransform: "uppercase",
                            color: "var(--text-muted)",
                            display: "flex",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          <Clock size={10} />
                          <span>Recent</span>
                        </div>
                        {recentItems.map((b) => (
                          <div
                            key={`rec-${b.name}`}
                            className="tb-dropdown-item"
                            style={{
                              justifyContent: "space-between",
                              padding: "5px 8px",
                              cursor: "pointer",
                            }}
                            onClick={() => {
                              setBranchMenuOpen(false);
                              if (!b.isCurrent) onCheckoutBranch(b.name, false);
                            }}
                          >
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                minWidth: 0,
                                overflow: "hidden",
                              }}
                            >
                              {b.isCurrent ? (
                                <Check size={12} color="var(--green)" style={{ flexShrink: 0 }} />
                              ) : (
                                <GitBranch size={12} color="var(--text-muted)" style={{ flexShrink: 0 }} />
                              )}
                              <span
                                style={{
                                  fontFamily: "var(--font-mono)",
                                  fontSize: 11.5,
                                  fontWeight: b.isCurrent ? 700 : 500,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                                title={b.name}
                              >
                                {b.name}
                              </span>
                            </span>
                            <button
                              type="button"
                              className="btn btn-xs btn-icon"
                              style={{ border: "none", background: "transparent", opacity: 0.65 }}
                              title="Pin branch"
                              onClick={(e) => {
                                e.stopPropagation();
                                togglePinBranch(b.name);
                              }}
                            >
                              <Star size={11} />
                            </button>
                          </div>
                        ))}
                      </>
                    )}

                    {otherLocalItems.length > 0 && (
                      <>
                        <div
                          style={{
                            padding: "6px 8px 2px",
                            fontSize: 10,
                            fontWeight: 700,
                            textTransform: "uppercase",
                            color: "var(--text-muted)",
                          }}
                        >
                          Local Branches ({localBranchSet.size})
                        </div>
                        {otherLocalItems.map((b) => (
                          <div
                            key={`loc-${b.name}`}
                            className="tb-dropdown-item"
                            style={{
                              justifyContent: "space-between",
                              padding: "5px 8px",
                              cursor: "pointer",
                            }}
                            onClick={() => {
                              setBranchMenuOpen(false);
                              if (!b.isCurrent) onCheckoutBranch(b.name, false);
                            }}
                          >
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                minWidth: 0,
                                overflow: "hidden",
                              }}
                            >
                              <GitBranch size={12} color="var(--text-muted)" style={{ flexShrink: 0 }} />
                              <span
                                style={{
                                  fontFamily: "var(--font-mono)",
                                  fontSize: 11.5,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                                title={b.name}
                              >
                                {b.name}
                              </span>
                            </span>
                            <button
                              type="button"
                              className="btn btn-xs btn-icon"
                              style={{ border: "none", background: "transparent", opacity: 0.55 }}
                              title="Pin branch"
                              onClick={(e) => {
                                e.stopPropagation();
                                togglePinBranch(b.name);
                              }}
                            >
                              <Star size={11} />
                            </button>
                          </div>
                        ))}
                      </>
                    )}

                    {matchingRemoteItems.length > 0 && (
                      <>
                        <div
                          style={{
                            padding: "6px 8px 2px",
                            fontSize: 10,
                            fontWeight: 700,
                            textTransform: "uppercase",
                            color: "var(--text-muted)",
                          }}
                        >
                          Remote Branches
                        </div>
                        {matchingRemoteItems.map((b) => (
                          <div
                            key={`rem-${b.name}`}
                            className="tb-dropdown-item"
                            style={{ padding: "5px 8px", cursor: "pointer" }}
                            onClick={() => {
                              setBranchMenuOpen(false);
                              onCheckoutBranch(b.name, true);
                            }}
                          >
                            <GitBranch size={12} color="var(--purple)" style={{ flexShrink: 0 }} />
                            <span
                              style={{
                                fontFamily: "var(--font-mono)",
                                fontSize: 11.5,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                              title={b.name}
                            >
                              {b.name}
                            </span>
                          </div>
                        ))}
                      </>
                    )}

                    {pinnedItems.length === 0 &&
                      recentItems.length === 0 &&
                      otherLocalItems.length === 0 &&
                      matchingRemoteItems.length === 0 && (
                        <div
                          style={{
                            padding: 12,
                            textAlign: "center",
                            fontSize: 11.5,
                            color: "var(--text-muted)",
                          }}
                        >
                          No matching branches.
                        </div>
                      )}
                  </div>

                  <div
                    style={{
                      padding: 5,
                      borderTop: "1px solid var(--border)",
                      background: "var(--bg-panel)",
                    }}
                  >
                    <button
                      type="button"
                      className="tb-dropdown-item"
                      style={{ width: "100%", padding: "5px 8px" }}
                      onClick={() => {
                        setBranchMenuOpen(false);
                        onOpenBranchModal();
                      }}
                    >
                      <Plus size={12} color="var(--accent)" />
                      <span style={{ fontWeight: 600 }}>Create New Branch…</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeRepo && <span className="toolbar-divider" />}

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
