import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, FolderGit2, FolderOpen, GitFork } from "lucide-react";
import {
  BranchNoteModal,
  CloneOrInitModal,
  CommandPaletteModal,
  CreateBranchModal,
  CreateStashModal,
  CreateTagModal,
  PullModal,
  PushModal,
  RepoSettingsModal,
  type PaletteAction,
} from "./components/ActionModals";
import { CommitGraphCanvas } from "./components/CommitGraphCanvas";
import { DiffViewer, type DiffDisplayMode } from "./components/DiffViewer";
import {
  extractAuthFailureInfo,
  GitAuthModal,
  type GitAuthFailureInfo,
} from "./components/GitAuthModal";
import { GitConsoleDrawer } from "./components/GitConsoleDrawer";
import { SkeletonDetail } from "./components/LoadingSkeleton";
import { Sidebar } from "./components/Sidebar";
import { StashInspectorPane } from "./components/StashInspectorPane";
import {
  ToastStack,
  type ToastAction,
  type ToastItem,
} from "./components/ToastStack";
import { TopToolbar, type WorkspaceViewMode } from "./components/TopToolbar";
import {
  WorkingCopyPane,
  type SelectedDiffTarget,
} from "./components/WorkingCopyPane";
import { APP_VERSION, usePreferences } from "./lib/i18n";
import { gitApi } from "./lib/ipc";

const BlameModal = React.lazy(() =>
  import("./components/BlameModal").then((m) => ({ default: m.BlameModal }))
);
const CompareRefsModal = React.lazy(() =>
  import("./components/CompareRefsModal").then((m) => ({
    default: m.CompareRefsModal,
  }))
);
const ConflictResolverModal = React.lazy(() =>
  import("./components/ConflictResolverModal").then((m) => ({
    default: m.ConflictResolverModal,
  }))
);
const GitFlowModal = React.lazy(() =>
  import("./components/GitFlowModal").then((m) => ({ default: m.GitFlowModal }))
);
const InteractiveRebaseModal = React.lazy(() =>
  import("./components/InteractiveRebaseModal").then((m) => ({
    default: m.InteractiveRebaseModal,
  }))
);
const PipelinesPane = React.lazy(() =>
  import("./components/PipelinesPane").then((m) => ({
    default: m.PipelinesPane,
  }))
);
const PullRequestsPane = React.lazy(() =>
  import("./components/PullRequestsPane").then((m) => ({
    default: m.PullRequestsPane,
  }))
);
const ReflogModal = React.lazy(() =>
  import("./components/ReflogModal").then((m) => ({ default: m.ReflogModal }))
);
const WorktreeLfsModal = React.lazy(() =>
  import("./components/WorktreeLfsModal").then((m) => ({
    default: m.WorktreeLfsModal,
  }))
);
import type {
  AppUpdateInfo,
  BlameLine,
  CommandLogEntry,
  CommitGraphRow,
  ConflictFileDetails,
  ConflictResolution,
  FileDiff,
  GitEnvironment,
  GraphQueryOptions,
  RebaseCommitEntry,
  RebaseStepInput,
  RepositorySummary,
  RepoStatusSnapshot,
  ResetMode,
  StashItem,
  WorkingFileChange,
} from "./types/git";

const STORAGE_RECENT_REPOS = "gitspace.recentRepos";
const STORAGE_SESSION = "gitspace.session.v1";
const STORAGE_VIEW_MODE = "gitspace.viewMode";
const STORAGE_DIFF_MODE = "gitspace.diffMode";
const STORAGE_SIDEBAR_WIDTH = "gitspace.sidebarWidth";
const STORAGE_SMART_SPLIT = "gitspace.smartSplitPct";
const STORAGE_SMART_STAGE_WIDTH = "gitspace.smartStageWidth";
const GRAPH_PAGE_SIZE = 300;

interface SavedWorkspaceSession {
  openPaths: string[];
  activePath: string | null;
}

function loadSavedSession(): SavedWorkspaceSession {
  try {
    const raw = localStorage.getItem(STORAGE_SESSION);
    if (!raw) return { openPaths: [], activePath: null };
    const parsed = JSON.parse(raw) as Partial<SavedWorkspaceSession>;
    const openPaths = Array.isArray(parsed.openPaths)
      ? parsed.openPaths.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : [];
    const activePath =
      typeof parsed.activePath === "string" && openPaths.includes(parsed.activePath)
        ? parsed.activePath
        : openPaths[0] ?? null;
    return { openPaths, activePath };
  } catch {
    return { openPaths: [], activePath: null };
  }
}

function saveWorkspaceSession(openPaths: string[], activePath: string | null) {
  try {
    localStorage.setItem(
      STORAGE_SESSION,
      JSON.stringify({ openPaths, activePath })
    );
  } catch {
    // Ignore storage errors
  }
}

function loadRecentRepos(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_RECENT_REPOS);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

function saveRecentRepos(paths: string[]) {
  try {
    localStorage.setItem(
      STORAGE_RECENT_REPOS,
      JSON.stringify(paths.slice(0, 20))
    );
  } catch {
    // Ignore
  }
}

type ActiveModal =
  | null
  | { kind: "clone-init" }
  | { kind: "branch"; startPoint: string | null }
  | { kind: "branch-note"; branchName: string; initialNote: string | null }
  | { kind: "tag"; targetOid: string | null }
  | { kind: "stash" }
  | { kind: "pull" }
  | { kind: "push" }
  | { kind: "settings" }
  | { kind: "worktree-lfs" }
  | { kind: "reflog" }
  | { kind: "gitflow" }
  | { kind: "compare"; baseRef: string | null; targetRef: string | null }
  | { kind: "palette" }
  | { kind: "conflict"; details: ConflictFileDetails }
  | { kind: "blame"; filePath: string; lines: BlameLine[] }
  | { kind: "irebase"; baseOid: string; commits: RebaseCommitEntry[] };

