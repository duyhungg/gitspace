import React from "react";
import { FileCode2, X } from "lucide-react";
import { highlightCodeLine } from "../lib/syntax";
import type { BlameLine } from "../types/git";

interface BlameModalProps {
  filePath: string;
  lines: BlameLine[];
  onClose: () => void;
}

export const BlameModal: React.FC<BlameModalProps> = ({
  filePath,
  lines,
  onClose,
}) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card modal-card-wide"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <FileCode2 size={15} color="var(--accent)" />
            <span>Git Blame — {filePath}</span>
          </span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="diff-scroll" style={{ flex: 1 }}>
          {lines.length === 0 ? (
            <div className="empty-state">
              No blame annotations available for this file.
            </div>
          ) : (
            lines.map((line) => {
              const dateStr = line.authorTimestamp
                ? new Date(line.authorTimestamp * 1000).toISOString().slice(0, 10)
                : "";
              return (
                <div
                  key={line.lineNumber}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "46px 72px 135px 90px 1fr",
                    fontFamily: "var(--font-mono)",
                    fontSize: 11.5,
                    lineHeight: "20px",
                    borderBottom: "1px solid var(--border-subtle)",
                  }}
                  title={`${line.shortOid} · ${line.summary}`}
                >
                  <span className="lineno">{line.lineNumber}</span>
                  <span style={{ paddingLeft: 8, color: "var(--accent)" }}>
                    {line.shortOid}
                  </span>
                  <span
                    style={{
                      color: "var(--text-secondary)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      paddingRight: 8,
                    }}
                  >
                    {line.authorName}
                  </span>
                  <span
                    style={{
                      color: "var(--text-muted)",
                      borderRight: "1px solid var(--border)",
                      paddingRight: 8,
                    }}
                  >
                    {dateStr}
                  </span>
                  <span style={{ paddingLeft: 10, whiteSpace: "pre" }}>
                    {highlightCodeLine(line.content)}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
