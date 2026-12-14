use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::process::Command;

use crate::error::{GitError, GitResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArgoCdAppSummary {
    pub name: String,
    pub project: String,
    pub namespace: String,
    pub sync_status: String,
    pub health_status: String,
    pub repo_url: String,
    pub target_revision: String,
    pub operation_phase: String,
    pub operation_finished_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArgoCdResourceStatus {
    pub group: String,
    pub kind: String,
    pub name: String,
    pub namespace: String,
    pub status: String,
    pub health_status: String,
    pub health_message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArgoCdAppDetail {
    pub name: String,
    pub project: String,
    pub namespace: String,
    pub server_url: String,
    pub app_url: String,
    pub sync_status: String,
    pub health_status: String,
    pub health_message: String,
    pub operation_phase: String,
    pub operation_message: String,
    pub operation_started_at: String,
    pub operation_finished_at: String,
    pub revision: String,
    pub target_revision: String,
    pub images: Vec<String>,
    pub resources: Vec<ArgoCdResourceStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArgoCdCliTokenInfo {
    pub found: bool,
    pub server_url: String,
    pub token: String,
}

pub fn normalize_argocd_server_url(raw: &str) -> GitResult<String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err(GitError::InvalidInput(
            "Argo CD server URL cannot be empty.".into(),
        ));
    }
    if trimmed.starts_with("https://") || trimmed.starts_with("http://") {
        Ok(trimmed.to_string())
    } else {
        Ok(format!("https://{}", trimmed))
    }
}

fn extract_host_key(url: &str) -> String {
    let stripped = url
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://");
    stripped
        .split('/')
        .next()
        .unwrap_or("")
        .trim_end_matches(":443")
        .to_ascii_lowercase()
}

fn percent_encode_path_segment(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

async fn argocd_http_json(
    method: &str,
    url: &str,
    token: Option<&str>,
    body_json: Option<&Value>,
    insecure: bool,
) -> GitResult<Value> {
    let mut cmd = Command::new("curl");
    cmd.arg("-sS")
        .arg("-L")
        .arg("--max-time")
        .arg("20")
        .arg("-X")
        .arg(method)
        .arg("-w")
        .arg("\n%{http_code}");

    if insecure {
        cmd.arg("-k");
    }

    if let Some(tok) = token.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        cmd.arg("-H").arg(format!("Authorization: Bearer {}", tok));
    }

    if let Some(body) = body_json {
        cmd.arg("-H")
            .arg("Content-Type: application/json")
            .arg("-d")
            .arg(body.to_string());
    }

    cmd.arg(url);

    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(0x08000000);
    }

    let out = cmd.output().await.map_err(|e| {
        GitError::ParseError(format!("Failed to invoke curl for Argo CD API: {}", e))
    })?;

    if !out.status.success() {
        let err_msg = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(GitError::ParseError(format!(
            "Argo CD network error: {}",
            err_msg
        )));
    }

    let raw = String::from_utf8_lossy(&out.stdout);
    let (body_str, code_str) = raw.rsplit_once('\n').unwrap_or((raw.as_ref(), "0"));
    let status: u16 = code_str.trim().parse().unwrap_or(0);

    let parsed: Value = serde_json::from_str(body_str).unwrap_or(Value::Null);
    if status < 200 || status >= 300 {
        let api_msg = parsed
            .get("message")
            .and_then(|v| v.as_str())
            .or_else(|| parsed.get("error").and_then(|v| v.as_str()))
            .unwrap_or(body_str)
            .trim();
        return Err(GitError::ParseError(format!(
            "Argo CD API error (HTTP {}): {}",
            status, api_msg
        )));
    }

    Ok(parsed)
}

/// Login to Argo CD with username & password via `POST /api/v1/session`.
/// Returns the JWT session token.
pub async fn argocd_login_api(
    server_url: &str,
    username: &str,
    password: &str,
    insecure: bool,
) -> GitResult<String> {
    let base = normalize_argocd_server_url(server_url)?;
    let user = username.trim();
    if user.is_empty() || password.is_empty() {
        return Err(GitError::InvalidInput(
            "Argo CD username and password are required.".into(),
        ));
    }

    let url = format!("{}/api/v1/session", base);
    let body = json!({
        "username": user,
        "password": password,
    });
    let val = argocd_http_json("POST", &url, None, Some(&body), insecure).await?;
    let token = val
        .get("token")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            GitError::ParseError("Argo CD login succeeded but returned no token.".into())
        })?;

    Ok(token)
}

