import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  Columns3,
  Pencil,
  RotateCcw,
  WrapText,
  X,
} from "lucide-react";
import { usePreferences } from "../lib/i18n";
import type { ConflictFileDetails, ConflictResolution } from "../types/git";

interface ConflictResolverModalProps {
  details: ConflictFileDetails;
  isBusy: boolean;
  onClose: () => void;
  onResolve: (filePath: string, resolution: ConflictResolution) => void;
}

type ConflictChoice =
  | "unresolved"
  | "ours"
  | "theirs"
  | "both-ours-first"
  | "both-theirs-first"
  | "custom";

interface CommonSegment {
  kind: "common";
  id: string;
  lines: string[];
  oursStartLine: number;
  theirsStartLine: number;
}

interface ConflictSegment {
  kind: "conflict";
  id: string;
  chunkIndex: number;
  oursLabel: string;
  theirsLabel: string;
  oursStartLine: number;
  theirsStartLine: number;
  oursLines: string[];
  theirsLines: string[];
  choice: ConflictChoice;
  resolvedLines: string[];
}

type MergeSegment = CommonSegment | ConflictSegment;

function parseWorkingContent(content: string): MergeSegment[] {
  const rawLines = content.split(/\r?\n/);
  const segments: MergeSegment[] = [];
  let commonBuf: string[] = [];
  let commonOursStart = 1;
  let commonTheirsStart = 1;
  let oursLineNo = 1;
  let theirsLineNo = 1;
  let chunkIndex = 0;
  let segSeq = 0;

  const flushCommon = () => {
    if (commonBuf.length > 0) {
      segments.push({
        kind: "common",
        id: `common-${segSeq++}`,
        lines: commonBuf,
        oursStartLine: commonOursStart,
        theirsStartLine: commonTheirsStart,
      });
      commonBuf = [];
    }
  };

  let i = 0;
  while (i < rawLines.length) {
    const line = rawLines[i];
    if (line.startsWith("<<<<<<<")) {
      flushCommon();
      const oursLabel = line.slice(7).trim() || "HEAD";
      const oursLines: string[] = [];
      const theirsLines: string[] = [];
      let theirsLabel = "Incoming";
      let section: "ours" | "base" | "theirs" = "ours";
      let closed = false;
      const startI = i;
      i += 1;

      while (i < rawLines.length) {
        const cur = rawLines[i];
        if (section === "ours" && cur.startsWith("|||||||")) {
          section = "base";
        } else if (
          (section === "ours" || section === "base") &&
          cur.startsWith("=======")
        ) {
          section = "theirs";
        } else if (section === "theirs" && cur.startsWith(">>>>>>>")) {
          theirsLabel = cur.slice(7).trim() || "Incoming";
          closed = true;
          i += 1;
          break;
        } else if (section === "ours") {
          oursLines.push(cur);
        } else if (section === "theirs") {
          theirsLines.push(cur);
        }
        i += 1;
      }

      if (!closed) {
        // Malformed marker: treat remaining lines as common text
        if (commonBuf.length === 0) {
          commonOursStart = oursLineNo;
          commonTheirsStart = theirsLineNo;
        }
        for (let k = startI; k < rawLines.length; k++) {
          commonBuf.push(rawLines[k]);
          oursLineNo += 1;
          theirsLineNo += 1;
        }
        break;
      }

      segments.push({
        kind: "conflict",
        id: `conflict-${chunkIndex}`,
        chunkIndex,
        oursLabel,
        theirsLabel,
        oursStartLine: oursLineNo,
        theirsStartLine: theirsLineNo,
        oursLines,
        theirsLines,
        choice: "unresolved",
        resolvedLines: [],
      });

      chunkIndex += 1;
      oursLineNo += oursLines.length;
      theirsLineNo += theirsLines.length;
      commonOursStart = oursLineNo;
      commonTheirsStart = theirsLineNo;
    } else {
      if (commonBuf.length === 0) {
        commonOursStart = oursLineNo;
        commonTheirsStart = theirsLineNo;
      }
      commonBuf.push(line);
      oursLineNo += 1;
      theirsLineNo += 1;
      i += 1;
    }
  }

  flushCommon();
  return segments;
}

function serializeSegments(segments: MergeSegment[]): string {
  const out: string[] = [];
  for (const seg of segments) {
    if (seg.kind === "common") {
      out.push(...seg.lines);
    } else if (seg.choice === "unresolved") {
      out.push(`<<<<<<< ${seg.oursLabel}`);
      out.push(...seg.oursLines);
      out.push("=======");
      out.push(...seg.theirsLines);
      out.push(`>>>>>>> ${seg.theirsLabel}`);
    } else {
      out.push(...seg.resolvedLines);
    }
  }
  return out.join("\n");
}

