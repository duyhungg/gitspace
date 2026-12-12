import React, { useEffect, useMemo, useState } from "react";
import { Columns2, FileCode2, History, Rows3, Trash2 } from "lucide-react";
import type { DiffHunk, DiffLine, FileDiff } from "../types/git";

export type DiffDisplayMode = "unified" | "split";

interface SplitRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

/**
 * Pairs adjacent Deletion + Addition blocks side-by-side (SmartGit / GitHub Split Diff layout).
 */
function buildSplitRows(hunk: DiffHunk): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;
  const lines = hunk.lines;

  while (i < lines.length) {
    const line = lines[i];
    if (line.kind === "context") {
      rows.push({ left: line, right: line });
      i++;
      continue;
    }

    const deletions: DiffLine[] = [];
    const additions: DiffLine[] = [];

    while (i < lines.length && lines[i].kind === "deletion") {
      deletions.push(lines[i]);
      i++;
    }
    while (i < lines.length && lines[i].kind === "addition") {
      additions.push(lines[i]);
      i++;
    }

    const count = Math.max(deletions.length, additions.length);
    for (let k = 0; k < count; k++) {
      rows.push({
        left: deletions[k] ?? null,
        right: additions[k] ?? null,
      });
    }
  }

  return rows;
}

interface DiffViewerProps {
  diff: FileDiff | null;
  isStagedView: boolean;
  readOnly?: boolean;
  isBusy: boolean;
  displayMode: DiffDisplayMode;
  onChangeDisplayMode: (mode: DiffDisplayMode) => void;
  onApplyHunkOrLines?: (
    hunkIndex: number,
    selectedLines: number[] | null,
    unstage: boolean,
    discardWorktree: boolean
  ) => void;
  onOpenBlame?: (filePath: string) => void;
  onOpenFileHistory?: (filePath: string) => void;
}