/// Read `~/.config/argocd/config` (written by `argocd login <server> --sso`)
/// and extract the matching `auth-token` for `server_url` (or the current-context server).
pub async fn argocd_detect_cli_token(server_url: Option<&str>) -> GitResult<ArgoCdCliTokenInfo> {
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_default();
    if home.is_empty() {
        return Ok(ArgoCdCliTokenInfo {
            found: false,
            server_url: server_url.unwrap_or("").to_string(),
            token: String::new(),
        });
    }

    let config_path: PathBuf = PathBuf::from(home)
        .join(".config")
        .join("argocd")
        .join("config");
    let content = match tokio::fs::read_to_string(&config_path).await {
        Ok(c) => c,
        Err(_) => {
            return Ok(ArgoCdCliTokenInfo {
                found: false,
                server_url: server_url.unwrap_or("").to_string(),
                token: String::new(),
            });
        }
    };

    let target_host = server_url
        .map(extract_host_key)
        .filter(|h| !h.is_empty());

    // Parse simple YAML entries under `users:` (`- auth-token: ...` / `  name: ...`)
    let mut in_users = false;
    let mut current_name = String::new();
    let mut current_token = String::new();
    let mut users: Vec<(String, String)> = Vec::new();
    let mut current_context = String::new();

    for raw_line in content.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if !raw_line.starts_with(' ') && !raw_line.starts_with('\t') && !raw_line.starts_with('-') {
            if let Some(rest) = trimmed.strip_prefix("current-context:") {
                current_context = rest.trim().trim_matches('"').trim_matches('\'').to_string();
            }
            if in_users && !current_name.is_empty() && !current_token.is_empty() {
                users.push((current_name.clone(), current_token.clone()));
                current_name.clear();
                current_token.clear();
            }
            in_users = trimmed == "users:";
            continue;
        }

        if !in_users {
            continue;
        }

        let item_line = if let Some(rest) = trimmed.strip_prefix("- ") {
            if !current_name.is_empty() && !current_token.is_empty() {
                users.push((current_name.clone(), current_token.clone()));
            }
            current_name.clear();
            current_token.clear();
            rest.trim()
        } else {
            trimmed
        };

        if let Some(rest) = item_line.strip_prefix("name:") {
            current_name = rest.trim().trim_matches('"').trim_matches('\'').to_string();
        } else if let Some(rest) = item_line.strip_prefix("auth-token:") {
            current_token = rest.trim().trim_matches('"').trim_matches('\'').to_string();
        }
    }
    if in_users && !current_name.is_empty() && !current_token.is_empty() {
        users.push((current_name, current_token));
    }

    // Match by requested host first, otherwise fall back to current-context, otherwise first user
    let matched = if let Some(ref want_host) = target_host {
        users
            .iter()
            .find(|(name, _)| extract_host_key(name) == *want_host)
            .cloned()
    } else if !current_context.is_empty() {
        users
            .iter()
            .find(|(name, _)| *name == current_context)
            .or_else(|| users.first())
            .cloned()
    } else {
        users.first().cloned()
    };

    if let Some((matched_server, token)) = matched {
        let resolved_url = if matched_server.starts_with("http://")
            || matched_server.starts_with("https://")
        {
            matched_server
        } else {
            format!("https://{}", matched_server.trim_end_matches(":443"))
        };
        Ok(ArgoCdCliTokenInfo {
            found: true,
            server_url: resolved_url,
            token,
        })
    } else {
        Ok(ArgoCdCliTokenInfo {
            found: false,
            server_url: server_url.unwrap_or("").to_string(),
            token: String::new(),
        })
    }
}

pub async fn argocd_list_applications_api(
    server_url: &str,
    token: &str,
    insecure: bool,
) -> GitResult<Vec<ArgoCdAppSummary>> {
    let base = normalize_argocd_server_url(server_url)?;
    let url = format!(
        "{}/api/v1/applications?fields=items.metadata.name,items.spec.project,items.spec.destination.namespace,items.spec.source.repoURL,items.spec.source.targetRevision,items.status.sync.status,items.status.health.status,items.status.operationState.phase,items.status.operationState.finishedAt",
        base
    );
    let val = argocd_http_json("GET", &url, Some(token), None, insecure).await?;
    let items = val
        .get("items")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let mut out = Vec::with_capacity(items.len());
    for item in items {
        let name = item
            .pointer("/metadata/name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if name.is_empty() {
            continue;
        }
        out.push(ArgoCdAppSummary {
            name,
            project: item
                .pointer("/spec/project")
                .and_then(|v| v.as_str())
                .unwrap_or("default")
                .to_string(),
            namespace: item
                .pointer("/spec/destination/namespace")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            sync_status: item
                .pointer("/status/sync/status")
                .and_then(|v| v.as_str())
                .unwrap_or("Unknown")
                .to_string(),
            health_status: item
                .pointer("/status/health/status")
                .and_then(|v| v.as_str())
                .unwrap_or("Unknown")
                .to_string(),
            repo_url: item
                .pointer("/spec/source/repoURL")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            target_revision: item
                .pointer("/spec/source/targetRevision")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            operation_phase: item
                .pointer("/status/operationState/phase")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            operation_finished_at: item
                .pointer("/status/operationState/finishedAt")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
        });
    }

    out.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(out)
}

