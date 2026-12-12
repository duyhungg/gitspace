import React, { useState } from "react";
import type {
  FileChangeKind,
  FileDiff,
  RepoStatusSnapshot,
  WorkingFileChange,
} from "../types/git";
import { DiffViewer } from "./DiffViewer";

export interface SelectedDiffTarget {
  path: string;
  staged: boolean;
  untracked: boolean;
}

interface WorkingCopyPaneProps {
  status: RepoStatusSnapshot;
  selectedFile: SelectedDiffTarget | null;
  currentDiff: FileDiff | null;
  isBusy: boolean;
  onSelectFile: (target: SelectedDiffTarget) => void;
  onStageFiles: (paths: string[]) => void;
  onUnstageFiles: (paths: string[]) => void;
  onApplyHunkOrLines: (
    hunkIndex: number,
    selectedLines: number[] | null,
    unstage: boolean
  ) => void;
  onCommit: (message: string, amend: boolean) => Promise<void>;
}

function statusBadge(kind: FileChangeKind): { label: string; className: string } {
  switch (kind) {
    case "added":
      return { label: "A", className: "status-pill status-added" };
    case "deleted":
      return { label: "D", className: "status-pill status-deleted" };
    case "renamed":
      return { label: "R", className: "status-pill status-renamed" };
    case "untracked":
      return { label: "?", className: "status-pill status-untracked" };
    default:
      return { label: "M", className: "status-pill status-modified" };
  }
}

export const WorkingCopyPane: React.FC<WorkingCopyPaneProps> = ({
  status,
  selectedFile,
  currentDiff,
  isBusy,
  onSelectFile,
  onStageFiles,
  onUnstageFiles,
  onApplyHunkOrLines,
  onCommit,
}) => {
  const [commitMessage, setCommitMessage] = useState("");
  const [amend, setAmend] = useState(false);

  const firstLineLength = commitMessage.split("\n")[0]?.length ?? 0;
  const canCommit =
    commitMessage.trim().length > 0 &&
    (status.staged.length > 0 || amend) &&
    !isBusy;

  const handleCommitSubmit = async () => {
    if (!canCommit) return;
    await onCommit(commitMessage, amend);
    setCommitMessage("");
    setAmend(false);
  };

  const renderFileRow = (item: WorkingFileChange, staged: boolean) => {
    const badge = statusBadge(item.kind);
    const isSelected =
      selectedFile?.path === item.path && selectedFile?.staged === staged;

    return (
      <div
        key={`${staged ? "staged" : "unstaged"}:${item.path}`}
        className={`file-row ${isSelected ? "selected" : ""}`}
        onClick={() =>
          onSelectFile({
            path: item.path,
            staged,
            untracked: item.kind === "untracked",
          })
        }
      >
        <span className="file-row-path" title={item.path}>
          <span className={badge.className}>{badge.label}</span>
          <span>{item.path}</span>
        </span>
        <button
          type="button"
          className="btn btn-xs"
          disabled={isBusy}
          onClick={(e) => {
            e.stopPropagation();
            if (staged) {
              onUnstageFiles([item.path]);
            } else {
              onStageFiles([item.path]);
            }
          }}
        >
          {staged ? "Unstage" : "Stage"}
        </button>
      </div>
    );
  };

  return (
    <div className="working-copy-grid">
      <div className="file-lists-column">
        {/* Staged Files */}
        <div className="file-pane">
          <div className="pane-header">
            <span>Staged Files ({status.staged.length})</span>
            <button
              type="button"
              className="btn btn-xs"
              disabled={status.staged.length === 0 || isBusy}
              onClick={() => onUnstageFiles(status.staged.map((f) => f.path))}
            >
              Unstage All
            </button>
          </div>
          <div className="file-list">
            {status.staged.length === 0 ? (
              <div style={{ padding: 12, color: "var(--text-muted)" }}>
                No files staged for commit.
              </div>
            ) : (
              status.staged.map((item) => renderFileRow(item, true))
            )}
          </div>
        </div>

        {/* Unstaged Files */}
        <div className="file-pane">
          <div className="pane-header">
            <span>Unstaged Files ({status.unstaged.length})</span>
            <button
              type="button"
              className="btn btn-xs"
              disabled={status.unstaged.length === 0 || isBusy}
              onClick={() => onStageFiles(status.unstaged.map((f) => f.path))}
            >
              Stage All
            </button>
          </div>
          <div className="file-list">
            {status.unstaged.length === 0 ? (
              <div style={{ padding: 12, color: "var(--text-muted)" }}>
                Working tree clean.
              </div>
            ) : (
              status.unstaged.map((item) => renderFileRow(item, false))
            )}
          </div>
        </div>

        {/* Commit Composer */}
        <div className="commit-box">
          <textarea
            className="commit-textarea"
            placeholder="Commit summary (50 chars recommended)…"
            value={commitMessage}
            onChange={(e) => setCommitMessage(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void handleCommitSubmit();
              }
            }}
          />
          <div className="commit-footer">
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={amend}
                onChange={(e) => setAmend(e.target.checked)}
              />
              <span>Amend last commit</span>
            </label>
            <span style={{ color: firstLineLength > 72 ? "var(--red)" : firstLineLength > 50 ? "var(--amber)" : undefined }}>
              {firstLineLength}/50
            </span>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            style={{ justifyContent: "center", padding: "7px 12px" }}
            disabled={!canCommit}
            onClick={() => void handleCommitSubmit()}
          >
            Commit to {status.branch.head || "HEAD"}
          </button>
        </div>
      </div>

      {/* Interactive Unified Diff & Hunk/Line Stager */}
      <DiffViewer
        diff={currentDiff}
        isStagedView={selectedFile?.staged ?? false}
        isBusy={isBusy}
        onApplyHunkOrLines={onApplyHunkOrLines}
      />
    </div>
  );
};
