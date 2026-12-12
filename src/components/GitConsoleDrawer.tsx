import React from "react";
import { RefreshCw, Terminal, Trash2, X } from "lucide-react";
import type { CommandLogEntry } from "../types/git";

interface GitConsoleDrawerProps {
  entries: CommandLogEntry[];
  onRefresh: () => void;
  onClear: () => void;
  onClose: () => void;
}

export const GitConsoleDrawer: React.FC<GitConsoleDrawerProps> = ({
  entries,
  onRefresh,
  onClear,
  onClose,
}) => {
  return (
    <div className="console-drawer">
      <div className="pane-header" style={{ background: "var(--bg-console-header)" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Terminal size={12} color="var(--accent)" />
          <span>Git Command Output Log ({entries.length})</span>
        </span>
        <div style={{ display: "flex", gap: 5 }}>
          <button type="button" className="btn btn-xs" onClick={onRefresh}>
            <RefreshCw size={10} />
            <span>Refresh</span>
          </button>
          <button type="button" className="btn btn-xs" onClick={onClear}>
            <Trash2 size={10} />
            <span>Clear</span>
          </button>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={11} />
          </button>
        </div>
      </div>

      <div className="console-list">
        {entries.length === 0 ? (
          <div style={{ color: "var(--text-muted)", padding: 6 }}>
            Mutating Git CLI commands executed in this session will appear here with execution times.
          </div>
        ) : (
          entries.map((entry) => {
            const timeStr = new Date(entry.timestampMs)
              .toTimeString()
              .slice(0, 8);
            return (
              <div key={entry.id} className="console-row">
                <span style={{ color: "var(--text-muted)", flexShrink: 0 }}>
                  [{timeStr}]
                </span>
                <span
                  style={{
                    color: entry.success ? "var(--green)" : "var(--red)",
                    fontWeight: 700,
                    flexShrink: 0,
                  }}
                >
                  {entry.success ? "OK" : `ERR(${entry.exitCode ?? "?"})`}
                </span>
                <span style={{ color: "var(--text-secondary)", width: 52, flexShrink: 0 }}>
                  {entry.durationMs}ms
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ color: "var(--text-primary)" }}>{entry.command}</div>
                  {entry.stderr && (
                    <div style={{ color: entry.success ? "var(--text-secondary)" : "var(--red)", whiteSpace: "pre-wrap" }}>
                      {entry.stderr}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
