import React, { useEffect, useState } from "react";
import {
  Download,
  FolderOpen,
  FolderTree,
  HardDrive,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { gitApi } from "../lib/ipc";
import type { LfsStatusPayload, RepositorySummary } from "../types/git";

interface WorktreeLfsModalProps {
  repo: RepositorySummary;
  isBusy: boolean;
  onClose: () => void;
  onOpenWorktreeTab: (path: string) => void;
  onAddWorktree: (
    path: string,
    branch: string,
    createNewBranch: boolean
  ) => Promise<void>;
  onRemoveWorktree: (path: string) => Promise<void>;
}

export const WorktreeLfsModal: React.FC<WorktreeLfsModalProps> = ({
  repo,
  isBusy,
  onClose,
  onOpenWorktreeTab,
  onAddWorktree,
  onRemoveWorktree,
}) => {
  const [tab, setTab] = useState<"worktrees" | "lfs">("worktrees");
  const [wtPath, setWtPath] = useState("");
  const [wtBranch, setWtBranch] = useState("");
  const [createNewBranch, setCreateNewBranch] = useState(true);

  const [lfs, setLfs] = useState<LfsStatusPayload | null>(null);
  const [lfsBusy, setLfsBusy] = useState(false);

  useEffect(() => {
    void gitApi
      .getLfsStatus(repo.rootPath)
      .then(setLfs)
      .catch(() => setLfs(null));
  }, [repo.rootPath]);

  const handleBrowseWorktree = async () => {
    const dir = await gitApi.pickDirectory("Select Parent Folder for Worktree");
    if (!dir) return;
    const suffix = wtBranch.trim().replace(/\//g, "-") || "worktree";
    setWtPath(`${dir}/${repo.name}-${suffix}`);
  };

  const handlePullLfs = async () => {
    try {
      setLfsBusy(true);
      const updated = await gitApi.pullLfs(repo.rootPath);
      setLfs(updated);
    } finally {
      setLfsBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 680 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="segmented-control">
            <button
              type="button"
              className={`segmented-btn ${tab === "worktrees" ? "active" : ""}`}
              onClick={() => setTab("worktrees")}
            >
              <FolderTree size={12} />
              <span>Git Worktrees ({repo.worktrees.length})</span>
            </button>
            <button
              type="button"
              className={`segmented-btn ${tab === "lfs" ? "active" : ""}`}
              onClick={() => setTab("lfs")}
            >
              <HardDrive size={12} />
              <span>Git LFS ({lfs?.files.length ?? 0})</span>
            </button>
          </div>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        {tab === "worktrees" ? (
          <div className="modal-body">
            <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
              Worktrees allow checking out multiple branches of{" "}
              <strong>{repo.name}</strong> simultaneously in separate directories.
            </div>

            {repo.worktrees.map((wt) => {
              const isPrimary = wt.path === repo.rootPath;
              return (
                <div
                  key={wt.path}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "7px 10px",
                    borderRadius: 6,
                    border: "1px solid var(--border)",
                    background: "var(--bg-app)",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>
                      {wt.branch ?? `detached @ ${wt.headShortOid}`}{" "}
                      {isPrimary && (
                        <span style={{ color: "var(--accent)", fontSize: 11 }}>
                          (Current)
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: 11,
                        color: "var(--text-secondary)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {wt.path}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 5, flexShrink: 0 }}>
                    {!isPrimary && (
                      <>
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => {
                            onOpenWorktreeTab(wt.path);
                            onClose();
                          }}
                        >
                          Open Tab
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-danger btn-icon"
                          disabled={isBusy}
                          onClick={() => void onRemoveWorktree(wt.path)}
                        >
                          <Trash2 size={11} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}

            <hr
              style={{
                border: "none",
                borderTop: "1px solid var(--border)",
                margin: "4px 0",
              }}
            />
            <div style={{ fontWeight: 600 }}>Add Linked Worktree</div>
            <label className="form-label">
              <span>Branch Name</span>
              <input
                type="text"
                className="input-field"
                placeholder="feature/parallel-task"
                value={wtBranch}
                onChange={(e) => setWtBranch(e.target.value)}
              />
            </label>
            <label className="form-label">
              <span>Worktree Directory Path</span>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  type="text"
                  className="input-field"
                  style={{ flex: 1 }}
                  placeholder="/Users/you/Projects/repo-worktree"
                  value={wtPath}
                  onChange={(e) => setWtPath(e.target.value)}
                />
                <button
                  type="button"
                  className="btn"
                  onClick={() => void handleBrowseWorktree()}
                >
                  <FolderOpen size={12} />
                  <span>Browse…</span>
                </button>
              </div>
            </label>
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={createNewBranch}
                onChange={(e) => setCreateNewBranch(e.target.checked)}
              />
              <span>Create as a new branch (-b)</span>
            </label>

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={isBusy || !wtPath.trim() || !wtBranch.trim()}
                onClick={async () => {
                  await onAddWorktree(
                    wtPath.trim(),
                    wtBranch.trim(),
                    createNewBranch
                  );
                  setWtPath("");
                  setWtBranch("");
                }}
              >
                <Plus size={13} />
                <span>Add Worktree</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="modal-body">
            {!lfs?.installed ? (
              <div style={{ color: "var(--text-secondary)" }}>
                Git LFS was not detected on your System Git PATH. Install{" "}
                <code>git-lfs</code> to manage large binary assets.
              </div>
            ) : (
              <>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: 11.5 }}>
                    {lfs.version}
                  </span>
                  <button
                    type="button"
                    className="btn btn-xs btn-primary"
                    disabled={lfsBusy}
                    onClick={() => void handlePullLfs()}
                  >
                    <Download size={11} />
                    <span>{lfsBusy ? "Pulling LFS…" : "Git LFS Pull"}</span>
                  </button>
                </div>

                {lfs.files.length === 0 ? (
                  <div style={{ padding: 14, color: "var(--text-muted)" }}>
                    No Git LFS tracked files in this repository.
                  </div>
                ) : (
                  <div
                    style={{
                      maxHeight: 300,
                      overflowY: "auto",
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                    }}
                  >
                    {lfs.files.map((f) => (
                      <div
                        key={`${f.oid}:${f.path}`}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          padding: "5px 8px",
                          borderRadius: 5,
                          background: "var(--bg-app)",
                          border: "1px solid var(--border)",
                          fontFamily: "var(--font-mono)",
                          fontSize: 11.5,
                        }}
                      >
                        <span>{f.path}</span>
                        <span style={{ color: "var(--text-secondary)" }}>
                          {f.sizeLabel} ·{" "}
                          <strong
                            style={{
                              color: f.downloaded
                                ? "var(--green)"
                                : "var(--amber)",
                            }}
                          >
                            {f.downloaded ? "Downloaded" : "Pointer"}
                          </strong>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
