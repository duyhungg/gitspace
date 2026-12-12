use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagItem {
    pub name: String,
    pub short_oid: String,
    pub message: Option<String>,
    pub timestamp: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteItem {
    pub name: String,
    pub fetch_url: String,
    pub push_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmoduleItem {
    pub path: String,
    pub short_oid: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeItem {
    pub path: String,
    pub head_short_oid: String,
    pub branch: Option<String>,
    pub is_detached: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ResetMode {
    Soft,
    Mixed,
    Hard,
}

impl ResetMode {
    pub fn as_git_flag(self) -> &'static str {
        match self {
            ResetMode::Soft => "--soft",
            ResetMode::Mixed => "--mixed",
            ResetMode::Hard => "--hard",
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphQueryOptions {
    pub limit: Option<usize>,
    pub skip: Option<usize>,
    pub branch: Option<String>,
    pub search: Option<String>,
    pub author: Option<String>,
    pub file_path: Option<String>,
    pub code_search: Option<String>,
    pub code_search_mode: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitIdentity {
    pub user_name: String,
    pub user_email: String,
}

pub fn parse_remotes_verbose(raw: &str) -> Vec<RemoteItem> {
    let mut items: Vec<RemoteItem> = Vec::new();

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        // Format: `<name>\t<url> (fetch|push)`
        let mut parts = trimmed.split_whitespace();
        let Some(name) = parts.next() else { continue };
        let Some(url) = parts.next() else { continue };
        let kind = parts.next().unwrap_or("(fetch)");

        if let Some(existing) = items.iter_mut().find(|r| r.name == name) {
            if kind == "(push)" {
                existing.push_url = url.to_string();
            } else {
                existing.fetch_url = url.to_string();
            }
        } else {
            items.push(RemoteItem {
                name: name.to_string(),
                fetch_url: url.to_string(),
                push_url: url.to_string(),
            });
        }
    }

    items
}

pub fn parse_worktree_porcelain(raw: &str) -> Vec<WorktreeItem> {
    let mut worktrees = Vec::new();
    let mut current_path: Option<String> = None;
    let mut current_head = String::new();
    let mut current_branch: Option<String> = None;
    let mut is_detached = false;

    let flush = |worktrees: &mut Vec<WorktreeItem>,
                 path: &mut Option<String>,
                 head: &mut String,
                 branch: &mut Option<String>,
                 detached: &mut bool| {
        if let Some(p) = path.take() {
            let short = head.chars().take(7).collect();
            worktrees.push(WorktreeItem {
                path: p,
                head_short_oid: short,
                branch: branch.take(),
                is_detached: *detached,
            });
            head.clear();
            *detached = false;
        }
    };

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            flush(
                &mut worktrees,
                &mut current_path,
                &mut current_head,
                &mut current_branch,
                &mut is_detached,
            );
            continue;
        }

        if let Some(p) = trimmed.strip_prefix("worktree ") {
            flush(
                &mut worktrees,
                &mut current_path,
                &mut current_head,
                &mut current_branch,
                &mut is_detached,
            );
            current_path = Some(p.to_string());
        } else if let Some(h) = trimmed.strip_prefix("HEAD ") {
            current_head = h.to_string();
        } else if let Some(b) = trimmed.strip_prefix("branch ") {
            current_branch = Some(b.strip_prefix("refs/heads/").unwrap_or(b).to_string());
        } else if trimmed == "detached" {
            is_detached = true;
        }
    }

    flush(
        &mut worktrees,
        &mut current_path,
        &mut current_head,
        &mut current_branch,
        &mut is_detached,
    );

    worktrees
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_remotes_and_worktrees() {
        let remotes_out = "origin\thttps://github.com/duyhungg/gitspace.git (fetch)\norigin\thttps://github.com/duyhungg/gitspace.git (push)\n";
        let remotes = parse_remotes_verbose(remotes_out);
        assert_eq!(remotes.len(), 1);
        assert_eq!(remotes[0].name, "origin");

        let wt_out = "worktree /tmp/repo\nHEAD 1234567890abcdef\nbranch refs/heads/main\n\n";
        let wts = parse_worktree_porcelain(wt_out);
        assert_eq!(wts.len(), 1);
        assert_eq!(wts[0].branch.as_deref(), Some("main"));
        assert_eq!(wts[0].head_short_oid, "1234567");
    }
}
