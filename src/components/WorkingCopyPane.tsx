import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  FolderTree,
  List,
  RotateCcw,
  Search,
} from "lucide-react";
import { usePreferences } from "../lib/i18n";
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

const STORAGE_STAGE_COL_WIDTH = "gitspace.stageColWidth";
const DEFAULT_STAGE_COL_WIDTH = 375;

const CONVENTIONAL_PREFIXES = [
  "feat: ",
  "fix: ",
  "refactor: ",
  "perf: ",
  "docs: ",
  "chore: ",
];

interface WorkingCopyPaneProps {
  repoPath: string;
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
  onAddGitignore: (pattern: string) => void;
  onOpenInEditor: (filePath: string) => void;
  onRevealInFinder: (filePath: string) => void;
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
  lastCommit?: { shortOid: string; subject: string } | null;
  onUndoLastCommit?: () => Promise<string | null>;
}

export const WorkingCopyPane: React.FC<WorkingCopyPaneProps> = ({
  repoPath,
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
  onAddGitignore,
  onOpenInEditor,
  onRevealInFinder,
  onResolveConflictFile,
  onOpenBlame,
  onOpenFileHistory,
  onApplyHunkOrLines,
  onCommit,
  lastCommit,
  onUndoLastCommit,
}) => {
  const { t } = usePreferences();
  const [treeMode, setTreeMode] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [commitMessage, setCommitMessage] = useState("");
  const [amend, setAmend] = useState(false);
  const [signoff, setSignoff] = useState(false);
  const pushPrefKey = `gitspace.pushImmediately.${repoPath}`;
  const [pushAfter, setPushAfter] = useState<boolean>(() => {
    try {
      return localStorage.getItem(pushPrefKey) === "true";
    } catch {
      return false;
    }
  });
  const [stageColWidth, setStageColWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_STAGE_COL_WIDTH));
      return saved >= 240 && saved <= 760 ? saved : DEFAULT_STAGE_COL_WIDTH;
    } catch {
      return DEFAULT_STAGE_COL_WIDTH;
    }
  });
  const stageColWidthRef = useRef(stageColWidth);
  stageColWidthRef.current = stageColWidth;

  const handleStartResizeStageCol = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = stageColWidthRef.current;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onMove = (ev: MouseEvent) => {
      const next = Math.max(240, Math.min(760, startWidth + (ev.clientX - startX)));
      setStageColWidth(next);
    };

    const onUp = () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      try {
        localStorage.setItem(
          STORAGE_STAGE_COL_WIDTH,
          String(stageColWidthRef.current)
        );
      } catch {
        // Ignore storage errors
      }
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  useEffect(() => {
    try {
      setPushAfter(localStorage.getItem(pushPrefKey) === "true");
    } catch {
      setPushAfter(false);
    }
  }, [pushPrefKey]);

  const handleTogglePushAfter = (checked: boolean) => {
    setPushAfter(checked);
    try {
      localStorage.setItem(pushPrefKey, checked ? "true" : "false");
    } catch {
      // Ignore storage errors
    }
  };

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
      const stripped = prev.replace(
        /^(feat|fix|refactor|perf|docs|chore)(\([^)]+\))?:\s*/i,
        ""
      );
      return `${prefix}${stripped}`;
    });
  };

  const fileColumnContent = (
    <div
      className="file-lists-column"
      style={compactMode ? { borderRight: "none", height: "100%" } : undefined}
    >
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
          placeholder={t.filterFiles}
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
            title="Directory Tree View"
          >
            <FolderTree size={12} />
          </button>
        </div>
      </div>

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
            style={{ background: "var(--red-bg)", color: "var(--red)" }}
          >
            <span
              style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            >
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
            onOpenInEditor={onOpenInEditor}
            onRevealInFinder={onRevealInFinder}
          />
        </div>
      )}

      <div className="file-pane">
        <div className="pane-header">
          <span>
            {t.staged} ({status.staged.length})
          </span>
          <button
            type="button"
            className="btn btn-xs"
            disabled={status.staged.length === 0 || isBusy}
            onClick={() => onUnstageFiles(status.staged.map((f) => f.path))}
          >
            {t.unstageAll}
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
          onOpenInEditor={onOpenInEditor}
          onRevealInFinder={onRevealInFinder}
        />
      </div>

      <div className="file-pane">
        <div className="pane-header">
          <span>
            {t.unstaged} ({status.unstaged.length})
          </span>
          <div style={{ display: "flex", gap: 4 }}>
            {status.unstaged.length > 0 && (
              <button
                type="button"
                className="btn btn-xs btn-danger"
                disabled={isBusy}
                onClick={() => onDiscardFiles(status.unstaged)}
              >
                <RotateCcw size={10} />
                <span>{t.discardAll}</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-xs"
              disabled={status.unstaged.length === 0 || isBusy}
              onClick={() => onStageFiles(status.unstaged.map((f) => f.path))}
            >
              {t.stageAll}
            </button>
          </div>
        </div>
        <FileTreeList
          items={status.unstaged}
          treeMode={treeMode}
          filterText={filterText}
          selectedPath={
            !selectedFile?.staged ? selectedFile?.path ?? null : null
          }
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
          onAddGitignore={onAddGitignore}
          onOpenInEditor={onOpenInEditor}
          onRevealInFinder={onRevealInFinder}
        />
      </div>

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
          placeholder={t.commitPlaceholder}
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
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={amend}
                onChange={(e) => setAmend(e.target.checked)}
              />
              <span>{t.amend}</span>
            </label>
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={signoff}
                onChange={(e) => setSignoff(e.target.checked)}
              />
              <span>{t.signoff}</span>
            </label>
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={pushAfter}
                onChange={(e) => handleTogglePushAfter(e.target.checked)}
              />
              <span>{t.pushImmediately}</span>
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
            ? `${t.commitAndPushTo} ${status.branch.head || "HEAD"}`
            : `${t.commitTo} ${status.branch.head || "HEAD"}`}
        </button>

        {lastCommit && !status.branch.isUnborn && onUndoLastCommit && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
              paddingTop: 4,
              borderTop: "1px solid var(--border-subtle)",
              fontSize: 11,
              color: "var(--text-muted)",
            }}
          >
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                minWidth: 0,
              }}
              title={`Last commit: ${lastCommit.shortOid} — ${lastCommit.subject}`}
            >
              <strong style={{ fontFamily: "var(--font-mono)", color: "var(--accent)", marginRight: 5 }}>
                {lastCommit.shortOid}
              </strong>
              {lastCommit.subject}
            </span>
            <button
              type="button"
              className="btn btn-xs"
              disabled={isBusy}
              title="Undo last commit (git reset --soft HEAD~1) — keeps changes staged and restores commit message"
              onClick={async () => {
                const prevMsg = await onUndoLastCommit();
                if (prevMsg && !commitMessage.trim()) {
                  setCommitMessage(prevMsg);
                }
              }}
            >
              <RotateCcw size={10} />
              <span>Undo</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (compactMode) {
    return fileColumnContent;
  }

  return (
    <div
      className="working-copy-grid"
      style={{ gridTemplateColumns: `${stageColWidth}px 5px 1fr` }}
    >
      {fileColumnContent}

      <div
        className="col-resizer"
        onMouseDown={handleStartResizeStageCol}
        onDoubleClick={() => {
          setStageColWidth(DEFAULT_STAGE_COL_WIDTH);
          try {
            localStorage.setItem(
              STORAGE_STAGE_COL_WIDTH,
              String(DEFAULT_STAGE_COL_WIDTH)
            );
          } catch {
            // Ignore
          }
        }}
        title="Drag to resize Staged / Unstaged pane (double-click to reset)"
      />

      <DiffViewer
        repoPath={repoPath}
        diff={currentDiff}
        isStagedView={selectedFile?.staged ?? false}
        isBusy={isBusy}
        displayMode={diffDisplayMode}
        onChangeDisplayMode={onChangeDiffDisplayMode}
        onApplyHunkOrLines={onApplyHunkOrLines}
        onOpenBlame={onOpenBlame}
        onOpenFileHistory={onOpenFileHistory}
        onOpenInEditor={onOpenInEditor}
        onRevealInFinder={onRevealInFinder}
      />
    </div>
  );
};
