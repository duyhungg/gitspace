import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Copy,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  RotateCcw,
  Search,
  Tag,
  X,
} from "lucide-react";
import { gitApi } from "../lib/ipc";
import type {
  BranchItem,
  CommitDetails,
  CommitGraphRow,
  FileDiff,
  GraphQueryOptions,
  ResetMode,
} from "../types/git";
import { DiffViewer, type DiffDisplayMode } from "./DiffViewer";
import { FileTreeList } from "./FileTreeList";

const ROW_HEIGHT = 30;
const LANE_WIDTH = 17;
const GRAPH_PADDING_LEFT = 15;

const SWIMLANE_COLORS = [
  "#3b82f6",
  "#3fb950",
  "#a371f7",
  "#f0883e",
  "#f778ba",
  "#56d4dd",
  "#e3b341",
  "#ff7b72",
];

function laneX(lane: number): number {
  return GRAPH_PADDING_LEFT + lane * LANE_WIDTH;
}

function rowCenterY(rowIndex: number): number {
  return rowIndex * ROW_HEIGHT + ROW_HEIGHT / 2;
}

function formatRelativeTime(unixSeconds: number): string {
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(unixSeconds * 1000).toISOString().slice(0, 10);
}

interface CommitGraphCanvasProps {
  repoPath: string;
  commits: CommitGraphRow[];
  branches: BranchItem[];
  query: GraphQueryOptions;
  diffDisplayMode: DiffDisplayMode;
  isBusy: boolean;
  compactJournalOnly?: boolean;
  onChangeQuery: (next: GraphQueryOptions) => void;
  onChangeDiffDisplayMode: (mode: DiffDisplayMode) => void;
  onSelectCommitFileDiff?: (diff: FileDiff | null) => void;
  onCheckoutCommit: (oid: string) => void;
  onCreateBranchAtCommit: (oid: string) => void;
  onCreateTagAtCommit: (oid: string) => void;
  onCherryPickCommit: (oid: string) => void;
  onRevertCommit: (oid: string) => void;
  onMergeCommit: (oid: string) => void;
  onRebaseOntoCommit: (oid: string) => void;
  onResetToCommit: (oid: string, mode: ResetMode) => void;
  onOpenBlame: (filePath: string) => void;
  onOpenFileHistory: (filePath: string) => void;
}

