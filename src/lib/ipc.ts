import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AppUpdateInfo,
  ArgoCdAppDetail,
  ArgoCdAppSummary,
  ArgoCdCliTokenInfo,
  BlameLine,
  CommandLogEntry,
  CommitDetails,
  CommitGraphRow,
  CompareRefsPayload,
  ConflictFileDetails,
  ConflictResolution,
  FileDiff,
  GitEnvironment,
  GitFlowConfig,
  GitFlowKind,
  GitIdentity,
  GraphQueryOptions,
  HostingRemoteInfo,
  ImageDiffPayload,
  LfsStatusPayload,
  PipelineJobSummary,
  PipelineRunSummary,
  PullRequestDetail,
  PullRequestSummary,
  RebaseCommitEntry,
  RebaseStepInput,
  ReflogEntry,
  RepoChangedEvent,
  RepositorySummary,
  RepoStatusSnapshot,
  ResetMode,
} from "../types/git";

const DEMO_SUMMARY: RepositorySummary = {
  rootPath: "/Users/Apple/Documents/DuyHung/source-space",
  name: "git-space (Browser Preview)",
  status: {
    repoPath: "/Users/Apple/Documents/DuyHung/source-space",
    branch: {
      oid: "9f4b2c1a0001",
      head: "main",
      isDetached: false,
      isUnborn: false,
      upstream: "origin/main",
      ahead: 2,
      behind: 1,
    },
    operationState: "normal",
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
    { name: "main", isCurrent: true, isRemote: false, upstream: "origin/main", shortOid: "9f4b2c1", note: null },
    { name: "feature/smart-layout", isCurrent: false, isRemote: false, upstream: null, shortOid: "7a1d0e8", note: "- Added Smart All-In-One layout\n- Fixed sidebar hover jump" },
    { name: "feature/conflict-solver", isCurrent: false, isRemote: false, upstream: null, shortOid: "3e8a42c", note: null },
    { name: "origin/main", isCurrent: false, isRemote: true, upstream: null, shortOid: "4c8e11b", note: null },
    { name: "origin/feature/smart-layout", isCurrent: false, isRemote: true, upstream: null, shortOid: "7a1d0e8", note: null },
  ],
  tags: [
    { name: "v0.2.0", shortOid: "9f4b2c1", message: "Full SmartGit + SourceTree feature set", timestamp: Math.floor(Date.now() / 1000) - 900 },
    { name: "v0.1.0", shortOid: "1b0a99f", message: "Initial Rust + Tauri v2 release", timestamp: Math.floor(Date.now() / 1000) - 86400 },
  ],
  remotes: [
    { name: "origin", fetchUrl: "https://github.com/duyhungg/gitspace.git", pushUrl: "https://github.com/duyhungg/gitspace.git" },
  ],
  stashes: [
    { index: 0, reference: "stash@{0}", message: "WIP on main: spike side-by-side diff virtualizer", timestamp: Math.floor(Date.now() / 1000) - 3600 },
  ],
  submodules: [],
  worktrees: [
    { path: "/Users/Apple/Documents/DuyHung/source-space", headShortOid: "9f4b2c1", branch: "main", isDetached: false },
  ],
};

