import React, { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  Folder,
  History,
  RotateCcw,
  Wrench,
} from "lucide-react";
import type { FileChangeKind } from "../types/git";

export interface FileEntryItem {
  path: string;
  originalPath: string | null;
  kind: FileChangeKind;
}

export function statusBadge(kind: FileChangeKind): {
  label: string;
  className: string;
} {
  switch (kind) {
    case "added":
      return { label: "A", className: "status-pill status-added" };
    case "deleted":
      return { label: "D", className: "status-pill status-deleted" };
    case "renamed":
      return { label: "R", className: "status-pill status-renamed" };
    case "copied":
      return { label: "C", className: "status-pill status-renamed" };
    case "untracked":
      return { label: "?", className: "status-pill status-untracked" };
    case "conflicted":
      return { label: "!", className: "status-pill status-conflicted" };
    default:
      return { label: "M", className: "status-pill status-modified" };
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
}) => {
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>(
    {}
  );

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.path.toLowerCase().includes(q));
  }, [items, filterText]);

  const tree = useMemo(() => buildDirectoryTree(filtered), [filtered]);

  const toggleDir = (dirPath: string) => {
    setCollapsedDirs((prev) => ({ ...prev, [dirPath]: !prev[dirPath] }));
  };

  const renderFileRow = (item: FileEntryItem, displayName: string, depth: number) => {
    const badge = statusBadge(item.kind);
    const isSelected = selectedPath === item.path;

    return (
      <div
        key={item.path}
        className={`file-row ${isSelected ? "selected" : ""}`}
        style={{ paddingLeft: 7 + depth * 14 }}
        onClick={() => onSelect(item)}
      >
        <span className="file-row-path" title={item.originalPath ? `${item.originalPath} → ${item.path}` : item.path}>
          <span className={badge.className}>{badge.label}</span>
          <span>{displayName}</span>
        </span>

        <span className="file-row-actions">
          {item.kind === "conflicted" && onResolveConflict && (
            <button
              type="button"
              className="btn btn-xs btn-danger"
              disabled={isBusy}
              title="Open 3-Way Merge Conflict Resolver"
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
                <Folder size={13} color="#58a6ff" />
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
      <div style={{ padding: "10px 12px", color: "var(--text-muted)", fontSize: 11.5 }}>
        {items.length === 0 ? "No files." : "No matching files."}
      </div>
    );
  }

  return (
    <div className="file-list">
      {treeMode
        ? renderTreeNode(tree, 0)
        : filtered.map((item) => renderFileRow(item, item.path, 0))}
    </div>
  );
};
