import React, { useEffect, useState } from "react";
import { AlertTriangle, Check, X } from "lucide-react";
import type {
  ConflictChunk,
  ConflictFileDetails,
  ConflictResolution,
} from "../types/git";

interface ConflictResolverModalProps {
  details: ConflictFileDetails;
  isBusy: boolean;
  onClose: () => void;
  onResolve: (filePath: string, resolution: ConflictResolution) => void;
}

/**
 * Replace a single conflict block (`startLine..=endLine`, 1-based) in `content` with `replacementLines`.
 */
function replaceConflictBlock(
  content: string,
  chunk: ConflictChunk,
  replacementLines: string[]
): string {
  const lines = content.split(/\r?\n/);
  const before = lines.slice(0, Math.max(0, chunk.startLine - 1));
  const after = lines.slice(chunk.endLine);
  return [...before, ...replacementLines, ...after].join("\n");
}

export const ConflictResolverModal: React.FC<ConflictResolverModalProps> = ({
  details,
  isBusy,
  onClose,
  onResolve,
}) => {
  const [mergedText, setMergedText] = useState(details.workingContent);

  useEffect(() => {
    setMergedText(details.workingContent);
  }, [details]);

  const hasRemainingMarkers =
    mergedText.includes("<<<<<<<") ||
    mergedText.includes("=======") ||
    mergedText.includes(">>>>>>>");

  const applyChunkChoice = (
    chunk: ConflictChunk,
    mode: "ours" | "theirs" | "both"
  ) => {
    const replacement =
      mode === "ours"
        ? chunk.oursLines
        : mode === "theirs"
        ? chunk.theirsLines
        : [...chunk.oursLines, ...chunk.theirsLines];
    setMergedText((prev) => replaceConflictBlock(prev, chunk, replacement));
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card modal-card-wide"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <AlertTriangle size={15} color="var(--red)" />
            <span>3-Way Merge Conflict Solver — {details.filePath}</span>
          </span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body" style={{ overflow: "hidden" }}>
          {/* Per-Chunk Quick Resolution Bar */}
          {details.chunks.length > 0 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
                padding: "6px 10px",
                borderRadius: 6,
                background: "var(--bg-elevated)",
                border: "1px solid var(--border)",
              }}
            >
              <span style={{ fontSize: 11.5, fontWeight: 600 }}>
                Detected Chunks ({details.chunks.length}):
              </span>
              {details.chunks.map((chunk) => (
                <div
                  key={chunk.index}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "2px 6px",
                    borderRadius: 5,
                    background: "var(--bg-app)",
                    border: "1px solid var(--border)",
                  }}
                >
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: 11 }}>
                    #{chunk.index + 1} (L{chunk.startLine})
                  </span>
                  <button
                    type="button"
                    className="btn btn-xs"
                    onClick={() => applyChunkChoice(chunk, "ours")}
                  >
                    Use Ours
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs"
                    onClick={() => applyChunkChoice(chunk, "theirs")}
                  >
                    Use Theirs
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs"
                    onClick={() => applyChunkChoice(chunk, "both")}
                  >
                    Both
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* 3-Column SmartGit / SourceTree Layout */}
          <div className="conflict-3way-grid">
            {/* Left: Ours */}
            <div className="conflict-column">
              <div className="pane-header">
                <span style={{ color: "var(--green)" }}>Ours (Current Branch / HEAD)</span>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isBusy}
                  onClick={() => onResolve(details.filePath, { strategy: "ours" })}
                >
                  Accept Entire Ours
                </button>
              </div>
              <pre className="conflict-pre">
                {details.oursContent ?? "(File did not exist on current branch)"}
              </pre>
            </div>

            {/* Center: Editable Merged Result */}
            <div className="conflict-column" style={{ borderColor: "var(--accent)" }}>
              <div className="pane-header">
                <span style={{ color: "var(--accent)" }}>Merged Output (Editable)</span>
                {hasRemainingMarkers ? (
                  <span style={{ color: "var(--amber)", fontSize: 11 }}>
                    Contains conflict markers
                  </span>
                ) : (
                  <span style={{ color: "var(--green)", fontSize: 11 }}>
                    Clean — Ready to mark resolved
                  </span>
                )}
              </div>
              <textarea
                value={mergedText}
                onChange={(e) => setMergedText(e.target.value)}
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

            {/* Right: Theirs */}
            <div className="conflict-column">
              <div className="pane-header">
                <span style={{ color: "var(--purple)" }}>Theirs (Incoming Branch)</span>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isBusy}
                  onClick={() =>
                    onResolve(details.filePath, { strategy: "theirs" })
                  }
                >
                  Accept Entire Theirs
                </button>
              </div>
              <pre className="conflict-pre">
                {details.theirsContent ?? "(File did not exist on incoming branch)"}
              </pre>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isBusy || hasRemainingMarkers}
            title={
              hasRemainingMarkers
                ? "Remove remaining <<<<<<< / ======= / >>>>>>> conflict markers first"
                : "Write merged content and stage file"
            }
            onClick={() =>
              onResolve(details.filePath, {
                strategy: "manual",
                content: mergedText,
              })
            }
          >
            <Check size={14} />
            <span>Save & Mark Resolved</span>
          </button>
        </div>
      </div>
    </div>
  );
};