export const DiffViewer: React.FC<DiffViewerProps> = ({
  diff,
  isStagedView,
  readOnly = false,
  isBusy,
  displayMode,
  onChangeDisplayMode,
  onApplyHunkOrLines,
  onOpenBlame,
  onOpenFileHistory,
}) => {
  const [selectedByHunk, setSelectedByHunk] = useState<Record<number, number[]>>(
    {}
  );

  useEffect(() => {
    setSelectedByHunk({});
  }, [diff?.newPath, isStagedView, diff?.hunks.length]);

  const splitRowsByHunk = useMemo(() => {
    if (!diff || displayMode !== "split") return {};
    const map: Record<number, SplitRow[]> = {};
    for (const h of diff.hunks) {
      map[h.index] = buildSplitRows(h);
    }
    return map;
  }, [diff, displayMode]);

  const toggleLineSelection = (hunkIdx: number, lineIdx: number) => {
    if (readOnly) return;
    setSelectedByHunk((prev) => {
      const current = prev[hunkIdx] ?? [];
      const next = current.includes(lineIdx)
        ? current.filter((i) => i !== lineIdx)
        : [...current, lineIdx].sort((a, b) => a - b);
      return { ...prev, [hunkIdx]: next };
    });
  };

  return (
    <div className="diff-container">
      <div className="pane-header">
        <span
          style={{
            fontFamily: "var(--font-mono)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {diff ? (
            <>
              {diff.newPath}{" "}
              <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>
                ({readOnly ? "Commit Snapshot" : isStagedView ? "Staged Index" : "Working Tree"})
              </span>
            </>
          ) : (
            "Diff Preview"
          )}
        </span>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          {diff && diff.oldPath !== "/dev/null" && onOpenBlame && (
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => onOpenBlame(diff.newPath)}
              title="Inspect line-by-line Git Blame"
            >
              <FileCode2 size={12} />
              <span>Blame</span>
            </button>
          )}
          {diff && diff.oldPath !== "/dev/null" && onOpenFileHistory && (
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => onOpenFileHistory(diff.newPath)}
              title="Filter Commit Graph to this file"
            >
              <History size={12} />
              <span>History</span>
            </button>
          )}

          <div className="segmented-control">
            <button
              type="button"
              className={`segmented-btn ${displayMode === "unified" ? "active" : ""}`}
              onClick={() => onChangeDisplayMode("unified")}
              title="SourceTree Unified Diff"
            >
              <Rows3 size={12} />
              <span>Unified</span>
            </button>
            <button
              type="button"
              className={`segmented-btn ${displayMode === "split" ? "active" : ""}`}
              onClick={() => onChangeDisplayMode("split")}
              title="SmartGit Side-by-Side Split Diff"
            >
              <Columns2 size={12} />
              <span>Split</span>
            </button>
          </div>
        </div>
      </div>

      {!diff ? (
        <div className="empty-state">
          <span>
            Select a file to inspect differences
            {!readOnly ? " or click +/- lines to stage, unstage, or discard individual lines." : "."}
          </span>
        </div>
      ) : diff.isBinary ? (
        <div className="empty-state">Binary file changed — text diff is omitted.</div>
      ) : diff.hunks.length === 0 ? (
        <div className="empty-state">No textual differences in this file.</div>
      ) : (
        <div className="diff-scroll">
          {diff.hunks.map((hunk) => {
            const selectedLines = selectedByHunk[hunk.index] ?? [];
            const canPatch = !readOnly && Boolean(onApplyHunkOrLines) && diff.oldPath !== "/dev/null";

            return (
              <div key={hunk.index} className="hunk-block">
                <div className="hunk-toolbar">
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {hunk.header}
                  </span>

                  {canPatch && onApplyHunkOrLines && (
                    <div style={{ display: "flex", gap: 5, flexShrink: 0 }}>
                      {selectedLines.length > 0 && (
                        <>
                          {!isStagedView && (
                            <button
                              type="button"
                              className="btn btn-xs btn-danger"
                              disabled={isBusy}
                              onClick={() =>
                                onApplyHunkOrLines(hunk.index, selectedLines, false, true)
                              }
                            >
                              <Trash2 size={11} />
                              <span>Discard Lines ({selectedLines.length})</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-xs btn-primary"
                            disabled={isBusy}
                            onClick={() =>
                              onApplyHunkOrLines(
                                hunk.index,
                                selectedLines,
                                isStagedView,
                                false
                              )
                            }
                          >
                            {isStagedView
                              ? `Unstage Lines (${selectedLines.length})`
                              : `Stage Lines (${selectedLines.length})`}
                          </button>
                        </>
                      )}

                      {!isStagedView && (
                        <button
                          type="button"
                          className="btn btn-xs btn-danger"
                          disabled={isBusy}
                          onClick={() => {
                            if (window.confirm("Discard this entire hunk from working tree?")) {
                              onApplyHunkOrLines(hunk.index, null, false, true);
                            }
                          }}
                        >
                          Discard Hunk
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-xs"
                        disabled={isBusy}
                        onClick={() =>
                          onApplyHunkOrLines(hunk.index, null, isStagedView, false)
                        }
                      >
                        {isStagedView ? "Unstage Hunk" : "Stage Hunk"}
                      </button>
                    </div>
                  )}
                </div>

                {displayMode === "unified"
                  ? hunk.lines.map((line) => {
                      const isChange =
                        line.kind === "addition" || line.kind === "deletion";
                      const isSelected = selectedLines.includes(line.index);
                      const sign =
                        line.kind === "addition"
                          ? "+"
                          : line.kind === "deletion"
                          ? "-"
                          : " ";

                      return (
                        <div
                          key={line.index}
                          className={`diff-line ${line.kind} ${
                            canPatch && isChange ? "diff-clickable" : ""
                          } ${isSelected ? "line-selected" : ""}`}
                          onClick={() => {
                            if (canPatch && isChange) {
                              toggleLineSelection(hunk.index, line.index);
                            }
                          }}
                        >
                          <span className="lineno">{line.oldLineno ?? ""}</span>
                          <span className="lineno">{line.newLineno ?? ""}</span>
                          <span className="diff-sign">{sign}</span>
                          <span className="diff-code">{line.content}</span>
                        </div>
                      );
                    })
                  : (splitRowsByHunk[hunk.index] ?? []).map((pair, rIdx) => {
                      const leftChange = pair.left?.kind === "deletion";
                      const rightChange = pair.right?.kind === "addition";
                      const leftSelected =
                        pair.left != null && selectedLines.includes(pair.left.index);
                      const rightSelected =
                        pair.right != null && selectedLines.includes(pair.right.index);

                      return (
                        <div key={rIdx} className="diff-split-row">
                          {/* Left (Old / Base) */}
                          <span
                            className={`lineno ${leftChange ? "diff-cell-del" : pair.left ? "" : "diff-split-empty"}`}
                          >
                            {pair.left?.oldLineno ?? ""}
                          </span>
                          <span
                            className={`diff-sign ${leftChange ? "diff-cell-del" : pair.left ? "" : "diff-split-empty"}`}
                          >
                            {leftChange ? "-" : pair.left ? " " : ""}
                          </span>
                          <span
                            className={`diff-split-cell ${
                              leftChange ? "diff-cell-del" : pair.left ? "" : "diff-split-empty"
                            } ${canPatch && leftChange ? "diff-clickable" : ""} ${
                              leftSelected ? "line-selected" : ""
                            }`}
                            style={{ borderRight: "1px solid var(--border)" }}
                            onClick={() => {
                              if (canPatch && leftChange && pair.left) {
                                toggleLineSelection(hunk.index, pair.left.index);
                              }
                            }}
                          >
                            {pair.left?.content ?? ""}
                          </span>

                          {/* Right (New / Working) */}
                          <span
                            className={`lineno ${rightChange ? "diff-cell-add" : pair.right ? "" : "diff-split-empty"}`}
                          >
                            {pair.right?.newLineno ?? ""}
                          </span>
                          <span
                            className={`diff-sign ${rightChange ? "diff-cell-add" : pair.right ? "" : "diff-split-empty"}`}
                          >
                            {rightChange ? "+" : pair.right ? " " : ""}
                          </span>
                          <span
                            className={`diff-split-cell ${
                              rightChange ? "diff-cell-add" : pair.right ? "" : "diff-split-empty"
                            } ${canPatch && rightChange ? "diff-clickable" : ""} ${
                              rightSelected ? "line-selected" : ""
                            }`}
                            onClick={() => {
                              if (canPatch && rightChange && pair.right) {
                                toggleLineSelection(hunk.index, pair.right.index);
                              }
                            }}
                          >
                            {pair.right?.content ?? ""}
                          </span>
                        </div>
                      );
                    })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
