use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;
use tokio::process::Command;

use crate::error::{GitError, GitResult};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HostingProviderKind {
    Github,
    Gitlab,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostingRemoteInfo {
    pub provider: HostingProviderKind,
    pub host: String,
    pub owner: String,
    pub repo: String,
    pub project_path: String,
    pub remote_url: String,
    pub has_cli_token: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestSummary {
    pub number: u64,
    pub title: String,
    pub state: String,
    pub draft: bool,
    pub author: String,
    pub head_branch: String,
    pub base_branch: String,
    pub html_url: String,
    pub updated_at: String,
    pub comments_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestComment {
    pub id: String,
    pub author: String,
    pub body: String,
    pub created_at: String,
    pub kind: String, // "comment" | "review"
    pub state: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestFile {
    pub path: String,
    pub status: String,
    pub additions: u64,
    pub deletions: u64,
    pub patch: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestDetail {
    pub summary: PullRequestSummary,
    pub body: String,
    pub files: Vec<PullRequestFile>,
    pub comments: Vec<PullRequestComment>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineRunSummary {
    pub id: u64,
    pub name: String,
    pub display_title: String,
    pub status: String,
    pub branch: String,
    pub short_sha: String,
    pub actor: String,
    pub event: String,
    pub html_url: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineStepSummary {
    pub name: String,
    pub status: String,
    pub number: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineJobSummary {
    pub id: u64,
    pub name: String,
    pub stage: String,
    pub status: String,
    pub html_url: String,
    pub started_at: String,
    pub completed_at: String,
    pub steps: Vec<PipelineStepSummary>,
}

/// Parse GitHub or GitLab remote URL (HTTPS or SSH) into provider info.
pub fn parse_hosting_remote_url(remote_url: &str) -> HostingRemoteInfo {
    let trimmed = remote_url.trim();
    let mut host = String::new();
    let mut path = String::new();

    if let Some(rest) = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
    {
        let without_auth = rest.rsplit('@').next().unwrap_or(rest);
        if let Some((h, p)) = without_auth.split_once('/') {
            host = h.to_string();
            path = p.to_string();
        }
    } else if let Some(rest) = trimmed.strip_prefix("ssh://") {
        let without_auth = rest.rsplit('@').next().unwrap_or(rest);
        if let Some((h, p)) = without_auth.split_once('/') {
            host = h.split(':').next().unwrap_or(h).to_string();
            path = p.to_string();
        }
    } else if let Some(after_at) = trimmed.split_once('@').map(|(_, rhs)| rhs) {
        if let Some((h, p)) = after_at.split_once(':') {
            host = h.to_string();
            path = p.to_string();
        }
    }

    let clean_path = path
        .trim_start_matches('/')
        .trim_end_matches('/')
        .trim_end_matches(".git")
        .to_string();

    let host_lower = host.to_ascii_lowercase();
    let provider = if host_lower.contains("github") {
        HostingProviderKind::Github
    } else if host_lower.contains("gitlab") {
        HostingProviderKind::Gitlab
    } else {
        HostingProviderKind::Unknown
    };

    let (owner, repo) = if let Some((o, r)) = clean_path.rsplit_once('/') {
        (o.to_string(), r.to_string())
    } else {
        (String::new(), clean_path.clone())
    };

    HostingRemoteInfo {
        provider,
        host,
        owner,
        repo,
        project_path: clean_path,
        remote_url: trimmed.to_string(),
        has_cli_token: false,
    }
}

/// Try reading an already-authenticated token from `gh auth token` (macOS/Windows/Linux).
pub async fn detect_gh_cli_token() -> Option<String> {
    let candidates: &[&str] = if cfg!(target_os = "macos") {
        &["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"]
    } else {
        &["gh"]
    };
    for bin in candidates {
        let mut cmd = Command::new(bin);
        cmd.args(["auth", "token"]);
        #[cfg(target_os = "windows")]
        {
            cmd.creation_flags(0x08000000);
        }
        if let Ok(out) = cmd.output().await {
            if out.status.success() {
                let tok = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !tok.is_empty() {
                    return Some(tok);
                }
            }
        }
    }
    None
}

fn url_encode_path(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 2);
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

async fn curl_json(
    method: &str,
    url: &str,
    headers: &[(&str, String)],
    body_json: Option<&Value>,
) -> GitResult<Value> {
    let mut cmd = Command::new("curl");
    cmd.arg("-sS")
        .arg("-X")
        .arg(method)
        .arg("-w")
        .arg("\n%{http_code}")
        .arg("--max-time")
        .arg("20");

    for (k, v) in headers {
        cmd.arg("-H").arg(format!("{}: {}", k, v));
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
        GitError::ParseError(format!("Failed to invoke curl for hosting API: {}", e))
    })?;

    if !out.status.success() {
        let err_msg = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(GitError::ParseError(format!(
            "Network request failed: {}",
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
            "Hosting API error (HTTP {}): {}",
            status, api_msg
        )));
    }

    Ok(parsed)
}

fn github_headers(token: Option<&str>) -> Vec<(&'static str, String)> {
    let mut h = vec![
        ("Accept", "application/vnd.github+json".to_string()),
        ("User-Agent", "Git-Space-Desktop".to_string()),
        ("X-GitHub-Api-Version", "2022-11-28".to_string()),
    ];
    if let Some(tok) = token.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        h.push(("Authorization", format!("Bearer {}", tok)));
    }
    h
}

fn gitlab_headers(token: Option<&str>) -> Vec<(&'static str, String)> {
    let mut h = vec![("User-Agent", "Git-Space-Desktop".to_string())];
    if let Some(tok) = token.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        h.push(("PRIVATE-TOKEN", tok.to_string()));
    }
    h
}

fn parse_github_pr_summary(v: &Value) -> PullRequestSummary {
    PullRequestSummary {
        number: v.get("number").and_then(|x| x.as_u64()).unwrap_or(0),
        title: v
            .get("title")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        state: if v.get("merged_at").and_then(|x| x.as_str()).is_some() {
            "merged".to_string()
        } else {
            v.get("state")
                .and_then(|x| x.as_str())
                .unwrap_or("open")
                .to_string()
        },
        draft: v.get("draft").and_then(|x| x.as_bool()).unwrap_or(false),
        author: v
            .get("user")
            .and_then(|u| u.get("login"))
            .and_then(|x| x.as_str())
            .unwrap_or("unknown")
            .to_string(),
        head_branch: v
            .get("head")
            .and_then(|h| h.get("ref"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        base_branch: v
            .get("base")
            .and_then(|b| b.get("ref"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        html_url: v
            .get("html_url")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        updated_at: v
            .get("updated_at")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        comments_count: v.get("comments").and_then(|x| x.as_u64()).unwrap_or(0)
            + v.get("review_comments").and_then(|x| x.as_u64()).unwrap_or(0),
    }
}

fn parse_gitlab_mr_summary(v: &Value) -> PullRequestSummary {
    let raw_state = v.get("state").and_then(|x| x.as_str()).unwrap_or("opened");
    let norm_state = match raw_state {
        "opened" => "open",
        other => other,
    };
    PullRequestSummary {
        number: v.get("iid").and_then(|x| x.as_u64()).unwrap_or(0),
        title: v
            .get("title")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        state: norm_state.to_string(),
        draft: v
            .get("draft")
            .or_else(|| v.get("work_in_progress"))
            .and_then(|x| x.as_bool())
            .unwrap_or(false),
        author: v
            .get("author")
            .and_then(|a| a.get("username"))
            .and_then(|x| x.as_str())
            .unwrap_or("unknown")
            .to_string(),
        head_branch: v
            .get("source_branch")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        base_branch: v
            .get("target_branch")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        html_url: v
            .get("web_url")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        updated_at: v
            .get("updated_at")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        comments_count: v
            .get("user_notes_count")
            .and_then(|x| x.as_u64())
            .unwrap_or(0),
    }
}

pub async fn resolve_token(info: &HostingRemoteInfo, user_token: Option<&str>) -> Option<String> {
    if let Some(tok) = user_token.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        return Some(tok.to_string());
    }
    if info.provider == HostingProviderKind::Github {
        return detect_gh_cli_token().await;
    }
    None
}

pub async fn list_pull_requests_api(
    info: &HostingRemoteInfo,
    state: &str,
    user_token: Option<&str>,
) -> GitResult<Vec<PullRequestSummary>> {
    let token = resolve_token(info, user_token).await;
    match info.provider {
        HostingProviderKind::Github => {
            let gh_state = match state {
                "closed" => "closed",
                "all" => "all",
                _ => "open",
            };
            let url = format!(
                "https://api.github.com/repos/{}/{}/pulls?state={}&per_page=40",
                info.owner, info.repo, gh_state
            );
            let val = curl_json("GET", &url, &github_headers(token.as_deref()), None).await?;
            let list = val
                .as_array()
                .map(|arr| arr.iter().map(parse_github_pr_summary).collect())
                .unwrap_or_default();
            Ok(list)
        }
        HostingProviderKind::Gitlab => {
            let gl_state = match state {
                "closed" => "closed",
                "all" => "all",
                _ => "opened",
            };
            let encoded = url_encode_path(&info.project_path);
            let url = format!(
                "https://{}/api/v4/projects/{}/merge_requests?state={}&per_page=40",
                info.host, encoded, gl_state
            );
            let val = curl_json("GET", &url, &gitlab_headers(token.as_deref()), None).await?;
            let list = val
                .as_array()
                .map(|arr| arr.iter().map(parse_gitlab_mr_summary).collect())
                .unwrap_or_default();
            Ok(list)
        }
        HostingProviderKind::Unknown => Err(GitError::ParseError(
            "Unsupported remote host. Configure a GitHub or GitLab remote URL.".to_string(),
        )),
    }
}

pub async fn get_pull_request_detail_api(
    info: &HostingRemoteInfo,
    number: u64,
    user_token: Option<&str>,
) -> GitResult<PullRequestDetail> {
    let token = resolve_token(info, user_token).await;
    match info.provider {
        HostingProviderKind::Github => {
            let headers = github_headers(token.as_deref());
            let pr_url = format!(
                "https://api.github.com/repos/{}/{}/pulls/{}",
                info.owner, info.repo, number
            );
            let files_url = format!("{}/files?per_page=100", pr_url);
            let comments_url = format!(
                "https://api.github.com/repos/{}/{}/issues/{}/comments?per_page=50",
                info.owner, info.repo, number
            );
            let reviews_url = format!("{}/reviews?per_page=50", pr_url);

            let (pr_val, files_val, comments_val, reviews_val) = tokio::try_join!(
                curl_json("GET", &pr_url, &headers, None),
                curl_json("GET", &files_url, &headers, None),
                curl_json("GET", &comments_url, &headers, None),
                curl_json("GET", &reviews_url, &headers, None),
            )?;

            let summary = parse_github_pr_summary(&pr_val);
            let body = pr_val
                .get("body")
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .to_string();

            let files = files_val
                .as_array()
                .map(|arr| {
                    arr.iter()
                        .map(|f| PullRequestFile {
                            path: f
                                .get("filename")
                                .and_then(|x| x.as_str())
                                .unwrap_or("")
                                .to_string(),
                            status: f
                                .get("status")
                                .and_then(|x| x.as_str())
                                .unwrap_or("modified")
                                .to_string(),
                            additions: f.get("additions").and_then(|x| x.as_u64()).unwrap_or(0),
                            deletions: f.get("deletions").and_then(|x| x.as_u64()).unwrap_or(0),
                            patch: f
                                .get("patch")
                                .and_then(|x| x.as_str())
                                .unwrap_or("")
                                .to_string(),
                        })
                        .collect()
                })
                .unwrap_or_default();

            let mut comments: Vec<PullRequestComment> = Vec::new();
            if let Some(arr) = comments_val.as_array() {
                for c in arr {
                    comments.push(PullRequestComment {
                        id: format!("c-{}", c.get("id").and_then(|x| x.as_u64()).unwrap_or(0)),
                        author: c
                            .get("user")
                            .and_then(|u| u.get("login"))
                            .and_then(|x| x.as_str())
                            .unwrap_or("unknown")
                            .to_string(),
                        body: c
                            .get("body")
                            .and_then(|x| x.as_str())
                            .unwrap_or("")
                            .to_string(),
                        created_at: c
                            .get("created_at")
                            .and_then(|x| x.as_str())
                            .unwrap_or("")
                            .to_string(),
                        kind: "comment".to_string(),
                        state: None,
                    });
                }
            }
            if let Some(arr) = reviews_val.as_array() {
                for r in arr {
                    let st = r
                        .get("state")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string();
                    let rbody = r
                        .get("body")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string();
                    if rbody.trim().is_empty() && st == "COMMENTED" {
                        continue;
                    }
                    comments.push(PullRequestComment {
                        id: format!("r-{}", r.get("id").and_then(|x| x.as_u64()).unwrap_or(0)),
                        author: r
                            .get("user")
                            .and_then(|u| u.get("login"))
                            .and_then(|x| x.as_str())
                            .unwrap_or("unknown")
                            .to_string(),
                        body: rbody,
                        created_at: r
                            .get("submitted_at")
                            .and_then(|x| x.as_str())
                            .unwrap_or("")
                            .to_string(),
                        kind: "review".to_string(),
                        state: Some(st),
                    });
                }
            }
            comments.sort_by(|a, b| a.created_at.cmp(&b.created_at));

            Ok(PullRequestDetail {
                summary,
                body,
                files,
                comments,
            })
        }
        HostingProviderKind::Gitlab => {
            let headers = gitlab_headers(token.as_deref());
            let encoded = url_encode_path(&info.project_path);
            let mr_url = format!(
                "https://{}/api/v4/projects/{}/merge_requests/{}",
                info.host, encoded, number
            );
            let changes_url = format!("{}/changes", mr_url);
            let notes_url = format!("{}/notes?per_page=50", mr_url);

            let (mr_val, changes_val, notes_val) = tokio::try_join!(
                curl_json("GET", &mr_url, &headers, None),
                curl_json("GET", &changes_url, &headers, None),
                curl_json("GET", &notes_url, &headers, None),
            )?;

            let summary = parse_gitlab_mr_summary(&mr_val);
            let body = mr_val
                .get("description")
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .to_string();

            let files = changes_val
                .get("changes")
                .and_then(|x| x.as_array())
                .map(|arr| {
                    arr.iter()
                        .map(|f| {
                            let status = if f.get("new_file").and_then(|x| x.as_bool()).unwrap_or(false) {
                                "added"
                            } else if f.get("deleted_file").and_then(|x| x.as_bool()).unwrap_or(false) {
                                "deleted"
                            } else if f.get("renamed_file").and_then(|x| x.as_bool()).unwrap_or(false) {
                                "renamed"
                            } else {
                                "modified"
                            };
                            let patch = f
                                .get("diff")
                                .and_then(|x| x.as_str())
                                .unwrap_or("")
                                .to_string();
                            let additions = patch
                                .lines()
                                .filter(|l| l.starts_with('+') && !l.starts_with("+++"))
                                .count() as u64;
                            let deletions = patch
                                .lines()
                                .filter(|l| l.starts_with('-') && !l.starts_with("---"))
                                .count() as u64;
                            PullRequestFile {
                                path: f
                                    .get("new_path")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                status: status.to_string(),
                                additions,
                                deletions,
                                patch,
                            }
                        })
                        .collect()
                })
                .unwrap_or_default();

            let mut comments: Vec<PullRequestComment> = notes_val
                .as_array()
                .map(|arr| {
                    arr.iter()
                        .filter(|n| !n.get("system").and_then(|x| x.as_bool()).unwrap_or(false))
                        .map(|n| PullRequestComment {
                            id: format!("n-{}", n.get("id").and_then(|x| x.as_u64()).unwrap_or(0)),
                            author: n
                                .get("author")
                                .and_then(|a| a.get("username"))
                                .and_then(|x| x.as_str())
                                .unwrap_or("unknown")
                                .to_string(),
                            body: n
                                .get("body")
                                .and_then(|x| x.as_str())
                                .unwrap_or("")
                                .to_string(),
                            created_at: n
                                .get("created_at")
                                .and_then(|x| x.as_str())
                                .unwrap_or("")
                                .to_string(),
                            kind: "comment".to_string(),
                            state: None,
                        })
                        .collect()
                })
                .unwrap_or_default();
            comments.sort_by(|a, b| a.created_at.cmp(&b.created_at));

            Ok(PullRequestDetail {
                summary,
                body,
                files,
                comments,
            })
        }
        HostingProviderKind::Unknown => Err(GitError::ParseError(
            "Unsupported remote host.".to_string(),
        )),
    }
}

pub async fn create_pull_request_api(
    info: &HostingRemoteInfo,
    title: &str,
    body: &str,
    head_branch: &str,
    base_branch: &str,
    draft: bool,
    user_token: Option<&str>,
) -> GitResult<PullRequestSummary> {
    let token = resolve_token(info, user_token).await;
    if token.is_none() {
        return Err(GitError::ParseError(
            "Authentication required: add a Personal Access Token or sign in with `gh auth login`."
                .to_string(),
        ));
    }
    match info.provider {
        HostingProviderKind::Github => {
            let url = format!(
                "https://api.github.com/repos/{}/{}/pulls",
                info.owner, info.repo
            );
            let payload = serde_json::json!({
                "title": title.trim(),
                "body": body,
                "head": head_branch.trim(),
                "base": base_branch.trim(),
                "draft": draft,
            });
            let val = curl_json("POST", &url, &github_headers(token.as_deref()), Some(&payload)).await?;
            Ok(parse_github_pr_summary(&val))
        }
        HostingProviderKind::Gitlab => {
            let encoded = url_encode_path(&info.project_path);
            let url = format!(
                "https://{}/api/v4/projects/{}/merge_requests",
                info.host, encoded
            );
            let final_title = if draft && !title.trim().starts_with("Draft:") {
                format!("Draft: {}", title.trim())
            } else {
                title.trim().to_string()
            };
            let payload = serde_json::json!({
                "title": final_title,
                "description": body,
                "source_branch": head_branch.trim(),
                "target_branch": base_branch.trim(),
            });
            let val = curl_json("POST", &url, &gitlab_headers(token.as_deref()), Some(&payload)).await?;
            Ok(parse_gitlab_mr_summary(&val))
        }
        HostingProviderKind::Unknown => Err(GitError::ParseError(
            "Unsupported remote host.".to_string(),
        )),
    }
}

pub async fn submit_pr_review_api(
    info: &HostingRemoteInfo,
    number: u64,
    event: &str,
    body: &str,
    user_token: Option<&str>,
) -> GitResult<()> {
    let token = resolve_token(info, user_token).await;
    if token.is_none() {
        return Err(GitError::ParseError(
            "Authentication required to submit a review or comment.".to_string(),
        ));
    }
    match info.provider {
        HostingProviderKind::Github => {
            let headers = github_headers(token.as_deref());
            if event == "COMMENT" && !body.trim().is_empty() {
                let url = format!(
                    "https://api.github.com/repos/{}/{}/issues/{}/comments",
                    info.owner, info.repo, number
                );
                let payload = serde_json::json!({ "body": body.trim() });
                curl_json("POST", &url, &headers, Some(&payload)).await?;
            } else {
                let url = format!(
                    "https://api.github.com/repos/{}/{}/pulls/{}/reviews",
                    info.owner, info.repo, number
                );
                let payload = serde_json::json!({
                    "event": event,
                    "body": body.trim(),
                });
                curl_json("POST", &url, &headers, Some(&payload)).await?;
            }
            Ok(())
        }
        HostingProviderKind::Gitlab => {
            let headers = gitlab_headers(token.as_deref());
            let encoded = url_encode_path(&info.project_path);
            if event == "APPROVE" {
                let url = format!(
                    "https://{}/api/v4/projects/{}/merge_requests/{}/approve",
                    info.host, encoded, number
                );
                curl_json("POST", &url, &headers, None).await?;
            }
            if !body.trim().is_empty() {
                let note_url = format!(
                    "https://{}/api/v4/projects/{}/merge_requests/{}/notes",
                    info.host, encoded, number
                );
                let payload = serde_json::json!({ "body": body.trim() });
                curl_json("POST", &note_url, &headers, Some(&payload)).await?;
            }
            Ok(())
        }
        HostingProviderKind::Unknown => Err(GitError::ParseError(
            "Unsupported remote host.".to_string(),
        )),
    }
}

pub async fn merge_pull_request_api(
    info: &HostingRemoteInfo,
    number: u64,
    method: &str,
    user_token: Option<&str>,
) -> GitResult<()> {
    let token = resolve_token(info, user_token).await;
    if token.is_none() {
        return Err(GitError::ParseError(
            "Authentication required to merge a Pull Request.".to_string(),
        ));
    }
    match info.provider {
        HostingProviderKind::Github => {
            let url = format!(
                "https://api.github.com/repos/{}/{}/pulls/{}/merge",
                info.owner, info.repo, number
            );
            let merge_method = match method {
                "squash" => "squash",
                "rebase" => "rebase",
                _ => "merge",
            };
            let payload = serde_json::json!({ "merge_method": merge_method });
            curl_json("PUT", &url, &github_headers(token.as_deref()), Some(&payload)).await?;
            Ok(())
        }
        HostingProviderKind::Gitlab => {
            let encoded = url_encode_path(&info.project_path);
            let url = format!(
                "https://{}/api/v4/projects/{}/merge_requests/{}/merge",
                info.host, encoded, number
            );
            let payload = serde_json::json!({ "squash": method == "squash" });
            curl_json("PUT", &url, &gitlab_headers(token.as_deref()), Some(&payload)).await?;
            Ok(())
        }
        HostingProviderKind::Unknown => Err(GitError::ParseError(
            "Unsupported remote host.".to_string(),
        )),
    }
}

pub fn pr_fetch_refspec(provider: &HostingProviderKind, number: u64, local_branch: &str) -> String {
    match provider {
        HostingProviderKind::Gitlab => format!("merge-requests/{}/head:{}", number, local_branch),
        _ => format!("pull/{}/head:{}", number, local_branch),
    }
}

fn normalize_ci_status(status: &str, conclusion: Option<&str>) -> String {
    if let Some(c) = conclusion.filter(|s| !s.is_empty()) {
        return match c {
            "success" => "success".to_string(),
            "failure" | "timed_out" | "action_required" => "failed".to_string(),
            "cancelled" | "skipped" | "neutral" | "stale" => "cancelled".to_string(),
            other => other.to_string(),
        };
    }
    match status {
        "completed" | "success" | "passed" => "success".to_string(),
        "failed" | "failure" => "failed".to_string(),
        "in_progress" | "running" => "running".to_string(),
        "queued" | "pending" | "waiting" | "created" | "preparing" | "requested" => {
            "queued".to_string()
        }
        "canceled" | "cancelled" | "skipped" | "manual" => "cancelled".to_string(),
        other => other.to_string(),
    }
}

pub async fn list_pipeline_runs_api(
    info: &HostingRemoteInfo,
    branch_filter: Option<&str>,
    user_token: Option<&str>,
) -> GitResult<Vec<PipelineRunSummary>> {
    let token = resolve_token(info, user_token).await;
    let clean_branch = branch_filter.map(|s| s.trim()).filter(|s| !s.is_empty());

    match info.provider {
        HostingProviderKind::Github => {
            let mut url = format!(
                "https://api.github.com/repos/{}/{}/actions/runs?per_page=35",
                info.owner, info.repo
            );
            if let Some(b) = clean_branch {
                url.push_str(&format!("&branch={}", url_encode_path(b)));
            }
            let val = curl_json("GET", &url, &github_headers(token.as_deref()), None).await?;
            let runs = val
                .get("workflow_runs")
                .and_then(|x| x.as_array())
                .map(|arr| {
                    arr.iter()
                        .map(|r| {
                            let raw_status = r.get("status").and_then(|x| x.as_str()).unwrap_or("");
                            let raw_conclusion = r.get("conclusion").and_then(|x| x.as_str());
                            let sha = r.get("head_sha").and_then(|x| x.as_str()).unwrap_or("");
                            PipelineRunSummary {
                                id: r.get("id").and_then(|x| x.as_u64()).unwrap_or(0),
                                name: r
                                    .get("name")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("Workflow")
                                    .to_string(),
                                display_title: r
                                    .get("display_title")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                status: normalize_ci_status(raw_status, raw_conclusion),
                                branch: r
                                    .get("head_branch")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                short_sha: sha.chars().take(7).collect(),
                                actor: r
                                    .get("actor")
                                    .and_then(|a| a.get("login"))
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                event: r
                                    .get("event")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("push")
                                    .to_string(),
                                html_url: r
                                    .get("html_url")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                created_at: r
                                    .get("created_at")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                updated_at: r
                                    .get("updated_at")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                            }
                        })
                        .collect()
                })
                .unwrap_or_default();
            Ok(runs)
        }
        HostingProviderKind::Gitlab => {
            let encoded = url_encode_path(&info.project_path);
            let mut url = format!(
                "https://{}/api/v4/projects/{}/pipelines?per_page=35",
                info.host, encoded
            );
            if let Some(b) = clean_branch {
                url.push_str(&format!("&ref={}", url_encode_path(b)));
            }
            let val = curl_json("GET", &url, &gitlab_headers(token.as_deref()), None).await?;
            let runs = val
                .as_array()
                .map(|arr| {
                    arr.iter()
                        .map(|p| {
                            let id = p.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                            let raw_status = p.get("status").and_then(|x| x.as_str()).unwrap_or("");
                            let sha = p.get("sha").and_then(|x| x.as_str()).unwrap_or("");
                            let branch = p.get("ref").and_then(|x| x.as_str()).unwrap_or("").to_string();
                            let source = p.get("source").and_then(|x| x.as_str()).unwrap_or("push").to_string();
                            PipelineRunSummary {
                                id,
                                name: format!("Pipeline #{}", id),
                                display_title: format!("{} ({})", branch, source),
                                status: normalize_ci_status(raw_status, None),
                                branch,
                                short_sha: sha.chars().take(7).collect(),
                                actor: p
                                    .pointer("/user/name")
                                    .and_then(|x| x.as_str())
                                    .or_else(|| p.pointer("/user/username").and_then(|x| x.as_str()))
                                    .unwrap_or("")
                                    .to_string(),
                                event: source,
                                html_url: p
                                    .get("web_url")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                created_at: p
                                    .get("created_at")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                updated_at: p
                                    .get("updated_at")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                            }
                        })
                        .collect()
                })
                .unwrap_or_default();
            Ok(runs)
        }
        HostingProviderKind::Unknown => Err(GitError::ParseError(
            "Unsupported remote host. Configure a GitHub or GitLab remote URL.".to_string(),
        )),
    }
}

pub async fn get_pipeline_jobs_api(
    info: &HostingRemoteInfo,
    run_id: u64,
    user_token: Option<&str>,
) -> GitResult<Vec<PipelineJobSummary>> {
    let token = resolve_token(info, user_token).await;
    match info.provider {
        HostingProviderKind::Github => {
            let url = format!(
                "https://api.github.com/repos/{}/{}/actions/runs/{}/jobs?per_page=50",
                info.owner, info.repo, run_id
            );
            let val = curl_json("GET", &url, &github_headers(token.as_deref()), None).await?;
            let jobs = val
                .get("jobs")
                .and_then(|x| x.as_array())
                .map(|arr| {
                    arr.iter()
                        .map(|j| {
                            let raw_status = j.get("status").and_then(|x| x.as_str()).unwrap_or("");
                            let raw_conclusion = j.get("conclusion").and_then(|x| x.as_str());
                            let steps = j
                                .get("steps")
                                .and_then(|x| x.as_array())
                                .map(|sarr| {
                                    sarr.iter()
                                        .map(|s| {
                                            let ss = s.get("status").and_then(|x| x.as_str()).unwrap_or("");
                                            let sc = s.get("conclusion").and_then(|x| x.as_str());
                                            PipelineStepSummary {
                                                name: s
                                                    .get("name")
                                                    .and_then(|x| x.as_str())
                                                    .unwrap_or("")
                                                    .to_string(),
                                                status: normalize_ci_status(ss, sc),
                                                number: s
                                                    .get("number")
                                                    .and_then(|x| x.as_u64())
                                                    .unwrap_or(0),
                                            }
                                        })
                                        .collect()
                                })
                                .unwrap_or_default();

                            PipelineJobSummary {
                                id: j.get("id").and_then(|x| x.as_u64()).unwrap_or(0),
                                name: j
                                    .get("name")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("Job")
                                    .to_string(),
                                stage: "job".to_string(),
                                status: normalize_ci_status(raw_status, raw_conclusion),
                                html_url: j
                                    .get("html_url")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                started_at: j
                                    .get("started_at")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                completed_at: j
                                    .get("completed_at")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                steps,
                            }
                        })
                        .collect()
                })
                .unwrap_or_default();
            Ok(jobs)
        }
        HostingProviderKind::Gitlab => {
            let encoded = url_encode_path(&info.project_path);
            let url = format!(
                "https://{}/api/v4/projects/{}/pipelines/{}/jobs?per_page=50",
                info.host, encoded, run_id
            );
            let val = curl_json("GET", &url, &gitlab_headers(token.as_deref()), None).await?;
            let jobs = val
                .as_array()
                .map(|arr| {
                    arr.iter()
                        .map(|j| {
                            let raw_status = j.get("status").and_then(|x| x.as_str()).unwrap_or("");
                            PipelineJobSummary {
                                id: j.get("id").and_then(|x| x.as_u64()).unwrap_or(0),
                                name: j
                                    .get("name")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("Job")
                                    .to_string(),
                                stage: j
                                    .get("stage")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("stage")
                                    .to_string(),
                                status: normalize_ci_status(raw_status, None),
                                html_url: j
                                    .get("web_url")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                started_at: j
                                    .get("started_at")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                completed_at: j
                                    .get("finished_at")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                steps: Vec::new(),
                            }
                        })
                        .collect()
                })
                .unwrap_or_default();
            Ok(jobs)
        }
        HostingProviderKind::Unknown => Err(GitError::ParseError(
            "Unsupported remote host.".to_string(),
        )),
    }
}

pub async fn rerun_pipeline_api(
    info: &HostingRemoteInfo,
    run_id: u64,
    failed_only: bool,
    user_token: Option<&str>,
) -> GitResult<()> {
    let token = resolve_token(info, user_token).await;
    if token.is_none() {
        return Err(GitError::ParseError(
            "Authentication required to re-run workflows or pipelines.".to_string(),
        ));
    }
    match info.provider {
        HostingProviderKind::Github => {
            let suffix = if failed_only {
                "rerun-failed-jobs"
            } else {
                "rerun"
            };
            let url = format!(
                "https://api.github.com/repos/{}/{}/actions/runs/{}/{}",
                info.owner, info.repo, run_id, suffix
            );
            curl_json("POST", &url, &github_headers(token.as_deref()), None).await?;
            Ok(())
        }
        HostingProviderKind::Gitlab => {
            let encoded = url_encode_path(&info.project_path);
            let url = format!(
                "https://{}/api/v4/projects/{}/pipelines/{}/retry",
                info.host, encoded, run_id
            );
            curl_json("POST", &url, &gitlab_headers(token.as_deref()), None).await?;
            Ok(())
        }
        HostingProviderKind::Unknown => Err(GitError::ParseError(
            "Unsupported remote host.".to_string(),
        )),
    }
}

pub async fn cancel_pipeline_api(
    info: &HostingRemoteInfo,
    run_id: u64,
    user_token: Option<&str>,
) -> GitResult<()> {
    let token = resolve_token(info, user_token).await;
    if token.is_none() {
        return Err(GitError::ParseError(
            "Authentication required to cancel workflows or pipelines.".to_string(),
        ));
    }
    match info.provider {
        HostingProviderKind::Github => {
            let url = format!(
                "https://api.github.com/repos/{}/{}/actions/runs/{}/cancel",
                info.owner, info.repo, run_id
            );
            curl_json("POST", &url, &github_headers(token.as_deref()), None).await?;
            Ok(())
        }
        HostingProviderKind::Gitlab => {
            let encoded = url_encode_path(&info.project_path);
            let url = format!(
                "https://{}/api/v4/projects/{}/pipelines/{}/cancel",
                info.host, encoded, run_id
            );
            curl_json("POST", &url, &gitlab_headers(token.as_deref()), None).await?;
            Ok(())
        }
        HostingProviderKind::Unknown => Err(GitError::ParseError(
            "Unsupported remote host.".to_string(),
        )),
    }
}

#[allow(dead_code)]
pub fn _unused_path_ref(_p: &Path) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_github_and_gitlab_remotes() {
        let gh = parse_hosting_remote_url("https://github.com/duyhungg/gitspace.git");
        assert_eq!(gh.provider, HostingProviderKind::Github);
        assert_eq!(gh.owner, "duyhungg");
        assert_eq!(gh.repo, "gitspace");

        let gh_ssh = parse_hosting_remote_url("git@github.com:duyhungg/gitspace.git");
        assert_eq!(gh_ssh.provider, HostingProviderKind::Github);
        assert_eq!(gh_ssh.project_path, "duyhungg/gitspace");

        let gl = parse_hosting_remote_url("git@gitlab.company.com:team/sub/service.git");
        assert_eq!(gl.provider, HostingProviderKind::Gitlab);
        assert_eq!(gl.host, "gitlab.company.com");
        assert_eq!(gl.project_path, "team/sub/service");
    }
}
