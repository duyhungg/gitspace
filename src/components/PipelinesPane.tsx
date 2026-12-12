import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Ban,
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Square,
  X,
  XCircle,
} from "lucide-react";
import { gitApi } from "../lib/ipc";
import { SkeletonDetail, SkeletonRows } from "./LoadingSkeleton";
import type {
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
  }, [info, repo.rootPath, branchFilter, token, selectedRunId, onToast]);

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
              disabled={loadingRuns || isSyncing}
              title="Refresh Pipelines"
              onClick={() => void loadRuns(false)}
            >
              <RefreshCw size={11} className={loadingRuns || isSyncing ? "ci-spin" : undefined} />
            </button>
          </div>
        </div>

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
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5, minWidth: 0 }}>
                    <span className="ref-badge ref-head" style={{ maxWidth: 135, overflow: "hidden", textOverflow: "ellipsis" }}>
                      {run.branch || run.event}
                    </span>
                    <span style={{ fontFamily: "var(--font-mono)" }}>{run.shortSha}</span>
                  </span>
                  <span style={{ flexShrink: 0 }}>
                    {formatIsoShort(run.updatedAt || run.createdAt)}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* RIGHT COLUMN: JOBS & STEPS DETAIL */}
      <div className="diff-container">
        {!selectedRun ? (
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
          </>
        )}
      </div>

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
