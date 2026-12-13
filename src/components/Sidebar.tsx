import React, { useMemo, useState } from "react";
import {
  Activity,
  Archive,
  ChevronDown,
  ChevronRight,
  Cloud,
  Edit3,
  FileDiff,
  Folder,
  FolderTree,
  GitBranch,
  GitMerge,
  GitPullRequest,
  History,
  Layers,
  LayoutGrid,
  Plus,
  RefreshCw,
  StickyNote,
  Tag,
  Trash2,
} from "lucide-react";
import { usePreferences } from "../lib/i18n";
import type { BranchItem, RepositorySummary, StashItem } from "../types/git";
import { ContextMenu, type ContextMenuEntry } from "./ContextMenu";
import type { WorkspaceViewMode } from "./TopToolbar";

interface BranchFolderNode {
  name: string;
  fullPrefix: string;
  children: Map<string, BranchFolderNode>;
  branches: BranchItem[];
}

function buildBranchTree(branches: BranchItem[]): BranchFolderNode {
  const root: BranchFolderNode = {
    name: "",
    fullPrefix: "",
    children: new Map(),
    branches: [],
  };

  for (const b of branches) {
    const parts = b.name.split("/");
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      const prefix = cur.fullPrefix ? `${cur.fullPrefix}/${seg}` : seg;
      let child = cur.children.get(seg);
      if (!child) {
        child = {
          name: seg,
          fullPrefix: prefix,
          children: new Map(),
          branches: [],
        };
        cur.children.set(seg, child);
      }
      cur = child;
    }
    cur.branches.push(b);
  }
  return root;
}

interface SidebarProps {
  repo: RepositorySummary;
  viewMode: WorkspaceViewMode;
  selectedStashRef: string | null;
  isBusy: boolean;
  onChangeViewMode: (mode: WorkspaceViewMode) => void;
  onCheckoutBranch: (name: string, isRemote: boolean) => void;
  onMergeBranch: (sourceBranch: string) => void;
  onRebaseOnto: (upstreamBranch: string) => void;
  onRenameBranch: (oldName: string) => void;
  onOpenBranchNote: (branch: BranchItem) => void;
  onCompareBranch: (branchName: string) => void;
  onDeleteBranch: (name: string) => void;
  onOpenBranchModal: () => void;
  onOpenTagModal: () => void;
  onCheckoutTag: (tagName: string) => void;
  onDeleteTag: (tagName: string) => void;
  onOpenStashModal: () => void;
  onInspectStash: (stash: StashItem) => void;
  onApplyStash: (stashRef: string, pop: boolean) => void;
  onDropStash: (stashRef: string) => void;
  onOpenSettingsModal: () => void;
  onOpenWorktreeLfsModal: () => void;
  onOpenWorktreePath: (path: string) => void;
  onUpdateSubmodules: () => void;
}

