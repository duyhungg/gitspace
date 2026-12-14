import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  Ban,
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Rocket,
  RotateCcw,
  Search,
  Settings,
  Square,
  User,
  X,
  XCircle,
} from "lucide-react";
import { usePreferences } from "../lib/i18n";
import { gitApi } from "../lib/ipc";
import {
  ArgoCdConfigModal,
  ArgoCdDeployView,
  ArgoHealthIcon,
  argoHealthColor,
  argoSyncColor,
  formatArgoTimeAgo,
  isArgoAppInProgress,
  loadArgoCdConfig,
  loadArgoCdToken,
  resolveArgoTargetForBranch,
  type ArgoCdRepoConfig,
  type ResolvedArgoTarget,
} from "./ArgoCdPanel";
import { SkeletonDetail, SkeletonRows } from "./LoadingSkeleton";
import type {
  ArgoCdAppDetail,
  ArgoCdAppSummary,
  HostingRemoteInfo,
  PipelineJobSummary,
  PipelineRunSummary,
  RepositorySummary,
} from "../types/git";

function tokenStorageKey(host: string): string {
  return `gitspace.hostingToken.${host || "default"}`;
}

function formatIsoShort(iso: string): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso.slice(0, 10);
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)}d ago`;
  return iso.slice(0, 10);
}

function formatDuration(startIso: string, endIso: string, nowMs: number): string {
  const s = Date.parse(startIso);
  const e = endIso ? Date.parse(endIso) : nowMs;
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return "";
  const sec = Math.floor((e - s) / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${min}m ${rem}s`;
}

function StatusIcon({ status, size = 14 }: { status: string; size?: number }) {
  switch (status) {
    case "success":
      return <CheckCircle2 size={size} color="var(--green)" style={{ flexShrink: 0 }} />;
    case "failed":
      return <XCircle size={size} color="var(--red)" style={{ flexShrink: 0 }} />;
    case "running":
      return (
        <Loader2
          size={size}
          color="var(--amber)"
          className="ci-spin"
          style={{ flexShrink: 0 }}
        />
      );
    case "queued":
      return <Clock size={size} color="var(--accent)" style={{ flexShrink: 0 }} />;
    default:
      return <Ban size={size} color="var(--text-muted)" style={{ flexShrink: 0 }} />;
  }
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "success":
      return "ref-badge ref-localBranch";
    case "failed":
      return "ref-badge ref-tag";
    case "running":
    case "queued":
      return "ref-badge ref-head";
    default:
      return "ref-badge ref-remoteBranch";
  }
}

interface PipelinesPaneProps {
  repo: RepositorySummary;
  onToast: (msg: string) => void;
}