fn parse_app_detail(base: &str, val: &Value) -> ArgoCdAppDetail {
    let name = val
        .pointer("/metadata/name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let project = val
        .pointer("/spec/project")
        .and_then(|v| v.as_str())
        .unwrap_or("default")
        .to_string();
    let namespace = val
        .pointer("/spec/destination/namespace")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let sync_status = val
        .pointer("/status/sync/status")
        .and_then(|v| v.as_str())
        .unwrap_or("Unknown")
        .to_string();
    let health_status = val
        .pointer("/status/health/status")
        .and_then(|v| v.as_str())
        .unwrap_or("Unknown")
        .to_string();
    let health_message = val
        .pointer("/status/health/message")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let operation_phase = val
        .pointer("/status/operationState/phase")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let operation_message = val
        .pointer("/status/operationState/message")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let operation_started_at = val
        .pointer("/status/operationState/startedAt")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let operation_finished_at = val
        .pointer("/status/operationState/finishedAt")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let revision = val
        .pointer("/status/sync/revision")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let target_revision = val
        .pointer("/spec/source/targetRevision")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let images: Vec<String> = val
        .pointer("/status/summary/images")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();

    let resources: Vec<ArgoCdResourceStatus> = val
        .pointer("/status/resources")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .map(|r| ArgoCdResourceStatus {
                    group: r
                        .get("group")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    kind: r
                        .get("kind")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    name: r
                        .get("name")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    namespace: r
                        .get("namespace")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    status: r
                        .get("status")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    health_status: r
                        .pointer("/health/status")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    health_message: r
                        .pointer("/health/message")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                })
                .collect()
        })
        .unwrap_or_default();

    let app_url = format!("{}/applications/{}", base, percent_encode_path_segment(&name));

    ArgoCdAppDetail {
        name,
        project,
        namespace,
        server_url: base.to_string(),
        app_url,
        sync_status,
        health_status,
        health_message,
        operation_phase,
        operation_message,
        operation_started_at,
        operation_finished_at,
        revision,
        target_revision,
        images,
        resources,
    }
}

pub async fn argocd_get_application_api(
    server_url: &str,
    token: &str,
    app_name: &str,
    hard_refresh: bool,
    insecure: bool,
) -> GitResult<ArgoCdAppDetail> {
    let base = normalize_argocd_server_url(server_url)?;
    let clean_name = app_name.trim();
    if clean_name.is_empty() {
        return Err(GitError::InvalidInput(
            "Argo CD application name cannot be empty.".into(),
        ));
    }

    let encoded = percent_encode_path_segment(clean_name);
    let url = if hard_refresh {
        format!("{}/api/v1/applications/{}?refresh=hard", base, encoded)
    } else {
        format!("{}/api/v1/applications/{}", base, encoded)
    };

    let val = argocd_http_json("GET", &url, Some(token), None, insecure).await?;
    Ok(parse_app_detail(&base, &val))
}

pub async fn argocd_sync_application_api(
    server_url: &str,
    token: &str,
    app_name: &str,
    insecure: bool,
) -> GitResult<ArgoCdAppDetail> {
    let base = normalize_argocd_server_url(server_url)?;
    let clean_name = app_name.trim();
    if clean_name.is_empty() {
        return Err(GitError::InvalidInput(
            "Argo CD application name cannot be empty.".into(),
        ));
    }

    let encoded = percent_encode_path_segment(clean_name);
    let url = format!("{}/api/v1/applications/{}/sync", base, encoded);
    let body = json!({
        "prune": false,
        "dryRun": false,
    });
    let val = argocd_http_json("POST", &url, Some(token), Some(&body), insecure).await?;
    Ok(parse_app_detail(&base, &val))
}
