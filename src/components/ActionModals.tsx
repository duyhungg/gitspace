import React, { useEffect, useState } from "react";
import { Command, FolderOpen, Plus, StickyNote, Trash2, X } from "lucide-react";
import { gitApi } from "../lib/ipc";
import type { GitIdentity, RepositorySummary } from "../types/git";

// ============================================================================
// 1. Clone / Initialize Repository Modal
// ============================================================================

export const CloneOrInitModal: React.FC<{
  isBusy: boolean;
  onClose: () => void;
  onClone: (url: string, destination: string) => void;
  onInit: (path: string, defaultBranch: string) => void;
}> = ({ isBusy, onClose, onClone, onInit }) => {
  const [mode, setMode] = useState<"clone" | "init">("clone");
  const [url, setUrl] = useState("");
  const [dirPath, setDirPath] = useState("");
  const [defaultBranch, setDefaultBranch] = useState("main");

  const handleBrowse = async () => {
    const picked = await gitApi.pickDirectory(
      mode === "clone" ? "Select Destination Parent Folder" : "Select Folder to Initialize"
    );
    if (!picked) return;
    if (mode === "clone" && url.trim()) {
      const repoName =
        url
          .trim()
          .replace(/\.git$/i, "")
          .split(/[/:]/)
          .pop() || "cloned-repo";
      setDirPath(`${picked}/${repoName}`);
    } else {
      setDirPath(picked);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="segmented-control">
            <button
              type="button"
              className={`segmented-btn ${mode === "clone" ? "active" : ""}`}
              onClick={() => setMode("clone")}
            >
              Clone Remote Repository
            </button>
            <button
              type="button"
              className={`segmented-btn ${mode === "init" ? "active" : ""}`}
              onClick={() => setMode("init")}
            >
              Initialize New Repo
            </button>
          </div>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          {mode === "clone" && (
            <label className="form-label">
              <span>Remote URL (HTTPS or SSH)</span>
              <input
                type="text"
                className="input-field"
                placeholder="https://github.com/owner/repo.git or git@github.com:owner/repo.git"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                autoFocus
              />
            </label>
          )}

          <label className="form-label">
            <span>{mode === "clone" ? "Destination Path" : "Local Directory Path"}</span>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                type="text"
                className="input-field"
                style={{ flex: 1 }}
                placeholder="/Users/you/Projects/my-repo"
                value={dirPath}
                onChange={(e) => setDirPath(e.target.value)}
              />
              <button type="button" className="btn" onClick={() => void handleBrowse()}>
                <FolderOpen size={13} />
                <span>Browse…</span>
              </button>
            </div>
          </label>

          {mode === "init" && (
            <label className="form-label">
              <span>Initial Default Branch</span>
              <input
                type="text"
                className="input-field"
                value={defaultBranch}
                onChange={(e) => setDefaultBranch(e.target.value)}
              />
            </label>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          {mode === "clone" ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isBusy || !url.trim() || !dirPath.trim()}
              onClick={() => onClone(url.trim(), dirPath.trim())}
            >
              {isBusy ? "Cloning…" : "Clone Repository"}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isBusy || !dirPath.trim()}
              onClick={() => onInit(dirPath.trim(), defaultBranch.trim() || "main")}
            >
              Create Repository
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. Create Branch Modal
// ============================================================================

export const CreateBranchModal: React.FC<{
  initialStartPoint: string | null;
  currentBranch: string;
  isBusy: boolean;
  onClose: () => void;
  onCreate: (
    name: string,
    startPoint: string | null,
    checkout: boolean,
    note: string | null
  ) => void;
}> = ({ initialStartPoint, currentBranch, isBusy, onClose, onCreate }) => {
  const [name, setName] = useState("");
  const [startPoint, setStartPoint] = useState(initialStartPoint ?? "");
  const [checkout, setCheckout] = useState(true);
  const [note, setNote] = useState("");

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>Create New Branch</span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="modal-body">
          <label className="form-label">
            <span>Branch Name (supports folder prefixes e.g. feature/auth)</span>
            <input
              type="text"
              className="input-field"
              placeholder="feature/my-branch"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </label>
          <label className="form-label">
            <span>Base Ref / Commit (leave empty for current: {currentBranch})</span>
            <input
              type="text"
              className="input-field"
              placeholder={currentBranch || "HEAD"}
              value={startPoint}
              onChange={(e) => setStartPoint(e.target.value)}
            />
          </label>
          <label className="form-label">
            <span>Branch Note (optional — what you plan to do or changed)</span>
            <textarea
              className="commit-textarea"
              style={{ minHeight: 76, fontFamily: "var(--font-sans)", lineHeight: 1.45 }}
              placeholder={"- Implement login UI\n- Fix dark/light theme contrast"}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={checkout}
              onChange={(e) => setCheckout(e.target.checked)}
            />
            <span>Checkout new branch immediately</span>
          </label>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isBusy || !name.trim()}
            onClick={() =>
              onCreate(
                name.trim(),
                startPoint.trim() || null,
                checkout,
                note.trim() || null
              )
            }
          >
            Create Branch
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2b. Branch Note Modal (git config branch.<name>.description)
// ============================================================================

export const BranchNoteModal: React.FC<{
  branchName: string;
  initialNote: string | null;
  isBusy: boolean;
  onClose: () => void;
  onSave: (branchName: string, note: string | null) => void;
}> = ({ branchName, initialNote, isBusy, onClose, onSave }) => {
  const [note, setNote] = useState(initialNote ?? "");

  const appendPrefix = (prefix: string) => {
    setNote((prev) => {
      if (!prev.trim()) return prefix;
      return prev.endsWith("\n") ? `${prev}${prefix}` : `${prev}\n${prefix}`;
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0 }}>
            <StickyNote size={14} color="var(--amber)" style={{ flexShrink: 0 }} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              Branch Note — {branchName}
            </span>
          </span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="modal-body">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
              Document what was done on this branch (stored in local Git config):
            </span>
            <div className="conventional-chips">
              <button
                type="button"
                className="chip"
                onClick={() => appendPrefix("- [x] ")}
              >
                + Done
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => appendPrefix("- [ ] ")}
              >
                + Todo
              </button>
            </div>
          </div>

          <textarea
            className="commit-textarea"
            style={{
              minHeight: 160,
              fontFamily: "var(--font-sans)",
              fontSize: 12.5,
              lineHeight: 1.5,
            }}
            placeholder={"Write notes about changes, tasks completed, or reminders for this branch…\n\nExample:\n- [x] Fix light mode modal footer\n- [x] Add branch notes support"}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !isBusy) {
                e.preventDefault();
                onSave(branchName, note.trim() || null);
              }
            }}
            autoFocus
          />
          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
            Tip: Press ⌘Enter / Ctrl+Enter to save. Saved locally to{" "}
            <code>branch.{branchName}.description</code>.
          </div>
        </div>
        <div className="modal-footer" style={{ justifyContent: "space-between" }}>
          <div>
            {initialNote && (
              <button
                type="button"
                className="btn btn-danger"
                disabled={isBusy}
                onClick={() => onSave(branchName, null)}
              >
                Clear Note
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={isBusy}
              onClick={() => onSave(branchName, note.trim() || null)}
            >
              Save Note
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 3. Create Tag Modal
// ============================================================================

export const CreateTagModal: React.FC<{
  initialTargetOid: string | null;
  isBusy: boolean;
  onClose: () => void;
  onCreate: (name: string, targetOid: string | null, message: string | null) => void;
}> = ({ initialTargetOid, isBusy, onClose, onCreate }) => {
  const [name, setName] = useState("");
  const [target, setTarget] = useState(initialTargetOid ?? "");
  const [message, setMessage] = useState("");

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>Create Tag</span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="modal-body">
          <label className="form-label">
            <span>Tag Name</span>
            <input
              type="text"
              className="input-field"
              placeholder="v1.0.0"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </label>
          <label className="form-label">
            <span>Target Commit / Ref (leave empty for HEAD)</span>
            <input
              type="text"
              className="input-field"
              placeholder="HEAD"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
          </label>
          <label className="form-label">
            <span>Annotation Message (optional — creates annotated tag when filled)</span>
            <input
              type="text"
              className="input-field"
              placeholder="Release v1.0.0"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </label>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isBusy || !name.trim()}
            onClick={() =>
              onCreate(
                name.trim(),
                target.trim() || null,
                message.trim() || null
              )
            }
          >
            Create Tag
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 4. Create Stash Modal
// ============================================================================

export const CreateStashModal: React.FC<{
  isBusy: boolean;
  onClose: () => void;
  onCreate: (message: string | null, includeUntracked: boolean, keepIndex: boolean) => void;
}> = ({ isBusy, onClose, onCreate }) => {
  const [message, setMessage] = useState("");
  const [includeUntracked, setIncludeUntracked] = useState(true);
  const [keepIndex, setKeepIndex] = useState(false);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>Stash Changes</span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="modal-body">
          <label className="form-label">
            <span>Stash Description (optional)</span>
            <input
              type="text"
              className="input-field"
              placeholder="WIP: refactoring auth middleware"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              autoFocus
            />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={includeUntracked}
              onChange={(e) => setIncludeUntracked(e.target.checked)}
            />
            <span>Include untracked files (-u)</span>
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={keepIndex}
              onChange={(e) => setKeepIndex(e.target.checked)}
            />
            <span>Keep staged changes in index (--keep-index)</span>
          </label>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isBusy}
            onClick={() =>
              onCreate(message.trim() || null, includeUntracked, keepIndex)
            }
          >
            Stash Changes
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 5. Pull & Push Options Modals
// ============================================================================

export const PullModal: React.FC<{
  repo: RepositorySummary;
  isBusy: boolean;
  onClose: () => void;
  onPull: (remote: string | null, branch: string | null, rebase: boolean) => void;
}> = ({ repo, isBusy, onClose, onPull }) => {
  const defaultRemote = repo.remotes[0]?.name ?? "origin";
  const [remote, setRemote] = useState(defaultRemote);
  const [branch, setBranch] = useState(repo.status.branch.head || "main");
  const [rebase, setRebase] = useState(false);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>Pull from Remote</span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="modal-body">
          <label className="form-label">
            <span>Remote</span>
            <select
              className="input-field"
              value={remote}
              onChange={(e) => setRemote(e.target.value)}
            >
              {repo.remotes.map((r) => (
                <option key={r.name} value={r.name}>
                  {r.name} ({r.fetchUrl})
                </option>
              ))}
              {repo.remotes.length === 0 && <option value="origin">origin</option>}
            </select>
          </label>
          <label className="form-label">
            <span>Remote Branch</span>
            <input
              type="text"
              className="input-field"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
            />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={rebase}
              onChange={(e) => setRebase(e.target.checked)}
            />
            <span>Rebase local commits instead of creating a merge commit (--rebase)</span>
          </label>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isBusy}
            onClick={() =>
              onPull(remote.trim() || null, branch.trim() || null, rebase)
            }
          >
            {isBusy ? "Pulling…" : "Pull"}
          </button>
        </div>
      </div>
    </div>
  );
};

export const PushModal: React.FC<{
  repo: RepositorySummary;
  isBusy: boolean;
  onClose: () => void;
  onPush: (
    remote: string | null,
    branch: string | null,
    setUpstream: boolean,
    forceWithLease: boolean,
    pushTags: boolean
  ) => void;
}> = ({ repo, isBusy, onClose, onPush }) => {
  const defaultRemote = repo.remotes[0]?.name ?? "origin";
  const [remote, setRemote] = useState(defaultRemote);
  const [branch, setBranch] = useState(repo.status.branch.head || "main");
  const [setUpstream, setSetUpstream] = useState(!repo.status.branch.upstream);
  const [forceWithLease, setForceWithLease] = useState(false);
  const [pushTags, setPushTags] = useState(false);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>Push to Remote</span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="modal-body">
          <label className="form-label">
            <span>Destination Remote</span>
            <select
              className="input-field"
              value={remote}
              onChange={(e) => setRemote(e.target.value)}
            >
              {repo.remotes.map((r) => (
                <option key={r.name} value={r.name}>
                  {r.name} ({r.pushUrl})
                </option>
              ))}
              {repo.remotes.length === 0 && <option value="origin">origin</option>}
            </select>
          </label>
          <label className="form-label">
            <span>Branch</span>
            <input
              type="text"
              className="input-field"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
            />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={setUpstream}
              onChange={(e) => setSetUpstream(e.target.checked)}
            />
            <span>Track upstream branch (-u / --set-upstream)</span>
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={pushTags}
              onChange={(e) => setPushTags(e.target.checked)}
            />
            <span>Push all tags (--tags)</span>
          </label>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              cursor: "pointer",
              color: forceWithLease ? "var(--red)" : undefined,
            }}
          >
            <input
              type="checkbox"
              checked={forceWithLease}
              onChange={(e) => setForceWithLease(e.target.checked)}
            />
            <span>Safe Force Push (--force-with-lease)</span>
          </label>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isBusy}
            onClick={() =>
              onPush(
                remote.trim() || null,
                branch.trim() || null,
                setUpstream,
                forceWithLease,
                pushTags
              )
            }
          >
            {isBusy ? "Pushing…" : "Push"}
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 6. Repository Settings Modal (Remotes + Git User Identity)
// ============================================================================

