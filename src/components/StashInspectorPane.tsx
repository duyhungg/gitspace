import React, { useEffect, useState } from "react";
import { Archive, Pencil, Trash2 } from "lucide-react";
import type { FileDiff, StashItem } from "../types/git";
import { DiffViewer, type DiffDisplayMode } from "./DiffViewer";

interface StashInspectorPaneProps {
  stash: StashItem;
  diffs: FileDiff[];
  diffDisplayMode: DiffDisplayMode;
  isBusy: boolean;
  onChangeDiffDisplayMode: (mode: DiffDisplayMode) => void;
  onApplyStash: (stashRef: string, pop: boolean) => void;
  onDropStash: (stashRef: string) => void;
}

export const StashInspectorPane: React.FC<StashInspectorPaneProps> = ({
  stash,
  diffs,
  diffDisplayMode,
  isBusy,
  onChangeDiffDisplayMode,
  onApplyStash,
  onDropStash,
}) => {
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    setSelectedIdx(0);
  }, [stash.reference, diffs.length]);

  const activeDiff = diffs[selectedIdx] ?? null;

  return (
    <div className="working-copy-grid">
      <div className="file-lists-column">
        <div className="pane-header">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Archive size={13} color="#56d4dd" />
            <span>{stash.reference}</span>
          </span>
          <div style={{ display: "flex", gap: 4 }}>
            <button
              type="button"
              className="btn btn-xs btn-primary"
              disabled={isBusy}
              onClick={() => onApplyStash(stash.reference, true)}
            >
              Pop Stash
            </button>
            <button
              type="button"
              className="btn btn-xs"
              disabled={isBusy}
              onClick={() => onApplyStash(stash.reference, false)}
            >
              Apply
            </button>
            <button
              type="button"
              className="btn btn-xs btn-danger btn-icon"
              disabled={isBusy}
              onClick={() => onDropStash(stash.reference)}
            >
              <Trash2 size={11} />
            </button>
          </div>
        </div>

        <div
          style={{
            padding: "8px 10px",
            borderBottom: "1px solid var(--border)",
            fontSize: 12,
            color: "var(--text-secondary)",
          }}
        >
          {stash.message}
        </div>

        <div className="pane-header">
          <span>Stashed Files ({diffs.length})</span>
        </div>

        <div className="file-list">
          {diffs.map((d, idx) => (
            <div
              key={d.newPath || idx}
              className={`file-row ${selectedIdx === idx ? "selected" : ""}`}
              onClick={() => setSelectedIdx(idx)}
            >
              <span className="file-row-path">
                <span className="status-pill status-modified" title="Modified" aria-label="Modified">
                  <Pencil size={10} strokeWidth={2.2} />
                </span>
                <span>{d.newPath}</span>
              </span>
            </div>
          ))}
        </div>
      </div>

      <DiffViewer
        diff={activeDiff}
        isStagedView={false}
        readOnly
        isBusy={isBusy}
        displayMode={diffDisplayMode}
        onChangeDisplayMode={onChangeDiffDisplayMode}
      />
    </div>
  );
};
