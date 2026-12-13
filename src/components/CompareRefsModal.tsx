import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, GitCompareArrows, Search, X } from "lucide-react";
import { gitApi } from "../lib/ipc";
import type {
  BranchItem,
  CommitGraphRow,
  CompareRefsPayload,
  FileDiff,
  TagItem,
} from "../types/git";
import { DiffViewer, type DiffDisplayMode } from "./DiffViewer";
import { FileTreeList } from "./FileTreeList";
import { SkeletonDetail, SkeletonRows } from "./LoadingSkeleton";

export const CompareRefsModal: React.FC<{
  repoPath: string;
  currentBranch: string;
  branches: BranchItem[];
  tags: TagItem[];
  commits: CommitGraphRow[];
  initialBaseRef?: string | null;
  initialTargetRef?: string | null;
  diffDisplayMode: DiffDisplayMode;
  onChangeDiffDisplayMode: (mode: DiffDisplayMode) => void;
  onClose: () => void;
}> = ({
  repoPath,
  currentBranch,
  branches,
  tags,
  commits,
  initialBaseRef,
  initialTargetRef,
  diffDisplayMode,
  onChangeDiffDisplayMode,
  onClose,
}) => {
  const defaultBase = useMemo(() => {
    if (initialBaseRef) return initialBaseRef;
    const localMain = branches.find((b) => !b.isRemote && (b.name === "main" || b.name === "master"));
    if (localMain && localMain.name !== currentBranch) return localMain.name;
    const other = branches.find((b) => b.name !== currentBranch);
    return other?.name ?? "HEAD~1";
  }, [initialBaseRef, branches, currentBranch]);

  const [baseRef, setBaseRef] = useState(defaultBase);
  const [targetRef, setTargetRef] = useState(initialTargetRef || currentBranch || "HEAD");
  const [result, setResult] = useState<CompareRefsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filterText, setFilterText] = useState("");
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileDiff, setFileDiff] = useState<FileDiff | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);

  const refOptions = useMemo(() => {
    const items: string[] = [];
    for (const b of branches) items.push(b.name);
    for (const t of tags.slice(0, 20)) items.push(t.name);
    for (const c of commits.slice(0, 25)) items.push(c.shortOid);
    return Array.from(new Set(items));
  }, [branches, tags, commits]);

  const runCompare = async (base: string, target: string) => {
    if (!base.trim() || !target.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const payload = await gitApi.compareRefs(repoPath, base.trim(), target.trim());
      setResult(payload);
      setSelectedFile(payload.files[0]?.path ?? null);
      setFileDiff(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runCompare(baseRef, targetRef);
  }, [repoPath]);

  useEffect(() => {
    if (!result || !selectedFile) {
      setFileDiff(null);
      return;
    }
    let cancelled = false;
    setLoadingDiff(true);
    void (async () => {
      try {
        const d = await gitApi.compareFileDiff(
          repoPath,
          result.baseRef,
          result.targetRef,
          selectedFile
        );
        if (!cancelled) setFileDiff(d);
      } catch {
        if (!cancelled) setFileDiff(null);
      } finally {
        if (!cancelled) setLoadingDiff(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repoPath, result, selectedFile]);

  const swapRefs = () => {
    const nextBase = targetRef;
    const nextTarget = baseRef;
    setBaseRef(nextBase);
    setTargetRef(nextTarget);
    void runCompare(nextBase, nextTarget);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card modal-card-wide"
        style={{ maxWidth: 1180, height: "86vh" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <GitCompareArrows size={15} color="var(--accent)" />
            <span>Compare Branches / Commits</span>
          </span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        {/* Selector bar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "8px 14px",
            borderBottom: "1px solid var(--border)",
            background: "var(--bg-panel)",
            flexWrap: "wrap",
          }}
        >
          <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Base:</span>
          <input
            list="compare-ref-options"
            type="text"
            className="input-field"
            style={{ width: 210, fontFamily: "var(--font-mono)", fontSize: 11.5 }}
            value={baseRef}
            onChange={(e) => setBaseRef(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void runCompare(baseRef, targetRef)}
            placeholder="main or commit SHA"
          />

          <button
            type="button"
            className="btn btn-xs btn-icon"
            title="Swap Base & Target"
            onClick={swapRefs}
          >
            <ArrowLeftRight size={12} />
          </button>

          <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Target:</span>
          <input
            list="compare-ref-options"
            type="text"
            className="input-field"
            style={{ width: 210, fontFamily: "var(--font-mono)", fontSize: 11.5 }}
            value={targetRef}
            onChange={(e) => setTargetRef(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void runCompare(baseRef, targetRef)}
            placeholder="feature/branch or HEAD"
          />

          <datalist id="compare-ref-options">
            {refOptions.map((opt) => (
              <option key={opt} value={opt} />
            ))}
          </datalist>

          <button
            type="button"
            className="btn btn-primary btn-xs"
            disabled={loading || !baseRef.trim() || !targetRef.trim()}
            onClick={() => void runCompare(baseRef, targetRef)}
          >
            Compare
          </button>

          {result && (
            <div style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5 }}>
              <span className="ref-badge ref-localBranch">+{result.aheadCount} ahead</span>
              <span className="ref-badge ref-tag">-{result.behindCount} behind</span>
              <span className="env-pill">{result.files.length} changed files</span>
            </div>
          )}
        </div>

        {error && (
          <div className="error-banner" style={{ fontSize: 12 }}>
            <span>{error}</span>
          </div>
        )}

        <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "320px 1fr" }}>
          <div
            style={{
              borderRight: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
              background: "var(--bg-app)",
            }}
          >
            <div
              style={{
                padding: "6px 8px",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                alignItems: "center",
                gap: 5,
              }}
            >
              <Search size={11} color="var(--text-muted)" />
              <input
                type="text"
                className="input-field"
                style={{ flex: 1, padding: "2px 6px", fontSize: 11.5 }}
                placeholder="Filter changed files…"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
              />
            </div>

            {loading ? (
              <SkeletonRows count={8} compact />
            ) : !result || result.files.length === 0 ? (
              <div className="empty-state">
                No file differences between <code>{baseRef}</code> and <code>{targetRef}</code>.
              </div>
            ) : (
              <FileTreeList
                items={result.files}
                treeMode={false}
                filterText={filterText}
                selectedPath={selectedFile}
                onSelect={(item) => setSelectedFile(item.path)}
              />
            )}
          </div>

          <div style={{ minHeight: 0, minWidth: 0 }}>
            {loadingDiff ? (
              <SkeletonDetail cards={2} />
            ) : (
              <DiffViewer
                repoPath={repoPath}
                diff={fileDiff}
                isStagedView={false}
                readOnly
                isBusy={false}
                displayMode={diffDisplayMode}
                onChangeDisplayMode={onChangeDiffDisplayMode}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
