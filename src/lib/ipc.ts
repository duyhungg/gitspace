import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  CommitGraphRow,
  FileDiff,
  GitEnvironment,
  RepoChangedEvent,
  RepositorySummary,
  RepoStatusSnapshot,
} from "../types/git";

/**
 * Browser-mode mock data so UI development (`npm run dev`) works smoothly
 * even outside the Tauri native runtime.
 */
const DEMO_SUMMARY: RepositorySummary = {
  rootPath: "/Users/Apple/Documents/DuyHung/source-space",
  name: "source-space (Browser Preview)",
  status: {
    repoPath: "/Users/Apple/Documents/DuyHung/source-space",
    branch: {
      oid: "9f4b2c1",
      head: "main",
      isDetached: false,
      isUnborn: false,
      upstream: "origin/main",
      ahead: 2,
      behind: 0,
    },
    staged: [
      {
        path: "crates/git-engine/src/runner.rs",
        originalPath: null,
        kind: "modified",
      },
    ],
    unstaged: [
      {
        path: "crates/git-engine/src/diff.rs",
        originalPath: null,
        kind: "modified",
      },
      {
        path: "src/components/CommitGraphCanvas.tsx",
        originalPath: null,
        kind: "untracked",
      },
    ],
    conflicted: [],
  },
  branches: [
    { name: "main", isCurrent: true, isRemote: false, upstream: "origin/main", shortOid: "9f4b2c1" },
    { name: "feature/hunk-staging", isCurrent: false, isRemote: false, upstream: null, shortOid: "7a1d0e8" },
    { name: "origin/main", isCurrent: false, isRemote: true, upstream: null, shortOid: "4c8e11b" },
  ],
  stashes: [
    { index: 0, reference: "stash@{0}", message: "WIP on main: spike Windows CREATE_NO_WINDOW flags" },
  ],
};

const DEMO_GRAPH: CommitGraphRow[] = [
  {
    oid: "9f4b2c1a0001",
    shortOid: "9f4b2c1",
    parents: ["4c8e11ba0002", "7a1d0e8a0003"],
    authorName: "Duy Hung",
    authorEmail: "hung@sourcespace.dev",
    authorTimestamp: Math.floor(Date.now() / 1000) - 900,
    subject: "Merge branch 'feature/hunk-staging' into main",
    refs: [
      { name: "HEAD", kind: "head" },
      { name: "main", kind: "localBranch" },
    ],
    graph: {
      lane: 0,
      colorIndex: 0,
      activeLaneCount: 2,
      passThroughLanes: [],
      edgesToNextRow: [
        { fromLane: 0, toLane: 0, colorIndex: 0 },
        { fromLane: 0, toLane: 1, colorIndex: 1 },
      ],
    },
  },
  {
    oid: "7a1d0e8a0003",
    shortOid: "7a1d0e8",
    parents: ["4c8e11ba0002"],
    authorName: "Duy Hung",
    authorEmail: "hung@sourcespace.dev",
    authorTimestamp: Math.floor(Date.now() / 1000) - 3600,
    subject: "feat(diff): implement interactive line & hunk patch builder",
    refs: [{ name: "feature/hunk-staging", kind: "localBranch" }],
    graph: {
      lane: 1,
      colorIndex: 1,
      activeLaneCount: 2,
      passThroughLanes: [[0, 0]],
      edgesToNextRow: [
        { fromLane: 0, toLane: 0, colorIndex: 0 },
        { fromLane: 1, toLane: 0, colorIndex: 1 },
      ],
    },
  },
  {
    oid: "4c8e11ba0002",
    shortOid: "4c8e11b",
    parents: ["1b0a99fa0004"],
    authorName: "Duy Hung",
    authorEmail: "hung@sourcespace.dev",
    authorTimestamp: Math.floor(Date.now() / 1000) - 10800,
    subject: "feat(queue): serialize mutating git commands per repository",
    refs: [{ name: "origin/main", kind: "remoteBranch" }],
    graph: {
      lane: 0,
      colorIndex: 0,
      activeLaneCount: 1,
      passThroughLanes: [],
      edgesToNextRow: [{ fromLane: 0, toLane: 0, colorIndex: 0 }],
    },
  },
  {
    oid: "1b0a99fa0004",
    shortOid: "1b0a99f",
    parents: [],
    authorName: "Duy Hung",
    authorEmail: "hung@sourcespace.dev",
    authorTimestamp: Math.floor(Date.now() / 1000) - 86400,
    subject: "chore: initialize cross-platform Rust + Tauri v2 workspace",
    refs: [{ name: "v0.1.0", kind: "tag" }],
    graph: {
      lane: 0,
      colorIndex: 0,
      activeLaneCount: 1,
      passThroughLanes: [],
      edgesToNextRow: [],
    },
  },
];

