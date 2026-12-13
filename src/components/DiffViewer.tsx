import React, { useEffect, useMemo, useState } from "react";
import {
  Columns2,
  ExternalLink,
  FileCode2,
  FolderOpen,
  History,
  Image as ImageIcon,
  Rows3,
  Trash2,
} from "lucide-react";
import { gitApi } from "../lib/ipc";
import { highlightCodeLine } from "../lib/syntax";
import type {
  DiffHunk,
  DiffLine,
  FileDiff,
  ImageDiffPayload,
} from "../types/git";

export type DiffDisplayMode = "unified" | "split";

interface SplitRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|ico|bmp)$/i;

function formatFileSize(bytes: number): string {
  if (bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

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

interface WordSegment {
  text: string;
  changed: boolean;
}

function tokenizeWords(line: string): string[] {
  return line.match(/[A-Za-z0-9_]+|\s+|[^\sA-Za-z0-9_]+/g) ?? [];
}

function computeWordDiff(
  oldLine: string,
  newLine: string
): { oldSegs: WordSegment[]; newSegs: WordSegment[] } | null {
  if (!oldLine || !newLine || oldLine === newLine) return null;
  if (oldLine.length > 500 || newLine.length > 500) return null;

  const a = tokenizeWords(oldLine);
  const b = tokenizeWords(newLine);
  if (a.length * b.length > 25000) return null;

  const m = a.length;
  const n = b.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const pushSeg = (list: WordSegment[], text: string, changed: boolean) => {
    const prev = list[list.length - 1];
    if (prev && prev.changed === changed) {
      prev.text += text;
    } else {
      list.push({ text, changed });
    }
  };

  const oldSegs: WordSegment[] = [];
  const newSegs: WordSegment[] = [];
  let i = 0;
  let j = 0;
  let commonLen = 0;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      pushSeg(oldSegs, a[i], false);
      pushSeg(newSegs, b[j], false);
      commonLen += a[i].length;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      pushSeg(oldSegs, a[i], true);
      i++;
    } else {
      pushSeg(newSegs, b[j], true);
      j++;
    }
  }
  while (i < m) {
    pushSeg(oldSegs, a[i++], true);
  }
  while (j < n) {
    pushSeg(newSegs, b[j++], true);
  }

  const maxLen = Math.max(oldLine.length, newLine.length);
  if (maxLen > 0 && commonLen / maxLen < 0.2) return null;

  return { oldSegs, newSegs };
}

function renderWithWordDiff(
  content: string,
  segments: WordSegment[] | undefined,
  kind: "addition" | "deletion"
): React.ReactNode {
  if (!segments || segments.length === 0) {
    return highlightCodeLine(content);
  }
  const cls = kind === "addition" ? "diff-word-add" : "diff-word-del";
  return segments.map((seg, idx) =>
    seg.changed ? (
      <span key={idx} className={cls}>
        {highlightCodeLine(seg.text)}
      </span>
    ) : (
      <React.Fragment key={idx}>{highlightCodeLine(seg.text)}</React.Fragment>
    )
  );
}

interface DiffViewerProps {
  repoPath?: string;
  commitOid?: string | null;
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
  onOpenInEditor?: (filePath: string) => void;
  onRevealInFinder?: (filePath: string) => void;
}