export const App: React.FC = () => {
  const { t, toggleTheme } = usePreferences();
  const [gitEnv, setGitEnv] = useState<GitEnvironment | null>(null);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [recentRepos, setRecentRepos] = useState<string[]>(() =>
    loadRecentRepos()
  );
  const [activeRepoPath, setActiveRepoPath] = useState<string | null>(null);
  const sessionRestoredRef = useRef(false);
  const [restoringSession, setRestoringSession] = useState<boolean>(
    () => loadSavedSession().openPaths.length > 0
  );

  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem(STORAGE_SIDEBAR_WIDTH));
    return saved >= 190 && saved <= 440 ? saved : 248;
  });
  const isResizingSidebar = useRef(false);

  const [smartSplitPct, setSmartSplitPct] = useState<number>(() => {
    const saved = Number(localStorage.getItem(STORAGE_SMART_SPLIT));
    return saved >= 20 && saved <= 80 ? saved : 46;
  });
  const smartRightColRef = useRef<HTMLDivElement | null>(null);

  const [smartStageWidth, setSmartStageWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem(STORAGE_SMART_STAGE_WIDTH));
    return saved >= 240 && saved <= 700 ? saved : 340;
  });
  const smartStageWidthRef = useRef(smartStageWidth);
  smartStageWidthRef.current = smartStageWidth;

  const handleStartResizeSmartStage = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = smartStageWidthRef.current;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onMove = (ev: MouseEvent) => {
      const next = Math.max(240, Math.min(700, startWidth + (ev.clientX - startX)));
      setSmartStageWidth(next);
    };

    const onUp = () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      try {
        localStorage.setItem(
          STORAGE_SMART_STAGE_WIDTH,
          String(smartStageWidthRef.current)
        );
      } catch {
        // Ignore
      }
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startSmartSplitResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = smartRightColRef.current;
    if (!container) return;
    const onMove = (moveEvent: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.height <= 0) return;
      const pct = Math.max(
        20,
        Math.min(80, ((moveEvent.clientY - rect.top) / rect.height) * 100)
      );
      setSmartSplitPct(pct);
      localStorage.setItem(STORAGE_SMART_SPLIT, String(Math.round(pct)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const [viewMode, setViewMode] = useState<WorkspaceViewMode>(() => {
    const saved = localStorage.getItem(STORAGE_VIEW_MODE);
    return saved === "history" ||
      saved === "smart-unified" ||
      saved === "pull-requests" ||
      saved === "pipelines"
      ? saved
      : "working-copy";
  });

  const [diffDisplayMode, setDiffDisplayMode] = useState<DiffDisplayMode>(
    () => {
      return localStorage.getItem(STORAGE_DIFF_MODE) === "split"
        ? "split"
        : "unified";
    }
  );

  const [commitsByRepo, setCommitsByRepo] = useState<
    Record<string, CommitGraphRow[]>
  >({});
  const [graphLimitByRepo, setGraphLimitByRepo] = useState<
    Record<string, number>
  >({});
  const [graphQueryByRepo, setGraphQueryByRepo] = useState<
    Record<string, GraphQueryOptions>
  >({});

  const [selectedFile, setSelectedFile] = useState<SelectedDiffTarget | null>(
    null
  );
  const [currentDiff, setCurrentDiff] = useState<FileDiff | null>(null);
  const [smartCommitDiff, setSmartCommitDiff] = useState<FileDiff | null>(null);

  const [inspectedStash, setInspectedStash] = useState<StashItem | null>(null);
  const [stashDiffs, setStashDiffs] = useState<FileDiff[]>([]);

  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [authPrompt, setAuthPrompt] = useState<{
    info: GitAuthFailureInfo;
    errorMessage: string;
    repoPath: string | null;
    retryTask: () => Promise<void>;
  } | null>(null);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [commandLog, setCommandLog] = useState<CommandLogEntry[]>([]);

  const [isBusy, setIsBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(1);

  const activeRepo =
    repositories.find((r) => r.rootPath === activeRepoPath) ?? null;
  const activeQuery =
    (activeRepoPath ? graphQueryByRepo[activeRepoPath] : undefined) ?? {};
  const activeCommits =
    (activeRepoPath ? commitsByRepo[activeRepoPath] : undefined) ?? [];
  const activeLimit =
    (activeRepoPath ? graphLimitByRepo[activeRepoPath] : undefined) ??
    GRAPH_PAGE_SIZE;

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (
      kind: ToastItem["kind"],
      message: string,
      actions?: ToastAction[]
    ) => {
      const id = toastIdRef.current++;
      setToasts((prev) => [...prev.slice(-3), { id, kind, message, actions }]);
    },
    []
  );

  const showToast = useCallback(
    (msg: string, actions?: ToastAction[]) => {
      pushToast("success", msg, actions);
    },
    [pushToast]
  );

  const setErrorBanner = useCallback(
    (msg: string | null) => {
      if (!msg) return;
      const actions: ToastAction[] = [];
      if (activeRepoPath && msg.includes("index.lock")) {
        const repoPathForLock = activeRepoPath;
        actions.push({
          label: "Remove Stale index.lock",
          variant: "danger",
          onClick: () => {
            void gitApi.clearIndexLock(repoPathForLock).then((removed) => {
              pushToast(
                "success",
                removed
                  ? "Removed stale .git/index.lock."
                  : "No .git/index.lock file found."
              );
            });
          },
        });
      }
      pushToast("error", msg, actions);
    },
    [activeRepoPath, pushToast]
  );

  const refreshCommandLog = useCallback(async () => {
    try {
      const entries = await gitApi.getCommandLog();
      setCommandLog(entries);
    } catch {
      // Ignore
    }
  }, []);

  const recordRecentRepo = useCallback((rootPath: string) => {
    setRecentRepos((prev) => {
      const next = [rootPath, ...prev.filter((p) => p !== rootPath)].slice(
        0,
        20
      );
      saveRecentRepos(next);
      return next;
    });
  }, []);

  const upsertRepositorySummary = useCallback((summary: RepositorySummary) => {
    setRepositories((prev) => {
      const exists = prev.some((r) => r.rootPath === summary.rootPath);
      return exists
        ? prev.map((r) => (r.rootPath === summary.rootPath ? summary : r))
        : [...prev, summary];
    });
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

  const inFlightRefreshRef = useRef<Record<string, boolean>>({});
  const lastFullRefreshAtRef = useRef<Record<string, number>>({});

  const refreshRepo = useCallback(
    async (
      repoPath: string,
      customQuery?: GraphQueryOptions,
      customLimit?: number
    ) => {
      if (inFlightRefreshRef.current[repoPath]) return;
      inFlightRefreshRef.current[repoPath] = true;
      try {
        const limit =
          customLimit ?? graphLimitByRepo[repoPath] ?? GRAPH_PAGE_SIZE;
        const q: GraphQueryOptions = {
          ...(customQuery ?? graphQueryByRepo[repoPath] ?? {}),
          limit,
        };
        const [summary, graph] = await Promise.all([
          gitApi.openRepository(repoPath),
          gitApi.getCommitGraph(repoPath, q),
        ]);
        lastFullRefreshAtRef.current[repoPath] = Date.now();
        upsertRepositorySummary(summary);
        setCommitsByRepo((prev) => ({ ...prev, [summary.rootPath]: graph }));
        recordRecentRepo(summary.rootPath);
        if (consoleOpen) {
          void refreshCommandLog();
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : String(err));
      } finally {
        inFlightRefreshRef.current[repoPath] = false;
      }
    },
    [
      consoleOpen,
      graphLimitByRepo,
      graphQueryByRepo,
      recordRecentRepo,
      refreshCommandLog,
      upsertRepositorySummary,
      setErrorBanner,
    ]
  );

  const refreshStatusOnly = useCallback(
    async (repoPath: string) => {
      if (inFlightRefreshRef.current[repoPath]) return;
      try {
        const snap = await gitApi.getRepoStatus(repoPath);
        updateRepoStatus(repoPath, snap);
      } catch {
        // Ignore transient status poll errors during external writes
      }
    },
    [updateRepoStatus]
  );

  // Startup initialization + background GitHub Release update check
  useEffect(() => {
    void (async () => {
      try {
        const env = await gitApi.getGitEnvironment();
        setGitEnv(env);
        void gitApi
          .checkLatestUpdate(APP_VERSION, env.platform)
          .then((upd) => {
            if (upd) setUpdateInfo(upd);
          });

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

  // Drag-resizable Sidebar handler
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!isResizingSidebar.current) return;
      const clamped = Math.min(440, Math.max(190, e.clientX));
      setSidebarWidth(clamped);
    };
    const onMouseUp = () => {
      if (isResizingSidebar.current) {
        isResizingSidebar.current = false;
        try {
          localStorage.setItem(STORAGE_SIDEBAR_WIDTH, String(sidebarWidth));
        } catch {
          // Ignore
        }
      }
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [sidebarWidth]);

  useEffect(() => {
    if (viewMode !== "stash") {
      try {
        localStorage.setItem(STORAGE_VIEW_MODE, viewMode);
      } catch {
        // Ignore
      }
    }
  }, [viewMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_DIFF_MODE, diffDisplayMode);
    } catch {
      // Ignore
    }
  }, [diffDisplayMode]);

  // Restore previously open repository tabs on startup (active tab first for instant launch)
  useEffect(() => {
    let cancelled = false;
    const saved = loadSavedSession();
    if (saved.openPaths.length === 0) {
      sessionRestoredRef.current = true;
      setRestoringSession(false);
      return;
    }

    void (async () => {
      try {
        const primaryPath = saved.activePath ?? saved.openPaths[0];
        const otherPaths = saved.openPaths.filter((p) => p !== primaryPath);

        // 1. Open active tab first so UI is immediately interactive
        try {
          const [summary, graph] = await Promise.all([
            gitApi.openRepository(primaryPath),
            gitApi.getCommitGraph(primaryPath, { limit: GRAPH_PAGE_SIZE }),
          ]);
          if (!cancelled) {
            upsertRepositorySummary(summary);
            setCommitsByRepo((prev) => ({ ...prev, [summary.rootPath]: graph }));
            setGraphLimitByRepo((prev) => ({
              ...prev,
              [summary.rootPath]: GRAPH_PAGE_SIZE,
            }));
            setActiveRepoPath(summary.rootPath);
            recordRecentRepo(summary.rootPath);
          }
        } catch {
          // Primary folder may have been deleted or moved; continue with others
        } finally {
          if (!cancelled) {
            setRestoringSession(false);
          }
        }

        // 2. Restore remaining open tabs silently in the background
        if (!cancelled && otherPaths.length > 0) {
          const results = await Promise.allSettled(
            otherPaths.map(async (p) => {
              const [summary, graph] = await Promise.all([
                gitApi.openRepository(p),
                gitApi.getCommitGraph(p, { limit: GRAPH_PAGE_SIZE }),
              ]);
              return { summary, graph };
            })
          );
          if (!cancelled) {
            for (const res of results) {
              if (res.status === "fulfilled") {
                const { summary, graph } = res.value;
                upsertRepositorySummary(summary);
                setCommitsByRepo((prev) => ({
                  ...prev,
                  [summary.rootPath]: graph,
                }));
                setGraphLimitByRepo((prev) => ({
                  ...prev,
                  [summary.rootPath]: GRAPH_PAGE_SIZE,
                }));
                setActiveRepoPath((cur) => cur ?? summary.rootPath);
                recordRecentRepo(summary.rootPath);
              }
            }
          }
        }
      } finally {
        if (!cancelled) {
          sessionRestoredRef.current = true;
          setRestoringSession(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [upsertRepositorySummary, recordRecentRepo]);

  // Persist open repository tabs & active tab whenever they change
  useEffect(() => {
    if (!sessionRestoredRef.current) return;
    saveWorkspaceSession(
      repositories.map((r) => r.rootPath),
      activeRepoPath
    );
  }, [repositories, activeRepoPath]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        setActiveModal({ kind: "palette" });
      } else if (e.key.toLowerCase() === "r" && activeRepoPath) {
        e.preventDefault();
        void refreshRepo(activeRepoPath);
      } else if (e.key === "1") {
        e.preventDefault();
        setViewMode("working-copy");
      } else if (e.key === "2") {
        e.preventDefault();
        setViewMode("history");
      } else if (e.key === "3") {
        e.preventDefault();
        setViewMode("smart-unified");
      } else if (e.key === "4") {
        e.preventDefault();
        setViewMode("pull-requests");
      } else if (e.key === "5") {
        e.preventDefault();
        setViewMode("pipelines");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeRepoPath, refreshRepo]);

  const repoChangedHandlerRef = useRef<
    (evt: { repoPath: string; gitMetadataChanged: boolean; workingTreeChanged: boolean }) => void
  >(() => {});

  useEffect(() => {
    repoChangedHandlerRef.current = (evt) => {
      const sinceLast = Date.now() - (lastFullRefreshAtRef.current[evt.repoPath] ?? 0);
      if (!evt.gitMetadataChanged && evt.workingTreeChanged) {
        // Fast path: only a working-tree file was edited — run 1 `git status` instead of 10 git commands
        void refreshStatusOnly(evt.repoPath);
      } else if (sinceLast > 650) {
        // Coalesce watcher echoes right after our own full refresh
        void refreshRepo(evt.repoPath);
      }
    };
  }, [refreshRepo, refreshStatusOnly]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void gitApi
      .onRepoChanged((evt) => {
        repoChangedHandlerRef.current(evt);
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
    };
  }, []);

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
        setSmartCommitDiff(null);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : String(err));
      }
    })();
  }, [activeRepo, selectedFile]);

  const runAction = async (
    task: () => Promise<void>,
    label: string = "Working…"
  ) => {
    try {
      setIsBusy(true);
      setBusyLabel(label);
      setErrorBanner(null);
      await task();
      if (consoleOpen) {
        void refreshCommandLog();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const fallbackUrl =
        activeRepo?.remotes?.[0]?.fetchUrl ||
        activeRepo?.remotes?.[0]?.pushUrl ||
        null;
      const authInfo = extractAuthFailureInfo(message, fallbackUrl);
      if (authInfo) {
        setAuthPrompt({
          info: authInfo,
          errorMessage: message,
          repoPath: activeRepo?.rootPath ?? null,
          retryTask: () => runAction(task, label),
        });
      } else {
        setErrorBanner(message);
      }
      if (consoleOpen) {
        void refreshCommandLog();
      }
    } finally {
      setIsBusy(false);
      setBusyLabel(null);
    }
  };

  const openRepoByPath = async (path: string) => {
    await runAction(async () => {
      const summary = await gitApi.openRepository(path);
      const graph = await gitApi.getCommitGraph(summary.rootPath, {
        limit: GRAPH_PAGE_SIZE,
      });
      upsertRepositorySummary(summary);
      setCommitsByRepo((prev) => ({ ...prev, [summary.rootPath]: graph }));
      setGraphLimitByRepo((prev) => ({
        ...prev,
        [summary.rootPath]: GRAPH_PAGE_SIZE,
      }));
      setActiveRepoPath(summary.rootPath);
      setSelectedFile(null);
      recordRecentRepo(summary.rootPath);
    });
  };

  const handleOpenRepoDialog = async () => {
    const picked = await gitApi.pickDirectory("Select Local Git Repository");
    if (!picked) return;
    await openRepoByPath(picked);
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

  const handleOpenBlame = (filePath: string) => {
    if (!activeRepo) return;
    void runAction(async () => {
      const lines = await gitApi.getFileBlame(activeRepo.rootPath, filePath);
      setActiveModal({ kind: "blame", filePath, lines });
    });
  };

  const handleOpenFileHistory = (filePath: string) => {
    if (!activeRepo) return;
    const nextQ: GraphQueryOptions = {
      ...activeQuery,
      filePath,
    };
    setGraphQueryByRepo((p) => ({ ...p, [activeRepo.rootPath]: nextQ }));
    setViewMode("history");
    void refreshRepo(activeRepo.rootPath, nextQ);
  };

  const handleOpenConflictResolver = (filePath: string) => {
    if (!activeRepo) return;
    void runAction(async () => {
      const details = await gitApi.getConflictDetails(
        activeRepo.rootPath,
        filePath
      );
      setActiveModal({ kind: "conflict", details });
    });
  };

  const handleOpenInteractiveRebase = (baseOid: string) => {
    if (!activeRepo) return;
    void runAction(async () => {
      const commits = await gitApi.listRebaseCommits(
        activeRepo.rootPath,
        baseOid
      );
      setActiveModal({ kind: "irebase", baseOid, commits });
    });
  };

  const handleAddGitignore = (pattern: string) => {
    if (!activeRepo) return;
    void runAction(async () => {
      const next = await gitApi.addGitignoreRule(activeRepo.rootPath, pattern);
      updateRepoStatus(activeRepo.rootPath, next);
      showToast(`Added '${pattern}' to .gitignore`);
    });
  };

  const handleLoadMoreCommits = () => {
    if (!activeRepo) return;
    const nextLimit = activeLimit + GRAPH_PAGE_SIZE;
    setGraphLimitByRepo((p) => ({ ...p, [activeRepo.rootPath]: nextLimit }));
    void refreshRepo(activeRepo.rootPath, activeQuery, nextLimit);
  };

  const paletteActions: PaletteAction[] = useMemo(() => {
    const list: PaletteAction[] = [
      {
        id: "open",
        label: "Open Local Repository…",
        run: () => void handleOpenRepoDialog(),
      },
      {
        id: "clone",
        label: "Clone / Initialize Repository…",
        run: () => setActiveModal({ kind: "clone-init" }),
      },
      {
        id: "view-wc",
        label: "Switch to Working Copy View",
        shortcut: "⌘1",
        run: () => setViewMode("working-copy"),
      },
      {
        id: "view-hist",
        label: "Switch to Log / Commit Graph View",
        shortcut: "⌘2",
        run: () => setViewMode("history"),
      },
      {
        id: "view-smart",
        label: "Switch to SmartGit All-in-One Layout",
        shortcut: "⌘3",
        run: () => setViewMode("smart-unified"),
      },
      {
        id: "view-prs",
        label: "Open GitHub / GitLab Pull Requests & Review",
        shortcut: "⌘4",
        run: () => setViewMode("pull-requests"),
      },
      {
        id: "view-pipelines",
        label: "Open GitHub Actions / GitLab CI Pipelines",
        shortcut: "⌘5",
        run: () => setViewMode("pipelines"),
      },
      {
        id: "diff-toggle",
        label: `Switch Diff Mode to ${
          diffDisplayMode === "unified" ? "Side-by-Side Split" : "Unified"
        }`,
        run: () =>
          setDiffDisplayMode((m) => (m === "unified" ? "split" : "unified")),
      },
      {
        id: "theme-toggle",
        label: "Toggle Dark / Light Theme",
        run: toggleTheme,
      },
      {
        id: "console-toggle",
        label: "Toggle Git Command Output Log",
        run: () => {
          setConsoleOpen((prev) => {
            const next = !prev;
            if (next) void refreshCommandLog();
            return next;
          });
        },
      },
    ];

    if (activeRepo) {
      list.push(
        {
          id: "refresh",
          label: "Refresh Repository Status",
          shortcut: "⌘R",
          run: () => void refreshRepo(activeRepo.rootPath),
        },
        {
          id: "open-editor",
          label: "Open Repository in VS Code / Cursor",
          run: () => void gitApi.openInEditor(activeRepo.rootPath),
        },
        {
          id: "open-term",
          label: "Open Repository in Terminal",
          run: () => void gitApi.openInTerminal(activeRepo.rootPath),
        },
        {
          id: "open-finder",
          label: "Reveal Repository in Finder / Explorer",
          run: () => void gitApi.revealInFinder(activeRepo.rootPath),
        },
        {
          id: "wt-lfs",
          label: "Manage Git Worktrees & Git LFS…",
          run: () => setActiveModal({ kind: "worktree-lfs" }),
        },
        {
          id: "reflog",
          label: "Open Git Reflog & Recovery…",
          run: () => setActiveModal({ kind: "reflog" }),
        },
        {
          id: "gitflow",
          label: "Open Git Flow (Feature / Release / Hotfix)…",
          run: () => setActiveModal({ kind: "gitflow" }),
        },
        {
          id: "compare-refs",
          label: "Compare Two Branches / Commits…",
          run: () =>
            setActiveModal({
              kind: "compare",
              baseRef: null,
              targetRef: activeRepo.status.branch.head || "HEAD",
            }),
        },
        {
          id: "undo-commit",
          label: "Undo Last Commit (Soft Reset — Keep Staged)",
          run: () => {
            if (
              !window.confirm(
                "Undo the last commit (git reset --soft HEAD~1)? All changes will remain staged."
              )
            ) {
              return;
            }
            void runAction(async () => {
              await gitApi.undoLastCommit(activeRepo.rootPath);
              await refreshRepo(activeRepo.rootPath);
              showToast("Undid last commit (changes kept staged).");
            }, "Undoing last commit…");
          },
        },
        {
          id: "fetch",
          label: "Fetch All Remotes (--prune)",
          run: () =>
            void runAction(async () => {
              await gitApi.fetchRemote(activeRepo.rootPath, null, true);
              await refreshRepo(activeRepo.rootPath);
              showToast("Fetched all remotes.");
            }),
        },
        {
          id: "pull",
          label: "Pull from Remote…",
          run: () => setActiveModal({ kind: "pull" }),
        },
        {
          id: "push",
          label: "Push to Remote…",
          run: () => setActiveModal({ kind: "push" }),
        },
        {
          id: "branch",
          label: "Create New Branch…",
          run: () => setActiveModal({ kind: "branch", startPoint: null }),
        },
        {
          id: "tag",
          label: "Create New Tag…",
          run: () => setActiveModal({ kind: "tag", targetOid: null }),
        },
        {
          id: "stash",
          label: "Stash Working Tree Changes…",
          run: () => setActiveModal({ kind: "stash" }),
        },
        {
          id: "settings",
          label: "Repository Remotes & Git Identity…",
          run: () => setActiveModal({ kind: "settings" }),
        }
      );
    }
    return list;
  }, [
    activeRepo,
    diffDisplayMode,
    refreshCommandLog,
    refreshRepo,
    showToast,
    toggleTheme,
  ]);

  return (
    <div className="app-shell">
      <TopToolbar
        repositories={repositories}
        activeRepoPath={activeRepoPath}
        gitEnv={gitEnv}
        updateInfo={updateInfo}
        consoleOpen={consoleOpen}
        isBusy={isBusy}
        busyLabel={busyLabel}
        onSelectRepo={(path) => {
          setActiveRepoPath(path);
          setSelectedFile(null);
        }}
        onCloseRepo={(path) => void handleCloseRepo(path)}
        onOpenRepoDialog={() => void handleOpenRepoDialog()}
        onOpenCloneModal={() => setActiveModal({ kind: "clone-init" })}
        onRefresh={() =>
          activeRepo &&
          void runAction(
            () => refreshRepo(activeRepo.rootPath),
            "Refreshing repository…"
          )
        }
        onFetch={() => {
          if (!activeRepo) return;
          void runAction(
            async () => {
              await gitApi.fetchRemote(activeRepo.rootPath, null, true);
              await refreshRepo(activeRepo.rootPath);
              showToast("Fetched latest refs from all remotes.");
            },
            "Fetching remotes…"
          );
        }}
        onOpenPullModal={() => setActiveModal({ kind: "pull" })}
        onOpenPushModal={() => setActiveModal({ kind: "push" })}
        onOpenBranchModal={() =>
          setActiveModal({ kind: "branch", startPoint: null })
        }
        onOpenTagModal={() => setActiveModal({ kind: "tag", targetOid: null })}
        onOpenStashModal={() => setActiveModal({ kind: "stash" })}
        onOpenWorktreeLfsModal={() => setActiveModal({ kind: "worktree-lfs" })}
        onOpenReflogModal={() => setActiveModal({ kind: "reflog" })}
        onOpenGitFlowModal={() => setActiveModal({ kind: "gitflow" })}
        onOpenCompareModal={() =>
          setActiveModal({
            kind: "compare",
            baseRef: null,
            targetRef: activeRepo?.status.branch.head || "HEAD",
          })
        }
        onOpenInTerminal={() =>
          activeRepo && void gitApi.openInTerminal(activeRepo.rootPath)
        }
        onOpenInEditor={() =>
          activeRepo && void gitApi.openInEditor(activeRepo.rootPath)
        }
        onRevealInFinder={() =>
          activeRepo && void gitApi.revealInFinder(activeRepo.rootPath)
        }
        onDownloadUpdate={() => {
          if (!updateInfo) return;
          void gitApi.openExternalUrl(
            updateInfo.assetUrl ?? updateInfo.releaseUrl
          );
        }}
        onOpenSettingsModal={() => setActiveModal({ kind: "settings" })}
        onOpenCommandPalette={() => setActiveModal({ kind: "palette" })}
        onToggleConsole={() => {
          setConsoleOpen((prev) => {
            const next = !prev;
            if (next) void refreshCommandLog();
            return next;
          });
        }}
        onCheckoutBranch={(branchName, isRemote) => {
          if (!activeRepo) return;
          void runAction(async () => {
            await gitApi.checkoutRef(activeRepo.rootPath, branchName, isRemote);
            await refreshRepo(activeRepo.rootPath);
            showToast(`Switched to ${branchName}`);
          }, `Switching to ${branchName}…`);
        }}
      />

      <div className="global-progress-track">
        {isBusy && <div className="global-progress-bar" />}
      </div>

      {activeRepo && activeRepo.status.operationState !== "normal" && (
        <div className="op-banner">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <AlertTriangle size={14} />
            <span>
              <strong>
                {activeRepo.status.operationState.toUpperCase()}
              </strong>{" "}
              in progress on{" "}
              <strong>{activeRepo.status.branch.head}</strong>.
              {activeRepo.status.conflicted.length > 0
                ? ` Resolve ${activeRepo.status.conflicted.length} conflicted file(s) before continuing.`
                : " All conflicts resolved — ready to continue."}
            </span>
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className="btn btn-xs btn-success"
              disabled={isBusy || activeRepo.status.conflicted.length > 0}
              onClick={() =>
                void runAction(async () => {
                  await gitApi.continueOrAbortOperation(
                    activeRepo.rootPath,
                    false
                  );
                  await refreshRepo(activeRepo.rootPath);
                  showToast("Operation completed.");
                })
              }
            >
              Continue
            </button>
            <button
              type="button"
              className="btn btn-xs btn-danger"
              disabled={isBusy}
              onClick={() =>
                void runAction(async () => {
                  await gitApi.continueOrAbortOperation(
                    activeRepo.rootPath,
                    true
                  );
                  await refreshRepo(activeRepo.rootPath);
                  showToast("Operation aborted.");
                })
              }
            >
              Abort
            </button>
          </div>
        </div>
      )}

      {!activeRepo ? (
        <div className="empty-state" style={{ flex: 1 }}>
          <FolderGit2 size={46} color="var(--accent)" />
          <div
            style={{
              fontSize: 18,
              fontWeight: 700,
              color: "var(--text-primary)",
            }}
          >
            Git Space v{APP_VERSION}
          </div>
          {restoringSession ? (
            <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
              Restoring your open repositories…
            </div>
          ) : (
            <>
              <div style={{ maxWidth: 490, lineHeight: 1.55 }}>
                {t.welcomeSubtitle}
              </div>

              <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleOpenRepoDialog()}
                >
                  <FolderOpen size={14} />
                  <span>{t.open}…</span>
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setActiveModal({ kind: "clone-init" })}
                >
                  <GitFork size={14} />
                  <span>{t.cloneInit}…</span>
                </button>
              </div>
            </>
          )}

          {recentRepos.length > 0 && (
            <div
              style={{
                marginTop: 18,
                width: "100%",
                maxWidth: 510,
                textAlign: "left",
                border: "1px solid var(--border)",
                borderRadius: 8,
                background: "var(--bg-panel)",
                padding: 10,
              }}
            >
              <div
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  color: "var(--text-muted)",
                  marginBottom: 6,
                }}
              >
                {t.recentRepos}
              </div>
              {recentRepos.map((path) => (
                <button
                  key={path}
                  type="button"
                  className="sidebar-item"
                  onClick={() => void openRepoByPath(path)}
                >
                  <span className="sidebar-item-left">
                    <FolderGit2 size={13} color="var(--accent)" />
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: 11.5,
                      }}
                    >
                      {path}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div
          style={{
            display: "flex",
            flex: 1,
            minHeight: 0,
          }}
        >
          {/* Resizable Left Sidebar */}
          <div
            style={{
              width: sidebarWidth,
              flexShrink: 0,
              display: "flex",
              borderRight: "1px solid var(--border)",
              minHeight: 0,
            }}
          >
            <Sidebar
              repo={activeRepo}
              viewMode={viewMode}
              selectedStashRef={inspectedStash?.reference ?? null}
              isBusy={isBusy}
              onChangeViewMode={setViewMode}
              onCheckoutBranch={(name, isRemote) =>
                void runAction(
                  async () => {
                    await gitApi.checkoutRef(
                      activeRepo.rootPath,
                      name,
                      isRemote
                    );
                    await refreshRepo(activeRepo.rootPath);
                    showToast(`Switched to ${name}`);
                  },
                  `Switching to ${name}…`
                )
              }
              onMergeBranch={(sourceBranch) => {
                if (
                  !window.confirm(
                    `Merge '${sourceBranch}' into '${activeRepo.status.branch.head}'?`
                  )
                ) {
                  return;
                }
                void runAction(
                  async () => {
                    await gitApi.mergeBranch(
                      activeRepo.rootPath,
                      sourceBranch,
                      false
                    );
                    await refreshRepo(activeRepo.rootPath);
                    showToast(`Merged ${sourceBranch}`);
                  },
                  `Merging ${sourceBranch}…`
                );
              }}
              onRebaseOnto={(upstream) => {
                if (
                  !window.confirm(
                    `Rebase '${activeRepo.status.branch.head}' onto '${upstream}'?`
                  )
                ) {
                  return;
                }
                void runAction(
                  async () => {
                    await gitApi.rebaseOnto(activeRepo.rootPath, upstream);
                    await refreshRepo(activeRepo.rootPath);
                    showToast(`Rebased onto ${upstream}`);
                  },
                  `Rebasing onto ${upstream}…`
                );
              }}
              onRenameBranch={(oldName) => {
                const newName = window.prompt(
                  `Rename branch '${oldName}' to:`,
                  oldName
                );
                if (!newName || newName.trim() === oldName) return;
                void runAction(async () => {
                  await gitApi.renameBranch(
                    activeRepo.rootPath,
                    oldName,
                    newName.trim()
                  );
                  await refreshRepo(activeRepo.rootPath);
                });
              }}
              onOpenBranchNote={(branch) =>
                setActiveModal({
                  kind: "branch-note",
                  branchName: branch.name,
                  initialNote: branch.note,
                })
              }
              onCompareBranch={(branchName) =>
                setActiveModal({
                  kind: "compare",
                  baseRef: branchName,
                  targetRef: activeRepo.status.branch.head || "HEAD",
                })
              }
              onDeleteBranch={(name) => {
                if (!window.confirm(`Delete local branch '${name}'?`)) return;
                void runAction(async () => {
                  try {
                    await gitApi.deleteBranch(activeRepo.rootPath, name, false);
                  } catch {
                    if (
                      window.confirm(
                        `Branch '${name}' is not fully merged. Force delete (-D)?`
                      )
                    ) {
                      await gitApi.deleteBranch(
                        activeRepo.rootPath,
                        name,
                        true
                      );
                    }
                  }
                  await refreshRepo(activeRepo.rootPath);
                });
              }}
              onOpenBranchModal={() =>
                setActiveModal({ kind: "branch", startPoint: null })
              }
              onOpenTagModal={() =>
                setActiveModal({ kind: "tag", targetOid: null })
              }
              onCheckoutTag={(tagName) =>
                void runAction(async () => {
                  await gitApi.checkoutRef(
                    activeRepo.rootPath,
                    tagName,
                    false
                  );
                  await refreshRepo(activeRepo.rootPath);
                })
              }
              onDeleteTag={(tagName) => {
                if (!window.confirm(`Delete tag '${tagName}'?`)) return;
                void runAction(async () => {
                  await gitApi.deleteTag(activeRepo.rootPath, tagName);
                  await refreshRepo(activeRepo.rootPath);
                });
              }}
              onOpenStashModal={() => setActiveModal({ kind: "stash" })}
              onInspectStash={(stash) => {
                setInspectedStash(stash);
                setViewMode("stash");
                void runAction(async () => {
                  const diffs = await gitApi.getStashDiff(
                    activeRepo.rootPath,
                    stash.reference
                  );
                  setStashDiffs(diffs);
                });
              }}
              onApplyStash={(stashRef, pop) =>
                void runAction(async () => {
                  await gitApi.applyStash(activeRepo.rootPath, stashRef, pop);
                  await refreshRepo(activeRepo.rootPath);
                  if (pop && inspectedStash?.reference === stashRef) {
                    setViewMode("working-copy");
                    setInspectedStash(null);
                  }
                  showToast(
                    pop ? `Popped ${stashRef}` : `Applied ${stashRef}`
                  );
                })
              }
              onDropStash={(stashRef) => {
                if (!window.confirm(`Drop '${stashRef}' permanently?`)) return;
                void runAction(async () => {
                  await gitApi.dropStash(activeRepo.rootPath, stashRef);
                  await refreshRepo(activeRepo.rootPath);
                  if (inspectedStash?.reference === stashRef) {
                    setViewMode("working-copy");
                    setInspectedStash(null);
                  }
                });
              }}
              onOpenSettingsModal={() => setActiveModal({ kind: "settings" })}
              onOpenWorktreeLfsModal={() =>
                setActiveModal({ kind: "worktree-lfs" })
              }
              onOpenWorktreePath={(wtPath) => void openRepoByPath(wtPath)}
              onUpdateSubmodules={() =>
                void runAction(async () => {
                  await gitApi.updateSubmodules(activeRepo.rootPath);
                  await refreshRepo(activeRepo.rootPath);
                  showToast("Submodules updated.");
                })
              }
            />
          </div>

          <div
            className="col-resizer"
            onMouseDown={() => {
              isResizingSidebar.current = true;
            }}
          />

          <main style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            {viewMode === "working-copy" && (
              <WorkingCopyPane
                repoPath={activeRepo.rootPath}
                status={activeRepo.status}
                selectedFile={selectedFile}
                currentDiff={currentDiff}
                diffDisplayMode={diffDisplayMode}
                isBusy={isBusy}
                onChangeDiffDisplayMode={setDiffDisplayMode}
                onSelectFile={setSelectedFile}
                onStageFiles={(paths) =>
                  void runAction(async () => {
                    const next = await gitApi.stageFiles(
                      activeRepo.rootPath,
                      paths
                    );
                    updateRepoStatus(activeRepo.rootPath, next);
                  })
                }
                onUnstageFiles={(paths) =>
                  void runAction(async () => {
                    const next = await gitApi.unstageFiles(
                      activeRepo.rootPath,
                      paths
                    );
                    updateRepoStatus(activeRepo.rootPath, next);
                  })
                }
                onDiscardFiles={(items: WorkingFileChange[]) => {
                  const label =
                    items.length === 1
                      ? `'${items[0].path}'`
                      : `${items.length} files`;
                  if (
                    !window.confirm(
                      `Permanently discard working tree changes in ${label}? This cannot be undone.`
                    )
                  ) {
                    return;
                  }
                  const tracked = items
                    .filter((i) => i.kind !== "untracked")
                    .map((i) => i.path);
                  const untracked = items
                    .filter((i) => i.kind === "untracked")
                    .map((i) => i.path);
                  void runAction(async () => {
                    const next = await gitApi.discardFiles(
                      activeRepo.rootPath,
                      tracked,
                      untracked
                    );
                    updateRepoStatus(activeRepo.rootPath, next);
                  });
                }}
                onAddGitignore={handleAddGitignore}
                onOpenInEditor={(relPath) =>
                  void gitApi.openInEditor(activeRepo.rootPath, relPath)
                }
                onRevealInFinder={(relPath) =>
                  void gitApi.revealInFinder(activeRepo.rootPath, relPath)
                }
                onResolveConflictFile={handleOpenConflictResolver}
                onOpenBlame={handleOpenBlame}
                onOpenFileHistory={handleOpenFileHistory}
                lastCommit={
                  activeCommits[0]
                    ? {
                        shortOid: activeCommits[0].shortOid,
                        subject: activeCommits[0].subject,
                      }
                    : null
                }
                onUndoLastCommit={async () => {
                  if (
                    !window.confirm(
                      "Undo last commit (git reset --soft HEAD~1)? Your changes will stay staged."
                    )
                  ) {
                    return null;
                  }
                  let restoredMsg: string | null = null;
                  await runAction(async () => {
                    restoredMsg = await gitApi.undoLastCommit(activeRepo.rootPath);
                    await refreshRepo(activeRepo.rootPath);
                    showToast("Undid last commit — changes kept staged.");
                  }, "Undoing last commit…");
                  return restoredMsg;
                }}
                onApplyHunkOrLines={(
                  hunkIdx,
                  lines,
                  unstage,
                  discardWorktree
                ) => {
                  if (!selectedFile) return;
                  void runAction(async () => {
                    const next = await gitApi.applyHunkOrLines(
                      activeRepo.rootPath,
                      selectedFile.path,
                      hunkIdx,
                      lines,
                      unstage,
                      discardWorktree
                    );
                    updateRepoStatus(activeRepo.rootPath, next);
                  });
                }}
                onCommit={async (message, amend, signoff, pushAfter) => {
                  await runAction(async () => {
                    const sha = await gitApi.createCommit(
                      activeRepo.rootPath,
                      message,
                      amend,
                      signoff
                    );
                    if (pushAfter) {
                      await gitApi.pushRemote(
                        activeRepo.rootPath,
                        null,
                        activeRepo.status.branch.head || null,
                        !activeRepo.status.branch.upstream,
                        false,
                        false
                      );
                      showToast(`Committed ${sha} and pushed to remote.`);
                    } else {
                      showToast(`Created commit ${sha}.`);
                    }
                    await refreshRepo(activeRepo.rootPath);
                  });
                }}
              />
            )}

            {viewMode === "history" && (
              <CommitGraphCanvas
                repoPath={activeRepo.rootPath}
                commits={activeCommits}
                branches={activeRepo.branches}
                query={activeQuery}
                diffDisplayMode={diffDisplayMode}
                isBusy={isBusy}
                hasMore={activeCommits.length >= activeLimit}
                onLoadMore={handleLoadMoreCommits}
                onChangeQuery={(nextQ) => {
                  setGraphQueryByRepo((p) => ({
                    ...p,
                    [activeRepo.rootPath]: nextQ,
                  }));
                  void refreshRepo(activeRepo.rootPath, nextQ);
                }}
                onChangeDiffDisplayMode={setDiffDisplayMode}
                onCheckoutCommit={(oid) => {
                  if (
                    !window.confirm(
                      `Checkout commit ${oid.slice(0, 7)} (detached HEAD)?`
                    )
                  ) {
                    return;
                  }
                  void runAction(async () => {
                    await gitApi.checkoutRef(activeRepo.rootPath, oid, false);
                    await refreshRepo(activeRepo.rootPath);
                  });
                }}
                onCreateBranchAtCommit={(oid) =>
                  setActiveModal({ kind: "branch", startPoint: oid })
                }
                onCreateTagAtCommit={(oid) =>
                  setActiveModal({ kind: "tag", targetOid: oid })
                }
                onCherryPickCommit={(oid) => {
                  if (
                    !window.confirm(
                      `Cherry-pick commit ${oid.slice(0, 7)} onto current branch?`
                    )
                  ) {
                    return;
                  }
                  void runAction(async () => {
                    await gitApi.cherryPickCommit(activeRepo.rootPath, oid);
                    await refreshRepo(activeRepo.rootPath);
                    showToast(`Cherry-picked ${oid.slice(0, 7)}`);
                  });
                }}
                onRevertCommit={(oid) => {
                  if (
                    !window.confirm(
                      `Create a new commit reverting ${oid.slice(0, 7)}?`
                    )
                  ) {
                    return;
                  }
                  void runAction(async () => {
                    await gitApi.revertCommit(activeRepo.rootPath, oid);
                    await refreshRepo(activeRepo.rootPath);
                    showToast(`Reverted ${oid.slice(0, 7)}`);
                  });
                }}
                onMergeCommit={(oid) =>
                  void runAction(async () => {
                    await gitApi.mergeBranch(activeRepo.rootPath, oid, false);
                    await refreshRepo(activeRepo.rootPath);
                  })
                }
                onRebaseOntoCommit={(oid) => {
                  if (
                    !window.confirm(
                      `Rebase current branch onto ${oid.slice(0, 7)}?`
                    )
                  ) {
                    return;
                  }
                  void runAction(async () => {
                    await gitApi.rebaseOnto(activeRepo.rootPath, oid);
                    await refreshRepo(activeRepo.rootPath);
                  });
                }}
                onInteractiveRebaseFromCommit={handleOpenInteractiveRebase}
                onResetToCommit={(oid: string, mode: ResetMode) => {
                  const warn =
                    mode === "hard"
                      ? `HARD RESET to ${oid.slice(
                          0,
                          7
                        )}? ALL uncommitted working tree & staged changes will be permanently lost!`
                      : `Reset HEAD (${mode}) to ${oid.slice(0, 7)}?`;
                  if (!window.confirm(warn)) return;
                  void runAction(async () => {
                    await gitApi.resetToCommit(activeRepo.rootPath, oid, mode);
                    await refreshRepo(activeRepo.rootPath);
                    showToast(`Reset (${mode}) to ${oid.slice(0, 7)}`);
                  });
                }}
                onOpenBlame={handleOpenBlame}
                onOpenFileHistory={handleOpenFileHistory}
                onOpenInEditor={(relPath) =>
                  void gitApi.openInEditor(activeRepo.rootPath, relPath)
                }
                onRevealInFinder={(relPath) =>
                  void gitApi.revealInFinder(activeRepo.rootPath, relPath)
                }
              />
            )}

            {viewMode === "smart-unified" && (
              <div
                className="smartgit-standard-grid"
                style={{ gridTemplateColumns: `${smartStageWidth}px 5px 1fr` }}
              >
                <div
                  style={{
                    minHeight: 0,
                    minWidth: 0,
                  }}
                >
                  <WorkingCopyPane
                    compactMode
                    repoPath={activeRepo.rootPath}
                    status={activeRepo.status}
                    selectedFile={selectedFile}
                    currentDiff={currentDiff}
                    diffDisplayMode={diffDisplayMode}
                    isBusy={isBusy}
                    onChangeDiffDisplayMode={setDiffDisplayMode}
                    onSelectFile={(target) => {
                      setSmartCommitDiff(null);
                      setSelectedFile(target);
                    }}
                    onStageFiles={(paths) =>
                      void runAction(async () => {
                        const next = await gitApi.stageFiles(
                          activeRepo.rootPath,
                          paths
                        );
                        updateRepoStatus(activeRepo.rootPath, next);
                      })
                    }
                    onUnstageFiles={(paths) =>
                      void runAction(async () => {
                        const next = await gitApi.unstageFiles(
                          activeRepo.rootPath,
                          paths
                        );
                        updateRepoStatus(activeRepo.rootPath, next);
                      })
                    }
                    onDiscardFiles={(items) => {
                      if (
                        !window.confirm(
                          `Discard changes in ${items.length} file(s)?`
                        )
                      ) {
                        return;
                      }
                      void runAction(async () => {
                        const next = await gitApi.discardFiles(
                          activeRepo.rootPath,
                          items
                            .filter((i) => i.kind !== "untracked")
                            .map((i) => i.path),
                          items
                            .filter((i) => i.kind === "untracked")
                            .map((i) => i.path)
                        );
                        updateRepoStatus(activeRepo.rootPath, next);
                      });
                    }}
                    onAddGitignore={handleAddGitignore}
                    onOpenInEditor={(relPath) =>
                      void gitApi.openInEditor(activeRepo.rootPath, relPath)
                    }
                    onRevealInFinder={(relPath) =>
                      void gitApi.revealInFinder(activeRepo.rootPath, relPath)
                    }
                    onResolveConflictFile={handleOpenConflictResolver}
                    onOpenBlame={handleOpenBlame}
                    onOpenFileHistory={handleOpenFileHistory}
                lastCommit={
                  activeCommits[0]
                    ? {
                        shortOid: activeCommits[0].shortOid,
                        subject: activeCommits[0].subject,
                      }
                    : null
                }
                onUndoLastCommit={async () => {
                  if (
                    !window.confirm(
                      "Undo last commit (git reset --soft HEAD~1)? Your changes will stay staged."
                    )
                  ) {
                    return null;
                  }
                  let restoredMsg: string | null = null;
                  await runAction(async () => {
                    restoredMsg = await gitApi.undoLastCommit(activeRepo.rootPath);
                    await refreshRepo(activeRepo.rootPath);
                    showToast("Undid last commit — changes kept staged.");
                  }, "Undoing last commit…");
                  return restoredMsg;
                }}
                    onApplyHunkOrLines={() => {}}
                    onCommit={async (message, amend, signoff, pushAfter) => {
                      await runAction(async () => {
                        const sha = await gitApi.createCommit(
                          activeRepo.rootPath,
                          message,
                          amend,
                          signoff
                        );
                        if (pushAfter) {
                          await gitApi.pushRemote(
                            activeRepo.rootPath,
                            null,
                            activeRepo.status.branch.head || null,
                            !activeRepo.status.branch.upstream,
                            false,
                            false
                          );
                        }
                        showToast(`Committed ${sha}.`);
                        await refreshRepo(activeRepo.rootPath);
                      });
                    }}
                  />
                </div>

                <div
                  className="col-resizer"
                  onMouseDown={handleStartResizeSmartStage}
                  onDoubleClick={() => {
                    setSmartStageWidth(340);
                    try {
                      localStorage.setItem(STORAGE_SMART_STAGE_WIDTH, "340");
                    } catch {
                      // Ignore
                    }
                  }}
                  title="Drag to resize Staged / Unstaged pane (double-click to reset)"
                />

                <div
                  ref={smartRightColRef}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    minHeight: 0,
                    minWidth: 0,
                    height: "100%",
                  }}
                >
                  <div
                    style={{
                      flex: `0 0 ${smartSplitPct}%`,
                      minHeight: 0,
                      minWidth: 0,
                    }}
                  >
                    <CommitGraphCanvas
                    compactJournalOnly
                    repoPath={activeRepo.rootPath}
                    commits={activeCommits}
                    branches={activeRepo.branches}
                    query={activeQuery}
                    diffDisplayMode={diffDisplayMode}
                    isBusy={isBusy}
                    hasMore={activeCommits.length >= activeLimit}
                    onLoadMore={handleLoadMoreCommits}
                    onChangeQuery={(nextQ) => {
                      setGraphQueryByRepo((p) => ({
                        ...p,
                        [activeRepo.rootPath]: nextQ,
                      }));
                      void refreshRepo(activeRepo.rootPath, nextQ);
                    }}
                    onChangeDiffDisplayMode={setDiffDisplayMode}
                    onSelectCommitFileDiff={(d) => {
                      if (!selectedFile) setSmartCommitDiff(d);
                    }}
                    onCheckoutCommit={(oid) =>
                      void runAction(async () => {
                        await gitApi.checkoutRef(
                          activeRepo.rootPath,
                          oid,
                          false
                        );
                        await refreshRepo(activeRepo.rootPath);
                      })
                    }
                    onCreateBranchAtCommit={(oid) =>
                      setActiveModal({ kind: "branch", startPoint: oid })
                    }
                    onCreateTagAtCommit={(oid) =>
                      setActiveModal({ kind: "tag", targetOid: oid })
                    }
                    onCherryPickCommit={(oid) =>
                      void runAction(async () => {
                        await gitApi.cherryPickCommit(activeRepo.rootPath, oid);
                        await refreshRepo(activeRepo.rootPath);
                      })
                    }
                    onRevertCommit={(oid) =>
                      void runAction(async () => {
                        await gitApi.revertCommit(activeRepo.rootPath, oid);
                        await refreshRepo(activeRepo.rootPath);
                      })
                    }
                    onMergeCommit={(oid) =>
                      void runAction(async () => {
                        await gitApi.mergeBranch(
                          activeRepo.rootPath,
                          oid,
                          false
                        );
                        await refreshRepo(activeRepo.rootPath);
                      })
                    }
                    onRebaseOntoCommit={(oid) =>
                      void runAction(async () => {
                        await gitApi.rebaseOnto(activeRepo.rootPath, oid);
                        await refreshRepo(activeRepo.rootPath);
                      })
                    }
                    onInteractiveRebaseFromCommit={handleOpenInteractiveRebase}
                    onResetToCommit={(oid, mode) =>
                      void runAction(async () => {
                        await gitApi.resetToCommit(
                          activeRepo.rootPath,
                          oid,
                          mode
                        );
                        await refreshRepo(activeRepo.rootPath);
                      })
                    }
                    onOpenBlame={handleOpenBlame}
                    onOpenFileHistory={handleOpenFileHistory}
                  />
                  </div>

                  <div
                    className="row-resizer"
                    title="Drag to resize"
                    onMouseDown={startSmartSplitResize}
                  />

                  <div style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
                    <DiffViewer
                    repoPath={activeRepo.rootPath}
                    diff={selectedFile ? currentDiff : smartCommitDiff}
                    isStagedView={selectedFile?.staged ?? false}
                    readOnly={!selectedFile}
                    isBusy={isBusy}
                    displayMode={diffDisplayMode}
                    onChangeDisplayMode={setDiffDisplayMode}
                    onApplyHunkOrLines={
                      selectedFile
                        ? (hunkIdx, lines, unstage, discardWorktree) => {
                            void runAction(async () => {
                              const next = await gitApi.applyHunkOrLines(
                                activeRepo.rootPath,
                                selectedFile.path,
                                hunkIdx,
                                lines,
                                unstage,
                                discardWorktree
                              );
                              updateRepoStatus(activeRepo.rootPath, next);
                            });
                          }
                        : undefined
                    }
                    onOpenBlame={handleOpenBlame}
                    onOpenFileHistory={handleOpenFileHistory}
                    onOpenInEditor={(relPath) =>
                      void gitApi.openInEditor(activeRepo.rootPath, relPath)
                    }
                    onRevealInFinder={(relPath) =>
                      void gitApi.revealInFinder(activeRepo.rootPath, relPath)
                    }
                  />
                  </div>
                </div>
              </div>
            )}

            {viewMode === "pull-requests" && (
              <Suspense fallback={<SkeletonDetail cards={3} />}>
                <PullRequestsPane
                  repo={activeRepo}
                  isBusy={isBusy}
                  onRefreshRepo={() => refreshRepo(activeRepo.rootPath)}
                  onToast={showToast}
                />
              </Suspense>
            )}

            {viewMode === "pipelines" && (
              <Suspense fallback={<SkeletonDetail cards={3} />}>
                <PipelinesPane repo={activeRepo} onToast={showToast} />
              </Suspense>
            )}

            {viewMode === "stash" && inspectedStash && (
              <StashInspectorPane
                stash={inspectedStash}
                diffs={stashDiffs}
                diffDisplayMode={diffDisplayMode}
                isBusy={isBusy}
                onChangeDiffDisplayMode={setDiffDisplayMode}
                onApplyStash={(stashRef, pop) =>
                  void runAction(async () => {
                    await gitApi.applyStash(
                      activeRepo.rootPath,
                      stashRef,
                      pop
                    );
                    await refreshRepo(activeRepo.rootPath);
                    if (pop) {
                      setViewMode("working-copy");
                      setInspectedStash(null);
                    }
                    showToast(
                      pop ? `Popped ${stashRef}` : `Applied ${stashRef}`
                    );
                  })
                }
                onDropStash={(stashRef) => {
                  if (!window.confirm(`Drop '${stashRef}' permanently?`))
                    return;
                  void runAction(async () => {
                    await gitApi.dropStash(activeRepo.rootPath, stashRef);
                    await refreshRepo(activeRepo.rootPath);
                    setViewMode("working-copy");
                    setInspectedStash(null);
                  });
                }}
              />
            )}
          </main>
        </div>
      )}

      {consoleOpen && (
        <GitConsoleDrawer
          entries={commandLog}
          onRefresh={() => void refreshCommandLog()}
          onClear={() =>
            void (async () => {
              await gitApi.clearCommandLog();
              setCommandLog([]);
            })()
          }
          onClose={() => setConsoleOpen(false)}
        />
      )}

      {activeModal?.kind === "clone-init" && (
        <CloneOrInitModal
          isBusy={isBusy}
          onClose={() => setActiveModal(null)}
          onClone={(url, dest) =>
            void runAction(async () => {
              const summary = await gitApi.cloneRepository(url, dest);
              const graph = await gitApi.getCommitGraph(summary.rootPath);
              upsertRepositorySummary(summary);
              setCommitsByRepo((p) => ({ ...p, [summary.rootPath]: graph }));
              setActiveRepoPath(summary.rootPath);
              recordRecentRepo(summary.rootPath);
              setActiveModal(null);
              showToast(`Cloned ${summary.name}`);
            })
          }
          onInit={(path, defaultBranch) =>
            void runAction(async () => {
              const summary = await gitApi.initRepository(path, defaultBranch);
              const graph = await gitApi.getCommitGraph(summary.rootPath);
              upsertRepositorySummary(summary);
              setCommitsByRepo((p) => ({ ...p, [summary.rootPath]: graph }));
              setActiveRepoPath(summary.rootPath);
              recordRecentRepo(summary.rootPath);
              setActiveModal(null);
              showToast(`Initialized ${summary.name}`);
            })
          }
        />
      )}

      {activeModal?.kind === "branch" && activeRepo && (
        <CreateBranchModal
          initialStartPoint={activeModal.startPoint}
          currentBranch={activeRepo.status.branch.head}
          isBusy={isBusy}
          onClose={() => setActiveModal(null)}
          onCreate={(name, startPoint, checkout, note) =>
            void runAction(async () => {
              await gitApi.createBranch(
                activeRepo.rootPath,
                name,
                startPoint,
                checkout,
                note
              );
              await refreshRepo(activeRepo.rootPath);
              setActiveModal(null);
              showToast(`Created branch ${name}`);
            })
          }
        />
      )}

      {activeModal?.kind === "branch-note" && activeRepo && (
        <BranchNoteModal
          branchName={activeModal.branchName}
          initialNote={activeModal.initialNote}
          isBusy={isBusy}
          onClose={() => setActiveModal(null)}
          onSave={(branchName, note) =>
            void runAction(async () => {
              await gitApi.setBranchNote(activeRepo.rootPath, branchName, note);
              await refreshRepo(activeRepo.rootPath);
              setActiveModal(null);
              showToast(
                note
                  ? `Saved note for ${branchName}`
                  : `Cleared note for ${branchName}`
              );
            })
          }
        />
      )}

      {activeModal?.kind === "tag" && activeRepo && (
        <CreateTagModal
          initialTargetOid={activeModal.targetOid}
          isBusy={isBusy}
          onClose={() => setActiveModal(null)}
          onCreate={(name, targetOid, message) =>
            void runAction(async () => {
              await gitApi.createTag(
                activeRepo.rootPath,
                name,
                targetOid,
                message
              );
              await refreshRepo(activeRepo.rootPath);
              setActiveModal(null);
              showToast(`Created tag ${name}`);
            })
          }
        />
      )}

      {activeModal?.kind === "stash" && activeRepo && (
        <CreateStashModal
          isBusy={isBusy}
          onClose={() => setActiveModal(null)}
          onCreate={(message, includeUntracked, keepIndex) =>
            void runAction(async () => {
              await gitApi.createStash(
                activeRepo.rootPath,
                message,
                includeUntracked,
                keepIndex
              );
              await refreshRepo(activeRepo.rootPath);
              setActiveModal(null);
              showToast("Saved changes to stash.");
            })
          }
        />
      )}

      {activeModal?.kind === "pull" && activeRepo && (
        <PullModal
          repo={activeRepo}
          isBusy={isBusy}
          onClose={() => setActiveModal(null)}
          onPull={(remote, branch, rebase) =>
            void runAction(async () => {
              await gitApi.pullRemote(
                activeRepo.rootPath,
                remote,
                branch,
                rebase
              );
              await refreshRepo(activeRepo.rootPath);
              setActiveModal(null);
              showToast("Pulled latest commits.");
            })
          }
        />
      )}

      {activeModal?.kind === "push" && activeRepo && (
        <PushModal
          repo={activeRepo}
          isBusy={isBusy}
          onClose={() => setActiveModal(null)}
          onPush={(remote, branch, setUpstream, forceWithLease, pushTags) =>
            void runAction(
              async () => {
                await gitApi.pushRemote(
                  activeRepo.rootPath,
                  remote,
                  branch,
                  setUpstream,
                  forceWithLease,
                  pushTags
                );
                await refreshRepo(activeRepo.rootPath);
                setActiveModal(null);
                showToast(
                  pushTags
                    ? "Pushed commits & tags to remote."
                    : "Pushed commits to remote.",
                  [
                    {
                      label: "View CI/CD",
                      variant: "primary",
                      onClick: () => setViewMode("pipelines"),
                    },
                    {
                      label: "Open PRs",
                      onClick: () => setViewMode("pull-requests"),
                    },
                  ]
                );
              },
              "Pushing to remote…"
            )
          }
        />
      )}

      {activeModal?.kind === "settings" && activeRepo && (
        <RepoSettingsModal
          repo={activeRepo}
          isBusy={isBusy}
          onClose={() => setActiveModal(null)}
          onAddRemote={async (name, url) => {
            await runAction(async () => {
              await gitApi.addRemote(activeRepo.rootPath, name, url);
              await refreshRepo(activeRepo.rootPath);
              showToast(`Added remote ${name}`);
            });
          }}
          onRemoveRemote={async (name) => {
            await runAction(async () => {
              await gitApi.removeRemote(activeRepo.rootPath, name);
              await refreshRepo(activeRepo.rootPath);
            });
          }}
          onSaveIdentity={async (name, email, global) => {
            await runAction(async () => {
              await gitApi.setGitIdentity(
                activeRepo.rootPath,
                name,
                email,
                global
              );
              showToast("Saved Git author identity.");
            });
          }}
        />
      )}

      <Suspense fallback={null}>
      {activeModal?.kind === "worktree-lfs" && activeRepo && (
        <WorktreeLfsModal
          repo={activeRepo}
          isBusy={isBusy}
          onClose={() => setActiveModal(null)}
          onOpenWorktreeTab={(wtPath) => void openRepoByPath(wtPath)}
          onAddWorktree={async (wtPath, branch, createNew) => {
            await runAction(async () => {
              await gitApi.addWorktree(
                activeRepo.rootPath,
                wtPath,
                branch,
                createNew
              );
              await refreshRepo(activeRepo.rootPath);
              showToast(`Added worktree at ${wtPath}`);
            });
          }}
          onRemoveWorktree={async (wtPath) => {
            if (!window.confirm(`Remove linked worktree '${wtPath}'?`)) return;
            await runAction(async () => {
              await gitApi.removeWorktree(activeRepo.rootPath, wtPath, true);
              await refreshRepo(activeRepo.rootPath);
              showToast("Removed worktree.");
            });
          }}
        />
      )}

      {activeModal?.kind === "reflog" && activeRepo && (
        <ReflogModal
          repoPath={activeRepo.rootPath}
          branches={activeRepo.branches}
          isBusy={isBusy}
          onClose={() => setActiveModal(null)}
          onCreateBranchAtCommit={(oid) =>
            setActiveModal({ kind: "branch", startPoint: oid })
          }
          onCheckoutCommit={(oid) =>
            void runAction(async () => {
              await gitApi.checkoutRef(activeRepo.rootPath, oid, false);
              await refreshRepo(activeRepo.rootPath);
              setActiveModal(null);
              showToast(`Checked out ${oid.slice(0, 7)} (Detached HEAD)`);
            })
          }
          onCherryPickCommit={(oid) =>
            void runAction(async () => {
              await gitApi.cherryPickCommit(activeRepo.rootPath, oid);
              await refreshRepo(activeRepo.rootPath);
              setActiveModal(null);
              showToast(`Cherry-picked ${oid.slice(0, 7)}`);
            })
          }
          onResetToCommit={(oid, mode) => {
            if (
              mode === "hard" &&
              !window.confirm(
                `HARD RESET current branch to ${oid.slice(0, 7)}? Uncommitted changes will be discarded.`
              )
            ) {
              return;
            }
            void runAction(async () => {
              await gitApi.resetToCommit(activeRepo.rootPath, oid, mode);
              await refreshRepo(activeRepo.rootPath);
              setActiveModal(null);
              showToast(`Reset (${mode}) to ${oid.slice(0, 7)}`);
            });
          }}
        />
      )}

      {activeModal?.kind === "compare" && activeRepo && (
        <CompareRefsModal
          repoPath={activeRepo.rootPath}
          currentBranch={activeRepo.status.branch.head}
          branches={activeRepo.branches}
          tags={activeRepo.tags}
          commits={activeCommits}
          initialBaseRef={activeModal.baseRef}
          initialTargetRef={activeModal.targetRef}
          diffDisplayMode={diffDisplayMode}
          onChangeDiffDisplayMode={setDiffDisplayMode}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal?.kind === "gitflow" && activeRepo && (
        <GitFlowModal
          repo={activeRepo}
          isBusy={isBusy}
          onClose={() => setActiveModal(null)}
          onInit={async (cfg) => {
            await runAction(async () => {
              await gitApi.gitFlowInit(activeRepo.rootPath, cfg);
              await refreshRepo(activeRepo.rootPath);
              showToast("Git Flow initialized.");
            });
          }}
          onStart={async (kind, name) => {
            await runAction(async () => {
              await gitApi.gitFlowStart(activeRepo.rootPath, kind, name);
              await refreshRepo(activeRepo.rootPath);
              showToast(`Started Git Flow ${kind}: ${name}`);
            });
          }}
          onFinish={async (kind, name, deleteBranch, tagMessage) => {
            await runAction(async () => {
              await gitApi.gitFlowFinish(
                activeRepo.rootPath,
                kind,
                name,
                deleteBranch,
                tagMessage
              );
              await refreshRepo(activeRepo.rootPath);
              showToast(`Finished Git Flow ${kind}: ${name}`);
            });
          }}
        />
      )}

      {activeModal?.kind === "irebase" && activeRepo && (
        <InteractiveRebaseModal
          baseOid={activeModal.baseOid}
          commits={activeModal.commits}
          isBusy={isBusy}
          onClose={() => setActiveModal(null)}
          onRunRebase={(baseOid: string, steps: RebaseStepInput[]) =>
            void runAction(async () => {
              await gitApi.runInteractiveRebase(
                activeRepo.rootPath,
                baseOid,
                steps
              );
              await refreshRepo(activeRepo.rootPath);
              setActiveModal(null);
              showToast("Interactive rebase completed.");
            })
          }
        />
      )}

      {activeModal?.kind === "palette" && (
        <CommandPaletteModal
          actions={paletteActions}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal?.kind === "conflict" && activeRepo && (
        <ConflictResolverModal
          details={activeModal.details}
          isBusy={isBusy}
          onClose={() => setActiveModal(null)}
          onResolve={(filePath: string, resolution: ConflictResolution) =>
            void runAction(async () => {
              const next = await gitApi.resolveConflict(
                activeRepo.rootPath,
                filePath,
                resolution
              );
              updateRepoStatus(activeRepo.rootPath, next);
              setActiveModal(null);
              showToast(`Resolved conflict in ${filePath}`);
            })
          }
        />
      )}

      {activeModal?.kind === "blame" && (
        <BlameModal
          filePath={activeModal.filePath}
          lines={activeModal.lines}
          onClose={() => setActiveModal(null)}
        />
      )}
      </Suspense>

      {authPrompt && (
        <GitAuthModal
          info={authPrompt.info}
          errorMessage={authPrompt.errorMessage}
          repoPath={authPrompt.repoPath}
          onClose={() => setAuthPrompt(null)}
          onSavedAndRetry={() => {
            const retry = authPrompt.retryTask;
            setAuthPrompt(null);
            showToast(
              `Saved credentials for ${authPrompt.info.host}. Retrying…`
            );
            void retry();
          }}
        />
      )}

      <ToastStack
        toasts={toasts}
        onDismiss={dismissToast}
        onOpenConsole={() => {
          setConsoleOpen(true);
          void refreshCommandLog();
        }}
      />
    </div>
  );
};
