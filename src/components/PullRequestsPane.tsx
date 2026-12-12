import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FileDiff,
  GitBranch,
  GitMerge,
  GitPullRequest,
  KeyRound,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  X,
} from "lucide-react";
import { gitApi } from "../lib/ipc";
import { SkeletonDetail, SkeletonRows } from "./LoadingSkeleton";
import type {
  HostingRemoteInfo,
  PullRequestDetail,
  PullRequestSummary,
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

interface PullRequestsPaneProps {
  repo: RepositorySummary;
  isBusy: boolean;
  onRefreshRepo: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const PullRequestsPane: React.FC<PullRequestsPaneProps> = ({
  repo,
  isBusy,
  onRefreshRepo,
  onToast,
}) => {
  const [info, setInfo] = useState<HostingRemoteInfo | null>(null);
  const [token, setToken] = useState("");
  const [showTokenModal, setShowTokenModal] = useState(false);
  const [tokenDraft, setTokenDraft] = useState("");

  const [stateFilter, setStateFilter] = useState<"open" | "closed" | "all">("open");
  const [searchText, setSearchText] = useState("");
  const [prs, setPrs] = useState<PullRequestSummary[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedNumber, setSelectedNumber] = useState<number | null>(null);
  const [detail, setDetail] = useState<PullRequestDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailTab, setDetailTab] = useState<"conversation" | "files">("conversation");
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);

  const [reviewBody, setReviewBody] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  // Create PR Modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newHead, setNewHead] = useState(repo.status.branch.head || "");
  const [newBase, setNewBase] = useState("main");
  const [newDraft, setNewDraft] = useState(false);

  useEffect(() => {
    setNewHead(repo.status.branch.head || "");
    const localNames = repo.branches.filter((b) => !b.isRemote).map((b) => b.name);
    if (localNames.includes("main")) setNewBase("main");
    else if (localNames.includes("master")) setNewBase("master");
    else if (localNames.includes("develop")) setNewBase("develop");
  }, [repo.status.branch.head, repo.branches]);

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
          setListError(err instanceof Error ? err.message : String(err));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repo.rootPath]);

  const loadList = useCallback(async () => {
    if (!info || info.provider === "unknown") return;
    setLoadingList(true);
    setListError(null);
    try {
      const items = await gitApi.listPullRequests(
        repo.rootPath,
        stateFilter,
        token || null
      );
      setPrs(items);
      if (items.length > 0 && !items.some((p) => p.number === selectedNumber)) {
        setSelectedNumber(items[0].number);
      } else if (items.length === 0) {
        setSelectedNumber(null);
        setDetail(null);
      }
    } catch (err) {
      setListError(err instanceof Error ? err.message : String(err));
      setPrs([]);
    } finally {
      setLoadingList(false);
    }
  }, [info, repo.rootPath, stateFilter, token, selectedNumber]);

  useEffect(() => {
    if (info && info.provider !== "unknown") {
      void loadList();
    }
  }, [info, stateFilter, token]);

  const loadDetail = useCallback(
    async (prNum: number) => {
      setLoadingDetail(true);
      try {
        const d = await gitApi.getPullRequestDetail(
          repo.rootPath,
          prNum,
          token || null
        );
        setDetail(d);
        setSelectedFilePath(d.files[0]?.path ?? null);
      } catch (err) {
        setListError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingDetail(false);
      }
    },
    [repo.rootPath, token]
  );

  useEffect(() => {
    if (selectedNumber != null) {
      void loadDetail(selectedNumber);
    }
  }, [selectedNumber, loadDetail]);

  const filteredPrs = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return prs;
    return prs.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        String(p.number).includes(q) ||
        p.author.toLowerCase().includes(q) ||
        p.headBranch.toLowerCase().includes(q)
    );
  }, [prs, searchText]);

  const selectedFile =
    detail?.files.find((f) => f.path === selectedFilePath) ??
    detail?.files[0] ??
    null;

  const isGitLab = info?.provider === "gitlab";
  const prTerm = isGitLab ? "MR" : "PR";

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

  const handleSubmitReview = async (
    event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT"
  ) => {
    if (!detail) return;
    if (event === "COMMENT" && !reviewBody.trim()) return;
    setActionBusy(true);
    try {
      await gitApi.submitPrReview(
        repo.rootPath,
        detail.summary.number,
        event,
        reviewBody,
        token || null
      );
      setReviewBody("");
      onToast(
        event === "APPROVE"
          ? `Approved ${prTerm} #${detail.summary.number}`
          : event === "REQUEST_CHANGES"
          ? `Requested changes on ${prTerm} #${detail.summary.number}`
          : `Posted comment on ${prTerm} #${detail.summary.number}`
      );
      await loadDetail(detail.summary.number);
    } catch (err) {
      setListError(err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(false);
    }
  };

  const handleMergePr = async (method: "merge" | "squash" | "rebase") => {
    if (!detail) return;
    if (
      !window.confirm(
        `Merge ${prTerm} #${detail.summary.number} (${detail.summary.title}) using '${method}'?`
      )
    ) {
      return;
    }
    setActionBusy(true);
    try {
      await gitApi.mergePullRequest(
        repo.rootPath,
        detail.summary.number,
        method,
        token || null
      );
      onToast(`Merged ${prTerm} #${detail.summary.number}`);
      await loadList();
      await onRefreshRepo();
    } catch (err) {
      setListError(err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(false);
    }
  };

  const handleCheckoutPr = async () => {
    if (!detail) return;
    setActionBusy(true);
    try {
      await gitApi.checkoutPrBranch(
        repo.rootPath,
        detail.summary.number,
        detail.summary.headBranch
      );
      await onRefreshRepo();
      onToast(`Checked out ${prTerm} #${detail.summary.number} locally`);
    } catch (err) {
      setListError(err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(false);
    }
  };

  const handleCreatePr = async () => {
    if (!newTitle.trim() || !newHead.trim() || !newBase.trim()) return;
    setActionBusy(true);
    try {
      const created = await gitApi.createPullRequest(
        repo.rootPath,
        newTitle.trim(),
        newBody,
        newHead.trim(),
        newBase.trim(),
        newDraft,
        token || null
      );
      setShowCreateModal(false);
      setNewTitle("");
      setNewBody("");
      onToast(`Created ${prTerm} #${created.number}`);
      await loadList();
      setSelectedNumber(created.number);
    } catch (err) {
      setListError(err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(false);
    }
  };

  if (info && info.provider === "unknown") {
    return (
      <div className="empty-state">
        <GitPullRequest size={36} color="var(--text-muted)" />
        <div style={{ fontWeight: 600, fontSize: 14 }}>
          No GitHub or GitLab remote detected
        </div>
        <div style={{ maxWidth: 420, fontSize: 12, color: "var(--text-secondary)" }}>
          Configure an <code>origin</code> remote pointing to GitHub or GitLab
          (including self-hosted GitLab) in Repository Settings to view and
          review Pull / Merge Requests directly inside Git Space.
        </div>
      </div>
    );
  }

  return (
    <div className="working-copy-grid" style={{ gridTemplateColumns: "340px 1fr" }}>
      {/* LEFT COLUMN: PR LIST */}
      <div className="file-lists-column">
        <div className="pane-header" style={{ flexWrap: "wrap", gap: 6 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}>
            <GitPullRequest size={13} color="var(--accent)" />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {info ? `${isGitLab ? "GitLab" : "GitHub"} · ${info.projectPath}` : "Pull Requests"}
            </span>
          </span>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <button
              type="button"
              className="btn btn-xs btn-icon"
              title={
                token
                  ? "Personal Access Token saved (click to edit)"
                  : info?.hasCliToken
                  ? "Using `gh auth token` automatically (click to set PAT)"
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
              disabled={loadingList}
              title="Refresh Pull Requests"
              onClick={() => void loadList()}
            >
              <RefreshCw size={11} />
            </button>
            <button
              type="button"
              className="btn btn-xs btn-primary"
              onClick={() => setShowCreateModal(true)}
            >
              <Plus size={11} />
              <span>New {prTerm}</span>
            </button>
          </div>
        </div>

        <div
          style={{
            padding: "6px 8px",
            borderBottom: "1px solid var(--border)",
            display: "flex",
            flexDirection: "column",
            gap: 6,
            background: "var(--bg-panel)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div className="segmented-control">
              {(["open", "closed", "all"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`segmented-btn ${stateFilter === st ? "active" : ""}`}
                  style={{ padding: "2px 8px", fontSize: 11 }}
                  onClick={() => setStateFilter(st)}
                >
                  {st[0].toUpperCase() + st.slice(1)}
                </button>
              ))}
            </div>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 4, flex: 1 }}>
              <Search size={11} color="var(--text-muted)" />
              <input
                type="text"
                className="input-field"
                style={{ width: "100%", padding: "2px 6px", fontSize: 11.5 }}
                placeholder={`Filter ${prTerm}s…`}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
            </div>
          </div>

          {!token && info && !info.hasCliToken && (
            <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
              Public read mode. Click the <KeyRound size={10} style={{ verticalAlign: "middle" }} /> key icon to add a token for private repos, reviews &amp; merges.
            </div>
          )}
        </div>

        {listError && (
          <div className="error-banner" style={{ fontSize: 11.5 }}>
            <span>{listError}</span>
            <button
              type="button"
              className="btn btn-xs btn-icon"
              onClick={() => setListError(null)}
            >
              <X size={11} />
            </button>
          </div>
        )}

        <div className="file-list" style={{ padding: 4 }}>
          {loadingList ? (
            <SkeletonRows count={7} compact />
          ) : filteredPrs.length === 0 ? (
            <div className="empty-state">
              No {stateFilter} {prTerm}s found.
            </div>
          ) : (
            filteredPrs.map((pr) => (
              <div
                key={pr.number}
                onClick={() => setSelectedNumber(pr.number)}
                style={{
                  padding: "8px 9px",
                  borderRadius: 6,
                  cursor: "pointer",
                  marginBottom: 3,
                  background:
                    selectedNumber === pr.number
                      ? "var(--bg-selected)"
                      : "transparent",
                  border:
                    selectedNumber === pr.number
                      ? "1px solid var(--border)"
                      : "1px solid transparent",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <span style={{ fontWeight: 600, fontSize: 12, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <span style={{ color: "var(--accent)", fontFamily: "var(--font-mono)", marginRight: 5 }}>
                      #{pr.number}
                    </span>
                    {pr.title}
                  </span>
                  {pr.draft && <span className="ref-badge ref-tag">Draft</span>}
                </div>
                <div
                  style={{
                    marginTop: 4,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    fontSize: 11,
                    color: "var(--text-muted)",
                    gap: 6,
                  }}
                >
                  <span style={{ fontFamily: "var(--font-mono)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {pr.headBranch} → {pr.baseBranch}
                  </span>
                  <span style={{ flexShrink: 0 }}>
                    {pr.author} · {formatIsoShort(pr.updatedAt)}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* RIGHT COLUMN: PR DETAIL & CODE REVIEW */}
      <div className="diff-container">
        {loadingDetail ? (
          <SkeletonDetail cards={3} />
        ) : !detail ? (
          <div className="empty-state">
            Select a {prTerm} on the left to inspect diff, comments, and submit reviews.
          </div>
        ) : (
          <>
            <div className="pane-header" style={{ flexWrap: "wrap", gap: 8 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span className={`ref-badge ${detail.summary.state === "open" ? "ref-localBranch" : detail.summary.state === "merged" ? "ref-remoteBranch" : "ref-tag"}`}>
                    {detail.summary.state}
                  </span>
                  <span style={{ fontFamily: "var(--font-mono)", color: "var(--accent)" }}>
                    #{detail.summary.number}
                  </span>
                  <span style={{ fontWeight: 600, fontSize: 13 }}>
                    {detail.summary.title}
                  </span>
                </div>
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 3, fontFamily: "var(--font-mono)" }}>
                  {detail.summary.author} wants to merge {detail.summary.headBranch} → {detail.summary.baseBranch}
                </div>
              </div>

              <div style={{ display: "inline-flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isBusy || actionBusy}
                  onClick={() => void handleCheckoutPr()}
                >
                  <GitBranch size={11} />
                  <span>Checkout {prTerm}</span>
                </button>
                {detail.summary.state === "open" && (
                  <select
                    className="btn btn-xs btn-success"
                    value=""
                    disabled={isBusy || actionBusy}
                    onChange={(e) => {
                      const m = e.target.value as "merge" | "squash" | "rebase";
                      if (!m) return;
                      void handleMergePr(m);
                    }}
                  >
                    <option value="">Merge {prTerm}…</option>
                    <option value="merge">Create Merge Commit</option>
                    <option value="squash">Squash &amp; Merge</option>
                    <option value="rebase">Rebase &amp; Merge</option>
                  </select>
                )}
                {detail.summary.htmlUrl && (
                  <button
                    type="button"
                    className="btn btn-xs btn-icon"
                    title="Open in Browser"
                    onClick={() => void gitApi.openExternalUrl(detail.summary.htmlUrl)}
                  >
                    <ExternalLink size={11} />
                  </button>
                )}
              </div>
            </div>

            <div
              style={{
                padding: "6px 10px",
                borderBottom: "1px solid var(--border)",
                background: "var(--bg-panel)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div className="segmented-control">
                <button
                  type="button"
                  className={`segmented-btn ${detailTab === "conversation" ? "active" : ""}`}
                  onClick={() => setDetailTab("conversation")}
                >
                  <MessageSquare size={11} />
                  <span>Conversation ({detail.comments.length})</span>
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${detailTab === "files" ? "active" : ""}`}
                  onClick={() => setDetailTab("files")}
                >
                  <FileDiff size={11} />
                  <span>Files Changed ({detail.files.length})</span>
                </button>
              </div>
            </div>

            {detailTab === "conversation" ? (
              <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
                <div style={{ flex: 1, overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 7,
                      border: "1px solid var(--border)",
                      background: "var(--bg-panel)",
                    }}
                  >
                    <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 6 }}>
                      Description by <strong>{detail.summary.author}</strong>
                    </div>
                    <div style={{ whiteSpace: "pre-wrap", fontSize: 12.5, lineHeight: 1.5, userSelect: "text" }}>
                      {detail.body.trim() || "(No description provided)"}
                    </div>
                  </div>

                  {detail.comments.map((c) => (
                    <div
                      key={c.id}
                      style={{
                        padding: 10,
                        borderRadius: 7,
                        border: "1px solid var(--border)",
                        background: "var(--bg-app)",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11, color: "var(--text-muted)", marginBottom: 5 }}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <strong style={{ color: "var(--text-primary)" }}>{c.author}</strong>
                          {c.state && (
                            <span className={`ref-badge ${c.state === "APPROVED" ? "ref-localBranch" : c.state === "CHANGES_REQUESTED" ? "ref-tag" : "ref-head"}`}>
                              {c.state}
                            </span>
                          )}
                        </span>
                        <span>{formatIsoShort(c.createdAt)}</span>
                      </div>
                      <div style={{ whiteSpace: "pre-wrap", fontSize: 12, lineHeight: 1.45, userSelect: "text" }}>
                        {c.body || "(Submitted review without comment)"}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Review Composer */}
                <div className="commit-box" style={{ borderTop: "1px solid var(--border)" }}>
                  <textarea
                    className="commit-textarea"
                    style={{ minHeight: 62, fontFamily: "var(--font-sans)" }}
                    placeholder={`Write a review comment for ${prTerm} #${detail.summary.number}…`}
                    value={reviewBody}
                    onChange={(e) => setReviewBody(e.target.value)}
                  />
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-xs"
                      disabled={actionBusy || !reviewBody.trim()}
                      onClick={() => void handleSubmitReview("COMMENT")}
                    >
                      <Send size={11} />
                      <span>Comment</span>
                    </button>
                    {!isGitLab && (
                      <button
                        type="button"
                        className="btn btn-xs btn-danger"
                        disabled={actionBusy || !reviewBody.trim()}
                        onClick={() => void handleSubmitReview("REQUEST_CHANGES")}
                      >
                        Request Changes
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-xs btn-success"
                      disabled={actionBusy}
                      onClick={() => void handleSubmitReview("APPROVE")}
                    >
                      <CheckCircle2 size={11} />
                      <span>Approve</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "260px 1fr" }}>
                <div style={{ borderRight: "1px solid var(--border)", overflowY: "auto", padding: 4 }}>
                  {detail.files.map((f) => (
                    <div
                      key={f.path}
                      className={`file-row ${selectedFile?.path === f.path ? "selected" : ""}`}
                      onClick={() => setSelectedFilePath(f.path)}
                    >
                      <span className="file-row-path" title={f.path}>
                        <span>{f.path}</span>
                      </span>
                      <span style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, flexShrink: 0 }}>
                        <span style={{ color: "var(--green)" }}>+{f.additions}</span>{" "}
                        <span style={{ color: "var(--red)" }}>-{f.deletions}</span>
                      </span>
                    </div>
                  ))}
                </div>
                <div className="diff-scroll" style={{ padding: 0 }}>
                  {selectedFile ? (
                    <div>
                      <div className="pane-header" style={{ fontFamily: "var(--font-mono)" }}>
                        <span>{selectedFile.path}</span>
                        <span>
                          <span style={{ color: "var(--green)" }}>+{selectedFile.additions}</span>{" "}
                          <span style={{ color: "var(--red)" }}>-{selectedFile.deletions}</span>
                        </span>
                      </div>
                      <pre
                        style={{
                          margin: 0,
                          padding: "8px 0",
                          fontFamily: "var(--font-mono)",
                          fontSize: 11.5,
                          lineHeight: "19px",
                        }}
                      >
                        {(selectedFile.patch || "(Binary or large diff — open in browser or Checkout PR locally)")
                          .split("\n")
                          .map((line, idx) => {
                            const bg = line.startsWith("+")
                              ? "var(--green-bg)"
                              : line.startsWith("-")
                              ? "var(--red-bg)"
                              : line.startsWith("@@")
                              ? "var(--bg-hunk)"
                              : "transparent";
                            const color = line.startsWith("@@")
                              ? "var(--accent)"
                              : "var(--text-primary)";
                            return (
                              <div
                                key={idx}
                                style={{
                                  padding: "0 12px",
                                  background: bg,
                                  color,
                                  whiteSpace: "pre",
                                }}
                              >
                                {line}
                              </div>
                            );
                          })}
                      </pre>
                    </div>
                  ) : (
                    <div className="empty-state">No changed files in this {prTerm}.</div>
                  )}
                </div>
              </div>
            )}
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
                  ? "GitHub CLI (`gh auth token`) is already authenticated on this machine. You can leave this blank or override it with a Personal Access Token."
                  : `Paste a Personal Access Token (PAT) for ${info.host} with repo / api scope. Stored locally on this machine.`}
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

      {/* CREATE PR / MR MODAL */}
      {showCreateModal && (
        <div className="modal-backdrop" onClick={() => setShowCreateModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <GitMerge size={14} color="var(--accent)" />
                <span>Create {isGitLab ? "Merge Request" : "Pull Request"}</span>
              </span>
              <button type="button" className="btn btn-xs btn-icon" onClick={() => setShowCreateModal(false)}>
                <X size={14} />
              </button>
            </div>
            <div className="modal-body">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <label className="form-label">
                  <span>Source (Head) Branch</span>
                  <input
                    type="text"
                    className="input-field"
                    value={newHead}
                    onChange={(e) => setNewHead(e.target.value)}
                  />
                </label>
                <label className="form-label">
                  <span>Target (Base) Branch</span>
                  <input
                    type="text"
                    className="input-field"
                    value={newBase}
                    onChange={(e) => setNewBase(e.target.value)}
                  />
                </label>
              </div>
              <label className="form-label">
                <span>Title</span>
                <input
                  type="text"
                  className="input-field"
                  placeholder="feat: add Pull Request review panel"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  autoFocus
                />
              </label>
              <label className="form-label">
                <span>Description</span>
                <textarea
                  className="commit-textarea"
                  style={{ minHeight: 110, fontFamily: "var(--font-sans)" }}
                  placeholder="Summary of changes…"
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                />
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={newDraft}
                  onChange={(e) => setNewDraft(e.target.checked)}
                />
                <span>Create as Draft {prTerm}</span>
              </label>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn" onClick={() => setShowCreateModal(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={actionBusy || !newTitle.trim() || !newHead.trim() || !newBase.trim()}
                onClick={() => void handleCreatePr()}
              >
                {actionBusy ? "Creating…" : `Create ${prTerm}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
