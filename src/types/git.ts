export type FileChangeKind =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "typeChanged"
  | "untracked"
  | "conflicted";

export interface WorkingFileChange {
  path: string;
  originalPath: string | null;
  kind: FileChangeKind;
}

export interface BranchHeadInfo {
  oid: string | null;
  head: string;
  isDetached: boolean;
  isUnborn: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
}

export interface RepoStatusSnapshot {
  repoPath: string;
  branch: BranchHeadInfo;
  staged: WorkingFileChange[];
  unstaged: WorkingFileChange[];
  conflicted: WorkingFileChange[];
}

export interface BranchItem {
  name: string;
  isCurrent: boolean;
  isRemote: boolean;
  upstream: string | null;
  shortOid: string;
}

export interface StashItem {
  index: number;
  reference: string;
  message: string;
}

export interface RepositorySummary {
  rootPath: string;
  name: string;
  status: RepoStatusSnapshot;
  branches: BranchItem[];
  stashes: StashItem[];
}

export interface GitEnvironment {
  gitPath: string;
  version: string;
  resolvedPathEnv: string;
  platform: string;
}

export type DiffLineKind = "context" | "addition" | "deletion";

export interface DiffLine {
  index: number;
  kind: DiffLineKind;
  oldLineno: number | null;
  newLineno: number | null;
  content: string;
  hasNewline: boolean;
}

export interface DiffHunk {
  index: number;
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface FileDiff {
  oldPath: string;
  newPath: string;
  isBinary: boolean;
  headerLines: string[];
  hunks: DiffHunk[];
}

export type RefKind = "head" | "localBranch" | "remoteBranch" | "tag";

export interface CommitRefBadge {
  name: string;
  kind: RefKind;
}

export interface GraphEdge {
  fromLane: number;
  toLane: number;
  colorIndex: number;
}

export interface GraphNodeLayout {
  lane: number;
  colorIndex: number;
  activeLaneCount: number;
  passThroughLanes: [number, number][];
  edgesToNextRow: GraphEdge[];
}

export interface CommitGraphRow {
  oid: string;
  shortOid: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorTimestamp: number;
  subject: string;
  refs: CommitRefBadge[];
  graph: GraphNodeLayout;
}

export interface RepoChangedEvent {
  repoPath: string;
  gitMetadataChanged: boolean;
  workingTreeChanged: boolean;
}
