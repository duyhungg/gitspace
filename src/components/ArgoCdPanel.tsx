import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  Box,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  GitBranch,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Server,
  Settings,
  ShieldAlert,
  Terminal,
  Trash2,
  User,
  X,
} from "lucide-react";
import { usePreferences } from "../lib/i18n";
import { gitApi } from "../lib/ipc";
import type { ArgoCdAppDetail, ArgoCdAppSummary } from "../types/git";

export interface ArgoCdServerProfile {
  id: string;
  name: string;
  serverUrl: string;
  insecure: boolean;
}

export interface ArgoCdBranchMapping {
  branch: string;
  serverId: string;
  appName: string;
}

export interface ArgoCdRepoConfig {
  servers: ArgoCdServerProfile[];
  autoRefreshOnCiSuccess: boolean;
  branchMappings: ArgoCdBranchMapping[];
}

export interface ResolvedArgoTarget {
  server: ArgoCdServerProfile;
  appName: string;
  token: string;
}

const DEFAULT_ARGOCD_CONFIG: ArgoCdRepoConfig = {
  servers: [],
  autoRefreshOnCiSuccess: true,
  branchMappings: [],
};

function repoConfigKey(repoPath: string): string {
  return `gitspace.argocd.repo.${repoPath}`;
}

export function hostKeyFromUrl(serverUrl: string): string {
  return serverUrl
    .trim()
    .replace(/^https?:\/\//i, "")
    .split("/")[0]
    .replace(/:443$/, "")
    .toLowerCase();
}

export function loadArgoCdToken(serverUrl: string): string {
  const host = hostKeyFromUrl(serverUrl);
  if (!host) return "";
  try {
    return localStorage.getItem(`gitspace.argocd.token.${host}`) ?? "";
  } catch {
    return "";
  }
}

export function saveArgoCdToken(serverUrl: string, token: string): void {
  const host = hostKeyFromUrl(serverUrl);
  if (!host) return;
  try {
    const trimmed = token.trim();
    if (trimmed) {
      localStorage.setItem(`gitspace.argocd.token.${host}`, trimmed);
    } else {
      localStorage.removeItem(`gitspace.argocd.token.${host}`);
    }
  } catch {
    // ignore
  }
}

/**
 * Load per-repo Argo CD config, automatically migrating legacy single-server
 * configs into the multi-server `servers[]` schema.
 */
export function loadArgoCdConfig(repoPath: string): ArgoCdRepoConfig {
  try {
    const raw = localStorage.getItem(repoConfigKey(repoPath));
    if (!raw) return DEFAULT_ARGOCD_CONFIG;
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    // New multi-server schema
    if (Array.isArray(parsed.servers)) {
      const servers: ArgoCdServerProfile[] = parsed.servers
        .filter(
          (s): s is ArgoCdServerProfile =>
            typeof s?.id === "string" && typeof s?.serverUrl === "string"
        )
        .map((s) => ({
          id: s.id,
          name: typeof s.name === "string" && s.name.trim() ? s.name : hostKeyFromUrl(s.serverUrl) || "Argo CD",
          serverUrl: s.serverUrl,
          insecure: Boolean(s.insecure),
        }));

      const fallbackServerId = servers[0]?.id ?? "";
      const branchMappings: ArgoCdBranchMapping[] = Array.isArray(parsed.branchMappings)
        ? parsed.branchMappings
            .filter(
              (m): m is Partial<ArgoCdBranchMapping> =>
                typeof m?.branch === "string" && typeof m?.appName === "string"
            )
            .map((m) => ({
              branch: m.branch ?? "",
              serverId:
                typeof m.serverId === "string" && m.serverId
                  ? m.serverId
                  : fallbackServerId,
              appName: m.appName ?? "",
            }))
        : [];

      return {
        servers,
        autoRefreshOnCiSuccess: parsed.autoRefreshOnCiSuccess !== false,
        branchMappings,
      };
    }

    // Legacy single-server migration
    const legacyUrl =
      typeof parsed.serverUrl === "string" ? parsed.serverUrl.trim() : "";
    const servers: ArgoCdServerProfile[] = legacyUrl
      ? [
          {
            id: "srv-default",
            name: "Default",
            serverUrl: legacyUrl,
            insecure: Boolean(parsed.insecure),
          },
        ]
      : [];
    const branchMappings: ArgoCdBranchMapping[] = Array.isArray(parsed.branchMappings)
      ? parsed.branchMappings
          .filter(
            (m): m is { branch: string; appName: string } =>
              typeof m?.branch === "string" && typeof m?.appName === "string"
          )
          .map((m) => ({
            branch: m.branch,
            serverId: "srv-default",
            appName: m.appName,
          }))
      : [];

    return {
      servers,
      autoRefreshOnCiSuccess: parsed.autoRefreshOnCiSuccess !== false,
      branchMappings,
    };
  } catch {
    return DEFAULT_ARGOCD_CONFIG;
  }
}

export function saveArgoCdConfig(
  repoPath: string,
  config: ArgoCdRepoConfig
): void {
  try {
    localStorage.setItem(repoConfigKey(repoPath), JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

/**
 * Resolve which Argo CD Server + Application + Token corresponds to a Git branch.
 * Supports exact branch match, prefix wildcard (`release/*`), and `*` fallback.
 */
export function resolveArgoTargetForBranch(
  config: ArgoCdRepoConfig,
  branch: string | null | undefined
): ResolvedArgoTarget | null {
  if (config.servers.length === 0 || config.branchMappings.length === 0) {
    return null;
  }
  const cleanBranch = (branch ?? "").trim();

  let matched: ArgoCdBranchMapping | undefined;
  if (cleanBranch) {
    matched = config.branchMappings.find(
      (m) => m.branch.trim() === cleanBranch && m.appName.trim().length > 0
    );
    if (!matched) {
      matched = config.branchMappings.find((m) => {
        const pat = m.branch.trim();
        if (!pat.endsWith("*") || pat === "*") return false;
        const prefix = pat.slice(0, -1);
        return cleanBranch.startsWith(prefix) && m.appName.trim().length > 0;
      });
    }
  }
  if (!matched) {
    matched = config.branchMappings.find(
      (m) => m.branch.trim() === "*" && m.appName.trim().length > 0
    );
  }
  if (!matched) return null;

  const server =
    config.servers.find((s) => s.id === matched.serverId) ?? config.servers[0];
  if (!server || !server.serverUrl.trim()) return null;

  return {
    server,
    appName: matched.appName.trim(),
    token: loadArgoCdToken(server.serverUrl),
  };
}

export function isArgoAppInProgress(app: ArgoCdAppDetail | null): boolean {
  if (!app) return false;
  const h = app.healthStatus.toLowerCase();
  const s = app.syncStatus.toLowerCase();
  const op = app.operationPhase.toLowerCase();
  return h === "progressing" || op === "running" || s === "outofsync";
}

export function formatArgoTimeAgo(
  iso: string | null | undefined,
  isVi: boolean
): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) {
    return isVi ? "vừa xong" : "just now";
  }
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) {
    return isVi ? `${mins} phút trước` : `${mins}m ago`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    const remMins = mins % 60;
    if (hours < 3 && remMins > 0) {
      return isVi ? `${hours}g ${remMins}p trước` : `${hours}h ${remMins}m ago`;
    }
    return isVi ? `${hours} giờ trước` : `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  return isVi ? `${days} ngày trước` : `${days}d ago`;
}

export function argoHealthColor(health: string): string {
  switch (health.toLowerCase()) {
    case "healthy":
      return "var(--green)";
    case "progressing":
      return "var(--accent)";
    case "degraded":
      return "var(--red)";
    case "suspended":
    case "missing":
      return "var(--amber)";
    default:
      return "var(--text-muted)";
  }
}

export function argoSyncColor(sync: string): string {
  switch (sync.toLowerCase()) {
    case "synced":
      return "var(--green)";
    case "outofsync":
      return "var(--amber)";
    default:
      return "var(--text-muted)";
  }
}

export function ArgoHealthIcon({
  health,
  size = 13,
}: {
  health: string;
  size?: number;
}) {
  switch (health.toLowerCase()) {
    case "healthy":
      return <CheckCircle2 size={size} color="var(--green)" />;
    case "progressing":
      return <Loader2 size={size} color="var(--accent)" className="spin" />;
    case "degraded":
      return <AlertCircle size={size} color="var(--red)" />;
    default:
      return <Clock size={size} color="var(--amber)" />;
  }
}

// ============================================================================
// Multi-Server Argo CD Configuration Modal (Dev, Staging, Live + Branch Map)
// ============================================================================

interface ArgoCdConfigModalProps {
  repoPath: string;
  localBranches: string[];
  initialConfig: ArgoCdRepoConfig;
  onClose: () => void;
  onSaved: (config: ArgoCdRepoConfig) => void;
}

export const ArgoCdConfigModal: React.FC<ArgoCdConfigModalProps> = ({
  repoPath,
  localBranches,
  initialConfig,
  onClose,
  onSaved,
}) => {
  const { language } = usePreferences();
  const isVi = language === "vi";

  const [servers, setServers] = useState<ArgoCdServerProfile[]>(() =>
    initialConfig.servers.length > 0
      ? initialConfig.servers
      : [
          {
            id: `srv-${Date.now()}`,
            name: "Dev",
            serverUrl: "",
            insecure: false,
          },
        ]
  );

  const [activeServerId, setActiveServerId] = useState<string>(
    () => initialConfig.servers[0]?.id ?? servers[0]?.id ?? ""
  );

  const [tokensByServerId, setTokensByServerId] = useState<Record<string, string>>(
    () => {
      const map: Record<string, string> = {};
      for (const s of initialConfig.servers) {
        map[s.id] = loadArgoCdToken(s.serverUrl);
      }
      return map;
    }
  );

  const [autoRefreshOnCiSuccess, setAutoRefreshOnCiSuccess] = useState(
    initialConfig.autoRefreshOnCiSuccess
  );
  const [authTab, setAuthTab] = useState<"userpass" | "sso" | "token">("userpass");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authMsg, setAuthMsg] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const [mappings, setMappings] = useState<ArgoCdBranchMapping[]>(() =>
    initialConfig.branchMappings.length > 0
      ? initialConfig.branchMappings
      : [
          {
            branch: localBranches[0] || "development",
            serverId: initialConfig.servers[0]?.id ?? servers[0]?.id ?? "",
            appName: "",
          },
        ]
  );

  const [appsByServerId, setAppsByServerId] = useState<
    Record<string, ArgoCdAppSummary[]>
  >({});
  const [loadingApps, setLoadingApps] = useState(false);

  const activeServer =
    servers.find((s) => s.id === activeServerId) ?? servers[0];
  const activeToken = activeServer ? tokensByServerId[activeServer.id] ?? "" : "";

  const updateActiveServer = (patch: Partial<ArgoCdServerProfile>) => {
    if (!activeServer) return;
    setServers((prev) =>
      prev.map((s) => (s.id === activeServer.id ? { ...s, ...patch } : s))
    );
  };

  const setActiveServerToken = (tok: string) => {
    if (!activeServer) return;
    setTokensByServerId((prev) => ({ ...prev, [activeServer.id]: tok }));
  };

  const handleAddServer = () => {
    const newId = `srv-${Date.now()}`;
    const defaultName = servers.length === 1 ? "Live" : `Server ${servers.length + 1}`;
    setServers((prev) => [
      ...prev,
      { id: newId, name: defaultName, serverUrl: "", insecure: false },
    ]);
    setActiveServerId(newId);
    setAuthMsg(null);
  };

  const handleRemoveServer = (id: string) => {
    if (servers.length <= 1) return;
    const remaining = servers.filter((s) => s.id !== id);
    setServers(remaining);
    if (activeServerId === id) {
      setActiveServerId(remaining[0].id);
    }
    setMappings((prev) =>
      prev.map((m) =>
        m.serverId === id ? { ...m, serverId: remaining[0].id } : m
      )
    );
  };

  const cleanHost =
    (activeServer && hostKeyFromUrl(activeServer.serverUrl)) ||
    "argocd.example.com";
  const ssoCliCommand = `argocd login ${cleanHost} --sso --grpc-web${
    activeServer?.insecure ? " --insecure" : ""
  }`;

  const handleUserPassLogin = async () => {
    if (!activeServer || !activeServer.serverUrl.trim() || !username.trim() || !password) {
      setAuthMsg({
        kind: "err",
        text: isVi
          ? "Vui lòng nhập Server URL, Username và Password."
          : "Please enter Server URL, Username, and Password.",
      });
      return;
    }
    setAuthBusy(true);
    setAuthMsg(null);
    try {
      const jwt = await gitApi.argocdLogin(
        activeServer.serverUrl.trim(),
        username.trim(),
        password,
        activeServer.insecure
      );
      setActiveServerToken(jwt);
      setPassword("");
      setAuthMsg({
        kind: "ok",
        text: isVi
          ? `Đăng nhập ${activeServer.name} thành công! Đã lấy JWT token.`
          : `Logged in to ${activeServer.name}! JWT token acquired.`,
      });
    } catch (err) {
      setAuthMsg({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDetectSsoCliToken = async () => {
    if (!activeServer) return;
    setAuthBusy(true);
    setAuthMsg(null);
    try {
      const detected = await gitApi.argocdDetectCliToken(
        activeServer.serverUrl.trim() || null
      );
      if (detected.found && detected.token) {
        setActiveServerToken(detected.token);
        if (!activeServer.serverUrl.trim() && detected.serverUrl) {
          updateActiveServer({ serverUrl: detected.serverUrl });
        }
        setAuthMsg({
          kind: "ok",
          text: isVi
            ? `Đã lấy SSO token cho ${activeServer.name} từ ~/.config/argocd/config (${detected.serverUrl}).`
            : `Imported SSO token for ${activeServer.name} (${detected.serverUrl}).`,
        });
      } else {
        setAuthMsg({
          kind: "err",
          text: isVi
            ? `Chưa thấy token cho ${cleanHost} trong ~/.config/argocd/config. Hãy chạy "${ssoCliCommand}" trong Terminal trước.`
            : `No token found for ${cleanHost} in ~/.config/argocd/config. Run "${ssoCliCommand}" in Terminal first.`,
        });
      }
    } catch (err) {
      setAuthMsg({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleFetchAppsForActiveServer = async () => {
    if (!activeServer || !activeServer.serverUrl.trim() || !activeToken.trim()) {
      setAuthMsg({
        kind: "err",
        text: isVi
          ? "Hãy nhập Server URL và đăng nhập (lấy token) cho server này trước."
          : "Enter Server URL and authenticate for this server first.",
      });
      return;
    }
    setLoadingApps(true);
    setAuthMsg(null);
    try {
      const list = await gitApi.argocdListApplications(
        activeServer.serverUrl.trim(),
        activeToken.trim(),
        activeServer.insecure
      );
      setAppsByServerId((prev) => ({ ...prev, [activeServer.id]: list }));
      setAuthMsg({
        kind: "ok",
        text: isVi
          ? `Đã tải ${list.length} App từ server ${activeServer.name}.`
          : `Loaded ${list.length} apps from ${activeServer.name}.`,
      });
    } catch (err) {
      setAuthMsg({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoadingApps(false);
    }
  };

  const handleSave = () => {
    const cleanServers = servers
      .map((s) => ({
        ...s,
        name: s.name.trim() || hostKeyFromUrl(s.serverUrl) || "Argo CD",
        serverUrl: s.serverUrl.trim(),
      }))
      .filter((s) => s.serverUrl.length > 0);

    for (const srv of cleanServers) {
      const tok = tokensByServerId[srv.id];
      if (typeof tok === "string") {
        saveArgoCdToken(srv.serverUrl, tok);
      }
    }

    const validIds = new Set(cleanServers.map((s) => s.id));
    const fallbackId = cleanServers[0]?.id ?? "";

    const cleanMappings = mappings
      .map((m) => ({
        branch: m.branch.trim(),
        serverId: validIds.has(m.serverId) ? m.serverId : fallbackId,
        appName: m.appName.trim(),
      }))
      .filter((m) => m.branch.length > 0 && m.appName.length > 0 && m.serverId);

    const nextConfig: ArgoCdRepoConfig = {
      servers: cleanServers,
      autoRefreshOnCiSuccess,
      branchMappings: cleanMappings,
    };
    saveArgoCdConfig(repoPath, nextConfig);
    onSaved(nextConfig);
    onClose();
  };

  const allSuggestedApps = useMemo(() => {
    const seen = new Set<string>();
    const out: ArgoCdAppSummary[] = [];
    for (const list of Object.values(appsByServerId)) {
      for (const app of list) {
        if (!seen.has(app.name)) {
          seen.add(app.name);
          out.push(app);
        }
      }
    }
    return out;
  }, [appsByServerId]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 680 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Rocket size={15} color="var(--accent)" />
            <span>
              {isVi
                ? "Cấu hình Argo CD (Hỗ trợ nhiều Server: Dev / Live)"
                : "Configure Argo CD (Multi-Server: Dev / Live)"}
            </span>
          </span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 12 }}>
          {/* Server Tabs Bar */}
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            {servers.map((srv) => {
              const isAct = activeServer?.id === srv.id;
              const hasTok = Boolean((tokensByServerId[srv.id] ?? "").trim());
              return (
                <div
                  key={srv.id}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "3px 8px",
                    borderRadius: 6,
                    cursor: "pointer",
                    fontSize: 12,
                    fontWeight: 600,
                    background: isAct ? "var(--bg-selected)" : "var(--bg-elevated)",
                    color: isAct ? "var(--text-selected)" : "var(--text-primary)",
                    border: `1px solid ${isAct ? "var(--accent)" : "var(--border)"}`,
                  }}
                  onClick={() => {
                    setActiveServerId(srv.id);
                    setAuthMsg(null);
                  }}
                >
                  <Server size={12} color={hasTok ? "var(--green)" : "var(--amber)"} />
                  <span>{srv.name || "Unnamed"}</span>
                  {servers.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-xs btn-icon"
                      style={{ width: 16, height: 16, padding: 0, border: "none", background: "transparent" }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveServer(srv.id);
                      }}
                      title={isVi ? "Xóa server này" : "Remove server"}
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              className="btn btn-xs"
              onClick={handleAddServer}
            >
              <Plus size={12} />
              <span>{isVi ? "Thêm Server (vd: Live)" : "Add Server"}</span>
            </button>
          </div>

          {/* Active Server Settings */}
          {activeServer && (
            <div
              style={{
                border: "1px solid var(--border)",
                borderRadius: 7,
                padding: 10,
                background: "var(--bg-elevated)",
                display: "flex",
                flexDirection: "column",
                gap: 9,
              }}
            >
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <label className="form-label" style={{ width: 140 }}>
                  <span>{isVi ? "Tên môi trường" : "Server Name"}</span>
                  <input
                    className="input"
                    type="text"
                    placeholder="Dev / Live"
                    value={activeServer.name}
                    onChange={(e) => updateActiveServer({ name: e.target.value })}
                  />
                </label>
                <label className="form-label" style={{ flex: 1, minWidth: 220 }}>
                  <span>Argo CD Server URL</span>
                  <input
                    className="input"
                    type="text"
                    placeholder="https://argocd-dev.longvan.vn"
                    value={activeServer.serverUrl}
                    onChange={(e) => {
                      const nextUrl = e.target.value;
                      updateActiveServer({ serverUrl: nextUrl });
                      if (!tokensByServerId[activeServer.id]) {
                        const existingTok = loadArgoCdToken(nextUrl);
                        if (existingTok) setActiveServerToken(existingTok);
                      }
                    }}
                  />
                </label>
              </div>

              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={activeServer.insecure}
                  onChange={(e) => updateActiveServer({ insecure: e.target.checked })}
                />
                <span>
                  {isVi
                    ? "Bỏ qua kiểm tra SSL (self-signed cert nội bộ)"
                    : "Skip TLS verify (internal self-signed cert)"}
                </span>
              </label>

              {/* Auth Tabs for Active Server */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 2 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>
                  {isVi
                    ? `Xác thực cho "${activeServer.name}"`
                    : `Authentication for "${activeServer.name}"`}
                </span>
                <div className="segmented-control">
                  <button
                    type="button"
                    className={authTab === "userpass" ? "active" : ""}
                    onClick={() => setAuthTab("userpass")}
                  >
                    <User size={11} />
                    <span>User / Pass</span>
                  </button>
                  <button
                    type="button"
                    className={authTab === "sso" ? "active" : ""}
                    onClick={() => setAuthTab("sso")}
                  >
                    <Terminal size={11} />
                    <span>SSO</span>
                  </button>
                  <button
                    type="button"
                    className={authTab === "token" ? "active" : ""}
                    onClick={() => setAuthTab("token")}
                  >
                    <KeyRound size={11} />
                    <span>Token</span>
                  </button>
                </div>
              </div>

              {authTab === "userpass" && (
                <div style={{ display: "flex", gap: 6, alignItems: "flex-end", flexWrap: "wrap" }}>
                  <label className="form-label" style={{ flex: 1, minWidth: 130 }}>
                    <span>Username</span>
                    <input
                      className="input"
                      type="text"
                      placeholder="admin"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                    />
                  </label>
                  <label className="form-label" style={{ flex: 1, minWidth: 130 }}>
                    <span>Password</span>
                    <input
                      className="input"
                      type="password"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={authBusy}
                    onClick={() => void handleUserPassLogin()}
                  >
                    {authBusy ? <Loader2 size={13} className="spin" /> : <KeyRound size={13} />}
                    <span>{isVi ? "Đăng nhập" : "Sign In"}</span>
                  </button>
                </div>
              )}

              {authTab === "sso" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 11.5 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "5px 8px",
                      borderRadius: 5,
                      background: "var(--bg-app)",
                      border: "1px solid var(--border)",
                      fontFamily: "var(--font-mono)",
                      fontSize: 11,
                    }}
                  >
                    <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>
                      {ssoCliCommand}
                    </span>
                    <button
                      type="button"
                      className="btn btn-xs btn-icon"
                      title="Copy command"
                      onClick={() => void navigator.clipboard.writeText(ssoCliCommand)}
                    >
                      <Copy size={12} />
                    </button>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      disabled={authBusy}
                      onClick={() => void handleDetectSsoCliToken()}
                    >
                      {authBusy ? <Loader2 size={12} className="spin" /> : <RefreshCw size={12} />}
                      <span>
                        {isVi
                          ? `Lấy SSO Token cho ${activeServer.name} từ CLI`
                          : `Import SSO Token for ${activeServer.name}`}
                      </span>
                    </button>
                    {activeServer.serverUrl.trim() && (
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() =>
                          void gitApi.openExternalUrl(
                            activeServer.serverUrl.trim().startsWith("http")
                              ? activeServer.serverUrl.trim()
                              : `https://${activeServer.serverUrl.trim()}`
                          )
                        }
                      >
                        <ExternalLink size={12} />
                        <span>{isVi ? "Mở Argo Web" : "Open Argo Web"}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {authTab === "token" && (
                <label className="form-label">
                  <span>
                    {isVi
                      ? `Token / cookie argocd.token cho ${activeServer.name}`
                      : `API Token / JWT for ${activeServer.name}`}
                  </span>
                  <input
                    className="input"
                    type="password"
                    style={{ fontFamily: "var(--font-mono)" }}
                    placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                    value={activeToken}
                    onChange={(e) => setActiveServerToken(e.target.value)}
                  />
                </label>
              )}

              {activeToken.trim() && (
                <div style={{ fontSize: 11, color: "var(--green)", display: "flex", alignItems: "center", gap: 5 }}>
                  <CheckCircle2 size={12} />
                  <span>
                    {isVi
                      ? `Đã có token cho "${activeServer.name}".`
                      : `Token ready for "${activeServer.name}".`}
                  </span>
                </div>
              )}

              {authMsg && (
                <div
                  style={{
                    fontSize: 11.5,
                    padding: "5px 8px",
                    borderRadius: 5,
                    background:
                      authMsg.kind === "ok" ? "var(--banner-ok-bg)" : "var(--banner-err-bg)",
                    border: `1px solid ${
                      authMsg.kind === "ok" ? "var(--banner-ok-border)" : "var(--banner-err-border)"
                    }`,
                    color:
                      authMsg.kind === "ok" ? "var(--banner-ok-text)" : "var(--banner-err-text)",
                  }}
                >
                  {authMsg.text}
                </div>
              )}
            </div>
          )}

          {/* Auto-refresh option */}
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={autoRefreshOnCiSuccess}
              onChange={(e) => setAutoRefreshOnCiSuccess(e.target.checked)}
            />
            <span>
              {isVi
                ? "Tự động Hard Refresh & theo dõi đúng Server/App khi CI/CD xanh"
                : "Auto Hard Refresh & track mapped Server/App when CI/CD succeeds"}
            </span>
          </label>

          {/* Branch -> Server -> Argo App Mapping */}
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                {isVi
                  ? "Ánh xạ Nhánh Git → Server → Argo CD App"
                  : "Branch → Server → Argo CD App Mapping"}
              </span>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={loadingApps || !activeToken.trim()}
                  onClick={() => void handleFetchAppsForActiveServer()}
                >
                  {loadingApps ? <Loader2 size={12} className="spin" /> : <RefreshCw size={12} />}
                  <span>
                    {isVi
                      ? `Tải App (${activeServer?.name || ""})`
                      : `Load Apps (${activeServer?.name || ""})`}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() =>
                    setMappings((prev) => [
                      ...prev,
                      {
                        branch: "",
                        serverId: activeServer?.id ?? servers[0]?.id ?? "",
                        appName: "",
                      },
                    ])
                  }
                >
                  <Plus size={12} />
                  <span>{isVi ? "Thêm nhánh" : "Add Row"}</span>
                </button>
              </div>
            </div>

            <datalist id="argocd-app-suggestions">
              {allSuggestedApps.map((app) => (
                <option key={app.name} value={app.name}>
                  {app.namespace ? `${app.name} (${app.namespace})` : app.name}
                </option>
              ))}
            </datalist>
            <datalist id="argocd-branch-suggestions">
              {localBranches.map((b) => (
                <option key={b} value={b} />
              ))}
              <option value="*" />
            </datalist>

            {mappings.map((row, idx) => (
              <div
                key={idx}
                style={{ display: "flex", alignItems: "center", gap: 6 }}
              >
                <input
                  className="input"
                  list="argocd-branch-suggestions"
                  style={{ flex: 1 }}
                  placeholder={isVi ? "Nhánh (vd: development)" : "Branch (e.g. development)"}
                  value={row.branch}
                  onChange={(e) =>
                    setMappings((prev) =>
                      prev.map((m, i) =>
                        i === idx ? { ...m, branch: e.target.value } : m
                      )
                    )
                  }
                />
                <span style={{ color: "var(--text-muted)", fontSize: 12 }}>→</span>
                <select
                  className="input"
                  style={{ width: 120 }}
                  value={row.serverId}
                  onChange={(e) =>
                    setMappings((prev) =>
                      prev.map((m, i) =>
                        i === idx ? { ...m, serverId: e.target.value } : m
                      )
                    )
                  }
                >
                  {servers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name || hostKeyFromUrl(s.serverUrl) || "Server"}
                    </option>
                  ))}
                </select>
                <span style={{ color: "var(--text-muted)", fontSize: 12 }}>→</span>
                <input
                  className="input"
                  list="argocd-app-suggestions"
                  style={{ flex: 1.2, fontFamily: "var(--font-mono)" }}
                  placeholder={isVi ? "Tên Argo App (vd: dms-dev)" : "Argo App (e.g. dms-dev)"}
                  value={row.appName}
                  onChange={(e) =>
                    setMappings((prev) =>
                      prev.map((m, i) =>
                        i === idx ? { ...m, appName: e.target.value } : m
                      )
                    )
                  }
                />
                <button
                  type="button"
                  className="btn btn-xs btn-icon"
                  onClick={() =>
                    setMappings((prev) => prev.filter((_, i) => i !== idx))
                  }
                  title={isVi ? "Xóa dòng" : "Remove row"}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            {isVi ? "Hủy" : "Cancel"}
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            {isVi ? "Lưu cấu hình Argo CD" : "Save Argo CD Config"}
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// Argo CD Deployment Detail View (inside PipelinesPane)
// ============================================================================

