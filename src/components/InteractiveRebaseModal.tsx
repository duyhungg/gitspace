import React, { useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, ListOrdered, X } from "lucide-react";
import type {
  RebaseCommitEntry,
  RebaseStepInput,
  RebaseTodoAction,
} from "../types/git";

interface EditableRebaseRow extends RebaseCommitEntry {
  action: RebaseTodoAction;
  newMessage: string;
}

interface InteractiveRebaseModalProps {
  baseOid: string;
  commits: RebaseCommitEntry[];
  isBusy: boolean;
  onClose: () => void;
  onRunRebase: (baseOid: string, steps: RebaseStepInput[]) => void;
}

export const InteractiveRebaseModal: React.FC<InteractiveRebaseModalProps> = ({
  baseOid,
  commits,
  isBusy,
  onClose,
  onRunRebase,
}) => {
  const [rows, setRows] = useState<EditableRebaseRow[]>(() =>
    commits.map((c) => ({
      ...c,
      action: "pick",
      newMessage: c.subject,
    }))
  );
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const moveRow = (from: number, to: number) => {
    if (to < 0 || to >= rows.length || from === to) return;
    setRows((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(from, 1);
      copy.splice(to, 0, moved);
      return copy;
    });
  };

  const updateRow = (
    idx: number,
    patch: Partial<Pick<EditableRebaseRow, "action" | "newMessage">>
  ) => {
    setRows((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, ...patch } : r))
    );
  };

  const firstKept = rows.find((r) => r.action !== "drop");
  const invalidLeadingSquash =
    firstKept?.action === "squash" || firstKept?.action === "fixup";

  const handleSubmit = () => {
    if (rows.length === 0 || invalidLeadingSquash) return;
    const steps: RebaseStepInput[] = rows.map((r) => ({
      oid: r.oid,
      action: r.action,
      newMessage:
        r.action === "reword" ||
        (r.action === "squash" && r.newMessage.trim() !== r.subject.trim())
          ? r.newMessage.trim()
          : null,
    }));
    onRunRebase(baseOid, steps);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 820 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <ListOrdered size={15} color="var(--accent)" />
            <span>
              Interactive Rebase onto{" "}
              <code style={{ fontFamily: "var(--font-mono)" }}>
                {baseOid.slice(0, 7)}
              </code>{" "}
              ({rows.length} commits, oldest → newest)
            </span>
          </span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          {rows.length === 0 ? (
            <div style={{ padding: 16, color: "var(--text-secondary)" }}>
              No non-merge commits found between{" "}
              <code>{baseOid.slice(0, 7)}</code> and <code>HEAD</code>. Choose an
              older ancestor commit as the rebase base.
            </div>
          ) : (
            <>
              <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                Drag rows or use Up/Down arrows to reorder commits. Choose{" "}
                <strong>Reword</strong> to edit a commit message inline,{" "}
                <strong>Squash / Fixup</strong> to meld into the commit above, or{" "}
                <strong>Drop</strong> to remove a commit.
              </div>

              {invalidLeadingSquash && (
                <div
                  style={{
                    padding: "6px 10px",
                    borderRadius: 6,
                    background: "var(--red-bg)",
                    color: "var(--red)",
                    fontSize: 11.5,
                  }}
                >
                  The oldest kept commit cannot be Squash or Fixup — set it to Pick or Reword.
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  maxHeight: 420,
                  overflowY: "auto",
                }}
              >
                {rows.map((row, idx) => (
                  <div
                    key={row.oid}
                    draggable
                    onDragStart={() => setDragIdx(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIdx !== null) {
                        moveRow(dragIdx, idx);
                        setDragIdx(null);
                      }
                    }}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                      padding: "7px 10px",
                      borderRadius: 7,
                      border: "1px solid var(--border)",
                      background:
                        row.action === "drop"
                          ? "var(--red-bg)"
                          : "var(--bg-app)",
                      opacity: row.action === "drop" ? 0.65 : 1,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <GripVertical
                        size={14}
                        color="var(--text-muted)"
                        style={{ cursor: "grab", flexShrink: 0 }}
                      />

                      <select
                        className="input-field"
                        style={{ width: 98, padding: "3px 6px", fontWeight: 600 }}
                        value={row.action}
                        onChange={(e) =>
                          updateRow(idx, {
                            action: e.target.value as RebaseTodoAction,
                          })
                        }
                      >
                        <option value="pick">pick</option>
                        <option value="reword">reword</option>
                        <option value="squash">squash</option>
                        <option value="fixup">fixup</option>
                        <option value="drop">drop</option>
                      </select>

                      <span
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontSize: 11.5,
                          color: "var(--accent)",
                          flexShrink: 0,
                        }}
                      >
                        {row.shortOid}
                      </span>

                      <span
                        style={{
                          flex: 1,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          textDecoration:
                            row.action === "drop" ? "line-through" : undefined,
                        }}
                      >
                        {row.subject}
                      </span>

                      <div style={{ display: "flex", gap: 3, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn btn-xs btn-icon"
                          disabled={idx === 0}
                          onClick={() => moveRow(idx, idx - 1)}
                          title="Move earlier"
                        >
                          <ArrowUp size={11} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-icon"
                          disabled={idx === rows.length - 1}
                          onClick={() => moveRow(idx, idx + 1)}
                          title="Move later"
                        >
                          <ArrowDown size={11} />
                        </button>
                      </div>
                    </div>

                    {row.action === "reword" && (
                      <input
                        type="text"
                        className="input-field"
                        style={{ fontFamily: "var(--font-mono)", fontSize: 11.5 }}
                        value={row.newMessage}
                        onChange={(e) =>
                          updateRow(idx, { newMessage: e.target.value })
                        }
                        placeholder="Enter updated commit message…"
                      />
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isBusy || rows.length === 0 || invalidLeadingSquash}
            onClick={handleSubmit}
          >
            {isBusy ? "Rebasing…" : "Start Interactive Rebase"}
          </button>
        </div>
      </div>
    </div>
  );
};
