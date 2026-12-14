import React, { useState } from "react";
import {
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  X,
} from "lucide-react";
import { usePreferences } from "../lib/i18n";
import { gitApi } from "../lib/ipc";

export type AuthProviderKind = "github" | "gitlab" | "bitbucket" | "generic";

export interface GitAuthFailureInfo {
  remoteUrl: string;
  protocol: "https" | "http";
  host: string;
  provider: AuthProviderKind;
  tokenPageUrl: string;
}

const AUTH_ERROR_PATTERNS = [
  /authentication failed/i,
  /http basic:\s*access denied/i,
  /could not read username/i,
  /could not read password/i,
  /terminal prompts disabled/i,
  /invalid username or (password|token)/i,
  /the requested url returned error:\s*401/i,
];

function userStorageKey(host: string): string {
  return `gitspace.gitAuthUser.${host || "default"}`;
}

function hostingTokenStorageKey(host: string): string {
  return `gitspace.hostingToken.${host || "default"}`;
}

export function extractAuthFailureInfo(
  errorMessage: string,
  fallbackRemoteUrl?: string | null
): GitAuthFailureInfo | null {
  const isAuthError = AUTH_ERROR_PATTERNS.some((re) => re.test(errorMessage));
  if (!isAuthError) return null;

  // Try to extract URL from Git error: e.g. `for 'https://gitlab.longvan.vn/...'`
  const quotedMatch = errorMessage.match(/['"](https?:\/\/[^'"]+)['"]/i);
  const bareMatch = errorMessage.match(/(https?:\/\/[^\s'"]+)/i);
  const rawUrl =
    quotedMatch?.[1] ||
    bareMatch?.[1] ||
    (fallbackRemoteUrl && /^https?:\/\//i.test(fallbackRemoteUrl)
      ? fallbackRemoteUrl
      : null);

  if (!rawUrl) return null;

  try {
    const parsed = new URL(rawUrl);
    const protocol: "https" | "http" =
      parsed.protocol === "http:" ? "http" : "https";
    const host = parsed.host;
    if (!host) return null;

    const lowerHost = host.toLowerCase();
    let provider: AuthProviderKind = "generic";
    let tokenPageUrl = `${protocol}://${host}`;

    if (lowerHost === "github.com" || lowerHost.endsWith(".github.com")) {
      provider = "github";
      tokenPageUrl =
        "https://github.com/settings/tokens/new?description=Git+Space&scopes=repo,workflow,read:org";
    } else if (lowerHost === "gitlab.com" || lowerHost.includes("gitlab")) {
      provider = "gitlab";
      tokenPageUrl = `${protocol}://${host}/-/user_settings/personal_access_tokens?name=Git+Space&scopes=read_repository,write_repository,api`;
    } else if (lowerHost === "bitbucket.org" || lowerHost.includes("bitbucket")) {
      provider = "bitbucket";
      tokenPageUrl =
        "https://bitbucket.org/account/settings/app-passwords/new";
    }

    return {
      remoteUrl: rawUrl,
      protocol,
      host,
      provider,
      tokenPageUrl,
    };
  } catch {
    return null;
  }
}

interface GitAuthModalProps {
  info: GitAuthFailureInfo;
  errorMessage: string;
  repoPath: string | null;
  onClose: () => void;
  onSavedAndRetry: () => void;
}

export const GitAuthModal: React.FC<GitAuthModalProps> = ({
  info,
  errorMessage,
  repoPath,
  onClose,
  onSavedAndRetry,
}) => {
  const { language } = usePreferences();
  const isVi = language === "vi";

  const [username, setUsername] = useState<string>(() => {
    try {
      return localStorage.getItem(userStorageKey(info.host)) ?? "";
    } catch {
      return "";
    }
  });
  const [token, setToken] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [syncHostingToken, setSyncHostingToken] = useState(
    info.provider === "github" || info.provider === "gitlab"
  );
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const isMac =
    typeof navigator !== "undefined" && /mac/i.test(navigator.platform);
  const credentialStoreName = isMac
    ? "macOS Keychain"
    : "Windows Credential Manager";

  const providerLabel =
    info.provider === "github"
      ? "GitHub"
      : info.provider === "gitlab"
      ? "GitLab"
      : info.provider === "bitbucket"
      ? "Bitbucket"
      : "Git Remote";

  const handleOpenTokenPage = () => {
    void gitApi.openExternalUrl(info.tokenPageUrl);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim();
    const cleanToken = token.trim();
    if (!cleanUser || !cleanToken) {
      setLocalError(
        isVi
          ? "Vui lòng nhập đầy đủ Username và Personal Access Token / Password."
          : "Please enter both Username and Personal Access Token / Password."
      );
      return;
    }

    setSaving(true);
    setLocalError(null);
    try {
      await gitApi.saveGitCredentials(
        repoPath,
        info.remoteUrl,
        cleanUser,
        cleanToken
      );

      try {
        localStorage.setItem(userStorageKey(info.host), cleanUser);
        if (syncHostingToken) {
          localStorage.setItem(hostingTokenStorageKey(info.host), cleanToken);
        }
      } catch {
        // Ignore storage quota errors
      }

      onSavedAndRetry();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 540 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <KeyRound size={15} color="var(--accent)" />
            <span>
              {isVi
                ? `Đăng nhập ${providerLabel} — ${info.host}`
                : `${providerLabel} Authentication — ${info.host}`}
            </span>
          </span>
          <button type="button" className="btn btn-xs btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)}>
          <div className="modal-body" style={{ gap: 12 }}>
            <div
              style={{
                padding: "9px 11px",
                borderRadius: 7,
                background: "var(--banner-err-bg)",
                border: "1px solid var(--banner-err-border)",
                color: "var(--banner-err-text)",
                fontSize: 12,
                lineHeight: 1.45,
              }}
            >
              <div style={{ fontWeight: 600, marginBottom: 3 }}>
                {isVi
                  ? `Xác thực HTTPS thất bại cho ${info.host}`
                  : `HTTPS Authentication failed for ${info.host}`}
              </div>
              <div style={{ opacity: 0.9, fontSize: 11.5 }}>
                {isVi
                  ? `Token / mật khẩu đã lưu trong ${credentialStoreName} bị thiếu, sai hoặc hết hạn.`
                  : `The credential stored in ${credentialStoreName} is missing, incorrect, or expired.`}
              </div>
            </div>

            {/* 1-Click Open Pre-filled Token Creation Page */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                padding: "9px 11px",
                borderRadius: 7,
                background: "var(--bg-elevated)",
                border: "1px solid var(--border)",
              }}
            >
              <div style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.4 }}>
                <div style={{ fontWeight: 600, color: "var(--text-primary)" }}>
                  {isVi ? "Chưa có Personal Access Token?" : "Need a Personal Access Token?"}
                </div>
                <div style={{ fontSize: 11 }}>
                  {info.provider === "gitlab" || info.provider === "github"
                    ? isVi
                      ? "Mở trang tạo token đã điền sẵn tên & quyền (read/write repository)."
                      : "Opens token page with name & repository scopes pre-filled."
                    : isVi
                    ? `Mở ${info.host} để tạo token / mật khẩu ứng dụng.`
                    : `Open ${info.host} to create a token or app password.`}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-xs"
                style={{ flexShrink: 0 }}
                onClick={handleOpenTokenPage}
              >
                <ExternalLink size={12} />
                <span>{isVi ? "Tạo Token" : "Create Token"}</span>
              </button>
            </div>

            <label className="form-label">
              <span>
                {isVi ? "Username" : "Username"}{" "}
                <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>
                  {info.provider === "gitlab"
                    ? isVi
                      ? "(username GitLab hoặc oauth2)"
                      : "(GitLab username or oauth2)"
                    : ""}
                </span>
              </span>
              <input
                className="input"
                type="text"
                autoFocus={!username}
                placeholder={
                  info.provider === "gitlab"
                    ? "duyhung (hoặc oauth2)"
                    : "your-username"
                }
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </label>

            <label className="form-label">
              <span>
                {isVi
                  ? "Personal Access Token / Password"
                  : "Personal Access Token / Password"}
              </span>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  className="input"
                  style={{ flex: 1, fontFamily: "var(--font-mono)" }}
                  type={showSecret ? "text" : "password"}
                  autoFocus={Boolean(username)}
                  placeholder={
                    info.provider === "gitlab"
                      ? "glpat-xxxxxxxxxxxxxxxxxxxx"
                      : info.provider === "github"
                      ? "ghp_xxxxxxxxxxxxxxxxxxxx"
                      : "••••••••••••••••"
                  }
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-icon"
                  onClick={() => setShowSecret((v) => !v)}
                  title={showSecret ? "Hide" : "Show"}
                >
                  {showSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </label>

            {(info.provider === "github" || info.provider === "gitlab") && (
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 7,
                  fontSize: 12,
                  color: "var(--text-secondary)",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={syncHostingToken}
                  onChange={(e) => setSyncHostingToken(e.target.checked)}
                />
                <span>
                  {isVi
                    ? `Dùng luôn token này cho tab Pull Requests & CI/CD Pipelines của ${info.host}`
                    : `Also use this token for ${info.host} Pull Requests & CI/CD Pipelines`}
                </span>
              </label>
            )}

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontSize: 11,
                color: "var(--text-muted)",
              }}
            >
              <Lock size={12} />
              <span>
                {isVi
                  ? `Lưu bảo mật vào ${credentialStoreName} qua git credential approve (không lưu plain-text vào repo).`
                  : `Stored securely in ${credentialStoreName} via git credential approve.`}
              </span>
            </div>

            {localError && (
              <div
                style={{
                  fontSize: 11.5,
                  color: "var(--banner-err-text)",
                  background: "var(--banner-err-bg)",
                  border: "1px solid var(--banner-err-border)",
                  borderRadius: 6,
                  padding: "6px 9px",
                }}
              >
                {localError}
              </div>
            )}

            <details style={{ fontSize: 11, color: "var(--text-muted)" }}>
              <summary style={{ cursor: "pointer" }}>
                {isVi ? "Xem chi tiết lỗi Git" : "Show Git error details"}
              </summary>
              <pre
                style={{
                  marginTop: 6,
                  padding: 8,
                  borderRadius: 6,
                  background: "var(--bg-app)",
                  border: "1px solid var(--border)",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  fontFamily: "var(--font-mono)",
                  fontSize: 10.5,
                  maxHeight: 110,
                  overflow: "auto",
                }}
              >
                {errorMessage}
              </pre>
            </details>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn" onClick={onClose} disabled={saving}>
              {isVi ? "Hủy" : "Cancel"}
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving || !username.trim() || !token.trim()}
            >
              <RefreshCw size={13} className={saving ? "spin" : ""} />
              <span>
                {saving
                  ? isVi
                    ? "Đang lưu…"
                    : "Saving…"
                  : isVi
                  ? "Lưu & Thử lại ngay"
                  : "Save & Retry Now"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