export const RepoSettingsModal: React.FC<{
  repo: RepositorySummary;
  isBusy: boolean;
  onClose: () => void;
  onAddRemote: (name: string, url: string) => Promise<void>;
  onRemoveRemote: (name: string) => Promise<void>;
  onSaveIdentity: (name: string, email: string, global: boolean) => Promise<void>;
}> = ({ repo, isBusy, onClose, onAddRemote, onRemoveRemote, onSaveIdentity }) => {
  const [identity, setIdentity] = useState<GitIdentity>({
    userName: "",
    userEmail: "",
  });
  const [applyGlobal, setApplyGlobal] = useState(false);
  const [newRemoteName, setNewRemoteName] = useState("origin");
  const [newRemoteUrl, setNewRemoteUrl] = useState("");

  useEffect(() => {
    void gitApi.getGitIdentity(repo.rootPath).then(setIdentity).catch(() => {});
  }, [repo.rootPath]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>Repository Settings — {repo.name}</span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ fontWeight: 600, fontSize: 12.5 }}>Remotes</div>
          {repo.remotes.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: 11.5 }}>
              No remotes configured for this repository.
            </div>
          ) : (
            repo.remotes.map((r) => (
              <div
                key={r.name}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "6px 8px",
                  borderRadius: 6,
                  background: "var(--bg-app)",
                  border: "1px solid var(--border)",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{r.name}</div>
                  <div
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: 11,
                      color: "var(--text-secondary)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {r.fetchUrl}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-xs btn-danger btn-icon"
                  disabled={isBusy}
                  onClick={() => void onRemoveRemote(r.name)}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            ))
          )}

          <div style={{ display: "flex", gap: 6 }}>
            <input
              type="text"
              className="input-field"
              style={{ width: 95 }}
              placeholder="origin"
              value={newRemoteName}
              onChange={(e) => setNewRemoteName(e.target.value)}
            />
            <input
              type="text"
              className="input-field"
              style={{ flex: 1 }}
              placeholder="https://github.com/owner/repo.git"
              value={newRemoteUrl}
              onChange={(e) => setNewRemoteUrl(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              disabled={isBusy || !newRemoteName.trim() || !newRemoteUrl.trim()}
              onClick={async () => {
                await onAddRemote(newRemoteName.trim(), newRemoteUrl.trim());
                setNewRemoteUrl("");
              }}
            >
              <Plus size={12} />
              <span>Add</span>
            </button>
          </div>

          <hr style={{ border: "none", borderTop: "1px solid var(--border)", margin: "6px 0" }} />

          <div style={{ fontWeight: 600, fontSize: 12.5 }}>
            Commit Author Identity (git config)
          </div>
          <label className="form-label">
            <span>user.name</span>
            <input
              type="text"
              className="input-field"
              value={identity.userName}
              onChange={(e) =>
                setIdentity((p) => ({ ...p, userName: e.target.value }))
              }
            />
          </label>
          <label className="form-label">
            <span>user.email</span>
            <input
              type="text"
              className="input-field"
              value={identity.userEmail}
              onChange={(e) =>
                setIdentity((p) => ({ ...p, userEmail: e.target.value }))
              }
            />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={applyGlobal}
              onChange={(e) => setApplyGlobal(e.target.checked)}
            />
            <span>Save globally (--global) instead of repository-local</span>
          </label>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isBusy || !identity.userName.trim() || !identity.userEmail.trim()}
            onClick={() =>
              void onSaveIdentity(
                identity.userName,
                identity.userEmail,
                applyGlobal
              )
            }
          >
            Save Identity
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 7. SmartGit Quick Command Palette (⌘K / Ctrl+K)
// ============================================================================

export interface PaletteAction {
  id: string;
  label: string;
  shortcut?: string;
  run: () => void;
}

export const CommandPaletteModal: React.FC<{
  actions: PaletteAction[];
  onClose: () => void;
}> = ({ actions, onClose }) => {
  const [query, setQuery] = useState("");
  const filtered = actions.filter((a) =>
    a.label.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <Command size={14} color="var(--accent)" />
            <span>Quick Command Palette</span>
          </span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="modal-body">
          <input
            type="text"
            className="input-field"
            placeholder="Type a Git command or view action…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && filtered[0]) {
                filtered[0].run();
                onClose();
              } else if (e.key === "Escape") {
                onClose();
              }
            }}
            autoFocus
          />

          <div style={{ maxHeight: 300, overflowY: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
            {filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                className="sidebar-item"
                onClick={() => {
                  item.run();
                  onClose();
                }}
              >
                <span>{item.label}</span>
                {item.shortcut && (
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, opacity: 0.6 }}>
                    {item.shortcut}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
