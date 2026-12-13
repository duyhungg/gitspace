import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Code2,
  Copy,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  ListOrdered,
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
import { ContextMenu, type ContextMenuEntry } from "./ContextMenu";
import { DiffViewer, type DiffDisplayMode } from "./DiffViewer";
import { FileTreeList } from "./FileTreeList";
import { SkeletonDetail } from "./LoadingSkeleton";

const ROW_HEIGHT = 30;
const LANE_WIDTH = 17;
const GRAPH_PADDING_LEFT = 15;
const OVERSCAN_ROWS = 18;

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
  hasMore?: boolean;
  onLoadMore?: () => void;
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
  onInteractiveRebaseFromCommit: (baseOid: string) => void;
  onResetToCommit: (oid: string, mode: ResetMode) => void;
  onOpenBlame: (filePath: string) => void;
  onOpenFileHistory: (filePath: string) => void;
  onOpenInEditor?: (filePath: string) => void;
  onRevealInFinder?: (filePath: string) => void;
}

export const CommitGraphCanvas: React.FC<CommitGraphCanvasProps> = React.memo(({
  repoPath,
  commits,
  branches,
  query,
  diffDisplayMode,
  isBusy,
  compactJournalOnly = false,
  hasMore = false,
  onLoadMore,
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
  onInteractiveRebaseFromCommit,
  onResetToCommit,
  onOpenBlame,
  onOpenFileHistory,
  onOpenInEditor,
  onRevealInFinder,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const masterDetailRef = useRef<HTMLDivElement | null>(null);

  const [historySplitPct, setHistorySplitPct] = useState<number>(() => {
    const saved = Number(localStorage.getItem("gitspace.historySplitPct"));
    return saved >= 20 && saved <= 80 ? saved : 52;
  });

  const startHistorySplitResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = masterDetailRef.current;
    if (!container) return;
    const onMove = (moveEvent: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.height <= 0) return;
      const pct = Math.max(
        20,
        Math.min(80, ((moveEvent.clientY - rect.top) / rect.height) * 100)
      );
      setHistorySplitPct(pct);
      localStorage.setItem("gitspace.historySplitPct", String(Math.round(pct)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(500);

  const [selectedOid, setSelectedOid] = useState<string | null>(
    commits[0]?.oid ?? null
  );
  const [details, setDetails] = useState<CommitDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [selectedCommitFile, setSelectedCommitFile] = useState<string | null>(
    null
  );
  const [commitDiff, setCommitDiff] = useState<FileDiff | null>(null);
  const [searchInput, setSearchInput] = useState(query.search ?? "");
  const [authorInput, setAuthorInput] = useState(query.author ?? "");
  const [codeSearchInput, setCodeSearchInput] = useState(query.codeSearch ?? "");
  const [codeSearchMode, setCodeSearchMode] = useState<"string" | "regex">(
    query.codeSearchMode === "regex" ? "regex" : "string"
  );
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    commit: CommitGraphRow;
  } | null>(null);

  // Measure viewport height for window-virtualized rendering
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const measure = () => setViewportHeight(el.clientHeight || 500);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (
      commits.length > 0 &&
      (!selectedOid || !commits.some((c) => c.oid === selectedOid))
    ) {
      setSelectedOid(commits[0].oid);
    } else if (commits.length === 0) {
      setSelectedOid(null);
      setDetails(null);
      setCommitDiff(null);
    }
  }, [commits, selectedOid]);

  useEffect(() => {
    if (!selectedOid) {
      setDetails(null);
      setSelectedCommitFile(null);
      setCommitDiff(null);
      return;
    }
    let cancelled = false;
    setLoadingDetails(true);
    void (async () => {
      try {
        const d = await gitApi.getCommitDetails(repoPath, selectedOid);
        if (cancelled) return;
        setDetails(d);
        setSelectedCommitFile(d.files[0]?.path ?? null);
      } catch {
        if (!cancelled) setDetails(null);
      } finally {
        if (!cancelled) setLoadingDetails(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repoPath, selectedOid]);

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

  // Virtualized row window `[startRow .. endRow]`
  const startRow = Math.max(
    0,
    Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS
  );
  const endRow = Math.min(
    commits.length,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN_ROWS
  );
  const windowTopPx = startRow * ROW_HEIGHT;
  const windowHeightPx = Math.max(1, (endRow - startRow) * ROW_HEIGHT);
  const visibleCommits = useMemo(
    () => commits.slice(startRow, endRow),
    [commits, startRow, endRow]
  );

  // Draw ONLY the virtualized Canvas slice (safe up to 1,000,000+ commits!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = graphColumnWidth * dpr;
    canvas.height = windowHeightPx * dpr;
    canvas.style.width = `${graphColumnWidth}px`;
    canvas.style.height = `${windowHeightPx}px`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, graphColumnWidth, windowHeightPx);
    ctx.save();
    ctx.translate(0, -windowTopPx);
    ctx.lineWidth = 2;
    ctx.lineCap = "round";

    const drawStart = Math.max(0, startRow - 1);
    for (let rowIdx = drawStart; rowIdx < endRow; rowIdx++) {
      const commit = commits[rowIdx];
      if (!commit) continue;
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
    }

    const appBg =
      getComputedStyle(document.documentElement)
        .getPropertyValue("--bg-app")
        .trim() || "#0d1117";

    for (let rowIdx = startRow; rowIdx < endRow; rowIdx++) {
      const commit = commits[rowIdx];
      if (!commit) continue;
      const cx = laneX(commit.graph.lane);
      const cy = rowCenterY(rowIdx);
      const color =
        SWIMLANE_COLORS[commit.graph.colorIndex % SWIMLANE_COLORS.length];
      const isMerge = commit.parents.length > 1;

      ctx.beginPath();
      ctx.arc(cx, cy, isMerge ? 4.8 : 3.8, 0, Math.PI * 2);
      ctx.fillStyle = isMerge ? appBg : color;
      ctx.fill();
      ctx.lineWidth = 2.1;
      ctx.strokeStyle = color;
      ctx.stroke();
    }

    ctx.restore();
  }, [commits, startRow, endRow, graphColumnWidth, windowHeightPx, windowTopPx]);

  const applySearchFilter = (nextCodeMode?: "string" | "regex") => {
    const mode = nextCodeMode ?? codeSearchMode;
    onChangeQuery({
      ...query,
      search: searchInput.trim() || null,
      author: authorInput.trim() || null,
      codeSearch: codeSearchInput.trim() || null,
      codeSearchMode: codeSearchInput.trim() ? mode : null,
    });
  };

  const buildCommitContextMenu = (c: CommitGraphRow): ContextMenuEntry[] => [
    {
      id: "irebase",
      label: `Interactive Rebase children of ${c.shortOid}…`,
      onClick: () => onInteractiveRebaseFromCommit(c.oid),
    },
    { id: "sep1", separator: true },
    {
      id: "branch",
      label: "Create Branch Here…",
      onClick: () => onCreateBranchAtCommit(c.oid),
    },
    {
      id: "tag",
      label: "Create Tag Here…",
      onClick: () => onCreateTagAtCommit(c.oid),
    },
    {
      id: "checkout",
      label: `Checkout ${c.shortOid} (Detached HEAD)`,
      onClick: () => onCheckoutCommit(c.oid),
    },
    { id: "sep2", separator: true },
    {
      id: "cherry",
      label: "Cherry-Pick Commit",
      onClick: () => onCherryPickCommit(c.oid),
    },
    {
      id: "revert",
      label: "Revert Commit",
      onClick: () => onRevertCommit(c.oid),
    },
    {
      id: "merge",
      label: "Merge into Current Branch",
      onClick: () => onMergeCommit(c.oid),
    },
    {
      id: "rebase",
      label: "Rebase Current Branch onto Here",
      onClick: () => onRebaseOntoCommit(c.oid),
    },
    { id: "sep3", separator: true },
    {
      id: "reset-soft",
      label: "Reset Current Branch Here (Soft)",
      onClick: () => onResetToCommit(c.oid, "soft"),
    },
    {
      id: "reset-mixed",
      label: "Reset Current Branch Here (Mixed)",
      onClick: () => onResetToCommit(c.oid, "mixed"),
    },
    {
      id: "reset-hard",
      label: "Reset Current Branch Here (Hard — Discard All)",
      danger: true,
      onClick: () => onResetToCommit(c.oid, "hard"),
    },
    { id: "sep4", separator: true },
    {
      id: "copy-sha",
      label: `Copy Full Commit SHA (${c.shortOid})`,
      onClick: () => void navigator.clipboard?.writeText(c.oid),
    },
    {
      id: "copy-subj",
      label: "Copy Commit Summary",
      onClick: () => void navigator.clipboard?.writeText(c.subject),
    },
  ];

  const graphMasterPane = (
    <div className="history-container">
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

        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            flex: 1,
            minWidth: 150,
          }}
        >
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
          style={{ width: 110, padding: "3px 8px", fontSize: 11.5 }}
          placeholder="Author…"
          value={authorInput}
          onChange={(e) => setAuthorInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && applySearchFilter()}
        />

        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            minWidth: 155,
          }}
        >
          <Code2 size={12} color="var(--text-muted)" />
          <input
            type="text"
            className="input-field"
            style={{ width: 130, padding: "3px 8px", fontSize: 11.5, fontFamily: "var(--font-mono)" }}
            placeholder={codeSearchMode === "regex" ? "Code regex (-G)…" : "Code string (-S)…"}
            title={
              codeSearchMode === "regex"
                ? "Git Pickaxe -G: find commits whose diff matches this regex"
                : "Git Pickaxe -S: find commits that added or removed this exact string"
            }
            value={codeSearchInput}
            onChange={(e) => setCodeSearchInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && applySearchFilter()}
          />
          <button
            type="button"
            className="btn btn-xs"
            style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}
            title={
              codeSearchMode === "regex"
                ? "Mode: -G (Regex in diff). Click to switch to -S (Exact string)"
                : "Mode: -S (Exact string added/removed). Click to switch to -G (Regex)"
            }
            onClick={() => {
              const nextMode = codeSearchMode === "string" ? "regex" : "string";
              setCodeSearchMode(nextMode);
              if (codeSearchInput.trim()) {
                applySearchFilter(nextMode);
              }
            }}
          >
            {codeSearchMode === "regex" ? "-G" : "-S"}
          </button>
        </div>

        <button type="button" className="btn btn-xs" onClick={() => applySearchFilter()}>
          Filter
        </button>

        {query.codeSearch && (
          <span className="env-pill">
            <span>
              Code ({query.codeSearchMode === "regex" ? "-G" : "-S"}): {query.codeSearch}
            </span>
            <X
              size={11}
              style={{ cursor: "pointer" }}
              onClick={() => {
                setCodeSearchInput("");
                onChangeQuery({ ...query, codeSearch: null, codeSearchMode: null });
              }}
            />
          </span>
        )}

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
        <div
          ref={scrollContainerRef}
          className="history-scroll"
          onScroll={(e) => {
            const target = e.currentTarget;
            setScrollTop(target.scrollTop);
            if (
              hasMore &&
              onLoadMore &&
              !isBusy &&
              target.scrollHeight - target.scrollTop - target.clientHeight < 180
            ) {
              onLoadMore();
            }
          }}
        >
          <div className="history-table" style={{ height: totalHeight }}>
            <canvas
              ref={canvasRef}
              className="graph-canvas"
              style={{ top: windowTopPx }}
            />

            {visibleCommits.map((commit, offsetIdx) => {
              const absoluteIdx = startRow + offsetIdx;
              return (
                <div
                  key={commit.oid}
                  className={`commit-row ${
                    selectedOid === commit.oid ? "selected" : ""
                  }`}
                  style={{
                    position: "absolute",
                    top: absoluteIdx * ROW_HEIGHT,
                    left: 0,
                    right: 0,
                    paddingLeft: graphColumnWidth,
                  }}
                  onClick={() => setSelectedOid(commit.oid)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setSelectedOid(commit.oid);
                    setCtxMenu({ x: e.clientX, y: e.clientY, commit });
                  }}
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
              );
            })}
          </div>

          {hasMore && onLoadMore && (
            <div style={{ padding: 10, textAlign: "center" }}>
              <button
                type="button"
                className="btn btn-xs"
                disabled={isBusy}
                onClick={onLoadMore}
              >
                Load more commits…
              </button>
            </div>
          )}
        </div>
      )}

      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={buildCommitContextMenu(ctxMenu.commit)}
          onClose={() => setCtxMenu(null)}
        />
      )}
    </div>
  );

  if (compactJournalOnly) {
    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          height: "100%",
          minHeight: 0,
        }}
      >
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
              Selected: <strong>{details.shortOid}</strong> ({details.files.length}{" "}
              files)
            </span>
            <div style={{ display: "flex", gap: 4 }}>
              <button
                type="button"
                className="btn btn-xs"
                disabled={isBusy}
                onClick={() => onInteractiveRebaseFromCommit(details.oid)}
              >
                Interactive Rebase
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
    <div ref={masterDetailRef} className="history-master-detail">
      <div style={{ flex: `0 0 ${historySplitPct}%`, minHeight: 0, minWidth: 0 }}>
        {graphMasterPane}
      </div>

      <div
        className="row-resizer"
        title="Drag to resize"
        onMouseDown={startHistorySplitResize}
      />

      <div style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
      {loadingDetails && !details ? (
        <SkeletonDetail cards={3} />
      ) : details ? (
        <div className="commit-inspector-grid">
          <div className="commit-inspector-meta">
            <div className="pane-header" style={{ flexWrap: "wrap", gap: 4 }}>
              <span style={{ fontFamily: "var(--font-mono)", color: "var(--accent)" }}>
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
                  title="Interactive Rebase all commits after this base commit"
                  onClick={() => onInteractiveRebaseFromCommit(details.oid)}
                >
                  <ListOrdered size={10} />
                  <span>Rebase -i</span>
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
                  <option value="">Reset…</option>
                  <option value="soft">Soft</option>
                  <option value="mixed">Mixed</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
            </div>

            <div
              style={{
                padding: "8px 10px",
                borderBottom: "1px solid var(--border)",
                maxHeight: 105,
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
              onOpenInEditor={onOpenInEditor}
              onRevealInFinder={onRevealInFinder}
            />
          </div>

          <DiffViewer
            repoPath={repoPath}
            commitOid={details.oid}
            diff={commitDiff}
            isStagedView={false}
            readOnly
            isBusy={isBusy}
            displayMode={diffDisplayMode}
            onChangeDisplayMode={onChangeDiffDisplayMode}
            onOpenBlame={onOpenBlame}
            onOpenFileHistory={onOpenFileHistory}
            onOpenInEditor={onOpenInEditor}
            onRevealInFinder={onRevealInFinder}
          />
        </div>
      ) : (
        <div className="empty-state">
          Select or right-click a commit above to inspect diffs or rewrite history.
        </div>
      )}
      </div>
    </div>
  );
});
