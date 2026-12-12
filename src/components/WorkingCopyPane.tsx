import React, { useState } from "react";
import { AlertTriangle, FolderTree, List, RotateCcw, Search } from "lucide-react";
import type {
  FileDiff,
  RepoStatusSnapshot,
  WorkingFileChange,
} from "../types/git";
import { DiffViewer, type DiffDisplayMode } from "./DiffViewer";
import { FileTreeList } from "./FileTreeList";

export interface SelectedDiffTarget {
  path: string;
  staged: boolean;
  untracked: boolean;
}

const CONVENTIONAL_PREFIXES = [
  "feat: ",
  "fix: ",
  "refactor: ",
  "perf: ",
  "docs: ",
  "chore: ",
];

interface WorkingCopyPaneProps {
  status: RepoStatusSnapshot;
  selectedFile: SelectedDiffTarget | null;
  currentDiff: FileDiff | null;
  diffDisplayMode: DiffDisplayMode;
  isBusy: boolean;
  compactMode?: boolean;
  onChangeDiffDisplayMode: (mode: DiffDisplayMode) => void;
  onSelectFile: (target: SelectedDiffTarget) => void;
  onStageFiles: (paths: string[]) => void;
  onUnstageFiles: (paths: string[]) => void;
  onDiscardFiles: (items: WorkingFileChange[]) => void;
  onResolveConflictFile: (filePath: string) => void;
  onOpenBlame: (filePath: string) => void;
  onOpenFileHistory: (filePath: string) => void;
  onApplyHunkOrLines: (
    hunkIndex: number,
    selectedLines: number[] | null,
    unstage: boolean,
    discardWorktree: boolean
  ) => void;
  onCommit: (
    message: string,
    amend: boolean,
    signoff: boolean,
    pushAfter: boolean
  ) => Promise<void>;
}

