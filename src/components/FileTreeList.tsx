import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  Folder,
  HelpCircle,
  History,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Wrench,
} from "lucide-react";
import type { FileChangeKind } from "../types/git";
import { ContextMenu, type ContextMenuEntry } from "./ContextMenu";

export interface FileEntryItem {
  path: string;
  originalPath: string | null;
  kind: FileChangeKind;
}

export function statusBadge(kind: FileChangeKind): {
  label: string;
  title: string;
  className: string;
  icon: React.ReactNode;
} {
  switch (kind) {
    case "added":
      return {
        label: "A",
        title: "Added",
        className: "status-pill status-added",
        icon: <Plus size={11} strokeWidth={2.4} />,
      };
    case "deleted":
      return {
        label: "D",
        title: "Deleted",
        className: "status-pill status-deleted",
        icon: <Minus size={11} strokeWidth={2.4} />,
      };
    case "renamed":
      return {
        label: "R",
        title: "Renamed",
        className: "status-pill status-renamed",
        icon: <ArrowRightLeft size={10} strokeWidth={2.2} />,
      };
    case "copied":
      return {
        label: "C",
        title: "Copied",
        className: "status-pill status-renamed",
        icon: <Copy size={10} strokeWidth={2.2} />,
      };
    case "untracked":
      return {
        label: "?",
        title: "Untracked",
        className: "status-pill status-untracked",
        icon: <HelpCircle size={11} strokeWidth={2.2} />,
      };
    case "conflicted":
      return {
        label: "!",
        title: "Conflicted",
        className: "status-pill status-conflicted",
        icon: <AlertTriangle size={10} strokeWidth={2.2} />,
      };
    default:
      return {
        label: "M",
        title: "Modified",
        className: "status-pill status-modified",
        icon: <Pencil size={10} strokeWidth={2.2} />,
      };
  }
}

interface TreeNode {
  name: string;
  fullPath: string;
  folders: Map<string, TreeNode>;
  files: FileEntryItem[];
}

function buildDirectoryTree(items: FileEntryItem[]): TreeNode {
  const root: TreeNode = {
    name: "",
    fullPath: "",
    folders: new Map(),
    files: [],
  };

  for (const item of items) {
    const parts = item.path.split("/");
    let cursor = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      const nextPath = cursor.fullPath ? `${cursor.fullPath}/${seg}` : seg;
      let child = cursor.folders.get(seg);
      if (!child) {
        child = {
          name: seg,
          fullPath: nextPath,
          folders: new Map(),
          files: [],
        };
        cursor.folders.set(seg, child);
      }
      cursor = child;
    }
    cursor.files.push(item);
  }

  return root;
}

interface FileTreeListProps {
  items: FileEntryItem[];
  treeMode: boolean;
  filterText?: string;
  selectedPath: string | null;
  primaryActionLabel?: string;
  isBusy?: boolean;
  onSelect: (item: FileEntryItem) => void;
  onPrimaryAction?: (item: FileEntryItem) => void;
  onDiscard?: (item: FileEntryItem) => void;
  onResolveConflict?: (item: FileEntryItem) => void;
  onOpenBlame?: (path: string) => void;
  onOpenFileHistory?: (path: string) => void;
  onAddGitignore?: (pattern: string) => void;
  onOpenInEditor?: (path: string) => void;
  onRevealInFinder?: (path: string) => void;
}