const DEMO_GRAPH: CommitGraphRow[] = [
  {
    oid: "9f4b2c1a0001",
    shortOid: "9f4b2c1",
    parents: ["4c8e11ba0002", "7a1d0e8a0003"],
    authorName: "Duy Hung",
    authorEmail: "hung@gitspace.dev",
    authorTimestamp: Math.floor(Date.now() / 1000) - 900,
    subject: "Merge branch 'feature/smart-layout' into main",
    refs: [
      { name: "HEAD", kind: "head" },
      { name: "main", kind: "localBranch" },
      { name: "v0.2.0", kind: "tag" },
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
    authorEmail: "hung@gitspace.dev",
    authorTimestamp: Math.floor(Date.now() / 1000) - 3600,
    subject: "feat(ui): add SmartGit All-in-One Standard layout & Side-by-Side Diff",
    refs: [{ name: "feature/smart-layout", kind: "localBranch" }],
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
    authorEmail: "hung@gitspace.dev",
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
    authorEmail: "hung@gitspace.dev",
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
        { index: 1, kind: "deletion", oldLineno: 15, newLineno: null, content: '    let apply_flags = ["--cached"];', hasNewline: true },
        { index: 2, kind: "addition", oldLineno: null, newLineno: 15, content: "    // Use --unidiff-zero so single-line patches apply cleanly", hasNewline: true },
        { index: 3, kind: "addition", oldLineno: null, newLineno: 16, content: '    let apply_flags = ["--cached", "--unidiff-zero"];', hasNewline: true },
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

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (err) {
    throw new Error(formatError(err));
  }
}

function isNewerSemver(remote: string, current: string): boolean {
  const pa = remote.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = current.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const a = pa[i] ?? 0;
    const b = pb[i] ?? 0;
    if (a > b) return true;
    if (a < b) return false;
  }
  return false;
}

export const gitApi = {
  isNative(): boolean {
    return isTauri();
  },

  async pickDirectory(title = "Select Folder"): Promise<string | null> {
    if (!isTauri()) return DEMO_SUMMARY.rootPath;
    const selected = await open({ directory: true, multiple: false, title });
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
    return call<GitEnvironment>("get_git_environment");
  },

  async getCommandLog(): Promise<CommandLogEntry[]> {
    if (!isTauri()) {
      return [
        {
          id: 1,
          timestampMs: Date.now() - 2500,
          repoPath: DEMO_SUMMARY.rootPath,
          command: "git status --porcelain=v2 --branch --untracked-files=all -z",
          durationMs: 14,
          exitCode: 0,
          success: true,
          stderr: "",
        },
      ];
    }
    return call<CommandLogEntry[]>("get_command_log");
  },

  async clearCommandLog(): Promise<void> {
    if (!isTauri()) return;
    await call("clear_command_log");
  },

  async openRepository(path: string): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("open_repository", { path });
  },

  async initRepository(path: string, defaultBranch: string): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("init_repository", { path, defaultBranch });
  },

  async cloneRepository(url: string, destination: string): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("clone_repository", { url, destination });
  },

  async closeRepository(repoPath: string): Promise<void> {
    if (!isTauri()) return;
    await call("close_repository", { repoPath });
  },

  async getGitIdentity(repoPath: string): Promise<GitIdentity> {
    if (!isTauri()) return { userName: "Duy Hung", userEmail: "hung@gitspace.dev" };
    return call<GitIdentity>("get_git_identity", { repoPath });
  },

  async setGitIdentity(
    repoPath: string,
    userName: string,
    userEmail: string,
    global: boolean
  ): Promise<void> {
    if (!isTauri()) return;
    await call("set_git_identity", { repoPath, userName, userEmail, global });
  },

  async getRepoStatus(repoPath: string): Promise<RepoStatusSnapshot> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY.status);
    return call<RepoStatusSnapshot>("get_repo_status", { repoPath });
  },

  async getCommitGraph(
    repoPath: string,
    query?: GraphQueryOptions
  ): Promise<CommitGraphRow[]> {
    if (!isTauri()) return structuredClone(DEMO_GRAPH);
    return call<CommitGraphRow[]>("get_commit_graph", { repoPath, query });
  },

  async getReflog(
    repoPath: string,
    refName: string | null = "HEAD",
    limit: number = 200
  ): Promise<ReflogEntry[]> {
    if (!isTauri()) {
      return [
        {
          selector: "HEAD@{0}",
          oid: "9f4b2c1000000000000000000000000000000001",
          shortOid: "9f4b2c1",
          action: "commit",
          message: "commit: feat: complete SmartGit & SourceTree layout",
          commitSubject: "feat: complete SmartGit & SourceTree layout",
          timestamp: Math.floor(Date.now() / 1000) - 600,
        },
        {
          selector: "HEAD@{1}",
          oid: "7a1d0e8000000000000000000000000000000002",
          shortOid: "7a1d0e8",
          action: "reset",
          message: "reset: moving to HEAD~1",
          commitSubject: "fix: sidebar hover layout shift",
          timestamp: Math.floor(Date.now() / 1000) - 3600,
        },
      ];
    }
    return call<ReflogEntry[]>("get_reflog", { repoPath, refName, limit });
  },

  async getCommitDetails(repoPath: string, oid: string): Promise<CommitDetails> {
    if (!isTauri()) {
      const row = DEMO_GRAPH.find((c) => c.oid === oid) ?? DEMO_GRAPH[0];
      return {
        oid: row.oid,
        shortOid: row.shortOid,
        parents: row.parents,
        authorName: row.authorName,
        authorEmail: row.authorEmail,
        authorTimestamp: row.authorTimestamp,
        committerName: row.authorName,
        committerEmail: row.authorEmail,
        committerTimestamp: row.authorTimestamp,
        subject: row.subject,
        body: "Signed-off-by: Duy Hung <hung@gitspace.dev>",
        files: [
          { path: "crates/git-engine/src/diff.rs", originalPath: null, kind: "modified" },
          { path: "src/App.tsx", originalPath: null, kind: "modified" },
        ],
      };
    }
    return call<CommitDetails>("get_commit_details", { repoPath, oid });
  },

  async getCommitFileDiff(
    repoPath: string,
    oid: string,
    filePath: string
  ): Promise<FileDiff | null> {
    if (!isTauri()) {
      return { ...structuredClone(DEMO_DIFF), oldPath: filePath, newPath: filePath };
    }
    return call<FileDiff | null>("get_commit_file_diff", { repoPath, oid, filePath });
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
    return call<FileDiff | null>("get_file_diff", {
      repoPath,
      filePath,
      staged,
      untracked,
    });
  },

  async getFileBlame(repoPath: string, filePath: string): Promise<BlameLine[]> {
    if (!isTauri()) {
      return [
        {
          lineNumber: 1,
          oid: "9f4b2c1a0001",
          shortOid: "9f4b2c1",
          authorName: "Duy Hung",
          authorTimestamp: Math.floor(Date.now() / 1000) - 3600,
          summary: "feat(diff): interactive line staging",
          content: `// ${filePath}`,
        },
        {
          lineNumber: 2,
          oid: "4c8e11ba0002",
          shortOid: "4c8e11b",
          authorName: "Duy Hung",
          authorTimestamp: Math.floor(Date.now() / 1000) - 10800,
          summary: "feat(queue): per-repo mutex lock",
          content: "pub fn build_partial_hunk_patch() -> GitResult<String> {",
        },
      ];
    }
    return call<BlameLine[]>("get_file_blame", { repoPath, filePath });
  },

  async stageFiles(repoPath: string, paths: string[]): Promise<RepoStatusSnapshot> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY.status);
    return call<RepoStatusSnapshot>("stage_files", { repoPath, paths });
  },

  async unstageFiles(repoPath: string, paths: string[]): Promise<RepoStatusSnapshot> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY.status);
    return call<RepoStatusSnapshot>("unstage_files", { repoPath, paths });
  },

  async discardFiles(
    repoPath: string,
    trackedPaths: string[],
    untrackedPaths: string[]
  ): Promise<RepoStatusSnapshot> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY.status);
    return call<RepoStatusSnapshot>("discard_files", {
      repoPath,
      trackedPaths,
      untrackedPaths,
    });
  },

  async applyHunkOrLines(
    repoPath: string,
    filePath: string,
    hunkIndex: number,
    selectedLines: number[] | null,
    unstage: boolean,
    discardWorktree = false
  ): Promise<RepoStatusSnapshot> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY.status);
    return call<RepoStatusSnapshot>("apply_hunk_or_lines", {
      repoPath,
      filePath,
      hunkIndex,
      selectedLines,
      unstage,
      discardWorktree,
    });
  },

  async createCommit(
    repoPath: string,
    message: string,
    amend: boolean,
    signoff = false
  ): Promise<string> {
    if (!isTauri()) return "9f4b2c1";
    return call<string>("create_commit", { repoPath, message, amend, signoff });
  },

  async checkoutRef(
    repoPath: string,
    targetRef: string,
    isRemoteBranch: boolean
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("checkout_ref", {
      repoPath,
      targetRef,
      isRemoteBranch,
    });
  },

  async createBranch(
    repoPath: string,
    name: string,
    startPoint: string | null,
    checkout: boolean,
    note: string | null = null
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("create_branch", {
      repoPath,
      name,
      startPoint,
      checkout,
      note,
    });
  },

  async setBranchNote(
    repoPath: string,
    branchName: string,
    note: string | null
  ): Promise<RepositorySummary> {
    if (!isTauri()) {
      const next = structuredClone(DEMO_SUMMARY);
      const b = next.branches.find((item) => !item.isRemote && item.name === branchName);
      if (b) b.note = note?.trim() || null;
      return next;
    }
    return call<RepositorySummary>("set_branch_note", {
      repoPath,
      branchName,
      note,
    });
  },

  async deleteBranch(
    repoPath: string,
    name: string,
    force: boolean
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("delete_branch", { repoPath, name, force });
  },

  async renameBranch(
    repoPath: string,
    oldName: string,
    newName: string
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("rename_branch", { repoPath, oldName, newName });
  },

  async getGitFlowConfig(repoPath: string): Promise<GitFlowConfig> {
    if (!isTauri()) {
      return {
        initialized: false,
        mainBranch: "main",
        developBranch: "develop",
        featurePrefix: "feature/",
        releasePrefix: "release/",
        hotfixPrefix: "hotfix/",
        versionTagPrefix: "v",
      };
    }
    return call<GitFlowConfig>("get_gitflow_config", { repoPath });
  },

  async gitFlowInit(
    repoPath: string,
    config: GitFlowConfig
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("gitflow_init", { repoPath, config });
  },

  async gitFlowStart(
    repoPath: string,
    kind: GitFlowKind,
    name: string
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("gitflow_start", { repoPath, kind, name });
  },

  async gitFlowFinish(
    repoPath: string,
    kind: GitFlowKind,
    name: string,
    deleteBranch: boolean,
    tagMessage: string | null
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("gitflow_finish", {
      repoPath,
      kind,
      name,
      deleteBranch,
      tagMessage,
    });
  },

  async detectHostingProvider(repoPath: string): Promise<HostingRemoteInfo> {
    if (!isTauri()) {
      return {
        provider: "github",
        host: "github.com",
        owner: "demo",
        repo: "gitspace",
        projectPath: "demo/gitspace",
        remoteUrl: "https://github.com/demo/gitspace.git",
        hasCliToken: false,
      };
    }
    return call<HostingRemoteInfo>("detect_hosting_provider", { repoPath });
  },

  async listPullRequests(
    repoPath: string,
    stateFilter: "open" | "closed" | "all",
    token: string | null
  ): Promise<PullRequestSummary[]> {
    if (!isTauri()) return [];
    return call<PullRequestSummary[]>("list_pull_requests", {
      repoPath,
      stateFilter,
      token,
    });
  },

  async getPullRequestDetail(
    repoPath: string,
    number: number,
    token: string | null
  ): Promise<PullRequestDetail> {
    if (!isTauri()) {
      throw new Error("Pull Request detail requires the desktop Tauri runtime.");
    }
    return call<PullRequestDetail>("get_pull_request_detail", {
      repoPath,
      number,
      token,
    });
  },

  async createPullRequest(
    repoPath: string,
    title: string,
    body: string,
    headBranch: string,
    baseBranch: string,
    draft: boolean,
    token: string | null
  ): Promise<PullRequestSummary> {
    if (!isTauri()) {
      throw new Error("Creating Pull Requests requires the desktop Tauri runtime.");
    }
    return call<PullRequestSummary>("create_pull_request", {
      repoPath,
      title,
      body,
      headBranch,
      baseBranch,
      draft,
      token,
    });
  },

  async submitPrReview(
    repoPath: string,
    number: number,
    event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT",
    body: string,
    token: string | null
  ): Promise<void> {
    if (!isTauri()) return;
    return call<void>("submit_pr_review", {
      repoPath,
      number,
      event,
      body,
      token,
    });
  },

  async mergePullRequest(
    repoPath: string,
    number: number,
    method: "merge" | "squash" | "rebase",
    token: string | null
  ): Promise<void> {
    if (!isTauri()) return;
    return call<void>("merge_pull_request", {
      repoPath,
      number,
      method,
      token,
    });
  },

  async checkoutPrBranch(
    repoPath: string,
    number: number,
    headBranch: string | null
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("checkout_pr_branch", {
      repoPath,
      number,
      headBranch,
    });
  },

  async clearIndexLock(repoPath: string): Promise<boolean> {
    if (!isTauri()) return false;
    return call<boolean>("clear_index_lock", { repoPath });
  },

  async listPipelineRuns(
    repoPath: string,
    branchFilter: string | null,
    token: string | null
  ): Promise<PipelineRunSummary[]> {
    if (!isTauri()) return [];
    return call<PipelineRunSummary[]>("list_pipeline_runs", {
      repoPath,
      branchFilter,
      token,
    });
  },

  async getPipelineJobs(
    repoPath: string,
    runId: number,
    token: string | null
  ): Promise<PipelineJobSummary[]> {
    if (!isTauri()) return [];
    return call<PipelineJobSummary[]>("get_pipeline_jobs", {
      repoPath,
      runId,
      token,
    });
  },

  async rerunPipeline(
    repoPath: string,
    runId: number,
    failedOnly: boolean,
    token: string | null
  ): Promise<void> {
    if (!isTauri()) return;
    return call<void>("rerun_pipeline", {
      repoPath,
      runId,
      failedOnly,
      token,
    });
  },

  async cancelPipeline(
    repoPath: string,
    runId: number,
    token: string | null
  ): Promise<void> {
    if (!isTauri()) return;
    return call<void>("cancel_pipeline", {
      repoPath,
      runId,
      token,
    });
  },

  async compareRefs(
    repoPath: string,
    baseRef: string,
    targetRef: string
  ): Promise<CompareRefsPayload> {
    if (!isTauri()) {
      return { baseRef, targetRef, behindCount: 0, aheadCount: 0, files: [] };
    }
    return call<CompareRefsPayload>("compare_refs", {
      repoPath,
      baseRef,
      targetRef,
    });
  },

  async compareFileDiff(
    repoPath: string,
    baseRef: string,
    targetRef: string,
    filePath: string
  ): Promise<FileDiff> {
    if (!isTauri()) {
      return {
        oldPath: filePath,
        newPath: filePath,
        isBinary: false,
        headerLines: [],
        hunks: [],
      };
    }
    return call<FileDiff>("compare_file_diff", {
      repoPath,
      baseRef,
      targetRef,
      filePath,
    });
  },

  async undoLastCommit(repoPath: string): Promise<string> {
    if (!isTauri()) return "";
    return call<string>("undo_last_commit", { repoPath });
  },

  async mergeBranch(
    repoPath: string,
    sourceBranch: string,
    noFf: boolean
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("merge_branch", { repoPath, sourceBranch, noFf });
  },

  async rebaseOnto(repoPath: string, upstream: string): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("rebase_onto", { repoPath, upstream });
  },

  async cherryPickCommit(repoPath: string, oid: string): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("cherry_pick_commit", { repoPath, oid });
  },

  async revertCommit(repoPath: string, oid: string): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("revert_commit", { repoPath, oid });
  },

  async resetToCommit(
    repoPath: string,
    oid: string,
    mode: ResetMode
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("reset_to_commit", { repoPath, oid, mode });
  },

  async continueOrAbortOperation(
    repoPath: string,
    abort: boolean
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("continue_or_abort_operation", { repoPath, abort });
  },

  async createTag(
    repoPath: string,
    name: string,
    targetOid: string | null,
    message: string | null
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("create_tag", { repoPath, name, targetOid, message });
  },

  async deleteTag(repoPath: string, name: string): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("delete_tag", { repoPath, name });
  },

  async addRemote(
    repoPath: string,
    name: string,
    url: string
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("add_remote", { repoPath, name, url });
  },

  async removeRemote(repoPath: string, name: string): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("remove_remote", { repoPath, name });
  },

  async fetchRemote(
    repoPath: string,
    remote: string | null,
    prune: boolean
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("fetch_remote", { repoPath, remote, prune });
  },

  async pullRemote(
    repoPath: string,
    remote: string | null,
    branch: string | null,
    rebase: boolean
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("pull_remote", { repoPath, remote, branch, rebase });
  },

  async pushRemote(
    repoPath: string,
    remote: string | null,
    branch: string | null,
    setUpstream: boolean,
    forceWithLease: boolean,
    pushTags: boolean
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("push_remote", {
      repoPath,
      remote,
      branch,
      setUpstream,
      forceWithLease,
      pushTags,
    });
  },

  async createStash(
    repoPath: string,
    message: string | null,
    includeUntracked: boolean,
    keepIndex: boolean
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("create_stash", {
      repoPath,
      message,
      includeUntracked,
      keepIndex,
    });
  },

  async getStashDiff(repoPath: string, stashRef: string): Promise<FileDiff[]> {
    if (!isTauri()) return [structuredClone(DEMO_DIFF)];
    return call<FileDiff[]>("get_stash_diff", { repoPath, stashRef });
  },

  async applyStash(
    repoPath: string,
    stashRef: string,
    pop: boolean
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("apply_stash", { repoPath, stashRef, pop });
  },

  async dropStash(repoPath: string, stashRef: string): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("drop_stash", { repoPath, stashRef });
  },

  async getConflictDetails(
    repoPath: string,
    filePath: string
  ): Promise<ConflictFileDetails> {
    if (!isTauri()) {
      return {
        filePath,
        baseContent: 'fn greet() {\n    println!("Hello");\n}\n',
        oursContent: 'fn greet() {\n    println!("Hello from main");\n}\n',
        theirsContent: 'fn greet() {\n    println!("Hello from feature");\n}\n',
        workingContent:
          'fn greet() {\n<<<<<<< HEAD\n    println!("Hello from main");\n=======\n    println!("Hello from feature");\n>>>>>>> feature\n}\n',
        chunks: [
          {
            index: 0,
            startLine: 2,
            endLine: 6,
            oursLabel: "HEAD",
            theirsLabel: "feature",
            oursLines: ['    println!("Hello from main");'],
            theirsLines: ['    println!("Hello from feature");'],
          },
        ],
      };
    }
    return call<ConflictFileDetails>("get_conflict_details", { repoPath, filePath });
  },

  async resolveConflict(
    repoPath: string,
    filePath: string,
    resolution: ConflictResolution
  ): Promise<RepoStatusSnapshot> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY.status);
    return call<RepoStatusSnapshot>("resolve_conflict", {
      repoPath,
      filePath,
      resolution,
    });
  },

  async updateSubmodules(repoPath: string): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("update_submodules", { repoPath });
  },

  async listRebaseCommits(
    repoPath: string,
    baseOid: string
  ): Promise<RebaseCommitEntry[]> {
    if (!isTauri()) {
      return DEMO_GRAPH.slice(0, 3)
        .reverse()
        .map((c) => ({
          oid: c.oid,
          shortOid: c.shortOid,
          subject: c.subject,
          authorName: c.authorName,
          authorTimestamp: c.authorTimestamp,
        }));
    }
    return call<RebaseCommitEntry[]>("list_rebase_commits", { repoPath, baseOid });
  },

  async runInteractiveRebase(
    repoPath: string,
    baseOid: string,
    steps: RebaseStepInput[]
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("run_interactive_rebase", {
      repoPath,
      baseOid,
      steps,
    });
  },

  async addGitignoreRule(
    repoPath: string,
    pattern: string
  ): Promise<RepoStatusSnapshot> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY.status);
    return call<RepoStatusSnapshot>("add_gitignore_rule", { repoPath, pattern });
  },

  async addWorktree(
    repoPath: string,
    worktreePath: string,
    branchName: string,
    createNewBranch: boolean
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("add_worktree", {
      repoPath,
      worktreePath,
      branchName,
      createNewBranch,
    });
  },

  async removeWorktree(
    repoPath: string,
    worktreePath: string,
    force: boolean
  ): Promise<RepositorySummary> {
    if (!isTauri()) return structuredClone(DEMO_SUMMARY);
    return call<RepositorySummary>("remove_worktree", {
      repoPath,
      worktreePath,
      force,
    });
  },

  async getLfsStatus(repoPath: string): Promise<LfsStatusPayload> {
    if (!isTauri()) {
      return {
        installed: true,
        version: "git-lfs/3.5.1",
        files: [],
      };
    }
    return call<LfsStatusPayload>("get_lfs_status", { repoPath });
  },

  async pullLfs(repoPath: string): Promise<LfsStatusPayload> {
    if (!isTauri()) {
      return { installed: true, version: "git-lfs/3.5.1", files: [] };
    }
    return call<LfsStatusPayload>("pull_lfs", { repoPath });
  },

  async getImageDiff(
    repoPath: string,
    filePath: string,
    staged: boolean,
    commitOid?: string | null
  ): Promise<ImageDiffPayload | null> {
    if (!isTauri()) return null;
    return call<ImageDiffPayload | null>("get_image_diff", {
      repoPath,
      filePath,
      staged,
      commitOid: commitOid ?? null,
    });
  },

  async revealInFinder(repoPath: string, filePath?: string | null): Promise<void> {
    if (!isTauri()) return;
    await call("reveal_in_finder", { repoPath, filePath: filePath ?? null });
  },

  async openInTerminal(repoPath: string): Promise<void> {
    if (!isTauri()) return;
    await call("open_in_terminal", { repoPath });
  },

  async openInEditor(repoPath: string, filePath?: string | null): Promise<void> {
    if (!isTauri()) return;
    await call("open_in_editor", { repoPath, filePath: filePath ?? null });
  },

  async openExternalUrl(url: string): Promise<void> {
    if (!isTauri()) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    await call("open_external_url", { url });
  },

  async saveGitCredentials(
    repoPath: string | null,
    remoteUrl: string,
    username: string,
    password: string
  ): Promise<void> {
    if (!isTauri()) return;
    await call("save_git_credentials", {
      repoPath: repoPath ?? null,
      remoteUrl,
      username,
      password,
    });
  },

  async argocdLogin(
    serverUrl: string,
    username: string,
    password: string,
    insecure: boolean
  ): Promise<string> {
    if (!isTauri()) {
      throw new Error("Argo CD login requires the desktop app.");
    }
    return call<string>("argocd_login", {
      serverUrl,
      username,
      password,
      insecure,
    });
  },

  async argocdDetectCliToken(
    serverUrl?: string | null
  ): Promise<ArgoCdCliTokenInfo> {
    if (!isTauri()) {
      return { found: false, serverUrl: serverUrl ?? "", token: "" };
    }
    return call<ArgoCdCliTokenInfo>("argocd_detect_cli_token", {
      serverUrl: serverUrl ?? null,
    });
  },

  async argocdListApplications(
    serverUrl: string,
    token: string,
    insecure: boolean
  ): Promise<ArgoCdAppSummary[]> {
    if (!isTauri()) return [];
    return call<ArgoCdAppSummary[]>("argocd_list_applications", {
      serverUrl,
      token,
      insecure,
    });
  },

  async argocdGetApplication(
    serverUrl: string,
    token: string,
    appName: string,
    hardRefresh: boolean,
    insecure: boolean
  ): Promise<ArgoCdAppDetail> {
    if (!isTauri()) {
      throw new Error("Argo CD tracking requires the desktop app.");
    }
    return call<ArgoCdAppDetail>("argocd_get_application", {
      serverUrl,
      token,
      appName,
      hardRefresh,
      insecure,
    });
  },

  async argocdSyncApplication(
    serverUrl: string,
    token: string,
    appName: string,
    insecure: boolean
  ): Promise<ArgoCdAppDetail> {
    if (!isTauri()) {
      throw new Error("Argo CD sync requires the desktop app.");
    }
    return call<ArgoCdAppDetail>("argocd_sync_application", {
      serverUrl,
      token,
      appName,
      insecure,
    });
  },

  async checkLatestUpdate(
    currentVersion: string,
    platform: string
  ): Promise<AppUpdateInfo | null> {
    try {
      const res = await fetch(
        "https://api.github.com/repos/duyhungg/gitspace/releases/latest",
        { headers: { Accept: "application/vnd.github+json" } }
      );
      if (!res.ok) return null;
      const data = (await res.json()) as {
        tag_name?: string;
        html_url?: string;
        body?: string;
        assets?: { name: string; browser_download_url: string }[];
      };
      const tag = data.tag_name ?? "";
      const remoteVer = tag.replace(/^v/i, "").trim();
      if (!remoteVer || !isNewerSemver(remoteVer, currentVersion)) {
        return null;
      }

      const assets = data.assets ?? [];
      const isWin = platform.toLowerCase().includes("win");
      const matched = isWin
        ? assets.find((a) => /setup\.exe$/i.test(a.name)) ??
          assets.find((a) => /\.msi$/i.test(a.name))
        : assets.find((a) => /\.dmg$/i.test(a.name));

      return {
        tag,
        version: remoteVer,
        releaseUrl: data.html_url ?? "https://github.com/duyhungg/gitspace/releases",
        assetUrl: matched?.browser_download_url ?? null,
        notes: data.body ?? "",
      };
    } catch {
      return null;
    }
  },

  async onRepoChanged(handler: (evt: RepoChangedEvent) => void): Promise<UnlistenFn> {
    if (!isTauri()) return () => {};
    return listen<RepoChangedEvent>("repo://changed", (event) => {
      handler(event.payload);
    });
  },
};