export const WorkingCopyPane: React.FC<WorkingCopyPaneProps> = ({
  status,
  selectedFile,
  currentDiff,
  diffDisplayMode,
  isBusy,
  compactMode = false,
  onChangeDiffDisplayMode,
  onSelectFile,
  onStageFiles,
  onUnstageFiles,
  onDiscardFiles,
  onResolveConflictFile,
  onOpenBlame,
  onOpenFileHistory,
  onApplyHunkOrLines,
  onCommit,
}) => {
  const [treeMode, setTreeMode] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [commitMessage, setCommitMessage] = useState("");
  const [amend, setAmend] = useState(false);
  const [signoff, setSignoff] = useState(false);
  const [pushAfter, setPushAfter] = useState(false);

  const firstLineLength = commitMessage.split("\n")[0]?.length ?? 0;
  const canCommit =
    commitMessage.trim().length > 0 &&
    (status.staged.length > 0 || amend) &&
    status.conflicted.length === 0 &&
    !isBusy;

  const handleCommitSubmit = async () => {
    if (!canCommit) return;
    await onCommit(commitMessage, amend, signoff, pushAfter);
    setCommitMessage("");
    setAmend(false);
  };

  const applyConventionalPrefix = (prefix: string) => {
    setCommitMessage((prev) => {
      const stripped = prev.replace(/^(feat|fix|refactor|perf|docs|chore)(\([^)]+\))?:\s*/i, "");
      return `${prefix}${stripped}`;
    });
  };

  const fileColumnContent = (
    <div
      className="file-lists-column"
      style={compactMode ? { borderRight: "none", height: "100%" } : undefined}
    >
      {/* File Filter & Flat/Tree Toggle Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 5,
          padding: "5px 8px",
          borderBottom: "1px solid var(--border)",
          background: "var(--bg-panel)",
        }}
      >
        <Search size={12} color="var(--text-muted)" />
        <input
          type="text"
          className="input-field"
          style={{ flex: 1, padding: "3px 7px", fontSize: 11.5 }}
          placeholder="Filter modified files…"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
        />
        <div className="segmented-control">
          <button
            type="button"
            className={`segmented-btn ${!treeMode ? "active" : ""}`}
            onClick={() => setTreeMode(false)}
            title="Flat File List"
          >
            <List size={12} />
          </button>
          <button
            type="button"
            className={`segmented-btn ${treeMode ? "active" : ""}`}
            onClick={() => setTreeMode(true)}
            title="SourceTree Hierarchical Directory Tree"
          >
            <FolderTree size={12} />
          </button>
        </div>
      </div>

      {/* Conflicted Files Section (if any) */}
      {status.conflicted.length > 0 && (
        <div
          className="file-pane"
          style={{
            flex: "0 0 auto",
            maxHeight: 150,
            borderBottom: "1px solid rgba(248,81,73,0.45)",
          }}
        >
          <div
            className="pane-header"
            style={{ background: "rgba(248,81,73,0.16)", color: "#ffa198" }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <AlertTriangle size={13} />
              Merge Conflicts ({status.conflicted.length})
            </span>
          </div>
          <FileTreeList
            items={status.conflicted}
            treeMode={treeMode}
            filterText={filterText}
            selectedPath={selectedFile?.path ?? null}
            isBusy={isBusy}
            onSelect={(item) => onResolveConflictFile(item.path)}
            onResolveConflict={(item) => onResolveConflictFile(item.path)}
          />
        </div>
      )}

      {/* Staged Files */}
      <div className="file-pane">
        <div className="pane-header">
          <span>Staged ({status.staged.length})</span>
          <button
            type="button"
            className="btn btn-xs"
            disabled={status.staged.length === 0 || isBusy}
            onClick={() => onUnstageFiles(status.staged.map((f) => f.path))}
          >
            Unstage All
          </button>
        </div>
        <FileTreeList
          items={status.staged}
          treeMode={treeMode}
          filterText={filterText}
          selectedPath={selectedFile?.staged ? selectedFile.path : null}
          primaryActionLabel="Unstage"
          isBusy={isBusy}
          onSelect={(item) =>
            onSelectFile({ path: item.path, staged: true, untracked: false })
          }
          onPrimaryAction={(item) => onUnstageFiles([item.path])}
          onOpenBlame={onOpenBlame}
          onOpenFileHistory={onOpenFileHistory}
        />
      </div>

      {/* Unstaged Files */}
      <div className="file-pane">
        <div className="pane-header">
          <span>Unstaged ({status.unstaged.length})</span>
          <div style={{ display: "flex", gap: 4 }}>
            {status.unstaged.length > 0 && (
              <button
                type="button"
                className="btn btn-xs btn-danger"
                disabled={isBusy}
                title="Discard all unstaged & untracked changes"
                onClick={() => onDiscardFiles(status.unstaged)}
              >
                <RotateCcw size={10} />
                <span>Discard All</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-xs"
              disabled={status.unstaged.length === 0 || isBusy}
              onClick={() => onStageFiles(status.unstaged.map((f) => f.path))}
            >
              Stage All
            </button>
          </div>
        </div>
        <FileTreeList
          items={status.unstaged}
          treeMode={treeMode}
          filterText={filterText}
          selectedPath={!selectedFile?.staged ? selectedFile?.path ?? null : null}
          primaryActionLabel="Stage"
          isBusy={isBusy}
          onSelect={(item) =>
            onSelectFile({
              path: item.path,
              staged: false,
              untracked: item.kind === "untracked",
            })
          }
          onPrimaryAction={(item) => onStageFiles([item.path])}
          onDiscard={(item) => onDiscardFiles([item])}
          onOpenBlame={onOpenBlame}
          onOpenFileHistory={onOpenFileHistory}
        />
      </div>

      {/* Commit Composer */}
      <div className="commit-box">
        <div className="conventional-chips">
          {CONVENTIONAL_PREFIXES.map((prefix) => (
            <button
              key={prefix}
              type="button"
              className="chip"
              onClick={() => applyConventionalPrefix(prefix)}
            >
              {prefix.trim()}
            </button>
          ))}
        </div>

        <textarea
          className="commit-textarea"
          placeholder="Commit message (⌘Enter / Ctrl+Enter to commit)…"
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
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={amend}
                onChange={(e) => setAmend(e.target.checked)}
              />
              <span>Amend</span>
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={signoff}
                onChange={(e) => setSignoff(e.target.checked)}
              />
              <span>Sign-off</span>
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={pushAfter}
                onChange={(e) => setPushAfter(e.target.checked)}
              />
              <span>Push immediately</span>
            </label>
          </div>
          <span
            style={{
              fontFamily: "var(--font-mono)",
              color:
                firstLineLength > 72
                  ? "var(--red)"
                  : firstLineLength > 50
                  ? "var(--amber)"
                  : undefined,
            }}
          >
            {firstLineLength}/50
          </span>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          style={{ justifyContent: "center", padding: "6px 12px" }}
          disabled={!canCommit}
          onClick={() => void handleCommitSubmit()}
        >
          {pushAfter
            ? `Commit & Push to ${status.branch.head || "HEAD"}`
            : `Commit to ${status.branch.head || "HEAD"}`}
        </button>
      </div>
    </div>
  );

  if (compactMode) {
    return fileColumnContent;
  }

  return (
    <div className="working-copy-grid">
      {fileColumnContent}

      <DiffViewer
        diff={currentDiff}
        isStagedView={selectedFile?.staged ?? false}
        isBusy={isBusy}
        displayMode={diffDisplayMode}
        onChangeDisplayMode={onChangeDiffDisplayMode}
        onApplyHunkOrLines={onApplyHunkOrLines}
        onOpenBlame={onOpenBlame}
        onOpenFileHistory={onOpenFileHistory}
      />
    </div>
  );
};
