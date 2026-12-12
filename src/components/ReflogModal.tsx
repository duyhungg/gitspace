import React, { useEffect, useMemo, useState } from "react";
import {
  Copy,
  GitBranch,
  GitCommitHorizontal,
  History,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { gitApi } from "../lib/ipc";
import { SkeletonRows } from "./LoadingSkeleton";
import type { BranchItem, ReflogEntry, ResetMode } from "../types/git";

const ACTION_FILTERS = [
  "all",
  "reset",
  "rebase",
  "commit",
  "checkout",
  "merge",
  "cherry-pick",
] as const;

function formatRelativeTime(unixSeconds: number): string {
  if (!unixSeconds) return "";
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(unixSeconds * 1000).toISOString().slice(0, 10);
}

function actionBadgeClass(action: string): string {
  switch (action) {
    case "commit":
      return "ref-badge ref-localBranch";
    case "reset":
    case "rebase":
      return "ref-badge ref-tag";
    case "merge":
    case "cherry-pick":
      return "ref-badge ref-remoteBranch";
    default:
      return "ref-badge ref-head";
  }
}

export const ReflogModal: React.FC<{
  repoPath: string;
  branches: BranchItem[];
  isBusy: boolean;
  onClose: () => void;
  onCreateBranchAtCommit: (oid: string) => void;
  onCheckoutCommit: (oid: string) => void;
  onCherryPickCommit: (oid: string) => void;
  onResetToCommit: (oid: string, mode: ResetMode) => void;
}> = ({
  repoPath,
  branches,
  isBusy,
  onClose,
  onCreateBranchAtCommit,
  onCheckoutCommit,
  onCherryPickCommit,
  onResetToCommit,
}) => {
  const [refName, setRefName] = useState("HEAD");
  const [entries, setEntries] = useState<ReflogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState<string>("all");
  const [query, setQuery] = useState("");

  const localBranches = useMemo(
    () => branches.filter((b) => !b.isRemote),
    [branches]
  );

  const loadReflog = async (targetRef: string) => {
    setLoading(true);
    setError(null);
    try {
      const list = await gitApi.getReflog(repoPath, targetRef, 250);
      setEntries(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReflog(refName);
  }, [repoPath, refName]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((item) => {
      if (actionFilter !== "all" && item.action !== actionFilter) return false;
      if (!q) return true;
      return (
        item.selector.toLowerCase().includes(q) ||
        item.shortOid.toLowerCase().includes(q) ||
        item.message.toLowerCase().includes(q) ||
        item.commitSubject.toLowerCase().includes(q)
      );
    });
  }, [entries, actionFilter, query]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card modal-card-wide"
        style={{ maxWidth: 980, height: "80vh" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <History size={15} color="var(--accent)" />
            <span>Git Reflog &amp; Recovery</span>
            <span style={{ fontSize: 11.5, color: "var(--text-muted)", fontWeight: 400 }}>
              ({filtered.length} / {entries.length} entries)
            </span>
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <select
              className="input-field"
              style={{ padding: "3px 8px", fontSize: 11.5 }}
              value={refName}
              onChange={(e) => setRefName(e.target.value)}
            >
              <option value="HEAD">HEAD (All local movements)</option>
              {localBranches.map((b) => (
                <option key={b.name} value={b.name}>
                  {b.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-xs"
              disabled={loading}
              onClick={() => void loadReflog(refName)}
            >
              <RefreshCw size={11} />
              <span>Refresh</span>
            </button>
            <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
              <X size={14} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ gap: 10 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <div className="conventional-chips">
              {ACTION_FILTERS.map((act) => (
                <button
                  key={act}
                  type="button"
                  className="chip"
                  style={
                    actionFilter === act
                      ? {
                          background: "var(--accent)",
                          borderColor: "var(--accent)",
                          color: "#ffffff",
                        }
                      : undefined
                  }
                  onClick={() => setActionFilter(act)}
                >
                  {act}
                </button>
              ))}
            </div>

            <div style={{ display: "inline-flex", alignItems: "center", gap: 5, minWidth: 220 }}>
              <Search size={12} color="var(--text-muted)" />
              <input
                type="text"
                className="input-field"
                style={{ flex: 1, padding: "3px 8px", fontSize: 11.5 }}
                placeholder="Filter reflog message, SHA, selector…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>

          {error && (
            <div className="error-banner" style={{ borderRadius: 6 }}>
              <span>{error}</span>
            </div>
          )}

          <div
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: "auto",
              border: "1px solid var(--border)",
              borderRadius: 7,
              background: "var(--bg-app)",
            }}
          >
            {loading ? (
              <SkeletonRows count={8} compact />
            ) : filtered.length === 0 ? (
              <div className="empty-state">
                No reflog entries match the current filter.
              </div>
            ) : (
              filtered.map((entry) => (
                <div
                  key={`${entry.selector}:${entry.oid}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "7px 10px",
                    borderBottom: "1px solid var(--border-subtle)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 8, minWidth: 0, flex: 1 }}>
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: 11,
                        color: "var(--text-muted)",
                        minWidth: 74,
                        flexShrink: 0,
                      }}
                    >
                      {entry.selector}
                    </span>
                    <span className={actionBadgeClass(entry.action)} style={{ minWidth: 66, justifyContent: "center" }}>
                      {entry.action}
                    </span>
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: 11.5,
                        color: "var(--accent)",
                        minWidth: 64,
                        flexShrink: 0,
                      }}
                    >
                      {entry.shortOid}
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: 12,
                          color: "var(--text-primary)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                        title={entry.message}
                      >
                        {entry.message}
                      </div>
                      {entry.commitSubject && (
                        <div
                          style={{
                            fontSize: 11,
                            color: "var(--text-muted)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                          title={entry.commitSubject}
                        >
                          {entry.commitSubject}
                        </div>
                      )}
                    </div>
                  </div>

                  <div style={{ display: "inline-flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
                    <span style={{ fontSize: 11, color: "var(--text-muted)", minWidth: 62, textAlign: "right" }}>
                      {formatRelativeTime(entry.timestamp)}
                    </span>
                    <button
                      type="button"
                      className="btn btn-xs btn-icon"
                      title={`Copy full SHA (${entry.shortOid})`}
                      onClick={() => void navigator.clipboard?.writeText(entry.oid)}
                    >
                      <Copy size={10} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-success"
                      disabled={isBusy}
                      title="Create a new branch at this commit to recover it safely"
                      onClick={() => onCreateBranchAtCommit(entry.oid)}
                    >
                      <GitBranch size={10} />
                      <span>Recover Branch</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs"
                      disabled={isBusy}
                      title="Checkout this commit (Detached HEAD)"
                      onClick={() => onCheckoutCommit(entry.oid)}
                    >
                      Checkout
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs"
                      disabled={isBusy}
                      title="Cherry-pick this commit onto current branch"
                      onClick={() => onCherryPickCommit(entry.oid)}
                    >
                      <GitCommitHorizontal size={10} />
                      <span>Pick</span>
                    </button>
                    <select
                      className="btn btn-xs"
                      value=""
                      disabled={isBusy}
                      onChange={(e) => {
                        const mode = e.target.value as ResetMode;
                        if (!mode) return;
                        onResetToCommit(entry.oid, mode);
                      }}
                    >
                      <option value="">Reset…</option>
                      <option value="soft">Soft</option>
                      <option value="mixed">Mixed</option>
                      <option value="hard">Hard</option>
                    </select>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: "space-between" }}>
          <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
            Tip: Use <strong>Recover Branch</strong> to safely restore commits lost after a reset or rebase.
          </span>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