export const Sidebar: React.FC<SidebarProps> = React.memo(({
  repo,
  viewMode,
  selectedStashRef,
  isBusy,
  onChangeViewMode,
  onCheckoutBranch,
  onMergeBranch,
  onRebaseOnto,
  onRenameBranch,
  onOpenBranchNote,
  onCompareBranch,
  onDeleteBranch,
  onOpenBranchModal,
  onOpenTagModal,
  onCheckoutTag,
  onDeleteTag,
  onOpenStashModal,
  onInspectStash,
  onApplyStash,
  onDropStash,
  onOpenSettingsModal,
  onOpenWorktreeLfsModal,
  onOpenWorktreePath,
  onUpdateSubmodules,
}) => {
  const { t } = usePreferences();
  const [collapsedSections, setCollapsedSections] = useState<
    Record<string, boolean>
  >({});
  const [collapsedFolders, setCollapsedFolders] = useState<
    Record<string, boolean>
  >({});
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuEntry[];
  } | null>(null);
  const [hoveredNote, setHoveredNote] = useState<{
    branchName: string;
    note: string;
    x: number;
    y: number;
  } | null>(null);

  const dirtyCount =
    repo.status.staged.length +
    repo.status.unstaged.length +
    repo.status.conflicted.length;

  const localBranches = useMemo(
    () => repo.branches.filter((b) => !b.isRemote),
    [repo.branches]
  );
  const remoteBranches = useMemo(
    () => repo.branches.filter((b) => b.isRemote),
    [repo.branches]
  );

  const localTree = useMemo(
    () => buildBranchTree(localBranches),
    [localBranches]
  );
  const remoteTree = useMemo(
    () => buildBranchTree(remoteBranches),
    [remoteBranches]
  );

  const toggleSection = (key: string) =>
    setCollapsedSections((p) => ({ ...p, [key]: !p[key] }));
  const toggleFolder = (key: string) =>
    setCollapsedFolders((p) => ({ ...p, [key]: !p[key] }));

  const openBranchContextMenu = (
    e: React.MouseEvent,
    branch: BranchItem,
    isRemote: boolean
  ) => {
    e.preventDefault();
    const items: ContextMenuEntry[] = [];
    if (!branch.isCurrent) {
      items.push(
        {
          id: "switch",
          label: `Checkout '${branch.name}'`,
          onClick: () => onCheckoutBranch(branch.name, isRemote),
        },
        {
          id: "merge",
          label: `Merge '${branch.name}' into '${repo.status.branch.head}'`,
          onClick: () => onMergeBranch(branch.name),
        },
        {
          id: "rebase",
          label: `Rebase '${repo.status.branch.head}' onto '${branch.name}'`,
          onClick: () => onRebaseOnto(branch.name),
        },
        {
          id: "compare",
          label: `Compare '${branch.name}' with '${repo.status.branch.head}'…`,
          onClick: () => onCompareBranch(branch.name),
        }
      );
    }
    if (!isRemote) {
      items.push({ id: "sep1", separator: true });
      items.push({
        id: "note",
        label: branch.note ? "Edit Branch Note…" : "Add Branch Note…",
        onClick: () => onOpenBranchNote(branch),
      });
      items.push({
        id: "rename",
        label: "Rename Branch…",
        onClick: () => onRenameBranch(branch.name),
      });
      if (!branch.isCurrent) {
        items.push({
          id: "delete",
          label: "Delete Branch…",
          danger: true,
          onClick: () => onDeleteBranch(branch.name),
        });
      }
    }
    items.push(
      { id: "sep2", separator: true },
      {
        id: "copy",
        label: "Copy Branch Name",
        onClick: () => void navigator.clipboard?.writeText(branch.name),
      }
    );
    setCtxMenu({ x: e.clientX, y: e.clientY, items });
  };

  const renderBranchTree = (
    node: BranchFolderNode,
    depth: number,
    isRemote: boolean
  ): React.ReactNode => {
    const folders = Array.from(node.children.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    return (
      <React.Fragment key={`${isRemote ? "r" : "l"}:${node.fullPrefix}`}>
        {folders.map((folder) => {
          const folderKey = `${isRemote ? "remote" : "local"}:${folder.fullPrefix}`;
          const isCollapsed = Boolean(collapsedFolders[folderKey]);
          return (
            <div key={folderKey}>
              <div
                className="tree-folder-row"
                style={{ paddingLeft: 8 + depth * 12 }}
                onClick={() => toggleFolder(folderKey)}
              >
                {isCollapsed ? (
                  <ChevronRight size={12} />
                ) : (
                  <ChevronDown size={12} />
                )}
                {isRemote ? (
                  <Cloud size={12} color="var(--purple)" />
                ) : (
                  <Folder size={12} color="var(--accent)" />
                )}
                <span>{folder.name}</span>
              </div>
              {!isCollapsed && renderBranchTree(folder, depth + 1, isRemote)}
            </div>
          );
        })}

        {node.branches.map((branch) => {
          const leafName = branch.name.split("/").pop() ?? branch.name;
          return (
            <div
              key={branch.name}
              className="sidebar-item"
              style={{ paddingLeft: 8 + depth * 12 }}
              title={
                branch.note
                  ? undefined
                  : `${branch.name} (${branch.shortOid}) — Double-click to checkout`
              }
              onMouseEnter={(e) => {
                if (!isRemote && branch.note) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const maxY = Math.max(12, window.innerHeight - 220);
                  setHoveredNote({
                    branchName: branch.name,
                    note: branch.note,
                    x: rect.right + 8,
                    y: Math.min(rect.top, maxY),
                  });
                } else {
                  setHoveredNote(null);
                }
              }}
              onMouseLeave={() => setHoveredNote(null)}
              onDoubleClick={() =>
                !isBusy && onCheckoutBranch(branch.name, isRemote)
              }
              onContextMenu={(e) => {
                setHoveredNote(null);
                openBranchContextMenu(e, branch, isRemote);
              }}
            >
              <span className="sidebar-item-left">
                <GitBranch
                  size={12}
                  color={
                    branch.isCurrent
                      ? "var(--green)"
                      : isRemote
                      ? "var(--purple)"
                      : undefined
                  }
                />
                <span
                  style={{
                    fontWeight: branch.isCurrent ? 700 : 400,
                    color: branch.isCurrent ? "var(--text-primary)" : undefined,
                  }}
                >
                  {leafName}
                </span>
              </span>

              <span
                className="sidebar-oid"
                style={{
                  fontSize: 10.5,
                  opacity: 0.55,
                  fontFamily: "var(--font-mono)",
                }}
              >
                {branch.shortOid}
              </span>

              <span className="sidebar-row-actions">
                {!branch.isCurrent && (
                  <>
                    <button
                      type="button"
                      className="btn btn-xs"
                      disabled={isBusy}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCheckoutBranch(branch.name, isRemote);
                      }}
                    >
                      Switch
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-icon"
                      disabled={isBusy}
                      title={`Merge '${branch.name}'`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onMergeBranch(branch.name);
                      }}
                    >
                      <GitMerge size={11} />
                    </button>
                  </>
                )}
                {!isRemote && (
                  <>
                    <button
                      type="button"
                      className="btn btn-xs btn-icon"
                      disabled={isBusy}
                      title={branch.note ? "Edit branch note" : "Add branch note"}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenBranchNote(branch);
                      }}
                    >
                      <StickyNote
                        size={10}
                        color={branch.note ? "var(--amber)" : undefined}
                      />
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-icon"
                      disabled={isBusy}
                      title="Rename branch"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRenameBranch(branch.name);
                      }}
                    >
                      <Edit3 size={10} />
                    </button>
                  </>
                )}
                {!isRemote && !branch.isCurrent && (
                  <button
                    type="button"
                    className="btn btn-xs btn-danger btn-icon"
                    disabled={isBusy}
                    title="Delete branch"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteBranch(branch.name);
                    }}
                  >
                    <Trash2 size={10} />
                  </button>
                )}
              </span>
            </div>
          );
        })}
      </React.Fragment>
    );
  };

  return (
    <aside className="sidebar" style={{ width: "100%", borderRight: "none" }}>
      <div className="sidebar-section">
        <div
          className="sidebar-section-header"
          style={{ cursor: "default", height: 22 }}
        >
          <span className="sidebar-section-title" style={{ fontSize: 10, color: "var(--text-muted)" }}>
            Workspace
          </span>
        </div>
        <button
          type="button"
          className={`sidebar-item ${
            viewMode === "working-copy" ? "active" : ""
          }`}
          onClick={() => onChangeViewMode("working-copy")}
        >
          <span className="sidebar-item-left">
            <FileDiff size={13} />
            <span>{t.workingCopy}</span>
          </span>
          {dirtyCount > 0 && (
            <span
              className="badge-count"
              style={
                repo.status.conflicted.length > 0
                  ? { background: "var(--red-bg)", color: "var(--red)" }
                  : undefined
              }
            >
              {dirtyCount}
            </span>
          )}
        </button>

        <button
          type="button"
          className={`sidebar-item ${viewMode === "history" ? "active" : ""}`}
          onClick={() => onChangeViewMode("history")}
        >
          <span className="sidebar-item-left">
            <History size={13} />
            <span>{t.logGraph}</span>
          </span>
        </button>

        <button
          type="button"
          className={`sidebar-item ${
            viewMode === "smart-unified" ? "active" : ""
          }`}
          onClick={() => onChangeViewMode("smart-unified")}
        >
          <span className="sidebar-item-left">
            <LayoutGrid size={13} />
            <span>{t.smartAllInOne}</span>
          </span>
        </button>

        <button
          type="button"
          className={`sidebar-item ${
            viewMode === "pull-requests" ? "active" : ""
          }`}
          onClick={() => onChangeViewMode("pull-requests")}
        >
          <span className="sidebar-item-left">
            <GitPullRequest size={13} />
            <span>Pull Requests</span>
          </span>
        </button>

        <button
          type="button"
          className={`sidebar-item ${
            viewMode === "pipelines" ? "active" : ""
          }`}
          onClick={() => onChangeViewMode("pipelines")}
        >
          <span className="sidebar-item-left">
            <Activity size={13} />
            <span>CI / Pipelines</span>
          </span>
        </button>
      </div>

      <div className="sidebar-divider" />

      {/* LOCAL BRANCHES */}
      <div className="sidebar-section">
        <div
          className="sidebar-section-header"
          onClick={() => toggleSection("branches")}
        >
          <span className="sidebar-section-title">
            <GitBranch size={14} strokeWidth={1.75} className="sidebar-section-icon" />
            <span>Branches</span>
            <span className="sidebar-section-count">{localBranches.length}</span>
          </span>
          <span className="sidebar-section-right">
            <button
              type="button"
              className="sidebar-section-add"
              title="New Branch"
              onClick={(e) => {
                e.stopPropagation();
                onOpenBranchModal();
              }}
            >
              <Plus size={12} />
            </button>
            {collapsedSections.branches ? (
              <ChevronRight size={12} style={{ opacity: 0.55 }} />
            ) : (
              <ChevronDown size={12} style={{ opacity: 0.55 }} />
            )}
          </span>
        </div>
        {!collapsedSections.branches && renderBranchTree(localTree, 0, false)}
      </div>

      {/* REMOTES */}
      <div className="sidebar-section">
        <div
          className="sidebar-section-header"
          onClick={() => toggleSection("remotes")}
        >
          <span className="sidebar-section-title">
            <Cloud size={14} strokeWidth={1.75} className="sidebar-section-icon" />
            <span>Remotes</span>
            <span className="sidebar-section-count">{repo.remotes.length}</span>
          </span>
          <span className="sidebar-section-right">
            <button
              type="button"
              className="sidebar-section-add"
              title="Manage Remotes"
              onClick={(e) => {
                e.stopPropagation();
                onOpenSettingsModal();
              }}
            >
              <Plus size={12} />
            </button>
            {collapsedSections.remotes ? (
              <ChevronRight size={12} style={{ opacity: 0.55 }} />
            ) : (
              <ChevronDown size={12} style={{ opacity: 0.55 }} />
            )}
          </span>
        </div>
        {!collapsedSections.remotes && renderBranchTree(remoteTree, 0, true)}
      </div>

      {/* TAGS */}
      <div className="sidebar-section">
        <div
          className="sidebar-section-header"
          onClick={() => toggleSection("tags")}
        >
          <span className="sidebar-section-title">
            <Tag size={14} strokeWidth={1.75} className="sidebar-section-icon" />
            <span>Tags</span>
            <span className="sidebar-section-count">{repo.tags.length}</span>
          </span>
          <span className="sidebar-section-right">
            <button
              type="button"
              className="sidebar-section-add"
              title="New Tag"
              onClick={(e) => {
                e.stopPropagation();
                onOpenTagModal();
              }}
            >
              <Plus size={12} />
            </button>
            {collapsedSections.tags ? (
              <ChevronRight size={12} style={{ opacity: 0.55 }} />
            ) : (
              <ChevronDown size={12} style={{ opacity: 0.55 }} />
            )}
          </span>
        </div>
        {!collapsedSections.tags &&
          repo.tags.map((tag) => (
            <div
              key={tag.name}
              className="sidebar-item"
              title={tag.message ? `${tag.name}: ${tag.message}` : tag.name}
            >
              <span className="sidebar-item-left">
                <Tag size={12} color="var(--amber)" />
                <span>{tag.name}</span>
              </span>
              <span
                className="sidebar-oid"
                style={{
                  fontSize: 10.5,
                  opacity: 0.55,
                  fontFamily: "var(--font-mono)",
                }}
              >
                {tag.shortOid}
              </span>
              <span className="sidebar-row-actions">
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isBusy}
                  onClick={() => onCheckoutTag(tag.name)}
                >
                  Checkout
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-danger btn-icon"
                  disabled={isBusy}
                  onClick={() => onDeleteTag(tag.name)}
                >
                  <Trash2 size={10} />
                </button>
              </span>
            </div>
          ))}
      </div>

      {/* STASHES */}
      <div className="sidebar-section">
        <div
          className="sidebar-section-header"
          onClick={() => toggleSection("stashes")}
        >
          <span className="sidebar-section-title">
            <Archive size={14} strokeWidth={1.75} className="sidebar-section-icon" />
            <span>Stashes</span>
            <span className="sidebar-section-count">{repo.stashes.length}</span>
          </span>
          <span className="sidebar-section-right">
            <button
              type="button"
              className="sidebar-section-add"
              title="Stash Working Changes"
              onClick={(e) => {
                e.stopPropagation();
                onOpenStashModal();
              }}
            >
              <Plus size={12} />
            </button>
            {collapsedSections.stashes ? (
              <ChevronRight size={12} style={{ opacity: 0.55 }} />
            ) : (
              <ChevronDown size={12} style={{ opacity: 0.55 }} />
            )}
          </span>
        </div>
        {!collapsedSections.stashes &&
          repo.stashes.map((stash) => (
            <div
              key={stash.reference}
              className={`sidebar-item ${
                viewMode === "stash" && selectedStashRef === stash.reference
                  ? "active"
                  : ""
              }`}
              title={`${stash.reference}: ${stash.message}`}
              onClick={() => onInspectStash(stash)}
            >
              <span className="sidebar-item-left">
                <Archive size={12} color="#56d4dd" />
                <span>
                  {stash.reference}: {stash.message}
                </span>
              </span>
              <span className="sidebar-row-actions">
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isBusy}
                  onClick={(e) => {
                    e.stopPropagation();
                    onApplyStash(stash.reference, true);
                  }}
                >
                  Pop
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={isBusy}
                  onClick={(e) => {
                    e.stopPropagation();
                    onApplyStash(stash.reference, false);
                  }}
                >
                  Apply
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-danger btn-icon"
                  disabled={isBusy}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDropStash(stash.reference);
                  }}
                >
                  <Trash2 size={10} />
                </button>
              </span>
            </div>
          ))}
      </div>

      {/* WORKTREES */}
      <div className="sidebar-section">
        <div
          className="sidebar-section-header"
          onClick={onOpenWorktreeLfsModal}
        >
          <span className="sidebar-section-title">
            <FolderTree size={14} strokeWidth={1.75} className="sidebar-section-icon" />
            <span>Worktrees</span>
            <span className="sidebar-section-count">{repo.worktrees.length}</span>
          </span>
          <span className="sidebar-section-right">
            <button
              type="button"
              className="sidebar-section-add"
              title="Manage Worktrees & LFS"
              onClick={(e) => {
                e.stopPropagation();
                onOpenWorktreeLfsModal();
              }}
            >
              <Plus size={12} />
            </button>
          </span>
        </div>
        {repo.worktrees.length > 1 &&
          repo.worktrees.map((wt) => (
            <div
              key={wt.path}
              className="sidebar-item"
              title={wt.path}
              onClick={() => onOpenWorktreePath(wt.path)}
            >
              <span className="sidebar-item-left">
                <FolderTree size={12} color="var(--green)" />
                <span>{wt.branch ?? wt.headShortOid}</span>
              </span>
            </div>
          ))}
      </div>

      {/* SUBMODULES */}
      {repo.submodules.length > 0 && (
        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <span className="sidebar-section-title">
              <Layers size={14} strokeWidth={1.75} className="sidebar-section-icon" />
              <span>Submodules</span>
              <span className="sidebar-section-count">{repo.submodules.length}</span>
            </span>
            <span className="sidebar-section-right">
              <button
                type="button"
                className="sidebar-section-add"
                title="Update Submodules"
                onClick={onUpdateSubmodules}
              >
                <RefreshCw size={11} />
              </button>
            </span>
          </div>
          {repo.submodules.map((sub) => (
            <div key={sub.path} className="sidebar-item" title={sub.status}>
              <span className="sidebar-item-left">
                <Layers size={12} />
                <span>{sub.path}</span>
              </span>
              <span style={{ fontSize: 10, opacity: 0.6 }}>{sub.shortOid}</span>
            </div>
          ))}
        </div>
      )}

      {hoveredNote && (
        <div
          className="branch-note-popover"
          style={{ left: hoveredNote.x, top: hoveredNote.y }}
        >
          <div className="branch-note-popover-header">
            <StickyNote size={12} color="var(--amber)" style={{ flexShrink: 0 }} />
            <span>{hoveredNote.branchName}</span>
          </div>
          <div className="branch-note-popover-body">{hoveredNote.note}</div>
        </div>
      )}

      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenu.items}
          onClose={() => setCtxMenu(null)}
        />
      )}
    </aside>
  );
});