const DEMO_DIFF: FileDiff = {
  oldPath: "crates/git-engine/src/diff.rs",
  newPath: "crates/git-engine/src/diff.rs",
  isBinary: false,
  headerLines: [
    "diff --git a/crates/git-engine/src/diff.rs b/crates/git-engine/src/diff.rs",
    "--- a/crates/git-engine/src/diff.rs",
    "+++ b/crates/git-engine/src/diff.rs",
  ],
  hunks: [
    {
      index: 0,
      header: "@@ -14,5 +14,8 @@ pub fn build_partial_hunk_patch(",
      oldStart: 14,
      oldLines: 5,
      newStart: 14,
      newLines: 8,
      lines: [
        { index: 0, kind: "context", oldLineno: 14, newLineno: 14, content: "    let hunk = file.hunks.get(hunk_index)?;", hasNewline: true },
        { index: 1, kind: "deletion", oldLineno: 15, newLineno: null, content: "    let apply_flags = [\"--cached\"];", hasNewline: true },
        { index: 2, kind: "addition", oldLineno: null, newLineno: 15, content: "    // Use --unidiff-zero so single-line patches apply cleanly", hasNewline: true },
        { index: 3, kind: "addition", oldLineno: null, newLineno: 16, content: "    let apply_flags = [\"--cached\", \"--unidiff-zero\"];", hasNewline: true },
        { index: 4, kind: "context", oldLineno: 16, newLineno: 17, content: "    Ok(patch)", hasNewline: true },
      ],
    },
  ],
};

function formatError(err: unknown): string {
  if (typeof err === "string") return err;
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

export const gitApi = {
  isNative(): boolean {
    return isTauri();
  },

  async pickRepositoryDirectory(): Promise<string | null> {
    if (!isTauri()) {
      return DEMO_SUMMARY.rootPath;
    }
    const selected = await open({
      directory: true,
      multiple: false,
      title: "Select a Git Repository",
    });
    return typeof selected === "string" ? selected : null;
  },

  async getGitEnvironment(): Promise<GitEnvironment> {
    if (!isTauri()) {
      return {
        gitPath: "/usr/bin/git (Browser Preview)",
        version: "2.39.5",
        resolvedPathEnv: "/usr/bin:/bin",
        platform: "macos-preview",
      };
    }
    try {
      return await invoke<GitEnvironment>("get_git_environment");
    } catch (err) {
      throw new Error(formatError(err));
    }
  },

  async openRepository(path: string): Promise<RepositorySummary> {
    if (!isTauri()) {
      return structuredClone(DEMO_SUMMARY);
    }
    try {
      return await invoke<RepositorySummary>("open_repository", { path });
    } catch (err) {
      throw new Error(formatError(err));
    }
  },

  async closeRepository(repoPath: string): Promise<void> {
    if (!isTauri()) return;
    await invoke("close_repository", { repoPath });
  },

  async getRepoStatus(repoPath: string): Promise<RepoStatusSnapshot> {
    if (!isTauri()) {
      return structuredClone(DEMO_SUMMARY.status);
    }
    try {
      return await invoke<RepoStatusSnapshot>("get_repo_status", { repoPath });
    } catch (err) {
      throw new Error(formatError(err));
    }
  },

  async getCommitGraph(repoPath: string, limit = 250, skip = 0): Promise<CommitGraphRow[]> {
    if (!isTauri()) {
      return structuredClone(DEMO_GRAPH);
    }
    try {
      return await invoke<CommitGraphRow[]>("get_commit_graph", { repoPath, limit, skip });
    } catch (err) {
      throw new Error(formatError(err));
    }
  },

  async getFileDiff(
    repoPath: string,
    filePath: string,
    staged: boolean,
    untracked: boolean
  ): Promise<FileDiff | null> {
    if (!isTauri()) {
      return { ...structuredClone(DEMO_DIFF), oldPath: filePath, newPath: filePath };
    }
    try {
      return await invoke<FileDiff | null>("get_file_diff", {
        repoPath,
        filePath,
        staged,
        untracked,
      });
    } catch (err) {
      throw new Error(formatError(err));
    }
  },

  async stageFiles(repoPath: string, paths: string[]): Promise<RepoStatusSnapshot> {
    if (!isTauri()) {
      return structuredClone(DEMO_SUMMARY.status);
    }
    try {
      return await invoke<RepoStatusSnapshot>("stage_files", { repoPath, paths });
    } catch (err) {
      throw new Error(formatError(err));
    }
  },

  async unstageFiles(repoPath: string, paths: string[]): Promise<RepoStatusSnapshot> {
    if (!isTauri()) {
      return structuredClone(DEMO_SUMMARY.status);
    }
    try {
      return await invoke<RepoStatusSnapshot>("unstage_files", { repoPath, paths });
    } catch (err) {
      throw new Error(formatError(err));
    }
  },

  async applyHunkOrLines(
    repoPath: string,
    filePath: string,
    hunkIndex: number,
    selectedLines: number[] | null,
    unstage: boolean
  ): Promise<RepoStatusSnapshot> {
    if (!isTauri()) {
      return structuredClone(DEMO_SUMMARY.status);
    }
    try {
      return await invoke<RepoStatusSnapshot>("apply_hunk_or_lines", {
        repoPath,
        filePath,
        hunkIndex,
        selectedLines,
        unstage,
      });
    } catch (err) {
      throw new Error(formatError(err));
    }
  },

  async createCommit(repoPath: string, message: string, amend: boolean): Promise<string> {
    if (!isTauri()) {
      return "demo123";
    }
    try {
      return await invoke<string>("create_commit", { repoPath, message, amend });
    } catch (err) {
      throw new Error(formatError(err));
    }
  },

  async onRepoChanged(handler: (evt: RepoChangedEvent) => void): Promise<UnlistenFn> {
    if (!isTauri()) {
      return () => {};
    }
    return listen<RepoChangedEvent>("repo://changed", (event) => {
      handler(event.payload);
    });
  },
};
