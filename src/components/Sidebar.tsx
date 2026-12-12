import React from "react";
import { Archive, Cloud, FileDiff, GitBranch, History } from "lucide-react";
import type { RepositorySummary } from "../types/git";

export type WorkspaceViewMode = "working-copy" | "history";

interface SidebarProps {
  repo: RepositorySummary;
  viewMode: WorkspaceViewMode;
  onChangeViewMode: (mode: WorkspaceViewMode) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  repo,
  viewMode,
  onChangeViewMode,
}) => {
  const dirtyCount =
    repo.status.staged.length +
    repo.status.unstaged.length +
    repo.status.conflicted.length;

  const localBranches = repo.branches.filter((b) => !b.isRemote);
  const remoteBranches = repo.branches.filter((b) => b.isRemote);

  return (
    <aside className="sidebar">
      <div>
        <div className="sidebar-section-title">Workspace</div>
        <button
          type="button"
          className={`sidebar-item ${viewMode === "working-copy" ? "active" : ""}`}
          onClick={() => onChangeViewMode("working-copy")}
        >
          <span className="sidebar-item-left">
            <FileDiff size={14} />
            <span>Working Copy</span>
          </span>
          {dirtyCount > 0 && <span className="count-badge">{dirtyCount}</span>}
        </button>

        <button
          type="button"
          className={`sidebar-item ${viewMode === "history" ? "active" : ""}`}
          onClick={() => onChangeViewMode("history")}
        >
          <span className="sidebar-item-left">
            <History size={14} />
            <span>Log / History</span>
          </span>
        </button>
      </div>

      <div>
        <div className="sidebar-section-title">Branches ({localBranches.length})</div>
        {localBranches.map((branch) => (
          <div
            key={branch.name}
            className="sidebar-item"
            title={`${branch.name} (${branch.shortOid})`}
            onClick={() => onChangeViewMode("history")}
          >
            <span className="sidebar-item-left">
              <GitBranch
                size={13}
                color={branch.isCurrent ? "#3fb950" : undefined}
              />
              <span style={{ fontWeight: branch.isCurrent ? 600 : 400 }}>
                {branch.name}
              </span>
            </span>
            <span style={{ fontSize: 11, opacity: 0.6 }}>{branch.shortOid}</span>
          </div>
        ))}
      </div>

      <div>
        <div className="sidebar-section-title">Remotes ({remoteBranches.length})</div>
        {remoteBranches.map((remote) => (
          <div key={remote.name} className="sidebar-item" title={remote.name}>
            <span className="sidebar-item-left">
              <Cloud size={13} />
              <span>{remote.name}</span>
            </span>
          </div>
        ))}
      </div>

      <div>
        <div className="sidebar-section-title">Stashes ({repo.stashes.length})</div>
        {repo.stashes.map((stash) => (
          <div
            key={stash.reference}
            className="sidebar-item"
            title={stash.message}
          >
            <span className="sidebar-item-left">
              <Archive size={13} />
              <span>{stash.reference}: {stash.message}</span>
            </span>
          </div>
        ))}
      </div>
    </aside>
  );
};
