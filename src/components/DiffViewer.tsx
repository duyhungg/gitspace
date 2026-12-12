import React, { useEffect, useState } from "react";
import type { FileDiff } from "../types/git";

interface DiffViewerProps {
  diff: FileDiff | null;
  isStagedView: boolean;
  isBusy: boolean;
  onApplyHunkOrLines: (
    hunkIndex: number,
    selectedLines: number[] | null,
    unstage: boolean
  ) => void;
}

export const DiffViewer: React.FC<DiffViewerProps> = ({
  diff,
  isStagedView,
  isBusy,
  onApplyHunkOrLines,
}) => {
  // Map of `hunkIndex -> Set<lineIndex>` for interactive line-level staging
  const [selectedByHunk, setSelectedByHunk] = useState<Record<number, number[]>>({});

  useEffect(() => {
    setSelectedByHunk({});
  }, [diff?.newPath, isStagedView, diff?.hunks.length]);

  if (!diff) {
    return (
      <div className="diff-container">
        <div className="empty-state">
          <span>Select a modified or untracked file on the left to inspect hunks and stage lines.</span>
        </div>
      </div>
    );
  }

  const toggleLineSelection = (hunkIdx: number, lineIdx: number) => {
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
        <span style={{ fontFamily: "var(--font-mono)" }}>
          {diff.newPath}{" "}
          <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>
            ({isStagedView ? "Staged Index Diff" : "Working Tree Diff"})
          </span>
        </span>
        <span style={{ color: "var(--text-secondary)", fontWeight: 400, fontSize: 11.5 }}>
          Tip: Click individual +/- lines to stage or unstage selected lines
        </span>
      </div>

      {diff.isBinary ? (
        <div className="empty-state">Binary file changed — text diff is not shown.</div>
      ) : diff.hunks.length === 0 ? (
        <div className="empty-state">No textual differences in this file.</div>
      ) : (
        <div className="diff-scroll">
          {diff.hunks.map((hunk) => {
            const selectedLines = selectedByHunk[hunk.index] ?? [];
            return (
              <div key={hunk.index} className="hunk-block">
                <div className="hunk-toolbar">
                  <span>{hunk.header}</span>
                  <div style={{ display: "flex", gap: 6 }}>
                    {selectedLines.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-xs btn-primary"
                        disabled={isBusy}
                        onClick={() =>
                          onApplyHunkOrLines(hunk.index, selectedLines, isStagedView)
                        }
                      >
                        {isStagedView
                          ? `Unstage Selected Lines (${selectedLines.length})`
                          : `Stage Selected Lines (${selectedLines.length})`}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-xs"
                      disabled={isBusy}
                      onClick={() => onApplyHunkOrLines(hunk.index, null, isStagedView)}
                    >
                      {isStagedView ? "Unstage Hunk" : "Stage Hunk"}
                    </button>
                  </div>
                </div>

                {hunk.lines.map((line) => {
                  const isChange = line.kind === "addition" || line.kind === "deletion";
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
                        isSelected ? "line-selected" : ""
                      }`}
                      onClick={() => {
                        if (isChange) {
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
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