function hasConflictMarkers(text: string): boolean {
  return (
    text.includes("<<<<<<<") ||
    text.includes("=======") ||
    text.includes(">>>>>>>")
  );
}

interface DiffSpan {
  text: string;
  changed: boolean;
}

/**
 * Compute inline word/character diff spans between an `ours` line and `theirs` line
 * so the exact differing tokens are highlighted like SmartGit.
 */
function computeInlinePairDiff(
  ours: string,
  theirs: string
): { oursSpans: DiffSpan[]; theirsSpans: DiffSpan[] } {
  if (ours === theirs) {
    return {
      oursSpans: [{ text: ours || " ", changed: false }],
      theirsSpans: [{ text: theirs || " ", changed: false }],
    };
  }

  let prefixLen = 0;
  const minLen = Math.min(ours.length, theirs.length);
  while (prefixLen < minLen && ours[prefixLen] === theirs[prefixLen]) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    ours[ours.length - 1 - suffixLen] === theirs[theirs.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const build = (str: string): DiffSpan[] => {
    const spans: DiffSpan[] = [];
    const midEnd = str.length - suffixLen;
    if (prefixLen > 0) {
      spans.push({ text: str.slice(0, prefixLen), changed: false });
    }
    if (midEnd > prefixLen) {
      spans.push({ text: str.slice(prefixLen, midEnd), changed: true });
    }
    if (suffixLen > 0) {
      spans.push({ text: str.slice(midEnd), changed: false });
    }
    return spans.length > 0 ? spans : [{ text: " ", changed: false }];
  };

  return {
    oursSpans: build(ours),
    theirsSpans: build(theirs),
  };
}

/**
 * Visually reduce excessive common leading indentation (e.g. 16 spaces in Vue/HTML templates)
 * without altering the actual saved file contents.
 */
function computeCommonIndentTrim(lines: string[]): number {
  let minIndent = Infinity;
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    let count = 0;
    while (count < line.length && (line[count] === " " || line[count] === "\t")) {
      count += 1;
    }
    if (count < minIndent) minIndent = count;
  }
  if (!Number.isFinite(minIndent) || minIndent < 6) return 0;
  return minIndent - 2;
}

function trimVisualLine(line: string, trimChars: number): string {
  if (trimChars <= 0 || line.length === 0) return line;
  let cut = 0;
  while (cut < trimChars && cut < line.length && (line[cut] === " " || line[cut] === "\t")) {
    cut += 1;
  }
  return line.slice(cut);
}

const CONTEXT_LINES = 3;