interface ArgoCdDeployViewProps {
  hasAnyServer: boolean;
  serverName?: string | null;
  hasToken: boolean;
  branch?: string | null;
  mappedAppName: string | null;
  appDetail: ArgoCdAppDetail | null;
  loading: boolean;
  syncing: boolean;
  error: string | null;
  ciStatus: string | null;
  onRefresh: (hardRefresh: boolean) => void;
  onSync: () => void;
  onOpenConfig: () => void;
}

const RESOURCE_KIND_FILTERS = [
  "All",
  "Deployment",
  "Service",
  "Pod",
  "Ingress",
  "Other",
] as const;

type ResourceKindFilter = (typeof RESOURCE_KIND_FILTERS)[number];

export const ArgoCdDeployView: React.FC<ArgoCdDeployViewProps> = ({
  hasAnyServer,
  serverName,
  hasToken,
  branch,
  mappedAppName,
  appDetail,
  loading,
  syncing,
  error,
  ciStatus,
  onRefresh,
  onSync,
  onOpenConfig,
}) => {
  const { language } = usePreferences();
  const isVi = language === "vi";
  const [kindFilter, setKindFilter] = useState<ResourceKindFilter>("All");
  const [resourceSearch, setResourceSearch] = useState("");

  const sortedResources = useMemo(() => {
    if (!appDetail) return [];
    const rank = (r: { healthStatus: string; status: string }) => {
      const h = r.healthStatus.toLowerCase();
      if (h === "degraded") return 0;
      if (h === "progressing" || r.status.toLowerCase() === "outofsync") return 1;
      if (h === "missing" || h === "suspended") return 2;
      return 3;
    };
    return [...appDetail.resources].sort((a, b) => rank(a) - rank(b));
  }, [appDetail]);

  const resourceCounts = useMemo(() => {
    const counts: Record<ResourceKindFilter, number> = {
      All: sortedResources.length,
      Deployment: 0,
      Service: 0,
      Pod: 0,
      Ingress: 0,
      Other: 0,
    };
    for (const r of sortedResources) {
      if (
        r.kind === "Deployment" ||
        r.kind === "Service" ||
        r.kind === "Pod" ||
        r.kind === "Ingress"
      ) {
        counts[r.kind] += 1;
      } else {
        counts.Other += 1;
      }
    }
    return counts;
  }, [sortedResources]);

  const filteredResources = useMemo(() => {
    const q = resourceSearch.trim().toLowerCase();
    return sortedResources.filter((r) => {
      if (kindFilter !== "All") {
        if (kindFilter === "Other") {
          if (
            r.kind === "Deployment" ||
            r.kind === "Service" ||
            r.kind === "Pod" ||
            r.kind === "Ingress"
          ) {
            return false;
          }
        } else if (r.kind !== kindFilter) {
          return false;
        }
      }
      if (q) {
        return (
          r.name.toLowerCase().includes(q) ||
          r.kind.toLowerCase().includes(q) ||
          r.namespace.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [sortedResources, kindFilter, resourceSearch]);

  if (!hasAnyServer) {
    return (
      <div className="empty-state" style={{ flex: 1, padding: 24 }}>
        <Rocket size={34} color="var(--accent)" />
        <div style={{ fontWeight: 600, fontSize: 13.5 }}>
          {isVi ? "Chưa kết nối Argo CD cho dự án này" : "Argo CD not configured for this repo"}
        </div>
        <div style={{ fontSize: 12, color: "var(--text-secondary)", maxWidth: 440, textAlign: "center" }}>
          {isVi
            ? "Bạn có thể thêm nhiều server Argo CD (ví dụ Dev và Live với link & token riêng) rồi ánh xạ từng nhánh tới đúng server và App."
            : "Add multiple Argo CD servers (e.g. Dev and Live with separate URLs & tokens) and map each branch to its server and app."}
        </div>
        <button type="button" className="btn btn-primary" onClick={onOpenConfig}>
          <Settings size={13} />
          <span>{isVi ? "Cấu hình Argo CD" : "Configure Argo CD"}</span>
        </button>
      </div>
    );
  }

  if (!mappedAppName) {
    return (
      <div className="empty-state" style={{ flex: 1, padding: 24 }}>
        {branch ? (
          <>
            <GitBranch size={30} color="var(--amber)" />
            <div style={{ fontWeight: 600, fontSize: 13 }}>
              {isVi
                ? `Chưa ánh xạ nhánh "${branch}" tới Argo CD App nào`
                : `No Argo CD App mapped for branch "${branch}"`}
            </div>
            <button type="button" className="btn btn-primary btn-xs" onClick={onOpenConfig}>
              <Settings size={12} />
              <span>{isVi ? "Thêm ánh xạ nhánh" : "Add Branch Mapping"}</span>
            </button>
          </>
        ) : (
          <>
            <Rocket size={30} color="var(--accent)" />
            <div style={{ fontWeight: 600, fontSize: 13 }}>
              {isVi
                ? "Chọn một Argo CD App ở cột bên trái để xem Resources & Services"
                : "Select an Argo CD App on the left to inspect Resources & Services"}
            </div>
          </>
        )}
      </div>
    );
  }

  if (!hasToken) {
    return (
      <div className="empty-state" style={{ flex: 1, padding: 24 }}>
        <KeyRound size={30} color="var(--amber)" />
        <div style={{ fontWeight: 600, fontSize: 13 }}>
          {isVi
            ? `Server "${serverName || "Argo CD"}" chưa đăng nhập (thiếu token)`
            : `Server "${serverName || "Argo CD"}" is missing an auth token`}
        </div>
        <button type="button" className="btn btn-primary btn-xs" onClick={onOpenConfig}>
          <Settings size={12} />
          <span>{isVi ? "Đăng nhập Server này" : "Authenticate Server"}</span>
        </button>
      </div>
    );
  }

  return (
    <div style={{ flex: 1, overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
      {/* Header Card */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
          padding: "10px 12px",
          borderRadius: 8,
          background: "var(--bg-elevated)",
          border: "1px solid var(--border)",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Rocket size={15} color="var(--accent)" />
            {serverName && (
              <span className="ref-badge ref-head" style={{ fontSize: 10.5 }}>
                {serverName}
              </span>
            )}
            <span style={{ fontWeight: 700, fontSize: 14, fontFamily: "var(--font-mono)" }}>
              {mappedAppName}
            </span>
            {appDetail && (
              <>
                <span
                  className="ref-badge"
                  style={{
                    color: argoSyncColor(appDetail.syncStatus),
                    borderColor: argoSyncColor(appDetail.syncStatus),
                  }}
                >
                  {appDetail.syncStatus}
                </span>
                <span
                  className="ref-badge"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    color: argoHealthColor(appDetail.healthStatus),
                    borderColor: argoHealthColor(appDetail.healthStatus),
                  }}
                >
                  <ArgoHealthIcon health={appDetail.healthStatus} size={11} />
                  <span>{appDetail.healthStatus}</span>
                </span>
              </>
            )}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "flex", gap: 10, flexWrap: "wrap" }}>
            {branch && (
              <span>
                {isVi ? "Nhánh:" : "Branch:"} <strong>{branch}</strong>
              </span>
            )}
            {appDetail?.targetRevision && !branch && (
              <span>
                Target: <strong>{appDetail.targetRevision}</strong>
              </span>
            )}
            {appDetail?.namespace && (
              <span>
                Namespace: <strong>{appDetail.namespace}</strong>
              </span>
            )}
            {appDetail?.revision && (
              <span style={{ fontFamily: "var(--font-mono)" }}>
                Rev: <strong>{appDetail.revision.slice(0, 8)}</strong>
              </span>
            )}
            {appDetail?.operationFinishedAt && (
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  color:
                    appDetail.operationPhase.toLowerCase() === "succeeded"
                      ? "var(--green)"
                      : appDetail.operationPhase.toLowerCase() === "failed" ||
                        appDetail.operationPhase.toLowerCase() === "error"
                      ? "var(--red)"
                      : "var(--text-secondary)",
                }}
                title={new Date(appDetail.operationFinishedAt).toLocaleString()}
              >
                <Clock size={11} />
                <span>
                  {appDetail.operationPhase || "Synced"}{" "}
                  <strong>
                    {formatArgoTimeAgo(appDetail.operationFinishedAt, isVi)}
                  </strong>
                </span>
              </span>
            )}
            {ciStatus === "running" || ciStatus === "queued" ? (
              <span style={{ color: "var(--accent)" }}>
                {isVi
                  ? "⏳ Đang chờ CI/CD build xong để cập nhật bản mới…"
                  : "⏳ Waiting for CI/CD to finish before new rollout…"}
              </span>
            ) : null}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-xs"
            disabled={loading}
            onClick={() => onRefresh(true)}
            title={isVi ? "Ép Argo CD đọc lại Git ngay (Hard Refresh)" : "Force Argo CD Hard Refresh"}
          >
            <RefreshCw size={12} className={loading ? "spin" : ""} />
            <span>Hard Refresh</span>
          </button>
          <button
            type="button"
            className="btn btn-xs btn-primary"
            disabled={syncing || loading}
            onClick={() => {
              if (
                window.confirm(
                  isVi
                    ? `Bạn có chắc muốn Sync ứng dụng "${mappedAppName}" trên server [${serverName || "Argo CD"}] ngay bây giờ?`
                    : `Sync Argo CD application "${mappedAppName}" on [${serverName || "Argo CD"}] now?`
                )
              ) {
                onSync();
              }
            }}
          >
            {syncing ? <Loader2 size={12} className="spin" /> : <Rocket size={12} />}
            <span>Sync</span>
          </button>
          {appDetail?.appUrl && (
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => void gitApi.openExternalUrl(appDetail.appUrl)}
            >
              <ExternalLink size={12} />
              <span>Argo UI</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-xs btn-icon"
            onClick={onOpenConfig}
            title={isVi ? "Cấu hình Argo CD" : "Configure Argo CD"}
          >
            <Settings size={13} />
          </button>
        </div>
      </div>

      {error && (
        <div
          style={{
            padding: "8px 10px",
            borderRadius: 6,
            background: "var(--banner-err-bg)",
            border: "1px solid var(--banner-err-border)",
            color: "var(--banner-err-text)",
            fontSize: 12,
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <ShieldAlert size={14} />
          <span style={{ flex: 1 }}>{error}</span>
        </div>
      )}

      {appDetail?.operationMessage && (
        <div
          style={{
            padding: "7px 10px",
            borderRadius: 6,
            background: "var(--bg-panel)",
            border: "1px solid var(--border)",
            fontSize: 11.5,
            color: "var(--text-secondary)",
          }}
        >
          <strong>{appDetail.operationPhase || "Operation"}:</strong>{" "}
          {appDetail.operationMessage}
        </div>
      )}

      {/* Running Docker Images */}
      {appDetail && appDetail.images.length > 0 && (
        <div
          style={{
            padding: "9px 11px",
            borderRadius: 7,
            background: "var(--bg-panel)",
            border: "1px solid var(--border)",
          }}
        >
          <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 6, display: "flex", alignItems: "center", gap: 6 }}>
            <Box size={13} color="var(--accent)" />
            <span>
              {isVi
                ? `Docker Images đang chạy (${appDetail.images.length})`
                : `Running Images (${appDetail.images.length})`}
            </span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            {appDetail.images.map((img, i) => (
              <div
                key={i}
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: 11,
                  color: "var(--text-primary)",
                  wordBreak: "break-all",
                }}
              >
                {img}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* K8s Resources Table */}
      {appDetail && (
        <div
          style={{
            border: "1px solid var(--border)",
            borderRadius: 7,
            overflow: "hidden",
            background: "var(--bg-panel)",
          }}
        >
          <div
            style={{
              padding: "7px 10px",
              borderBottom: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              gap: 7,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <span style={{ fontSize: 11.5, fontWeight: 600 }}>
                {isVi
                  ? `Kubernetes Resources (${filteredResources.length}/${sortedResources.length})`
                  : `Kubernetes Resources (${filteredResources.length}/${sortedResources.length})`}
              </span>
              <div style={{ position: "relative", minWidth: 170 }}>
                <Search
                  size={11}
                  color="var(--text-muted)"
                  style={{ position: "absolute", left: 7, top: "50%", transform: "translateY(-50%)" }}
                />
                <input
                  className="input"
                  style={{
                    paddingLeft: 24,
                    height: 24,
                    fontSize: 11,
                    width: "100%",
                  }}
                  placeholder={isVi ? "Tìm tên resource…" : "Filter resource name…"}
                  value={resourceSearch}
                  onChange={(e) => setResourceSearch(e.target.value)}
                />
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
              {RESOURCE_KIND_FILTERS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className={`btn btn-xs ${kindFilter === kind ? "btn-primary" : ""}`}
                  onClick={() => setKindFilter(kind)}
                >
                  <span>
                    {kind === "All"
                      ? isVi
                        ? "Tất cả"
                        : "All"
                      : kind === "Other"
                      ? isVi
                        ? "Khác"
                        : "Other"
                      : kind}
                  </span>
                  <span style={{ opacity: 0.78, fontSize: 10 }}>
                    ({resourceCounts[kind]})
                  </span>
                </button>
              ))}
            </div>
          </div>
          {filteredResources.length === 0 ? (
            <div style={{ padding: 12, fontSize: 11.5, color: "var(--text-muted)" }}>
              {isVi
                ? "Không có resource nào khớp bộ lọc."
                : "No resources match the selected filter."}
            </div>
          ) : (
            <div style={{ maxHeight: 360, overflowY: "auto" }}>
              {filteredResources.map((res, idx) => (
                <div
                  key={`${res.kind}-${res.name}-${idx}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "6px 10px",
                    borderBottom: "1px solid var(--border-subtle)",
                    fontSize: 11.5,
                  }}
                >
                  <ArgoHealthIcon health={res.healthStatus || "Healthy"} size={12} />
                  <span
                    className="ref-badge"
                    style={{ fontSize: 10, minWidth: 74, justifyContent: "center" }}
                  >
                    {res.kind}
                  </span>
                  <span
                    style={{
                      flex: 1,
                      fontFamily: "var(--font-mono)",
                      fontSize: 11,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                    title={res.healthMessage || res.name}
                  >
                    {res.name}
                  </span>
                  {res.status && (
                    <span style={{ fontSize: 10.5, color: argoSyncColor(res.status) }}>
                      {res.status}
                    </span>
                  )}
                  {res.healthStatus && (
                    <span style={{ fontSize: 10.5, color: argoHealthColor(res.healthStatus) }}>
                      {res.healthStatus}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