export const PipelinesPane: React.FC<PipelinesPaneProps> = ({ repo, onToast }) => {
  const { language } = usePreferences();
  const isVi = language === "vi";
  const [info, setInfo] = useState<HostingRemoteInfo | null>(null);
  const [token, setToken] = useState("");
  const [showTokenModal, setShowTokenModal] = useState(false);
  const [tokenDraft, setTokenDraft] = useState("");

  const [statusFilter, setStatusFilter] = useState<"all" | "running" | "success" | "failed">("all");
  const [branchFilter, setBranchFilter] = useState<string>("ALL");
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [runs, setRuns] = useState<PipelineRunSummary[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);
  const [jobs, setJobs] = useState<PipelineJobSummary[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const prevStatusByIdRef = useRef<Record<number, string>>({});

  // Argo CD state (Multi-Server: Dev / Live — Stage 2 after CI/CD succeeds)
  const [argoConfig, setArgoConfig] = useState<ArgoCdRepoConfig>(() =>
    loadArgoCdConfig(repo.rootPath)
  );
  const [argoConfigVersion, setArgoConfigVersion] = useState(0);
  const [showArgoConfig, setShowArgoConfig] = useState(false);
  const [leftTab, setLeftTab] = useState<"pipelines" | "argo-apps">("pipelines");
  const [selectedArgoServerId, setSelectedArgoServerId] = useState<string>(
    () => loadArgoCdConfig(repo.rootPath).servers[0]?.id ?? ""
  );
  const [argoApps, setArgoApps] = useState<ArgoCdAppSummary[]>([]);
  const [loadingArgoApps, setLoadingArgoApps] = useState(false);
  const [argoAppSearch, setArgoAppSearch] = useState("");
  const [argoAppStatusFilter, setArgoAppStatusFilter] = useState<
    "all" | "outofsync" | "healthy" | "degraded"
  >("all");
  const [selectedBrowserArgoApp, setSelectedBrowserArgoApp] = useState<string | null>(
    null
  );
  const [detailTab, setDetailTab] = useState<"ci" | "argo">("ci");
  const [argoDetail, setArgoDetail] = useState<ArgoCdAppDetail | null>(null);
  const [argoLoading, setArgoLoading] = useState(false);
  const [argoSyncing, setArgoSyncing] = useState(false);
  const [argoError, setArgoError] = useState<string | null>(null);
  const [argoWatching, setArgoWatching] = useState(false);
  const prevArgoStateRef = useRef<{
    appName: string;
    sync: string;
    health: string;
  } | null>(null);

  useEffect(() => {
    const cfg = loadArgoCdConfig(repo.rootPath);
    setArgoConfig(cfg);
    setSelectedArgoServerId(cfg.servers[0]?.id ?? "");
    setArgoApps([]);
    setSelectedBrowserArgoApp(null);
    setArgoDetail(null);
    setArgoError(null);
    setArgoWatching(false);
    prevArgoStateRef.current = null;
  }, [repo.rootPath]);

  const localBranches = useMemo(
    () => repo.branches.filter((b) => !b.isRemote).map((b) => b.name),
    [repo.branches]
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const detected = await gitApi.detectHostingProvider(repo.rootPath);
        if (cancelled) return;
        setInfo(detected);
        const saved = localStorage.getItem(tokenStorageKey(detected.host)) ?? "";
        setToken(saved);
        setTokenDraft(saved);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : String(err));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repo.rootPath]);

  const loadRuns = useCallback(async (silent = false) => {
    if (!info || info.provider === "unknown") return;
    if (silent) {
      setIsSyncing(true);
    } else {
      setLoadingRuns(true);
    }
    setErrorMsg(null);
    try {
      const list = await gitApi.listPipelineRuns(
        repo.rootPath,
        branchFilter === "ALL" ? null : branchFilter,
        token || null
      );

      // Notify when a previously active run completes
      const prevMap = prevStatusByIdRef.current;
      for (const r of list) {
        const prev = prevMap[r.id];
        if (
          (prev === "running" || prev === "queued") &&
          (r.status === "success" || r.status === "failed" || r.status === "cancelled")
        ) {
          onToast(
            `${r.status === "success" ? "✓" : "✕"} ${r.name} (${r.branch}) finished: ${r.status}`
          );
          if (r.status === "success") {
            const target = resolveArgoTargetForBranch(argoConfig, r.branch);
            if (target && target.token) {
              setArgoWatching(true);
              if (argoConfig.autoRefreshOnCiSuccess) {
                void gitApi
                  .argocdGetApplication(
                    target.server.serverUrl,
                    target.token,
                    target.appName,
                    true,
                    target.server.insecure
                  )
                  .then((detail) => {
                    setArgoDetail(detail);
                    setArgoError(null);
                  })
                  .catch((err) => {
                    setArgoError(err instanceof Error ? err.message : String(err));
                  });
              }
            }
          }
        }
        prevMap[r.id] = r.status;
      }

      setRuns(list);
      setLastSyncedAt(Date.now());
      if (list.length > 0 && !list.some((r) => r.id === selectedRunId)) {
        setSelectedRunId(list[0].id);
      } else if (list.length === 0) {
        setSelectedRunId(null);
        setJobs([]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      if (!silent) setRuns([]);
    } finally {
      setLoadingRuns(false);
      setIsSyncing(false);
    }
  }, [info, repo.rootPath, branchFilter, token, selectedRunId, onToast, argoConfig]);

  useEffect(() => {
    if (info && info.provider !== "unknown") {
      void loadRuns(false);
    }
  }, [info, branchFilter, token]);

  const loadJobs = useCallback(
    async (runId: number, silent = false) => {
      if (!silent) setLoadingJobs(true);
      try {
        const list = await gitApi.getPipelineJobs(
          repo.rootPath,
          runId,
          token || null
        );
        setJobs(list);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
        if (!silent) setJobs([]);
      } finally {
        setLoadingJobs(false);
      }
    },
    [repo.rootPath, token]
  );

  useEffect(() => {
    if (selectedRunId != null) {
      void loadJobs(selectedRunId, false);
    }
  }, [selectedRunId, loadJobs]);

  // Live 1s elapsed timer while any run is running/queued
  const hasActiveRun = useMemo(
    () => runs.some((r) => r.status === "running" || r.status === "queued"),
    [runs]
  );

  useEffect(() => {
    if (!hasActiveRun) return;
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [hasActiveRun]);

  const isAuthenticated = Boolean(token || info?.hasCliToken);

  const selectedRunObj = useMemo(
    () => runs.find((r) => r.id === selectedRunId) ?? null,
    [runs, selectedRunId]
  );

  const activeBranchForArgo =
    selectedRunObj?.branch ||
    (branchFilter !== "ALL" ? branchFilter : repo.status.branch.head) ||
    "";

  const mappedArgoTarget = useMemo(
    () => resolveArgoTargetForBranch(argoConfig, activeBranchForArgo),
    [argoConfig, activeBranchForArgo, argoConfigVersion]
  );

  const activeBrowserServer = useMemo(
    () =>
      argoConfig.servers.find((s) => s.id === selectedArgoServerId) ??
      argoConfig.servers[0] ??
      null,
    [argoConfig.servers, selectedArgoServerId]
  );

  const activeBrowserToken = useMemo(
    () => (activeBrowserServer ? loadArgoCdToken(activeBrowserServer.serverUrl) : ""),
    [activeBrowserServer, argoConfigVersion]
  );

  const activeArgoTarget: ResolvedArgoTarget | null = useMemo(() => {
    if (leftTab === "argo-apps") {
      if (!activeBrowserServer || !selectedBrowserArgoApp) return null;
      return {
        server: activeBrowserServer,
        appName: selectedBrowserArgoApp,
        token: activeBrowserToken,
      };
    }
    return mappedArgoTarget;
  }, [
    leftTab,
    activeBrowserServer,
    activeBrowserToken,
    selectedBrowserArgoApp,
    mappedArgoTarget,
  ]);

  const hasAnyConnectedArgoServer = useMemo(
    () =>
      argoConfig.servers.some(
        (s) => s.serverUrl.trim().length > 0 && loadArgoCdToken(s.serverUrl).length > 0
      ),
    [argoConfig.servers, argoConfigVersion]
  );

  const loadArgoAppsList = useCallback(async () => {
    if (!activeBrowserServer || !activeBrowserToken) {
      setArgoApps([]);
      return;
    }
    setLoadingArgoApps(true);
    setArgoError(null);
    try {
      const list = await gitApi.argocdListApplications(
        activeBrowserServer.serverUrl,
        activeBrowserToken,
        activeBrowserServer.insecure
      );
      setArgoApps(list);
      if (list.length > 0 && !list.some((a) => a.name === selectedBrowserArgoApp)) {
        const preferred =
          mappedArgoTarget?.server.id === activeBrowserServer.id
            ? mappedArgoTarget.appName
            : null;
        setSelectedBrowserArgoApp(
          preferred && list.some((a) => a.name === preferred)
            ? preferred
            : list[0].name
        );
      } else if (list.length === 0) {
        setSelectedBrowserArgoApp(null);
      }
    } catch (err) {
      setArgoError(err instanceof Error ? err.message : String(err));
      setArgoApps([]);
    } finally {
      setLoadingArgoApps(false);
    }
  }, [
    activeBrowserServer,
    activeBrowserToken,
    selectedBrowserArgoApp,
    mappedArgoTarget,
  ]);

  useEffect(() => {
    if (leftTab === "argo-apps" && activeBrowserServer && activeBrowserToken) {
      void loadArgoAppsList();
    }
  }, [leftTab, activeBrowserServer, activeBrowserToken, loadArgoAppsList]);

  const filteredArgoApps = useMemo(() => {
    const q = argoAppSearch.trim().toLowerCase();
    return argoApps.filter((app) => {
      if (argoAppStatusFilter === "outofsync" && app.syncStatus.toLowerCase() !== "outofsync") {
        return false;
      }
      if (argoAppStatusFilter === "healthy" && app.healthStatus.toLowerCase() !== "healthy") {
        return false;
      }
      if (
        argoAppStatusFilter === "degraded" &&
        app.healthStatus.toLowerCase() !== "degraded" &&
        app.healthStatus.toLowerCase() !== "progressing"
      ) {
        return false;
      }
      if (q) {
        return (
          app.name.toLowerCase().includes(q) ||
          app.namespace.toLowerCase().includes(q) ||
          app.project.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [argoApps, argoAppSearch, argoAppStatusFilter]);

  const loadArgoApp = useCallback(
    async (hardRefresh = false, silent = false) => {
      if (!activeArgoTarget || !activeArgoTarget.token) return;
      if (!silent) setArgoLoading(true);
      setArgoError(null);
      try {
        const detail = await gitApi.argocdGetApplication(
          activeArgoTarget.server.serverUrl,
          activeArgoTarget.token,
          activeArgoTarget.appName,
          hardRefresh,
          activeArgoTarget.server.insecure
        );
        const prev = prevArgoStateRef.current;
        if (prev && prev.appName === detail.name) {
          const wasBusy =
            prev.health.toLowerCase() === "progressing" ||
            prev.sync.toLowerCase() === "outofsync";
          const isNowHealthy =
            detail.syncStatus.toLowerCase() === "synced" &&
            detail.healthStatus.toLowerCase() === "healthy";
          const isNowDegraded =
            detail.healthStatus.toLowerCase() === "degraded";
          if (wasBusy && isNowHealthy) {
            onToast(
              `✓ Argo CD [${activeArgoTarget.server.name}] (${detail.name}): Synced & Healthy`
            );
            setArgoWatching(false);
          } else if (
            prev.health.toLowerCase() !== "degraded" &&
            isNowDegraded
          ) {
            onToast(
              `✕ Argo CD [${activeArgoTarget.server.name}] (${detail.name}): Degraded`
            );
            setArgoWatching(false);
          }
        }
        prevArgoStateRef.current = {
          appName: detail.name,
          sync: detail.syncStatus,
          health: detail.healthStatus,
        };
        setArgoDetail(detail);
      } catch (err) {
        setArgoError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!silent) setArgoLoading(false);
      }
    },
    [activeArgoTarget, onToast]
  );

  useEffect(() => {
    if (activeArgoTarget && activeArgoTarget.token) {
      void loadArgoApp(false, false);
    } else {
      setArgoDetail(null);
      setArgoError(null);
    }
  }, [activeArgoTarget, loadArgoApp]);

  // Fast poll Argo CD (every 20s) while watching after CI/CD success or while app is Progressing/OutOfSync
  const argoInProgress = isArgoAppInProgress(argoDetail);
  useEffect(() => {
    if (!activeArgoTarget || !activeArgoTarget.token) return;
    if (!argoWatching && !argoInProgress) return;
    const timer = window.setInterval(() => {
      void loadArgoApp(false, true);
    }, 20000);
    return () => window.clearInterval(timer);
  }, [activeArgoTarget, argoWatching, argoInProgress, loadArgoApp]);

  const handleArgoSync = async () => {
    if (!activeArgoTarget || !activeArgoTarget.token) return;
    setArgoSyncing(true);
    setArgoError(null);
    try {
      const detail = await gitApi.argocdSyncApplication(
        activeArgoTarget.server.serverUrl,
        activeArgoTarget.token,
        activeArgoTarget.appName,
        activeArgoTarget.server.insecure
      );
      setArgoDetail(detail);
      setArgoWatching(true);
      onToast(
        `Argo CD [${activeArgoTarget.server.name}] (${activeArgoTarget.appName}): Sync triggered`
      );
    } catch (err) {
      setArgoError(err instanceof Error ? err.message : String(err));
    } finally {
      setArgoSyncing(false);
    }
  };

  // Realtime polling: every 1 minute (60s) when authenticated & Auto is ON
  useEffect(() => {
    if (!autoRefresh || !isAuthenticated || !info || info.provider === "unknown") return;
    const timer = window.setInterval(() => {
      void loadRuns(true);
      if (selectedRunId != null && hasActiveRun) {
        void loadJobs(selectedRunId, true);
      }
    }, 60000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, isAuthenticated, hasActiveRun, info, loadRuns, loadJobs, selectedRunId]);

  const filteredRuns = useMemo(() => {
    if (statusFilter === "all") return runs;
    if (statusFilter === "running") {
      return runs.filter((r) => r.status === "running" || r.status === "queued");
    }
    return runs.filter((r) => r.status === statusFilter);
  }, [runs, statusFilter]);

  const selectedRun =
    runs.find((r) => r.id === selectedRunId) ?? filteredRuns[0] ?? null;

  const isGitLab = info?.provider === "gitlab";

  const handleSaveToken = () => {
    if (!info) return;
    const trimmed = tokenDraft.trim();
    if (trimmed) {
      localStorage.setItem(tokenStorageKey(info.host), trimmed);
    } else {
      localStorage.removeItem(tokenStorageKey(info.host));
    }
    setToken(trimmed);
    setShowTokenModal(false);
    onToast(trimmed ? `Saved token for ${info.host}` : `Cleared token for ${info.host}`);
  };

  const handleRerun = async (failedOnly: boolean) => {
    if (!selectedRun) return;
    setActionBusy(true);
    try {
      await gitApi.rerunPipeline(
        repo.rootPath,
        selectedRun.id,
        failedOnly,
        token || null
      );
      onToast(
        failedOnly
          ? `Re-running failed jobs for #${selectedRun.id}`
          : `Triggered re-run for #${selectedRun.id}`
      );
      await loadRuns();
      await loadJobs(selectedRun.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!selectedRun) return;
    if (!window.confirm(`Cancel ${isGitLab ? "pipeline" : "workflow run"} #${selectedRun.id}?`)) {
      return;
    }
    setActionBusy(true);
    try {
      await gitApi.cancelPipeline(repo.rootPath, selectedRun.id, token || null);
      onToast(`Requested cancellation for #${selectedRun.id}`);
      await loadRuns();
      await loadJobs(selectedRun.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(false);
    }
  };

  if (info && info.provider === "unknown") {
    return (
      <div className="empty-state">
        <Activity size={36} color="var(--text-muted)" />
        <div style={{ fontWeight: 600, fontSize: 14 }}>
          No GitHub Actions or GitLab Pipelines remote detected
        </div>
        <div style={{ maxWidth: 420, fontSize: 12, color: "var(--text-secondary)" }}>
          Configure an <code>origin</code> remote pointing to GitHub or GitLab
          (including self-hosted GitLab) to monitor CI/CD runs, jobs, and logs here.
        </div>
      </div>
    );
  }

  return (
    <div className="working-copy-grid" style={{ gridTemplateColumns: "360px 1fr" }}>
      {/* LEFT COLUMN: WORKFLOW RUNS / PIPELINES */}
      <div className="file-lists-column">
        <div className="pane-header" style={{ flexWrap: "wrap", gap: 6 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}>
            <Activity size={13} color="var(--accent)" />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {info
                ? `${isGitLab ? "GitLab Pipelines" : "GitHub Actions"} · ${info.projectPath}`
                : "CI / CD Pipelines"}
            </span>
          </span>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <label
              title="Auto-refresh every 1 minute"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: 11,
                color: "var(--text-secondary)",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
              />
              <span>Auto</span>
            </label>
            <button
              type="button"
              className="btn btn-xs"
              title={
                hasAnyConnectedArgoServer
                  ? `Argo CD (${argoConfig.servers.length} servers configured)`
                  : "Configure Argo CD"
              }
              onClick={() => setShowArgoConfig(true)}
            >
              <Rocket
                size={11}
                color={
                  hasAnyConnectedArgoServer
                    ? "var(--green)"
                    : "var(--text-secondary)"
                }
              />
              <span>Argo</span>
            </button>
            <button
              type="button"
              className="btn btn-xs btn-icon"
              title={
                token
                  ? "Personal Access Token saved"
                  : info?.hasCliToken
                  ? "Using `gh auth token` automatically"
                  : "Set Personal Access Token"
              }
              onClick={() => setShowTokenModal(true)}
            >
              <KeyRound
                size={11}
                color={token || info?.hasCliToken ? "var(--green)" : "var(--amber)"}
              />
            </button>
            <button
              type="button"
              className="btn btn-xs btn-icon"
              disabled={leftTab === "argo-apps" ? loadingArgoApps : loadingRuns || isSyncing}
              title={leftTab === "argo-apps" ? "Refresh Argo CD Apps" : "Refresh Pipelines"}
              onClick={() =>
                leftTab === "argo-apps"
                  ? void loadArgoAppsList()
                  : void loadRuns(false)
              }
            >
              <RefreshCw
                size={11}
                className={
                  (leftTab === "argo-apps" ? loadingArgoApps : loadingRuns || isSyncing)
                    ? "ci-spin"
                    : undefined
                }
              />
            </button>
          </div>
        </div>

        {/* Mode switcher: CI/CD Pipelines vs All Argo CD Apps */}
        <div
          style={{
            display: "flex",
            padding: "5px 8px",
            borderBottom: "1px solid var(--border)",
            background: "var(--bg-panel)",
          }}
        >
          <div className="segmented-control" style={{ width: "100%" }}>
            <button
              type="button"
              style={{ flex: 1, justifyContent: "center" }}
              className={leftTab === "pipelines" ? "active" : ""}
              onClick={() => setLeftTab("pipelines")}
            >
              <Activity size={11} />
              <span>Pipelines</span>
            </button>
            <button
              type="button"
              style={{ flex: 1, justifyContent: "center" }}
              className={leftTab === "argo-apps" ? "active" : ""}
              onClick={() => setLeftTab("argo-apps")}
            >
              <Rocket size={11} />
              <span>
                Argo Apps{argoApps.length > 0 ? ` (${argoApps.length})` : ""}
              </span>
            </button>
          </div>
        </div>

        {leftTab === "argo-apps" ? (
          <>
            <div style={{ padding: "6px 8px", borderBottom: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 6 }}>
              {argoConfig.servers.length > 0 && (
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
                  {argoConfig.servers.map((srv) => {
                    const isAct = activeBrowserServer?.id === srv.id;
                    const hasTok = Boolean(loadArgoCdToken(srv.serverUrl));
                    return (
                      <button
                        key={srv.id}
                        type="button"
                        className={`btn btn-xs ${isAct ? "btn-primary" : ""}`}
                        onClick={() => {
                          setSelectedArgoServerId(srv.id);
                          setSelectedBrowserArgoApp(null);
                          setArgoApps([]);
                        }}
                        title={srv.serverUrl}
                      >
                        <span
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: "50%",
                            background: hasTok ? "var(--green)" : "var(--amber)",
                            display: "inline-block",
                          }}
                        />
                        <span>{srv.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              <div style={{ position: "relative" }}>
                <Search
                  size={11}
                  color="var(--text-muted)"
                  style={{ position: "absolute", left: 8, top: "50%", transform: "translateY(-50%)" }}
                />
                <input
                  className="input"
                  style={{ width: "100%", paddingLeft: 26, height: 26, fontSize: 11.5 }}
                  placeholder="Search Argo CD app or namespace…"
                  value={argoAppSearch}
                  onChange={(e) => setArgoAppSearch(e.target.value)}
                />
              </div>
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                {(["all", "outofsync", "healthy", "degraded"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`btn btn-xs ${argoAppStatusFilter === st ? "btn-primary" : ""}`}
                    onClick={() => setArgoAppStatusFilter(st)}
                  >
                    {st === "all"
                      ? "All"
                      : st === "outofsync"
                      ? "OutOfSync"
                      : st === "healthy"
                      ? "Healthy"
                      : "Degraded/Busy"}
                  </button>
                ))}
              </div>
            </div>

            <div className="file-list" style={{ padding: 4 }}>
              {!activeBrowserServer || !activeBrowserToken ? (
                <div className="empty-state" style={{ padding: 20 }}>
                  <Rocket size={26} color="var(--accent)" />
                  <div style={{ fontSize: 12 }}>
                    {!activeBrowserServer
                      ? "Connect Argo CD (Dev / Live) to browse all apps."
                      : `Authenticate "${activeBrowserServer.name}" to browse its apps.`}
                  </div>
                  <button
                    type="button"
                    className="btn btn-xs btn-primary"
                    onClick={() => setShowArgoConfig(true)}
                  >
                    <Settings size={11} />
                    <span>Configure Argo CD</span>
                  </button>
                </div>
              ) : loadingArgoApps && argoApps.length === 0 ? (
                <SkeletonRows count={7} compact />
              ) : filteredArgoApps.length === 0 ? (
                <div className="empty-state">No Argo CD apps match this filter.</div>
              ) : (
                filteredArgoApps.map((app) => (
                  <div
                    key={app.name}
                    onClick={() => setSelectedBrowserArgoApp(app.name)}
                    style={{
                      padding: "8px 9px",
                      borderRadius: 6,
                      cursor: "pointer",
                      marginBottom: 3,
                      background:
                        selectedBrowserArgoApp === app.name
                          ? "var(--bg-selected)"
                          : "transparent",
                      border:
                        selectedBrowserArgoApp === app.name
                          ? "1px solid var(--border)"
                          : "1px solid transparent",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                      <ArgoHealthIcon health={app.healthStatus} size={13} />
                      <span
                        style={{
                          fontWeight: 600,
                          fontSize: 12,
                          fontFamily: "var(--font-mono)",
                          color: "var(--text-primary)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          flex: 1,
                        }}
                        title={app.name}
                      >
                        {app.name}
                      </span>
                    </div>
                    <div
                      style={{
                        marginTop: 4,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 6,
                        fontSize: 10.5,
                        color: "var(--text-muted)",
                      }}
                    >
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {app.namespace || app.project}
                      </span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
                        <span style={{ color: argoSyncColor(app.syncStatus), fontWeight: 600 }}>
                          {app.syncStatus}
                        </span>
                        <span>·</span>
                        <span style={{ color: argoHealthColor(app.healthStatus), fontWeight: 600 }}>
                          {app.healthStatus}
                        </span>
                        {app.operationFinishedAt && (
                          <>
                            <span>·</span>
                            <span
                              title={new Date(app.operationFinishedAt).toLocaleString()}
                              style={{ color: "var(--text-secondary)" }}
                            >
                              {formatArgoTimeAgo(app.operationFinishedAt, isVi)}
                            </span>
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        ) : (
          <>

        <div
          style={{
            padding: "4px 8px",
            borderBottom: "1px solid var(--border)",
            background: "var(--bg-app)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 11,
            color: "var(--text-muted)",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {!isAuthenticated ? (
              <button
                type="button"
                className="btn btn-xs"
                style={{ padding: "1px 6px", fontSize: 10.5 }}
                onClick={() => setShowTokenModal(true)}
              >
                <KeyRound size={10} color="var(--amber)" />
                <span>Add Token for Live Auto-refresh (5,000/hr)</span>
              </button>
            ) : hasActiveRun ? (
              <>
                <span className="ci-live-dot" />
                <span style={{ color: "var(--amber)", fontWeight: 600 }}>
                  Live · Running (1m)
                </span>
              </>
            ) : (
              <span>
                {autoRefresh ? "Idle · Auto-check (1m)" : "Auto-refresh paused"}
              </span>
            )}
          </span>
          <span>
            {isSyncing
              ? "Syncing…"
              : lastSyncedAt
              ? `Updated ${new Date(lastSyncedAt).toTimeString().slice(0, 8)}`
              : ""}
          </span>
        </div>

        <div
          style={{
            padding: "6px 8px",
            borderBottom: "1px solid var(--border)",
            background: "var(--bg-panel)",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <div className="segmented-control">
            {(["all", "running", "success", "failed"] as const).map((st) => (
              <button
                key={st}
                type="button"
                className={`segmented-btn ${statusFilter === st ? "active" : ""}`}
                style={{ padding: "2px 8px", fontSize: 11, flex: 1, justifyContent: "center" }}
                onClick={() => setStatusFilter(st)}
              >
                {st[0].toUpperCase() + st.slice(1)}
              </button>
            ))}
          </div>

          <select
            className="input-field"
            style={{ padding: "3px 7px", fontSize: 11.5 }}
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
          >
            <option value="ALL">All Branches &amp; Tags</option>
            {repo.status.branch.head && (
              <option value={repo.status.branch.head}>
                Current: {repo.status.branch.head}
              </option>
            )}
            {localBranches
              .filter((b) => b !== repo.status.branch.head)
              .map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
          </select>
        </div>

        {errorMsg && (
          <div className="error-banner" style={{ fontSize: 11.5, gap: 6 }}>
            <div style={{ flex: 1 }}>
              <div>{errorMsg}</div>
              {errorMsg.toLowerCase().includes("rate limit") && (
                <button
                  type="button"
                  className="btn btn-xs btn-primary"
                  style={{ marginTop: 5 }}
                  onClick={() => setShowTokenModal(true)}
                >
                  <KeyRound size={10} />
                  <span>Add GitHub Token Now</span>
                </button>
              )}
            </div>
            <button
              type="button"
              className="btn btn-xs btn-icon"
              onClick={() => setErrorMsg(null)}
            >
              <X size={11} />
            </button>
          </div>
        )}

        <div className="file-list" style={{ padding: 4 }}>
          {loadingRuns && runs.length === 0 ? (
            <SkeletonRows count={7} compact />
          ) : filteredRuns.length === 0 ? (
            <div className="empty-state">
              No {statusFilter === "all" ? "" : `${statusFilter} `}runs found.
            </div>
          ) : (
            filteredRuns.map((run) => (
              <div
                key={run.id}
                onClick={() => setSelectedRunId(run.id)}
                style={{
                  padding: "8px 9px",
                  borderRadius: 6,
                  cursor: "pointer",
                  marginBottom: 3,
                  background:
                    selectedRun?.id === run.id
                      ? "var(--bg-selected)"
                      : "transparent",
                  border:
                    selectedRun?.id === run.id
                      ? "1px solid var(--border)"
                      : "1px solid transparent",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                  <StatusIcon status={run.status} size={13} />
                  <span
                    style={{
                      fontWeight: 600,
                      fontSize: 12,
                      color: "var(--text-primary)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      flex: 1,
                    }}
                    title={run.displayTitle || run.name}
                  >
                    {run.displayTitle || run.name}
                  </span>
                </div>
                <div
                  style={{
                    marginTop: 4,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                    fontSize: 11,
                    color: "var(--text-muted)",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5, minWidth: 0, overflow: "hidden" }}>
                    <span className="ref-badge ref-head" style={{ maxWidth: 120, overflow: "hidden", textOverflow: "ellipsis" }}>
                      {run.branch || run.event}
                    </span>
                    <span style={{ fontFamily: "var(--font-mono)", flexShrink: 0 }}>{run.shortSha}</span>
                    {run.actor && (
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          color: "var(--text-secondary)",
                        }}
                        title={run.actor}
                      >
                        <User size={10} style={{ flexShrink: 0 }} />
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                          {run.actor}
                        </span>
                      </span>
                    )}
                  </span>
                  <span style={{ flexShrink: 0 }}>
                    {formatIsoShort(run.updatedAt || run.createdAt)}
                  </span>
                </div>
              </div>
              ))
            )}
          </div>
          </>
        )}
      </div>

      {/* RIGHT COLUMN: JOBS & STEPS DETAIL OR ARGO CD BROWSER DETAIL */}
      <div className="diff-container">
        {leftTab === "argo-apps" ? (
          <ArgoCdDeployView
            hasAnyServer={argoConfig.servers.length > 0}
            serverName={activeBrowserServer?.name ?? null}
            hasToken={Boolean(activeBrowserToken)}
            branch={null}
            mappedAppName={selectedBrowserArgoApp}
            appDetail={argoDetail}
            loading={argoLoading}
            syncing={argoSyncing}
            error={argoError}
            ciStatus={null}
            onRefresh={(hard) => void loadArgoApp(hard, false)}
            onSync={() => void handleArgoSync()}
            onOpenConfig={() => setShowArgoConfig(true)}
          />
        ) : !selectedRun ? (
          <div className="empty-state">
            Select a workflow run or pipeline on the left to inspect jobs, steps, and controls.
          </div>
        ) : (
          <>
            <div className="pane-header" style={{ flexWrap: "wrap", gap: 8 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
                  <StatusIcon status={selectedRun.status} size={15} />
                  <span style={{ fontWeight: 600, fontSize: 13 }}>
                    {selectedRun.name}
                  </span>
                  <span className={statusBadgeClass(selectedRun.status)}>
                    {selectedRun.status}
                  </span>
                </div>
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 3 }}>
                  {selectedRun.displayTitle} ·{" "}
                  <span style={{ fontFamily: "var(--font-mono)" }}>
                    {selectedRun.branch}@{selectedRun.shortSha}
                  </span>{" "}
                  · {selectedRun.event}
                  {selectedRun.actor ? ` · by ${selectedRun.actor}` : ""}
                </div>
              </div>

              <div style={{ display: "inline-flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                {(selectedRun.status === "running" || selectedRun.status === "queued") && (
                  <button
                    type="button"
                    className="btn btn-xs btn-danger"
                    disabled={actionBusy}
                    onClick={() => void handleCancel()}
                  >
                    <Square size={10} />
                    <span>Cancel</span>
                  </button>
                )}
                {!isGitLab && selectedRun.status === "failed" && (
                  <button
                    type="button"
                    className="btn btn-xs"
                    disabled={actionBusy}
                    onClick={() => void handleRerun(true)}
                  >
                    <RotateCcw size={11} />
                    <span>Re-run Failed</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={actionBusy}
                  onClick={() => void handleRerun(false)}
                >
                  <RotateCcw size={11} />
                  <span>{isGitLab ? "Retry Pipeline" : "Re-run All"}</span>
                </button>
                {selectedRun.htmlUrl && (
                  <button
                    type="button"
                    className="btn btn-xs btn-primary"
                    onClick={() => void gitApi.openExternalUrl(selectedRun.htmlUrl)}
                  >
                    <ExternalLink size={11} />
                    <span>Open Logs</span>
                  </button>
                )}
              </div>
            </div>

            {/* 2-Stage Delivery Bar: 1. CI/CD Pipeline -> 2. Argo CD Deploy */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "8px 12px",
                borderBottom: "1px solid var(--border)",
                background: "var(--bg-panel)",
                flexWrap: "wrap",
              }}
            >
              <button
                type="button"
                onClick={() => setDetailTab("ci")}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 7,
                  padding: "5px 10px",
                  borderRadius: 6,
                  cursor: "pointer",
                  fontSize: 11.5,
                  fontWeight: 600,
                  background:
                    detailTab === "ci" ? "var(--bg-selected)" : "var(--bg-app)",
                  color:
                    detailTab === "ci"
                      ? "var(--text-selected)"
                      : "var(--text-primary)",
                  border: `1px solid ${
                    detailTab === "ci" ? "var(--accent)" : "var(--border)"
                  }`,
                }}
              >
                <StatusIcon status={selectedRun.status} size={13} />
                <span>1. CI/CD</span>
                <span style={{ opacity: 0.85, fontWeight: 500 }}>
                  ({selectedRun.status})
                </span>
              </button>

              <ArrowRight size={14} color="var(--text-muted)" />

              <button
                type="button"
                onClick={() => setDetailTab("argo")}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 7,
                  padding: "5px 10px",
                  borderRadius: 6,
                  cursor: "pointer",
                  fontSize: 11.5,
                  fontWeight: 600,
                  background:
                    detailTab === "argo" ? "var(--bg-selected)" : "var(--bg-app)",
                  color:
                    detailTab === "argo"
                      ? "var(--text-selected)"
                      : "var(--text-primary)",
                  border: `1px solid ${
                    detailTab === "argo" ? "var(--accent)" : "var(--border)"
                  }`,
                }}
              >
                {argoDetail ? (
                  <ArgoHealthIcon health={argoDetail.healthStatus} size={13} />
                ) : (
                  <Rocket size={13} color="var(--accent)" />
                )}
                <span>
                  2. Argo CD
                  {mappedArgoTarget
                    ? ` · [${mappedArgoTarget.server.name}] ${mappedArgoTarget.appName}`
                    : ""}
                </span>
                {argoDetail ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 500 }}>
                    <span style={{ color: argoSyncColor(argoDetail.syncStatus) }}>
                      {argoDetail.syncStatus}
                    </span>
                    <span>·</span>
                    <span style={{ color: argoHealthColor(argoDetail.healthStatus) }}>
                      {argoDetail.healthStatus}
                    </span>
                    {argoDetail.operationFinishedAt && (
                      <>
                        <span>·</span>
                        <span style={{ color: "var(--text-secondary)", fontWeight: 400 }}>
                          {formatArgoTimeAgo(argoDetail.operationFinishedAt, isVi)}
                        </span>
                      </>
                    )}
                  </span>
                ) : (
                  <span style={{ opacity: 0.75, fontWeight: 400 }}>
                    {argoConfig.servers.length === 0
                      ? "(Configure)"
                      : !mappedArgoTarget
                      ? "(No mapping)"
                      : !mappedArgoTarget.token
                      ? "(Sign in)"
                      : argoLoading
                      ? "(Loading…)"
                      : ""}
                  </span>
                )}
              </button>

              {argoWatching && (
                <span
                  style={{
                    fontSize: 11,
                    color: "var(--accent)",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    marginLeft: "auto",
                  }}
                >
                  <Loader2 size={11} className="ci-spin" />
                  <span>Tracking Argo CD (20s)…</span>
                </span>
              )}
            </div>

            {detailTab === "argo" ? (
              <ArgoCdDeployView
                hasAnyServer={argoConfig.servers.length > 0}
                serverName={mappedArgoTarget?.server.name ?? null}
                hasToken={Boolean(mappedArgoTarget?.token)}
                branch={activeBranchForArgo}
                mappedAppName={mappedArgoTarget?.appName ?? null}
                appDetail={argoDetail}
                loading={argoLoading}
                syncing={argoSyncing}
                error={argoError}
                ciStatus={selectedRun.status}
                onRefresh={(hard) => void loadArgoApp(hard, false)}
                onSync={() => void handleArgoSync()}
                onOpenConfig={() => setShowArgoConfig(true)}
              />
            ) : (
              <div style={{ flex: 1, overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              {loadingJobs ? (
                <SkeletonDetail cards={3} />
              ) : jobs.length === 0 ? (
                <div className="empty-state">No jobs reported yet for this run.</div>
              ) : (
                jobs.map((job) => (
                  <div
                    key={job.id}
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: 7,
                      overflow: "hidden",
                      background: "var(--bg-app)",
                    }}
                  >
                    <div className="pane-header" style={{ padding: "7px 10px" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                        <StatusIcon status={job.status} size={13} />
                        <span>{job.name}</span>
                        {isGitLab && job.stage && (
                          <span className="ref-badge ref-remoteBranch">{job.stage}</span>
                        )}
                      </span>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        {job.steps.length > 0 && (
                          <span style={{ fontSize: 10.5, color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
                            {job.steps.filter((s) => s.status === "success" || s.status === "failed" || s.status === "cancelled").length}/
                            {job.steps.length} steps
                          </span>
                        )}
                        <span style={{ fontSize: 11, color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
                          {formatDuration(job.startedAt, job.completedAt, nowMs)}
                        </span>
                        {job.htmlUrl && (
                          <button
                            type="button"
                            className="btn btn-xs btn-icon"
                            title="Open Job Logs in Browser"
                            onClick={() => void gitApi.openExternalUrl(job.htmlUrl)}
                          >
                            <ExternalLink size={10} />
                          </button>
                        )}
                      </div>
                    </div>

                    {job.steps.length > 0 && (job.status === "running" || job.status === "queued") && (
                      <div
                        style={{
                          height: 3,
                          background: "var(--border-subtle)",
                          width: "100%",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            height: "100%",
                            width: `${Math.round(
                              (job.steps.filter((s) => s.status === "success" || s.status === "failed" || s.status === "cancelled").length /
                                job.steps.length) *
                                100
                            )}%`,
                            background: "var(--amber)",
                            transition: "width 0.3s ease",
                          }}
                        />
                      </div>
                    )}

                    {job.steps.length > 0 && (
                      <div style={{ padding: "4px 10px 6px" }}>
                        {job.steps.map((step) => (
                          <div
                            key={`${job.id}-${step.number}`}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 7,
                              padding: "3px 0",
                              fontSize: 11.5,
                              color:
                                step.status === "failed"
                                  ? "var(--red)"
                                  : "var(--text-secondary)",
                              borderBottom: "1px solid var(--border-subtle)",
                            }}
                          >
                            <StatusIcon status={step.status} size={11} />
                            <span style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, color: "var(--text-muted)", minWidth: 18 }}>
                              {step.number}.
                            </span>
                            <span>{step.name}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
              </div>
            )}
          </>
        )}
      </div>

      {/* ARGO CD CONFIG MODAL */}
      {showArgoConfig && (
        <ArgoCdConfigModal
          repoPath={repo.rootPath}
          localBranches={localBranches}
          initialConfig={argoConfig}
          onClose={() => setShowArgoConfig(false)}
          onSaved={(nextCfg) => {
            setArgoConfig(nextCfg);
            setArgoConfigVersion((v) => v + 1);
            if (
              !nextCfg.servers.some((s) => s.id === selectedArgoServerId) &&
              nextCfg.servers[0]
            ) {
              setSelectedArgoServerId(nextCfg.servers[0].id);
            }
            onToast("Saved Argo CD configuration.");
          }}
        />
      )}

      {/* TOKEN SETTINGS MODAL */}
      {showTokenModal && info && (
        <div className="modal-backdrop" onClick={() => setShowTokenModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>{isGitLab ? "GitLab" : "GitHub"} Access Token — {info.host}</span>
              <button type="button" className="btn btn-xs btn-icon" onClick={() => setShowTokenModal(false)}>
                <X size={14} />
              </button>
            </div>
            <div className="modal-body">
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                {info.hasCliToken
                  ? "GitHub CLI (`gh auth token`) is already authenticated on this machine. Leave blank to use it, or enter a PAT to override."
                  : `Paste a Personal Access Token for ${info.host} (shared with Pull Requests).`}
              </div>
              <label className="form-label">
                <span>Personal Access Token</span>
                <input
                  type="password"
                  className="input-field"
                  placeholder={isGitLab ? "glpat-..." : "ghp_... or github_pat_..."}
                  value={tokenDraft}
                  onChange={(e) => setTokenDraft(e.target.value)}
                  autoFocus
                />
              </label>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn" onClick={() => setShowTokenModal(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={handleSaveToken}>
                Save Token
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