export const ConflictResolverModal: React.FC<ConflictResolverModalProps> = ({
  details,
  isBusy,
  onClose,
  onResolve,
}) => {
  const { language } = usePreferences();
  const isVi = language === "vi";

  const [segments, setSegments] = useState<MergeSegment[]>(() =>
    parseWorkingContent(details.workingContent)
  );
  const [viewMode, setViewMode] = useState<"visual" | "raw">("visual");
  const [rawText, setRawText] = useState(details.workingContent);
  const [wrapLines, setWrapLines] = useState(true);
  const [conflictsOnly, setConflictsOnly] = useState(false);
  const [expandedCommonIds, setExpandedCommonIds] = useState<Record<string, boolean>>({});
  const [activeChunkIndex, setActiveChunkIndex] = useState<number>(0);
  const [editingSegmentId, setEditingSegmentId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState<string>("");

  const conflictRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    const parsed = parseWorkingContent(details.workingContent);
    setSegments(parsed);
    setRawText(details.workingContent);
    setViewMode("visual");
    setExpandedCommonIds({});
    setActiveChunkIndex(0);
    setEditingSegmentId(null);
  }, [details]);

  const conflictSegments = useMemo(
    () => segments.filter((s): s is ConflictSegment => s.kind === "conflict"),
    [segments]
  );

  const unresolvedCount = useMemo(
    () => conflictSegments.filter((s) => s.choice === "unresolved").length,
    [conflictSegments]
  );

  const mergedOutputText = useMemo(() => {
    if (viewMode === "raw") return rawText;
    return serializeSegments(segments);
  }, [viewMode, rawText, segments]);

  const hasRemainingMarkers = hasConflictMarkers(mergedOutputText);

  const mergedStartLines = useMemo(() => {
    const map: Record<string, number> = {};
    let lineNo = 1;
    for (const seg of segments) {
      map[seg.id] = lineNo;
      if (seg.kind === "common") {
        lineNo += seg.lines.length;
      } else if (seg.choice === "unresolved") {
        lineNo += seg.oursLines.length + seg.theirsLines.length + 3;
      } else {
        lineNo += seg.resolvedLines.length;
      }
    }
    return map;
  }, [segments]);

  const oursHeaderLabel =
    conflictSegments[0]?.oursLabel || (isVi ? "Nhánh hiện tại (HEAD)" : "Current (HEAD)");
  const theirsHeaderLabel =
    conflictSegments[0]?.theirsLabel || (isVi ? "Nhánh merge vào" : "Incoming");

  const jumpToChunk = (chunkIdx: number) => {
    setActiveChunkIndex(chunkIdx);
    const el = conflictRefs.current[chunkIdx];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const jumpRelative = (delta: -1 | 1) => {
    if (conflictSegments.length === 0) return;
    const total = conflictSegments.length;
    const nextIdx = (activeChunkIndex + delta + total) % total;
    jumpToChunk(nextIdx);
  };

  const applyChoice = (
    segId: string,
    choice: Exclude<ConflictChoice, "custom">
  ) => {
    setSegments((prev) =>
      prev.map((seg) => {
        if (seg.kind !== "conflict" || seg.id !== segId) return seg;
        if (choice === "unresolved") {
          return { ...seg, choice: "unresolved", resolvedLines: [] };
        }
        const resolvedLines =
          choice === "ours"
            ? [...seg.oursLines]
            : choice === "theirs"
            ? [...seg.theirsLines]
            : choice === "both-ours-first"
            ? [...seg.oursLines, ...seg.theirsLines]
            : [...seg.theirsLines, ...seg.oursLines];
        return { ...seg, choice, resolvedLines };
      })
    );
    if (editingSegmentId === segId) {
      setEditingSegmentId(null);
    }
  };

  const applyChoiceToAll = (choice: "ours" | "theirs") => {
    setSegments((prev) =>
      prev.map((seg) => {
        if (seg.kind !== "conflict") return seg;
        return {
          ...seg,
          choice,
          resolvedLines:
            choice === "ours" ? [...seg.oursLines] : [...seg.theirsLines],
        };
      })
    );
    setEditingSegmentId(null);
  };

  const startInlineEdit = (seg: ConflictSegment) => {
    const initialLines =
      seg.choice === "unresolved"
        ? [...seg.oursLines, ...seg.theirsLines]
        : seg.resolvedLines;
    setEditingSegmentId(seg.id);
    setEditingDraft(initialLines.join("\n"));
  };

  const commitInlineEdit = (segId: string) => {
    const lines = editingDraft === "" ? [] : editingDraft.split(/\r?\n/);
    setSegments((prev) =>
      prev.map((seg) =>
        seg.kind === "conflict" && seg.id === segId
          ? { ...seg, choice: "custom", resolvedLines: lines }
          : seg
      )
    );
    setEditingSegmentId(null);
  };

  const switchViewMode = (target: "visual" | "raw") => {
    if (target === viewMode) return;
    if (target === "raw") {
      setRawText(serializeSegments(segments));
      setEditingSegmentId(null);
      setViewMode("raw");
    } else {
      setSegments(parseWorkingContent(rawText));
      setViewMode("visual");
    }
  };

  const choiceLabel = (choice: ConflictChoice) => {
    switch (choice) {
      case "ours":
        return isVi ? "Đã chọn Hiện tại" : "Current";
      case "theirs":
        return isVi ? "Đã chọn Merge vào" : "Incoming";
      case "both-ours-first":
        return isVi ? "Cả 2 (Hiện tại + Merge vào)" : "Both (Current + Incoming)";
      case "both-theirs-first":
        return isVi ? "Cả 2 (Merge vào + Hiện tại)" : "Both (Incoming + Current)";
      case "custom":
        return isVi ? "Đã sửa tay" : "Custom Edit";
      default:
        return isVi ? "Chưa xử lý" : "Unresolved";
    }
  };

  const renderNumberedLines = (
    lines: string[],
    startLine: number,
    visualTrim = 0
  ) => {
    if (lines.length === 0) {
      return (
        <div className="conflict-empty-note">
          {isVi ? "(Trống / Đã xóa)" : "(Empty / Deleted)"}
        </div>
      );
    }
    return lines.map((line, idx) => (
      <div key={idx} className="conflict-code-line">
        <span className="conflict-line-num">{startLine + idx}</span>
        <span className="conflict-line-text">
          {trimVisualLine(line, visualTrim) || " "}
        </span>
      </div>
    ));
  };

  const renderDiffLines = (
    lines: string[],
    peerLines: string[],
    startLine: number,
    side: "ours" | "theirs",
    visualTrim: number
  ) => {
    if (lines.length === 0) {
      return (
        <div className="conflict-empty-note">
          {isVi ? "(Trống / Đã xóa)" : "(Empty / Deleted)"}
        </div>
      );
    }
    const markClass =
      side === "ours" ? "conflict-word-ours" : "conflict-word-theirs";

    return lines.map((rawLine, idx) => {
      const displayLine = trimVisualLine(rawLine, visualTrim);
      const hasPeer = idx < peerLines.length;
      const displayPeer = hasPeer
        ? trimVisualLine(peerLines[idx], visualTrim)
        : null;

      let content: React.ReactNode;
      if (displayPeer === null) {
        content = displayLine ? (
          <mark className={markClass}>{displayLine}</mark>
        ) : (
          " "
        );
      } else {
        const pair =
          side === "ours"
            ? computeInlinePairDiff(displayLine, displayPeer).oursSpans
            : computeInlinePairDiff(displayPeer, displayLine).theirsSpans;
        content = pair.map((sp, spIdx) =>
          sp.changed ? (
            <mark key={spIdx} className={markClass}>
              {sp.text}
            </mark>
          ) : (
            <React.Fragment key={spIdx}>{sp.text}</React.Fragment>
          )
        );
      }

      return (
        <div key={idx} className="conflict-code-line">
          <span className="conflict-line-num">{startLine + idx}</span>
          <span className="conflict-line-text">{content}</span>
        </div>
      );
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card modal-card-conflict"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <AlertTriangle size={15} color="var(--red)" />
            <span>
              {isVi ? "Giải quyết xung đột 3 cột" : "3-Way Merge Conflict Solver"} —{" "}
              <span style={{ fontFamily: "var(--font-mono)", fontWeight: 500 }}>
                {details.filePath}
              </span>
            </span>
          </span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body" style={{ overflow: "hidden", gap: 8 }}>
          {/* SmartGit-style Top Control & Navigation Bar */}
          <div className="conflict-toolbar">
            <div className="conflict-toolbar-group">
              {conflictSegments.length > 0 ? (
                <>
                  <span
                    className={`conflict-status-pill ${
                      unresolvedCount > 0 ? "unresolved" : "resolved"
                    }`}
                  >
                    {unresolvedCount > 0 ? (
                      <>
                        <AlertTriangle size={12} />
                        <span>
                          {isVi
                            ? `Còn ${unresolvedCount}/${conflictSegments.length} xung đột`
                            : `${unresolvedCount}/${conflictSegments.length} conflicts remaining`}
                        </span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 size={12} />
                        <span>
                          {isVi
                            ? `Đã xử lý hết ${conflictSegments.length} xung đột`
                            : `All ${conflictSegments.length} conflicts resolved`}
                        </span>
                      </>
                    )}
                  </span>

                  {viewMode === "visual" && (
                    <>
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() => jumpRelative(-1)}
                        title={isVi ? "Xung đột trước" : "Previous conflict"}
                      >
                        <ArrowUp size={12} />
                        <span>{isVi ? "Trước" : "Prev"}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() => jumpRelative(1)}
                        title={isVi ? "Xung đột tiếp theo" : "Next conflict"}
                      >
                        <ArrowDown size={12} />
                        <span>{isVi ? "Tiếp" : "Next"}</span>
                      </button>

                      <div
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          marginLeft: 4,
                        }}
                      >
                        {conflictSegments.map((seg) => (
                          <button
                            key={seg.id}
                            type="button"
                            className={`conflict-jump-pill ${
                              seg.choice === "unresolved" ? "unresolved" : "resolved"
                            } ${activeChunkIndex === seg.chunkIndex ? "active" : ""}`}
                            onClick={() => jumpToChunk(seg.chunkIndex)}
                            title={
                              isVi
                                ? `Đi tới xung đột #${seg.chunkIndex + 1} (${choiceLabel(seg.choice)})`
                                : `Jump to conflict #${seg.chunkIndex + 1} (${choiceLabel(seg.choice)})`
                            }
                          >
                            {seg.choice !== "unresolved" && <Check size={10} />}
                            <span>#{seg.chunkIndex + 1}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </>
              ) : (
                <span className="conflict-status-pill resolved">
                  <CheckCircle2 size={12} />
                  <span>
                    {isVi
                      ? "Không còn marker xung đột (có thể là xung đột toàn file hoặc đã sạch)"
                      : "No inline conflict markers (whole-file conflict or already clean)"}
                  </span>
                </span>
              )}
            </div>

            <div className="conflict-toolbar-group">
              {viewMode === "visual" && conflictSegments.length > 0 && (
                <>
                  <button
                    type="button"
                    className={`btn btn-xs ${wrapLines ? "btn-primary" : ""}`}
                    onClick={() => setWrapLines((v) => !v)}
                    title={
                      isVi
                        ? "Tự xuống dòng để đọc hết code không cần cuộn ngang"
                        : "Wrap long lines so all code is readable without horizontal scrollbars"
                    }
                  >
                    <WrapText size={12} />
                    <span>{isVi ? "Xuống dòng" : "Wrap"}</span>
                  </button>
                  <button
                    type="button"
                    className={`btn btn-xs ${conflictsOnly ? "btn-primary" : ""}`}
                    onClick={() => setConflictsOnly((v) => !v)}
                    title={
                      isVi
                        ? "Thu gọn các đoạn code giống nhau để tập trung vào vùng conflict"
                        : "Collapse unchanged lines to focus on conflicts"
                    }
                  >
                    {conflictsOnly
                      ? isVi
                        ? "Chỉ hiện xung đột"
                        : "Conflicts Only"
                      : isVi
                      ? "Thu gọn phần giống"
                      : "Fold Unchanged"}
                  </button>
                </>
              )}

              <div className="segmented-control">
                <button
                  type="button"
                  className={viewMode === "visual" ? "active" : ""}
                  onClick={() => switchViewMode("visual")}
                >
                  <Columns3 size={12} />
                  <span>{isVi ? "3 Cột Trực Quan" : "3-Way Visual"}</span>
                </button>
                <button
                  type="button"
                  className={viewMode === "raw" ? "active" : ""}
                  onClick={() => switchViewMode("raw")}
                >
                  <Code2 size={12} />
                  <span>{isVi ? "Sửa Raw" : "Raw Editor"}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Main Body: SmartGit Aligned 3-Column Visual OR Raw Editor */}
          {viewMode === "visual" && conflictSegments.length > 0 ? (
            <div className={`conflict-visual-shell ${wrapLines ? "" : "nowrap"}`}>
              {/* Sticky 3-Column Headers */}
              <div className="conflict-col-headers">
                <div className="conflict-col-header">
                  <span
                    style={{
                      color: "var(--green)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                    title={oursHeaderLabel}
                  >
                    {isVi ? "Hiện tại (Current)" : "Current Change"} · {oursHeaderLabel}
                  </span>
                  <button
                    type="button"
                    className="btn btn-xs"
                    disabled={isBusy}
                    onClick={() => applyChoiceToAll("ours")}
                  >
                    {isVi ? "Chọn hết Hiện tại »" : "All Current »"}
                  </button>
                </div>

                <div className="conflict-col-header center">
                  <span style={{ color: "var(--accent)" }}>
                    {isVi ? "Kết quả Merge (Merged Output)" : "Merged Output"}
                  </span>
                  <span
                    style={{
                      fontSize: 11,
                      color: unresolvedCount > 0 ? "var(--amber)" : "var(--green)",
                    }}
                  >
                    {unresolvedCount > 0
                      ? isVi
                        ? `Còn ${unresolvedCount} chỗ cần chọn`
                        : `${unresolvedCount} left`
                      : isVi
                      ? "Sẵn sàng lưu"
                      : "Ready to save"}
                  </span>
                </div>

                <div className="conflict-col-header">
                  <button
                    type="button"
                    className="btn btn-xs"
                    disabled={isBusy}
                    onClick={() => applyChoiceToAll("theirs")}
                  >
                    {isVi ? "« Chọn hết Merge vào" : "« All Incoming"}
                  </button>
                  <span
                    style={{
                      color: "var(--purple)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                    title={theirsHeaderLabel}
                  >
                    {isVi ? "Merge vào (Incoming)" : "Incoming Change"} · {theirsHeaderLabel}
                  </span>
                </div>
              </div>

              {/* Synchronized 3-Column Rows */}
              <div className="conflict-scroll-body">
                {segments.map((seg) => {
                  if (seg.kind === "common") {
                    const totalLines = seg.lines.length;
                    const shouldFold =
                      conflictsOnly &&
                      totalLines > CONTEXT_LINES * 2 + 2 &&
                      !expandedCommonIds[seg.id];

                    const mergedBase = mergedStartLines[seg.id] ?? 1;
                    const commonTrim = computeCommonIndentTrim(seg.lines);

                    if (shouldFold) {
                      const topLines = seg.lines.slice(0, CONTEXT_LINES);
                      const bottomStartIdx = totalLines - CONTEXT_LINES;
                      const bottomLines = seg.lines.slice(bottomStartIdx);
                      const hiddenCount = totalLines - CONTEXT_LINES * 2;

                      return (
                        <React.Fragment key={seg.id}>
                          <div className="conflict-3way-row conflict-common-row">
                            <div className="conflict-cell">
                              {renderNumberedLines(topLines, seg.oursStartLine, commonTrim)}
                            </div>
                            <div className="conflict-cell center">
                              {renderNumberedLines(topLines, mergedBase, commonTrim)}
                            </div>
                            <div className="conflict-cell">
                              {renderNumberedLines(topLines, seg.theirsStartLine, commonTrim)}
                            </div>
                          </div>

                          <div
                            className="conflict-collapsed-bar"
                            onClick={() =>
                              setExpandedCommonIds((prev) => ({
                                ...prev,
                                [seg.id]: true,
                              }))
                            }
                          >
                            {isVi
                              ? `⋯ Đang ẩn ${hiddenCount} dòng không xung đột (bấm để mở rộng) ⋯`
                              : `⋯ ${hiddenCount} unchanged lines hidden (click to expand) ⋯`}
                          </div>

                          <div className="conflict-3way-row conflict-common-row">
                            <div className="conflict-cell">
                              {renderNumberedLines(
                                bottomLines,
                                seg.oursStartLine + bottomStartIdx,
                                commonTrim
                              )}
                            </div>
                            <div className="conflict-cell center">
                              {renderNumberedLines(
                                bottomLines,
                                mergedBase + bottomStartIdx,
                                commonTrim
                              )}
                            </div>
                            <div className="conflict-cell">
                              {renderNumberedLines(
                                bottomLines,
                                seg.theirsStartLine + bottomStartIdx,
                                commonTrim
                              )}
                            </div>
                          </div>
                        </React.Fragment>
                      );
                    }

                    return (
                      <div
                        key={seg.id}
                        className="conflict-3way-row conflict-common-row"
                      >
                        <div className="conflict-cell">
                          {renderNumberedLines(seg.lines, seg.oursStartLine, commonTrim)}
                        </div>
                        <div className="conflict-cell center">
                          {renderNumberedLines(seg.lines, mergedBase, commonTrim)}
                        </div>
                        <div className="conflict-cell">
                          {renderNumberedLines(seg.lines, seg.theirsStartLine, commonTrim)}
                        </div>
                      </div>
                    );
                  }

                  // Conflict Segment Band (3 aligned columns with word-level diff!)
                  const isResolved = seg.choice !== "unresolved";
                  const isActive = activeChunkIndex === seg.chunkIndex;
                  const isEditing = editingSegmentId === seg.id;
                  const mergedBase = mergedStartLines[seg.id] ?? 1;
                  const bandTrim = computeCommonIndentTrim([
                    ...seg.oursLines,
                    ...seg.theirsLines,
                    ...seg.resolvedLines,
                  ]);

                  return (
                    <div
                      key={seg.id}
                      ref={(el) => {
                        conflictRefs.current[seg.chunkIndex] = el;
                      }}
                      className={`conflict-band ${
                        isResolved ? "resolved" : "unresolved"
                      } ${isActive ? "active" : ""}`}
                      onClick={() => setActiveChunkIndex(seg.chunkIndex)}
                    >
                      {/* Band Header Row */}
                      <div className="conflict-band-header">
                        <div className="conflict-band-header-cell ours">
                          <span>
                            #{seg.chunkIndex + 1} · {isVi ? "Hiện tại" : "Current"} (
                            {seg.oursLines.length} {isVi ? "dòng" : "lines"})
                          </span>
                          <button
                            type="button"
                            className={`btn btn-xs ${
                              seg.choice === "ours" ? "btn-primary" : ""
                            }`}
                            onClick={(e) => {
                              e.stopPropagation();
                              applyChoice(seg.id, "ours");
                            }}
                          >
                            <span>{isVi ? "Lấy Hiện tại" : "Accept Current"}</span>
                            <ChevronRight size={12} />
                          </button>
                        </div>

                        <div
                          className={`conflict-band-header-cell center ${
                            isResolved ? "resolved" : "unresolved"
                          }`}
                        >
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              fontWeight: 600,
                            }}
                          >
                            {isResolved ? (
                              <CheckCircle2 size={12} />
                            ) : (
                              <AlertTriangle size={12} />
                            )}
                            <span>
                              {isVi
                                ? `Xung đột #${seg.chunkIndex + 1} · ${choiceLabel(seg.choice)}`
                                : `Conflict #${seg.chunkIndex + 1} · ${choiceLabel(seg.choice)}`}
                            </span>
                          </span>

                          <div
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              flexWrap: "wrap",
                            }}
                          >
                            <button
                              type="button"
                              className={`btn btn-xs ${
                                seg.choice === "both-ours-first" ? "btn-primary" : ""
                              }`}
                              onClick={(e) => {
                                e.stopPropagation();
                                applyChoice(seg.id, "both-ours-first");
                              }}
                              title={
                                isVi
                                  ? "Giữ cả 2 bên (Hiện tại ở trên, Merge vào ở dưới)"
                                  : "Keep both changes (Current then Incoming)"
                              }
                            >
                              {isVi ? "Lấy cả 2" : "Accept Both"}
                            </button>
                            <button
                              type="button"
                              className={`btn btn-xs ${
                                seg.choice === "both-theirs-first" ? "btn-primary" : ""
                              }`}
                              onClick={(e) => {
                                e.stopPropagation();
                                applyChoice(seg.id, "both-theirs-first");
                              }}
                              title={
                                isVi
                                  ? "Giữ cả 2 bên (Merge vào ở trên, Hiện tại ở dưới)"
                                  : "Keep both changes (Incoming then Current)"
                              }
                            >
                              {isVi ? "Merge vào + Hiện tại" : "Incoming + Current"}
                            </button>
                            {!isEditing && (
                              <button
                                type="button"
                                className="btn btn-xs"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  startInlineEdit(seg);
                                }}
                                title={isVi ? "Sửa tay đoạn này" : "Edit this block manually"}
                              >
                                <Pencil size={11} />
                                <span>{isVi ? "Sửa" : "Edit"}</span>
                              </button>
                            )}
                            {isResolved && (
                              <button
                                type="button"
                                className="btn btn-xs"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  applyChoice(seg.id, "unresolved");
                                }}
                                title={isVi ? "Hoàn tác lựa chọn" : "Reset choice"}
                              >
                                <RotateCcw size={11} />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="conflict-band-header-cell theirs">
                          <button
                            type="button"
                            className={`btn btn-xs ${
                              seg.choice === "theirs" ? "btn-primary" : ""
                            }`}
                            onClick={(e) => {
                              e.stopPropagation();
                              applyChoice(seg.id, "theirs");
                            }}
                          >
                            <ChevronLeft size={12} />
                            <span>{isVi ? "Lấy Merge vào" : "Accept Incoming"}</span>
                          </button>
                          <span>
                            {isVi ? "Merge vào" : "Incoming"} ({seg.theirsLines.length}{" "}
                            {isVi ? "dòng" : "lines"})
                          </span>
                        </div>
                      </div>

                      {/* Band Code Row (3 aligned columns with word-level diff) */}
                      <div className="conflict-3way-row">
                        {/* Left: Ours */}
                        <div className="conflict-cell ours-block">
                          {renderDiffLines(
                            seg.oursLines,
                            seg.theirsLines,
                            seg.oursStartLine,
                            "ours",
                            bandTrim
                          )}
                        </div>

                        {/* Center: Merged Result (Clean, no raw markers) */}
                        <div
                          className={`conflict-cell ${
                            isResolved ? "center-resolved" : "center-unresolved"
                          }`}
                        >
                          {isEditing ? (
                            <div className="conflict-inline-editor">
                              <textarea
                                className="conflict-inline-textarea"
                                value={editingDraft}
                                onChange={(e) => setEditingDraft(e.target.value)}
                                autoFocus
                              />
                              <div
                                style={{
                                  display: "flex",
                                  justifyContent: "flex-end",
                                  gap: 6,
                                  padding: "5px 8px",
                                  borderTop: "1px solid var(--border)",
                                  background: "var(--bg-panel)",
                                }}
                              >
                                <button
                                  type="button"
                                  className="btn btn-xs"
                                  onClick={() => setEditingSegmentId(null)}
                                >
                                  {isVi ? "Hủy" : "Cancel"}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-xs btn-primary"
                                  onClick={() => commitInlineEdit(seg.id)}
                                >
                                  <Check size={12} />
                                  <span>{isVi ? "Áp dụng" : "Apply"}</span>
                                </button>
                              </div>
                            </div>
                          ) : isResolved ? (
                            renderNumberedLines(
                              seg.resolvedLines,
                              mergedBase,
                              bandTrim
                            )
                          ) : (
                            <div>
                              <div className="conflict-center-split-label ours">
                                <span>
                                  {isVi ? "Hiện tại" : "Current Change"} · {seg.oursLabel}
                                </span>
                              </div>
                              <div style={{ background: "var(--ref-local-bg)" }}>
                                {renderDiffLines(
                                  seg.oursLines,
                                  seg.theirsLines,
                                  seg.oursStartLine,
                                  "ours",
                                  bandTrim
                                )}
                              </div>
                              <div className="conflict-center-split-label theirs">
                                <span>
                                  {isVi ? "Merge vào" : "Incoming Change"} · {seg.theirsLabel}
                                </span>
                              </div>
                              <div style={{ background: "var(--ref-remote-bg)" }}>
                                {renderDiffLines(
                                  seg.theirsLines,
                                  seg.oursLines,
                                  seg.theirsStartLine,
                                  "theirs",
                                  bandTrim
                                )}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Right: Theirs */}
                        <div className="conflict-cell theirs-block">
                          {renderDiffLines(
                            seg.theirsLines,
                            seg.oursLines,
                            seg.theirsStartLine,
                            "theirs",
                            bandTrim
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Raw Text Editor Mode OR Whole-File Conflict Fallback */
            <div className="conflict-3way-grid">
              <div className="conflict-column">
                <div className="pane-header">
                  <span style={{ color: "var(--green)" }}>
                    {isVi ? "Hiện tại (Current Change / HEAD)" : "Current Change (HEAD)"}
                  </span>
                  <button
                    type="button"
                    className="btn btn-xs"
                    disabled={isBusy}
                    onClick={() => onResolve(details.filePath, { strategy: "ours" })}
                  >
                    {isVi ? "Chấp nhận toàn bộ Hiện tại" : "Accept All Current"}
                  </button>
                </div>
                <pre className="conflict-pre">
                  {details.oursContent ??
                    (isVi
                      ? "(File không tồn tại trên nhánh hiện tại)"
                      : "(File did not exist on current branch)")}
                </pre>
              </div>

              <div className="conflict-column" style={{ borderColor: "var(--accent)" }}>
                <div className="pane-header">
                  <span style={{ color: "var(--accent)" }}>
                    {isVi ? "Merged Output (Sửa trực tiếp)" : "Merged Output (Editable)"}
                  </span>
                  {hasRemainingMarkers ? (
                    <span style={{ color: "var(--amber)", fontSize: 11 }}>
                      {isVi ? "Còn marker conflict" : "Contains conflict markers"}
                    </span>
                  ) : (
                    <span style={{ color: "var(--green)", fontSize: 11 }}>
                      {isVi ? "Sạch — Sẵn sàng lưu" : "Clean — Ready to mark resolved"}
                    </span>
                  )}
                </div>
                <textarea
                  value={viewMode === "raw" ? rawText : mergedOutputText}
                  onChange={(e) => {
                    if (viewMode !== "raw") setViewMode("raw");
                    setRawText(e.target.value);
                  }}
                  style={{
                    flex: 1,
                    width: "100%",
                    border: "none",
                    resize: "none",
                    padding: 10,
                    background: "var(--bg-app)",
                    color: "var(--text-primary)",
                    fontFamily: "var(--font-mono)",
                    fontSize: 11.5,
                    lineHeight: 1.5,
                    outline: "none",
                    userSelect: "text",
                  }}
                />
              </div>

              <div className="conflict-column">
                <div className="pane-header">
                  <span style={{ color: "var(--purple)" }}>
                    {isVi ? "Merge vào (Incoming Change)" : "Incoming Change"}
                  </span>
                  <button
                    type="button"
                    className="btn btn-xs"
                    disabled={isBusy}
                    onClick={() => onResolve(details.filePath, { strategy: "theirs" })}
                  >
                    {isVi ? "Chấp nhận toàn bộ Merge vào" : "Accept All Incoming"}
                  </button>
                </div>
                <pre className="conflict-pre">
                  {details.theirsContent ??
                    (isVi
                      ? "(File không tồn tại trên nhánh merge vào)"
                      : "(File did not exist on incoming branch)")}
                </pre>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button
              type="button"
              className="btn btn-xs"
              disabled={isBusy}
              onClick={() => onResolve(details.filePath, { strategy: "ours" })}
            >
              {isVi ? "Chấp nhận toàn bộ Hiện tại" : "Accept All Current"}
            </button>
            <button
              type="button"
              className="btn btn-xs"
              disabled={isBusy}
              onClick={() => onResolve(details.filePath, { strategy: "theirs" })}
            >
              {isVi ? "Chấp nhận toàn bộ Merge vào" : "Accept All Incoming"}
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              {isVi ? "Hủy" : "Cancel"}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={isBusy || hasRemainingMarkers}
              title={
                hasRemainingMarkers
                  ? isVi
                    ? "Hãy chọn hoặc xóa hết các đoạn conflict trước khi lưu"
                    : "Resolve all remaining <<<<<<< / ======= / >>>>>>> conflict blocks first"
                  : isVi
                  ? "Ghi kết quả merge và đánh dấu file đã giải quyết"
                  : "Write merged content and stage file"
              }
              onClick={() =>
                onResolve(details.filePath, {
                  strategy: "manual",
                  content: mergedOutputText,
                })
              }
            >
              <Check size={14} />
              <span>{isVi ? "Lưu & Đánh dấu đã xong" : "Save & Mark Resolved"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