export const FileTreeList: React.FC<FileTreeListProps> = ({
  items,
  treeMode,
  filterText = "",
  selectedPath,
  primaryActionLabel,
  isBusy = false,
  onSelect,
  onPrimaryAction,
  onDiscard,
  onResolveConflict,
  onOpenBlame,
  onOpenFileHistory,
  onAddGitignore,
  onOpenInEditor,
  onRevealInFinder,
}) => {
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>(
    {}
  );
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    item: FileEntryItem;
  } | null>(null);

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.path.toLowerCase().includes(q));
  }, [items, filterText]);

  const tree = useMemo(() => buildDirectoryTree(filtered), [filtered]);

  const toggleDir = (dirPath: string) => {
    setCollapsedDirs((prev) => ({ ...prev, [dirPath]: !prev[dirPath] }));
  };

  const buildContextMenuEntries = (item: FileEntryItem): ContextMenuEntry[] => {
    const entries: ContextMenuEntry[] = [];
    if (onPrimaryAction && primaryActionLabel) {
      entries.push({
        id: "primary",
        label: `${primaryActionLabel} '${item.path.split("/").pop()}'`,
        onClick: () => onPrimaryAction(item),
      });
    }
    if (item.kind === "conflicted" && onResolveConflict) {
      entries.push({
        id: "resolve",
        label: "Open 3-Way Conflict Solver…",
        onClick: () => onResolveConflict(item),
      });
    }
    if (onOpenInEditor) {
      entries.push({
        id: "editor",
        label: "Open in Code Editor (VS Code / Cursor)",
        onClick: () => onOpenInEditor(item.path),
      });
    }
    if (onRevealInFinder) {
      entries.push({
        id: "reveal",
        label: "Reveal in Finder / Explorer",
        onClick: () => onRevealInFinder(item.path),
      });
    }
    if (onOpenBlame && item.kind !== "untracked" && item.kind !== "added") {
      entries.push({
        id: "blame",
        label: "Git Blame…",
        onClick: () => onOpenBlame(item.path),
      });
    }
    if (onOpenFileHistory && item.kind !== "untracked") {
      entries.push({
        id: "history",
        label: "File Commit History",
        onClick: () => onOpenFileHistory(item.path),
      });
    }
    if (onAddGitignore) {
      const parts = item.path.split("/");
      const base = parts[parts.length - 1] ?? item.path;
      const dotIdx = base.lastIndexOf(".");
      const ext = dotIdx > 0 ? base.slice(dotIdx) : null;
      const topDir = parts.length > 1 ? `${parts[0]}/` : null;

      entries.push({ id: "sep-ig", separator: true });
      entries.push({
        id: "ig-exact",
        label: `Ignore '${item.path}'`,
        onClick: () => onAddGitignore(item.path),
      });
      if (ext) {
        entries.push({
          id: "ig-ext",
          label: `Ignore all '*${ext}' files`,
          onClick: () => onAddGitignore(`*${ext}`),
        });
      }
      if (topDir) {
        entries.push({
          id: "ig-dir",
          label: `Ignore directory '${topDir}'`,
          onClick: () => onAddGitignore(topDir),
        });
      }
    }
    if (onDiscard) {
      entries.push({ id: "sep-disc", separator: true });
      entries.push({
        id: "discard",
        label: "Discard Changes…",
        danger: true,
        onClick: () => onDiscard(item),
      });
    }
    entries.push({
      id: "copy-path",
      label: "Copy Relative Path",
      onClick: () => void navigator.clipboard?.writeText(item.path),
    });
    return entries;
  };

  const renderFileRow = (
    item: FileEntryItem,
    displayName: string,
    depth: number
  ) => {
    const badge = statusBadge(item.kind);
    const isSelected = selectedPath === item.path;

    return (
      <div
        key={item.path}
        className={`file-row ${isSelected ? "selected" : ""}`}
        style={{ paddingLeft: 7 + depth * 14 }}
        onClick={() => onSelect(item)}
        onContextMenu={(e) => {
          e.preventDefault();
          onSelect(item);
          setCtxMenu({ x: e.clientX, y: e.clientY, item });
        }}
      >
        <span
          className="file-row-path"
          title={
            item.originalPath
              ? `${item.originalPath} → ${item.path}`
              : item.path
          }
        >
          <span
            className={badge.className}
            title={badge.title}
            aria-label={badge.title}
          >
            {badge.icon}
          </span>
          <span>{displayName}</span>
        </span>

        <span className="file-row-actions">
          {item.kind === "conflicted" && onResolveConflict && (
            <button
              type="button"
              className="btn btn-xs btn-danger"
              disabled={isBusy}
              onClick={(e) => {
                e.stopPropagation();
                onResolveConflict(item);
              }}
            >
              <Wrench size={11} />
              <span>Resolve</span>
            </button>
          )}
          {onOpenBlame && item.kind !== "untracked" && item.kind !== "added" && (
            <button
              type="button"
              className="btn btn-xs btn-icon"
              title="Git Blame"
              onClick={(e) => {
                e.stopPropagation();
                onOpenBlame(item.path);
              }}
            >
              <FileCode2 size={11} />
            </button>
          )}
          {onOpenFileHistory && item.kind !== "untracked" && (
            <button
              type="button"
              className="btn btn-xs btn-icon"
              title="File Commit History"
              onClick={(e) => {
                e.stopPropagation();
                onOpenFileHistory(item.path);
              }}
            >
              <History size={11} />
            </button>
          )}
          {onDiscard && (
            <button
              type="button"
              className="btn btn-xs btn-danger btn-icon"
              disabled={isBusy}
              title="Discard file changes"
              onClick={(e) => {
                e.stopPropagation();
                onDiscard(item);
              }}
            >
              <RotateCcw size={11} />
            </button>
          )}
          {onPrimaryAction && primaryActionLabel && (
            <button
              type="button"
              className="btn btn-xs"
              disabled={isBusy}
              onClick={(e) => {
                e.stopPropagation();
                onPrimaryAction(item);
              }}
            >
              {primaryActionLabel}
            </button>
          )}
        </span>
      </div>
    );
  };

  const renderTreeNode = (node: TreeNode, depth: number): React.ReactNode => {
    const folderEntries = Array.from(node.folders.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    const sortedFiles = [...node.files].sort((a, b) =>
      a.path.localeCompare(b.path)
    );

    return (
      <React.Fragment key={node.fullPath || "root"}>
        {folderEntries.map((sub) => {
          const isCollapsed = Boolean(collapsedDirs[sub.fullPath]);
          return (
            <div key={sub.fullPath}>
              <div
                className="tree-folder-row"
                style={{ paddingLeft: 6 + depth * 14 }}
                onClick={() => toggleDir(sub.fullPath)}
              >
                {isCollapsed ? (
                  <ChevronRight size={13} />
                ) : (
                  <ChevronDown size={13} />
                )}
                <Folder size={13} color="var(--accent)" />
                <span>{sub.name}</span>
              </div>
              {!isCollapsed && renderTreeNode(sub, depth + 1)}
            </div>
          );
        })}
        {sortedFiles.map((file) => {
          const baseName = file.path.split("/").pop() ?? file.path;
          return renderFileRow(file, baseName, depth);
        })}
      </React.Fragment>
    );
  };

  if (filtered.length === 0) {
    return (
      <div
        style={{
          padding: "10px 12px",
          color: "var(--text-muted)",
          fontSize: 11.5,
        }}
      >
        {items.length === 0 ? "No files." : "No matching files."}
      </div>
    );
  }

  return (
    <div className="file-list">
      {treeMode
        ? renderTreeNode(tree, 0)
        : filtered.map((item) => renderFileRow(item, item.path, 0))}

      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={buildContextMenuEntries(ctxMenu.item)}
          onClose={() => setCtxMenu(null)}
        />
      )}
    </div>
  );
};
