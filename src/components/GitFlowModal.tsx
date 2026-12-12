import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, GitMerge, Play, Settings2, Workflow, X } from "lucide-react";
import { gitApi } from "../lib/ipc";
import { SkeletonRows } from "./LoadingSkeleton";
import type { GitFlowConfig, GitFlowKind, RepositorySummary } from "../types/git";

const DEFAULT_CONFIG: GitFlowConfig = {
  initialized: false,
  mainBranch: "main",
  developBranch: "develop",
  featurePrefix: "feature/",
  releasePrefix: "release/",
  hotfixPrefix: "hotfix/",
  versionTagPrefix: "v",
};

export const GitFlowModal: React.FC<{
  repo: RepositorySummary;
  isBusy: boolean;
  onClose: () => void;
  onInit: (config: GitFlowConfig) => Promise<void>;
  onStart: (kind: GitFlowKind, name: string) => Promise<void>;
  onFinish: (
    kind: GitFlowKind,
    name: string,
    deleteBranch: boolean,
    tagMessage: string | null
  ) => Promise<void>;
}> = ({ repo, isBusy, onClose, onInit, onStart, onFinish }) => {
  const [config, setConfig] = useState<GitFlowConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"actions" | "config">("actions");

  const [startKind, setStartKind] = useState<GitFlowKind>("feature");
  const [startName, setStartName] = useState("");

  const [finishKind, setFinishKind] = useState<GitFlowKind>("feature");
  const [finishBranch, setFinishBranch] = useState("");
  const [deleteAfterFinish, setDeleteAfterFinish] = useState(true);
  const [tagMessage, setTagMessage] = useState("");

  const localBranches = useMemo(
    () => repo.branches.filter((b) => !b.isRemote).map((b) => b.name),
    [repo.branches]
  );

  const loadConfig = async () => {
    setLoading(true);
    try {
      const cfg = await gitApi.getGitFlowConfig(repo.rootPath);
      if (!cfg.initialized) {
        const hasMain = localBranches.includes("main");
        const hasMaster = localBranches.includes("master");
        setConfig({
          ...cfg,
          mainBranch: hasMain ? "main" : hasMaster ? "master" : repo.status.branch.head || "main",
        });
        setTab("config");
      } else {
        setConfig(cfg);
        setTab("actions");
      }
    } catch {
      setConfig(DEFAULT_CONFIG);
      setTab("config");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfig();
  }, [repo.rootPath]);

  // Auto-detect if current branch is an active feature/release/hotfix branch
  useEffect(() => {
    if (!config.initialized) return;
    const head = repo.status.branch.head;
    if (config.featurePrefix && head.startsWith(config.featurePrefix)) {
      setFinishKind("feature");
      setFinishBranch(head);
    } else if (config.releasePrefix && head.startsWith(config.releasePrefix)) {
      setFinishKind("release");
      setFinishBranch(head);
    } else if (config.hotfixPrefix && head.startsWith(config.hotfixPrefix)) {
      setFinishKind("hotfix");
      setFinishBranch(head);
    }
  }, [config, repo.status.branch.head]);

  const finishCandidates = useMemo(() => {
    const prefix =
      finishKind === "feature"
        ? config.featurePrefix
        : finishKind === "release"
        ? config.releasePrefix
        : config.hotfixPrefix;
    return localBranches.filter((b) => prefix && b.startsWith(prefix));
  }, [localBranches, finishKind, config]);

  useEffect(() => {
    if (finishCandidates.length > 0 && !finishCandidates.includes(finishBranch)) {
      setFinishBranch(finishCandidates[0]);
    } else if (finishCandidates.length === 0) {
      setFinishBranch("");
    }
  }, [finishCandidates, finishBranch]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 620 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Workflow size={15} color="var(--accent)" />
            <span>Git Flow — {repo.name}</span>
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {config.initialized && (
              <div className="segmented-control">
                <button
                  type="button"
                  className={`segmented-btn ${tab === "actions" ? "active" : ""}`}
                  onClick={() => setTab("actions")}
                >
                  <Play size={11} />
                  <span>Workflows</span>
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${tab === "config" ? "active" : ""}`}
                  onClick={() => setTab("config")}
                >
                  <Settings2 size={11} />
                  <span>Config</span>
                </button>
              </div>
            )}
            <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
              <X size={14} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {loading ? (
            <SkeletonRows count={4} compact />
          ) : tab === "config" || !config.initialized ? (
            <>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                {config.initialized
                  ? "Update local Git Flow branch names and prefixes stored in .git/config."
                  : "Initialize native Git Flow for this repository (no external git-flow CLI required). This will create the develop branch if it does not exist."}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label className="form-label">
                  <span>Production / Main Branch</span>
                  <input
                    type="text"
                    className="input-field"
                    value={config.mainBranch}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, mainBranch: e.target.value }))
                    }
                  />
                </label>
                <label className="form-label">
                  <span>Development Branch</span>
                  <input
                    type="text"
                    className="input-field"
                    value={config.developBranch}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, developBranch: e.target.value }))
                    }
                  />
                </label>
                <label className="form-label">
                  <span>Feature Prefix</span>
                  <input
                    type="text"
                    className="input-field"
                    value={config.featurePrefix}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, featurePrefix: e.target.value }))
                    }
                  />
                </label>
                <label className="form-label">
                  <span>Release Prefix</span>
                  <input
                    type="text"
                    className="input-field"
                    value={config.releasePrefix}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, releasePrefix: e.target.value }))
                    }
                  />
                </label>
                <label className="form-label">
                  <span>Hotfix Prefix</span>
                  <input
                    type="text"
                    className="input-field"
                    value={config.hotfixPrefix}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, hotfixPrefix: e.target.value }))
                    }
                  />
                </label>
                <label className="form-label">
                  <span>Version Tag Prefix</span>
                  <input
                    type="text"
                    className="input-field"
                    value={config.versionTagPrefix}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, versionTagPrefix: e.target.value }))
                    }
                  />
                </label>
              </div>
            </>
          ) : (
            <>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "7px 10px",
                  borderRadius: 6,
                  background: "var(--bg-app)",
                  border: "1px solid var(--border)",
                  fontSize: 11.5,
                }}
              >
                <span>
                  Main: <strong>{config.mainBranch}</strong> · Develop:{" "}
                  <strong>{config.developBranch}</strong>
                </span>
                <span className="env-pill">HEAD: {repo.status.branch.head}</span>
              </div>

              {/* START SECTION */}
              <div
                style={{
                  padding: 11,
                  borderRadius: 7,
                  border: "1px solid var(--border)",
                  background: "var(--bg-app)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 9,
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 12.5, display: "flex", alignItems: "center", gap: 6 }}>
                  <Play size={12} color="var(--green)" />
                  <span>Start New Flow Branch</span>
                </div>

                <div style={{ display: "flex", gap: 6 }}>
                  <select
                    className="input-field"
                    style={{ width: 120 }}
                    value={startKind}
                    onChange={(e) => setStartKind(e.target.value as GitFlowKind)}
                  >
                    <option value="feature">Feature</option>
                    <option value="release">Release</option>
                    <option value="hotfix">Hotfix</option>
                  </select>
                  <input
                    type="text"
                    className="input-field"
                    style={{ flex: 1 }}
                    placeholder={
                      startKind === "feature"
                        ? "login-oauth (creates feature/login-oauth from develop)"
                        : startKind === "release"
                        ? "1.2.0 (creates release/1.2.0 from develop)"
                        : "1.1.1 (creates hotfix/1.1.1 from main)"
                    }
                    value={startName}
                    onChange={(e) => setStartName(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isBusy || !startName.trim()}
                    onClick={async () => {
                      await onStart(startKind, startName.trim());
                      setStartName("");
                      onClose();
                    }}
                  >
                    Start
                  </button>
                </div>
              </div>

              {/* FINISH SECTION */}
              <div
                style={{
                  padding: 11,
                  borderRadius: 7,
                  border: "1px solid var(--border)",
                  background: "var(--bg-app)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 9,
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 12.5, display: "flex", alignItems: "center", gap: 6 }}>
                  <GitMerge size={12} color="var(--purple)" />
                  <span>Finish Active Flow Branch</span>
                </div>

                <div style={{ display: "flex", gap: 6 }}>
                  <select
                    className="input-field"
                    style={{ width: 120 }}
                    value={finishKind}
                    onChange={(e) => setFinishKind(e.target.value as GitFlowKind)}
                  >
                    <option value="feature">Feature</option>
                    <option value="release">Release</option>
                    <option value="hotfix">Hotfix</option>
                  </select>
                  <select
                    className="input-field"
                    style={{ flex: 1 }}
                    value={finishBranch}
                    onChange={(e) => setFinishBranch(e.target.value)}
                  >
                    {finishCandidates.length === 0 ? (
                      <option value="">No active {finishKind} branches</option>
                    ) : (
                      finishCandidates.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))
                    )}
                  </select>
                  <button
                    type="button"
                    className="btn btn-success"
                    disabled={isBusy || !finishBranch}
                    onClick={async () => {
                      await onFinish(
                        finishKind,
                        finishBranch,
                        deleteAfterFinish,
                        finishKind === "feature" ? null : tagMessage.trim() || null
                      );
                      onClose();
                    }}
                  >
                    <CheckCircle2 size={12} />
                    <span>Finish</span>
                  </button>
                </div>

                {finishKind !== "feature" && (
                  <label className="form-label">
                    <span>Release / Hotfix Tag Message (optional)</span>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="Release notes or summary…"
                      value={tagMessage}
                      onChange={(e) => setTagMessage(e.target.value)}
                    />
                  </label>
                )}

                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 11.5 }}>
                  <input
                    type="checkbox"
                    checked={deleteAfterFinish}
                    onChange={(e) => setDeleteAfterFinish(e.target.checked)}
                  />
                  <span>
                    Delete branch after merging (
                    {finishKind === "feature"
                      ? `merges into ${config.developBranch}`
                      : `merges into ${config.mainBranch} + creates tag + back-merges into ${config.developBranch}`}
                    )
                  </span>
                </label>
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          {(tab === "config" || !config.initialized) && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isBusy || !config.mainBranch.trim() || !config.developBranch.trim()}
              onClick={async () => {
                await onInit(config);
                await loadConfig();
              }}
            >
              {config.initialized ? "Save Git Flow Config" : "Initialize Git Flow"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
