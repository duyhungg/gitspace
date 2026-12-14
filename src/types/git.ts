export type FileChangeKind =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "typeChanged"
  | "untracked"
  | "conflicted";

export type RepoOperationState =
  | "normal"
  | "merging"
  | "rebasing"
  | "cherryPicking"
  | "reverting";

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
  operationState: RepoOperationState;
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
  note: string | null;
}

export interface TagItem {
  name: string;
  shortOid: string;
  message: string | null;
  timestamp: number | null;
}

export interface RemoteItem {
  name: string;
  fetchUrl: string;
  pushUrl: string;
}

export interface StashItem {
  index: number;
  reference: string;
  message: string;
  timestamp: number;
}

export interface SubmoduleItem {
  path: string;
  shortOid: string;
  status: string;
}

export interface WorktreeItem {
  path: string;
  headShortOid: string;
  branch: string | null;
  isDetached: boolean;
}

export interface RepositorySummary {
  rootPath: string;
  name: string;
  status: RepoStatusSnapshot;
  branches: BranchItem[];
  tags: TagItem[];
  remotes: RemoteItem[];
  stashes: StashItem[];
  submodules: SubmoduleItem[];
  worktrees: WorktreeItem[];
}

export interface GitEnvironment {
  gitPath: string;
  version: string;
  resolvedPathEnv: string;
  platform: string;
}

export interface GitIdentity {
  userName: string;
  userEmail: string;
}

export interface CommandLogEntry {
  id: number;
  timestampMs: number;
  repoPath: string | null;
  command: string;
  durationMs: number;
  exitCode: number | null;
  success: boolean;
  stderr: string;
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

export interface GraphQueryOptions {
  limit?: number;
  skip?: number;
  branch?: string | null;
  search?: string | null;
  author?: string | null;
  filePath?: string | null;
  codeSearch?: string | null;
  codeSearchMode?: "string" | "regex" | null;
}

export interface ReflogEntry {
  selector: string;
  oid: string;
  shortOid: string;
  action: string;
  message: string;
  commitSubject: string;
  timestamp: number;
}

export type GitFlowKind = "feature" | "release" | "hotfix";

export interface GitFlowConfig {
  initialized: boolean;
  mainBranch: string;
  developBranch: string;
  featurePrefix: string;
  releasePrefix: string;
  hotfixPrefix: string;
  versionTagPrefix: string;
}

export type HostingProviderKind = "github" | "gitlab" | "unknown";

export interface HostingRemoteInfo {
  provider: HostingProviderKind;
  host: string;
  owner: string;
  repo: string;
  projectPath: string;
  remoteUrl: string;
  hasCliToken: boolean;
}

export interface PullRequestSummary {
  number: number;
  title: string;
  state: string;
  draft: boolean;
  author: string;
  headBranch: string;
  baseBranch: string;
  htmlUrl: string;
  updatedAt: string;
  commentsCount: number;
}

export interface PullRequestComment {
  id: string;
  author: string;
  body: string;
  createdAt: string;
  kind: string;
  state: string | null;
}

export interface PullRequestFile {
  path: string;
  status: string;
  additions: number;
  deletions: number;
  patch: string;
}

export interface PullRequestDetail {
  summary: PullRequestSummary;
  body: string;
  files: PullRequestFile[];
  comments: PullRequestComment[];
}

export interface PipelineRunSummary {
  id: number;
  name: string;
  displayTitle: string;
  status: string;
  branch: string;
  shortSha: string;
  actor: string;
  event: string;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface PipelineStepSummary {
  name: string;
  status: string;
  number: number;
}

export interface PipelineJobSummary {
  id: number;
  name: string;
  stage: string;
  status: string;
  htmlUrl: string;
  startedAt: string;
  completedAt: string;
  steps: PipelineStepSummary[];
}

export interface CompareRefsPayload {
  baseRef: string;
  targetRef: string;
  behindCount: number;
  aheadCount: number;
  files: CommitFileDelta[];
}

export interface CommitFileDelta {
  path: string;
  originalPath: string | null;
  kind: FileChangeKind;
}

export interface CommitDetails {
  oid: string;
  shortOid: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorTimestamp: number;
  committerName: string;
  committerEmail: string;
  committerTimestamp: number;
  subject: string;
  body: string;
  files: CommitFileDelta[];
}

export interface BlameLine {
  lineNumber: number;
  oid: string;
  shortOid: string;
  authorName: string;
  authorTimestamp: number;
  summary: string;
  content: string;
}

export interface ConflictChunk {
  index: number;
  startLine: number;
  endLine: number;
  oursLabel: string;
  theirsLabel: string;
  oursLines: string[];
  theirsLines: string[];
}

export interface ConflictFileDetails {
  filePath: string;
  baseContent: string | null;
  oursContent: string | null;
  theirsContent: string | null;
  workingContent: string;
  chunks: ConflictChunk[];
}

export type ConflictResolution =
  | { strategy: "ours" }
  | { strategy: "theirs" }
  | { strategy: "manual"; content: string };

export type ResetMode = "soft" | "mixed" | "hard";

export type RebaseTodoAction =
  | "pick"
  | "reword"
  | "squash"
  | "fixup"
  | "drop";

export interface RebaseStepInput {
  oid: string;
  action: RebaseTodoAction;
  newMessage: string | null;
}

export interface RebaseCommitEntry {
  oid: string;
  shortOid: string;
  subject: string;
  authorName: string;
  authorTimestamp: number;
}

export interface LfsFileItem {
  oid: string;
  downloaded: boolean;
  path: string;
  sizeLabel: string;
}

export interface LfsStatusPayload {
  installed: boolean;
  version: string | null;
  files: LfsFileItem[];
}

export interface ImageDiffPayload {
  filePath: string;
  mimeType: string;
  oldDataUrl: string | null;
  newDataUrl: string | null;
  oldSizeBytes: number;
  newSizeBytes: number;
}

export interface AppUpdateInfo {
  tag: string;
  version: string;
  releaseUrl: string;
  assetUrl: string | null;
  notes: string;
}

export interface RepoChangedEvent {
  repoPath: string;
  gitMetadataChanged: boolean;
  workingTreeChanged: boolean;
}

export interface ArgoCdAppSummary {
  name: string;
  project: string;
  namespace: string;
  syncStatus: string;
  healthStatus: string;
  repoUrl: string;
  targetRevision: string;
  operationPhase: string;
  operationFinishedAt: string;
}

export interface ArgoCdResourceStatus {
  group: string;
  kind: string;
  name: string;
  namespace: string;
  status: string;
  healthStatus: string;
  healthMessage: string;
}

export interface ArgoCdAppDetail {
  name: string;
  project: string;
  namespace: string;
  serverUrl: string;
  appUrl: string;
  syncStatus: string;
  healthStatus: string;
  healthMessage: string;
  operationPhase: string;
  operationMessage: string;
  operationStartedAt: string;
  operationFinishedAt: string;
  revision: string;
  targetRevision: string;
  images: string[];
  resources: ArgoCdResourceStatus[];
}

export interface ArgoCdCliTokenInfo {
  found: boolean;
  serverUrl: string;
  token: string;
}