export const CommitGraphCanvas: React.FC<CommitGraphCanvasProps> = ({
  repoPath,
  commits,
  branches,
  query,
  diffDisplayMode,
  isBusy,
  compactJournalOnly = false,
  onChangeQuery,
  onChangeDiffDisplayMode,
  onSelectCommitFileDiff,
  onCheckoutCommit,
  onCreateBranchAtCommit,
  onCreateTagAtCommit,
  onCherryPickCommit,
  onRevertCommit,
  onMergeCommit,
  onRebaseOntoCommit,
  onResetToCommit,
  onOpenBlame,
  onOpenFileHistory,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [selectedOid, setSelectedOid] = useState<string | null>(
    commits[0]?.oid ?? null
  );
  const [details, setDetails] = useState<CommitDetails | null>(null);
  const [selectedCommitFile, setSelectedCommitFile] = useState<string | null>(
    null
  );
  const [commitDiff, setCommitDiff] = useState<FileDiff | null>(null);
  const [searchInput, setSearchInput] = useState(query.search ?? "");
  const [authorInput, setAuthorInput] = useState(query.author ?? "");

  useEffect(() => {
    if (commits.length > 0 && (!selectedOid || !commits.some((c) => c.oid === selectedOid))) {
      setSelectedOid(commits[0].oid);
    } else if (commits.length === 0) {
      setSelectedOid(null);
      setDetails(null);
      setCommitDiff(null);
    }
  }, [commits, selectedOid]);

  // Fetch commit details when `selectedOid` changes
  useEffect(() => {
    if (!selectedOid) {
      setDetails(null);
      setSelectedCommitFile(null);
      setCommitDiff(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const d = await gitApi.getCommitDetails(repoPath, selectedOid);
        if (cancelled) return;
        setDetails(d);
        const firstFile = d.files[0]?.path ?? null;
        setSelectedCommitFile(firstFile);
      } catch {
        if (!cancelled) setDetails(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repoPath, selectedOid]);

  // Fetch commit file diff when `selectedCommitFile` changes
  useEffect(() => {
    if (!selectedOid || !selectedCommitFile) {
      setCommitDiff(null);
      onSelectCommitFileDiff?.(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const d = await gitApi.getCommitFileDiff(
          repoPath,
          selectedOid,
          selectedCommitFile
        );
        if (cancelled) return;
        setCommitDiff(d);
        onSelectCommitFileDiff?.(d);
      } catch {
        if (!cancelled) setCommitDiff(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repoPath, selectedOid, selectedCommitFile, onSelectCommitFileDiff]);

  const maxLanes = useMemo(() => {
    let max = 1;
    for (const c of commits) {
      max = Math.max(max, c.graph.activeLaneCount, c.graph.lane + 1);
      for (const edge of c.graph.edgesToNextRow) {
        max = Math.max(max, edge.fromLane + 1, edge.toLane + 1);
      }
    }
    return Math.min(max, 14);
  }, [commits]);

  const graphColumnWidth = GRAPH_PADDING_LEFT * 2 + maxLanes * LANE_WIDTH;
  const totalHeight = commits.length * ROW_HEIGHT;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = graphColumnWidth * dpr;
    canvas.height = Math.max(1, totalHeight) * dpr;
    canvas.style.width = `${graphColumnWidth}px`;
    canvas.style.height = `${totalHeight}px`;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, graphColumnWidth, totalHeight);
    ctx.lineWidth = 2;
    ctx.lineCap = "round";

    commits.forEach((commit, rowIdx) => {
      const y1 = rowCenterY(rowIdx);
      const y2 = rowCenterY(rowIdx + 1);

      for (const edge of commit.graph.edgesToNextRow) {
        const x1 = laneX(edge.fromLane);
        const x2 = laneX(edge.toLane);
        const color = SWIMLANE_COLORS[edge.colorIndex % SWIMLANE_COLORS.length];

        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        if (x1 === x2) {
          ctx.lineTo(x2, y2);
        } else {
          const midY = (y1 + y2) / 2;
          ctx.bezierCurveTo(x1, midY, x2, midY, x2, y2);
        }
        ctx.stroke();
      }
    });

    commits.forEach((commit, rowIdx) => {
      const cx = laneX(commit.graph.lane);
      const cy = rowCenterY(rowIdx);
      const color =
        SWIMLANE_COLORS[commit.graph.colorIndex % SWIMLANE_COLORS.length];
      const isMerge = commit.parents.length > 1;

      ctx.beginPath();
      ctx.arc(cx, cy, isMerge ? 4.8 : 3.8, 0, Math.PI * 2);
      ctx.fillStyle = isMerge ? "#0d1117" : color;
      ctx.fill();
      ctx.lineWidth = 2.1;
      ctx.strokeStyle = color;
      ctx.stroke();
    });
  }, [commits, graphColumnWidth, totalHeight]);

  const applySearchFilter = () => {
    onChangeQuery({
      ...query,
      search: searchInput.trim() || null,
      author: authorInput.trim() || null,
    });
  };

  const graphMasterPane = (
    <div className="history-container">
      {/* Filter & Search Bar */}
      <div className="history-filter-bar">
        <select
          className="input-field"
          style={{ padding: "3px 7px", fontSize: 11.5 }}
          value={query.branch ?? "ALL"}
          onChange={(e) =>
            onChangeQuery({
              ...query,
              branch: e.target.value === "ALL" ? null : e.target.value,
            })
          }
        >
          <option value="ALL">All Branches & Tags</option>
          {branches.map((b) => (
            <option key={b.name} value={b.name}>
              {b.isRemote ? `remote: ${b.name}` : b.name}
            </option>
          ))}
        </select>

        <div style={{ display: "inline-flex", alignItems: "center", gap: 4, flex: 1, minWidth: 150 }}>
          <Search size={12} color="var(--text-muted)" />
          <input
            type="text"
            className="input-field"
            style={{ flex: 1, padding: "3px 8px", fontSize: 11.5 }}
            placeholder="Search commit message (Enter)…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && applySearchFilter()}
          />
        </div>

        <input
          type="text"
          className="input-field"
          style={{ width: 130, padding: "3px 8px", fontSize: 11.5 }}
          placeholder="Author…"
          value={authorInput}
          onChange={(e) => setAuthorInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && applySearchFilter()}
        />

        <button type="button" className="btn btn-xs" onClick={applySearchFilter}>
          Filter
        </button>

        {query.filePath && (
          <span className="env-pill">
            <span>File: {query.filePath}</span>
            <X
              size={11}
              style={{ cursor: "pointer" }}
              onClick={() => onChangeQuery({ ...query, filePath: null })}
            />
          </span>
        )}
      </div>

      {commits.length === 0 ? (
        <div className="empty-state">
          <span>No commits match the current repository or filter.</span>
        </div>
      ) : (
        <div className="history-scroll">
          <div className="history-table" style={{ height: totalHeight }}>
            <canvas ref={canvasRef} className="graph-canvas" />

            {commits.map((commit) => (
              <div
                key={commit.oid}
                className={`commit-row ${
                  selectedOid === commit.oid ? "selected" : ""
                }`}
                style={{ paddingLeft: graphColumnWidth }}
                onClick={() => setSelectedOid(commit.oid)}
              >
                <div className="commit-subject-cell">
                  {commit.refs.map((badge) => (
                    <span
                      key={`${badge.kind}:${badge.name}`}
                      className={`ref-badge ref-${badge.kind}`}
                    >
                      {badge.name}
                    </span>
                  ))}
                  <span className="commit-subject-text" title={commit.subject}>
                    {commit.subject}
                  </span>
                </div>

                {!compactJournalOnly && (
                  <>
                    <span
                      className="commit-meta-author"
                      title={`${commit.authorName} <${commit.authorEmail}>`}
                    >
                      {commit.authorName}
                    </span>
                    <span className="commit-meta-sha">{commit.shortOid}</span>
                    <span className="commit-meta-date">
                      {formatRelativeTime(commit.authorTimestamp)}
                    </span>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  if (compactJournalOnly) {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
        {graphMasterPane}
        {details && (
          <div
            style={{
              padding: "5px 10px",
              borderBottom: "1px solid var(--border)",
              background: "var(--bg-panel)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
              flexWrap: "wrap",
            }}
          >
            <span style={{ fontFamily: "var(--font-mono)", fontSize: 11 }}>
              Selected: <strong>{details.shortOid}</strong> ({details.files.length} files)
            </span>
            <div style={{ display: "flex", gap: 4 }}>
              <button
                type="button"
                className="btn btn-xs"
                disabled={isBusy}
                onClick={() => onCreateBranchAtCommit(details.oid)}
              >
                Branch
              </button>
              <button
                type="button"
                className="btn btn-xs"
                disabled={isBusy}
                onClick={() => onCherryPickCommit(details.oid)}
              >
                Cherry-Pick
              </button>
              <button
                type="button"
                className="btn btn-xs"
                disabled={isBusy}
                onClick={() => onRevertCommit(details.oid)}
              >
                Revert
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="history-master-detail">
      {graphMasterPane}

      {/* Bottom Detail Pane: Commit Actions + Changed Files + Diff Viewer */}
      {details ? (
        <div className="commit-inspector-grid">
          <div className="commit-inspector-meta">
            {/* Commit Operations Toolbar */}
            <div
              className="pane-header"
              style={{ flexWrap: "wrap", gap: 4 }}
            >
              <span style={{ fontFamily: "var(--font-mono)", color: "#93c5fd" }}>
                {details.shortOid}
              </span>
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn btn-xs"
                  title="Copy full commit SHA"
                  onClick={() => void navigator.clipboard?.writeText(details.oid)}
                >
                  <Copy size={10} />
                  <span>SHA</span>
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isBusy}
                  onClick={() => onCreateBranchAtCommit(details.oid)}
                >
                  <GitBranch size={10} />
                  <span>Branch</span>
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isBusy}
                  onClick={() => onCreateTagAtCommit(details.oid)}
                >
                  <Tag size={10} />
                  <span>Tag</span>
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isBusy}
                  onClick={() => onCherryPickCommit(details.oid)}
                >
                  <GitCommitHorizontal size={10} />
                  <span>Cherry-Pick</span>
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isBusy}
                  onClick={() => onRevertCommit(details.oid)}
                >
                  <RotateCcw size={10} />
                  <span>Revert</span>
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isBusy}
                  onClick={() => onMergeCommit(details.oid)}
                >
                  <GitMerge size={10} />
                  <span>Merge</span>
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isBusy}
                  onClick={() => onRebaseOntoCommit(details.oid)}
                >
                  Rebase
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isBusy}
                  onClick={() => onCheckoutCommit(details.oid)}
                >
                  Checkout
                </button>
                <select
                  className="btn btn-xs"
                  value=""
                  disabled={isBusy}
                  onChange={(e) => {
                    const mode = e.target.value as ResetMode;
                    if (!mode) return;
                    onResetToCommit(details.oid, mode);
                  }}
                >
                  <option value="">Reset HEAD…</option>
                  <option value="soft">Soft (keep staged)</option>
                  <option value="mixed">Mixed (keep working)</option>
                  <option value="hard">Hard (discard all!)</option>
                </select>
              </div>
            </div>

            {/* Commit Full Message & Author Metadata */}
            <div
              style={{
                padding: "8px 10px",
                borderBottom: "1px solid var(--border)",
                maxHeight: 110,
                overflowY: "auto",
                userSelect: "text",
              }}
            >
              <div style={{ fontWeight: 600, marginBottom: 3 }}>
                {details.subject}
              </div>
              {details.body && (
                <pre
                  style={{
                    margin: "4px 0",
                    fontFamily: "var(--font-mono)",
                    fontSize: 11,
                    color: "var(--text-secondary)",
                    whiteSpace: "pre-wrap",
                  }}
                >
                  {details.body}
                </pre>
              )}
              <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                {details.authorName} &lt;{details.authorEmail}&gt; ·{" "}
                {new Date(details.authorTimestamp * 1000).toLocaleString()}
              </div>
            </div>

            {/* Changed Files in Commit */}
            <div className="pane-header">
              <span>Changed Files ({details.files.length})</span>
            </div>
            <FileTreeList
              items={details.files}
              treeMode={false}
              selectedPath={selectedCommitFile}
              onSelect={(f) => setSelectedCommitFile(f.path)}
              onOpenBlame={onOpenBlame}
              onOpenFileHistory={onOpenFileHistory}
            />
          </div>

          <DiffViewer
            diff={commitDiff}
            isStagedView={false}
            readOnly
            isBusy={isBusy}
            displayMode={diffDisplayMode}
            onChangeDisplayMode={onChangeDiffDisplayMode}
            onOpenBlame={onOpenBlame}
            onOpenFileHistory={onOpenFileHistory}
          />
        </div>
      ) : (
        <div className="empty-state">Select a commit above to inspect changed files and diffs.</div>
      )}
    </div>
  );
};