export const DiffViewer: React.FC<DiffViewerProps> = React.memo(({
  repoPath,
  commitOid = null,
  diff,
  isStagedView,
  readOnly = false,
  isBusy,
  displayMode,
  onChangeDisplayMode,
  onApplyHunkOrLines,
  onOpenBlame,
  onOpenFileHistory,
  onOpenInEditor,
  onRevealInFinder,
}) => {
  const [selectedByHunk, setSelectedByHunk] = useState<
    Record<number, number[]>
  >({});
  const [allowLargeDiff, setAllowLargeDiff] = useState(false);

  const totalDiffLines = useMemo(
    () =>
      diff ? diff.hunks.reduce((sum, h) => sum + h.lines.length, 0) : 0,
    [diff]
  );
  const isHugeDiff = totalDiffLines > 4000 && !allowLargeDiff;
  const [imagePayload, setImagePayload] = useState<ImageDiffPayload | null>(
    null
  );
  const [imageMode, setImageMode] = useState<"side-by-side" | "blend">(
    "side-by-side"
  );
  const [blendAlpha, setBlendAlpha] = useState(50);

  useEffect(() => {
    setSelectedByHunk({});
    setAllowLargeDiff(false);
  }, [diff?.newPath, isStagedView, diff?.hunks.length]);

  const isImageFile = Boolean(
    diff?.newPath && IMAGE_EXT_RE.test(diff.newPath)
  );

  useEffect(() => {
    if (!repoPath || !diff?.newPath || !isImageFile) {
      setImagePayload(null);
      return;
    }
    let cancelled = false;
    void gitApi
      .getImageDiff(repoPath, diff.newPath, isStagedView, commitOid)
      .then((payload) => {
        if (!cancelled) setImagePayload(payload);
      })
      .catch(() => {
        if (!cancelled) setImagePayload(null);
      });
    return () => {
      cancelled = true;
    };
  }, [repoPath, diff?.newPath, isImageFile, isStagedView, commitOid]);

  const splitRowsByHunk = useMemo(() => {
    if (!diff) return {};
    const map: Record<number, SplitRow[]> = {};
    for (const h of diff.hunks) {
      map[h.index] = buildSplitRows(h);
    }
    return map;
  }, [diff]);

  const wordDiffByHunkAndLine = useMemo(() => {
    const map: Record<number, Record<number, WordSegment[]>> = {};
    if (!diff) return map;
    for (const h of diff.hunks) {
      const lineMap: Record<number, WordSegment[]> = {};
      const rows = splitRowsByHunk[h.index] ?? [];
      for (const pair of rows) {
        if (
          pair.left &&
          pair.right &&
          pair.left.kind === "deletion" &&
          pair.right.kind === "addition"
        ) {
          const wd = computeWordDiff(pair.left.content, pair.right.content);
          if (wd) {
            lineMap[pair.left.index] = wd.oldSegs;
            lineMap[pair.right.index] = wd.newSegs;
          }
        }
      }
      map[h.index] = lineMap;
    }
    return map;
  }, [diff, splitRowsByHunk]);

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

        <div style={{ display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
          {diff && onOpenInEditor && (
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => onOpenInEditor(diff.newPath)}
              title="Open file in VS Code / Cursor"
            >
              <ExternalLink size={11} />
              <span>Edit</span>
            </button>
          )}
          {diff && onRevealInFinder && (
            <button
              type="button"
              className="btn btn-xs btn-icon"
              onClick={() => onRevealInFinder(diff.newPath)}
              title="Reveal in Finder / Explorer"
            >
              <FolderOpen size={11} />
            </button>
          )}
          {diff && diff.oldPath !== "/dev/null" && !isImageFile && onOpenBlame && (
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => onOpenBlame(diff.newPath)}
              title="Inspect line-by-line Git Blame"
            >
              <FileCode2 size={11} />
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
              <History size={11} />
              <span>History</span>
            </button>
          )}

          {!isImageFile && (
            <div className="segmented-control">
              <button
                type="button"
                className={`segmented-btn ${displayMode === "unified" ? "active" : ""}`}
                onClick={() => onChangeDisplayMode("unified")}
              >
                <Rows3 size={12} />
                <span>Unified</span>
              </button>
              <button
                type="button"
                className={`segmented-btn ${displayMode === "split" ? "active" : ""}`}
                onClick={() => onChangeDisplayMode("split")}
              >
                <Columns2 size={12} />
                <span>Split</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {!diff ? (
        <div className="empty-state">
          <span>
            Select a file to inspect syntax-highlighted diffs
            {!readOnly ? " or click +/- lines to stage, unstage, or discard lines." : "."}
          </span>
        </div>
      ) : isImageFile && imagePayload ? (
        <div className="diff-scroll">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "8px 16px",
              borderBottom: "1px solid var(--border)",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
              <ImageIcon size={14} color="var(--accent)" />
              <span>Visual Image Diff ({imagePayload.mimeType})</span>
            </span>

            {imagePayload.oldDataUrl && imagePayload.newDataUrl && (
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                {imageMode === "blend" && (
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5 }}>
                    <span>Before</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={blendAlpha}
                      onChange={(e) => setBlendAlpha(Number(e.target.value))}
                    />
                    <span>After ({blendAlpha}%)</span>
                  </label>
                )}
                <div className="segmented-control">
                  <button
                    type="button"
                    className={`segmented-btn ${imageMode === "side-by-side" ? "active" : ""}`}
                    onClick={() => setImageMode("side-by-side")}
                  >
                    2-Up
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${imageMode === "blend" ? "active" : ""}`}
                    onClick={() => setImageMode("blend")}
                  >
                    Onion Blend
                  </button>
                </div>
              </div>
            )}
          </div>

          {imageMode === "blend" &&
          imagePayload.oldDataUrl &&
          imagePayload.newDataUrl ? (
            <div style={{ padding: 16 }}>
              <div className="image-diff-card">
                <div className="image-checkerboard" style={{ position: "relative" }}>
                  <img src={imagePayload.oldDataUrl} alt="Before" />
                  <img
                    src={imagePayload.newDataUrl}
                    alt="After"
                    style={{
                      position: "absolute",
                      opacity: blendAlpha / 100,
                    }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="image-diff-grid">
              {imagePayload.oldDataUrl && (
                <div className="image-diff-card">
                  <div className="pane-header">
                    <span style={{ color: "var(--red)" }}>Before</span>
                    <span>{formatFileSize(imagePayload.oldSizeBytes)}</span>
                  </div>
                  <div className="image-checkerboard">
                    <img src={imagePayload.oldDataUrl} alt="Before" />
                  </div>
                </div>
              )}
              {imagePayload.newDataUrl && (
                <div className="image-diff-card">
                  <div className="pane-header">
                    <span style={{ color: "var(--green)" }}>After</span>
                    <span>{formatFileSize(imagePayload.newSizeBytes)}</span>
                  </div>
                  <div className="image-checkerboard">
                    <img src={imagePayload.newDataUrl} alt="After" />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : diff.isBinary ? (
        <div className="empty-state">Binary file changed — text diff is omitted.</div>
      ) : diff.hunks.length === 0 ? (
        <div className="empty-state">No textual differences in this file.</div>
      ) : isHugeDiff ? (
        <div className="empty-state">
          <div style={{ fontWeight: 600 }}>
            Large diff hidden ({totalDiffLines.toLocaleString()} lines)
          </div>
          <div style={{ fontSize: 12, color: "var(--text-muted)", maxWidth: 420 }}>
            Rendering very large diffs (such as lockfiles or minified bundles) can slow down the UI.
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setAllowLargeDiff(true)}
          >
            Load Full Diff Anyway
          </button>
        </div>
      ) : (
        <div className="diff-scroll">
          {diff.hunks.map((hunk) => {
            const selectedLines = selectedByHunk[hunk.index] ?? [];
            const canPatch =
              !readOnly &&
              Boolean(onApplyHunkOrLines) &&
              diff.oldPath !== "/dev/null";

            return (
              <div key={hunk.index} className="hunk-block">
                <div className="hunk-toolbar">
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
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
                                onApplyHunkOrLines(
                                  hunk.index,
                                  selectedLines,
                                  false,
                                  true
                                )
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
                            if (
                              window.confirm(
                                "Discard this entire hunk from working tree?"
                              )
                            ) {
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
                          onApplyHunkOrLines(
                            hunk.index,
                            null,
                            isStagedView,
                            false
                          )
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
                          <span className="diff-code">
                            {isChange
                              ? renderWithWordDiff(
                                  line.content,
                                  wordDiffByHunkAndLine[hunk.index]?.[line.index],
                                  line.kind as "addition" | "deletion"
                                )
                              : highlightCodeLine(line.content)}
                          </span>
                        </div>
                      );
                    })
                  : (splitRowsByHunk[hunk.index] ?? []).map((pair, rIdx) => {
                      const leftChange = pair.left?.kind === "deletion";
                      const rightChange = pair.right?.kind === "addition";
                      const leftSelected =
                        pair.left != null &&
                        selectedLines.includes(pair.left.index);
                      const rightSelected =
                        pair.right != null &&
                        selectedLines.includes(pair.right.index);

                      return (
                        <div key={rIdx} className="diff-split-row">
                          <span
                            className={`lineno ${
                              leftChange
                                ? "diff-cell-del"
                                : pair.left
                                ? ""
                                : "diff-split-empty"
                            }`}
                          >
                            {pair.left?.oldLineno ?? ""}
                          </span>
                          <span
                            className={`diff-sign ${
                              leftChange
                                ? "diff-cell-del"
                                : pair.left
                                ? ""
                                : "diff-split-empty"
                            }`}
                          >
                            {leftChange ? "-" : pair.left ? " " : ""}
                          </span>
                          <span
                            className={`diff-split-cell ${
                              leftChange
                                ? "diff-cell-del"
                                : pair.left
                                ? ""
                                : "diff-split-empty"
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
                            {pair.left
                              ? leftChange
                                ? renderWithWordDiff(
                                    pair.left.content,
                                    wordDiffByHunkAndLine[hunk.index]?.[pair.left.index],
                                    "deletion"
                                  )
                                : highlightCodeLine(pair.left.content)
                              : ""}
                          </span>

                          <span
                            className={`lineno ${
                              rightChange
                                ? "diff-cell-add"
                                : pair.right
                                ? ""
                                : "diff-split-empty"
                            }`}
                          >
                            {pair.right?.newLineno ?? ""}
                          </span>
                          <span
                            className={`diff-sign ${
                              rightChange
                                ? "diff-cell-add"
                                : pair.right
                                ? ""
                                : "diff-split-empty"
                            }`}
                          >
                            {rightChange ? "+" : pair.right ? " " : ""}
                          </span>
                          <span
                            className={`diff-split-cell ${
                              rightChange
                                ? "diff-cell-add"
                                : pair.right
                                ? ""
                                : "diff-split-empty"
                            } ${
                              canPatch && rightChange ? "diff-clickable" : ""
                            } ${rightSelected ? "line-selected" : ""}`}
                            onClick={() => {
                              if (canPatch && rightChange && pair.right) {
                                toggleLineSelection(hunk.index, pair.right.index);
                              }
                            }}
                          >
                            {pair.right
                              ? rightChange
                                ? renderWithWordDiff(
                                    pair.right.content,
                                    wordDiffByHunkAndLine[hunk.index]?.[pair.right.index],
                                    "addition"
                                  )
                                : highlightCodeLine(pair.right.content)
                              : ""}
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
});
