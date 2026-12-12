use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::GitResult;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FileChangeKind {
    Added,
    Modified,
    Deleted,
    Renamed,
    Copied,
    TypeChanged,
    Untracked,
    Conflicted,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RepoOperationState {
    #[default]
    Normal,
    Merging,
    Rebasing,
    CherryPicking,
    Reverting,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkingFileChange {
    pub path: String,
    pub original_path: Option<String>,
    pub kind: FileChangeKind,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchHeadInfo {
    pub oid: Option<String>,
    pub head: String,
    pub is_detached: bool,
    pub is_unborn: bool,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoStatusSnapshot {
    pub repo_path: String,
    pub branch: BranchHeadInfo,
    pub operation_state: RepoOperationState,
    pub staged: Vec<WorkingFileChange>,
    pub unstaged: Vec<WorkingFileChange>,
    pub conflicted: Vec<WorkingFileChange>,
}

/// Detect active multi-step Git operations (`merge`, `rebase`, `cherry-pick`, `revert`) from `.git`.
pub fn detect_operation_state(git_dir: &Path) -> RepoOperationState {
    if git_dir.join("rebase-merge").exists()
        || git_dir.join("rebase-apply").exists()
        || git_dir.join("REBASE_HEAD").exists()
    {
        RepoOperationState::Rebasing
    } else if git_dir.join("MERGE_HEAD").exists() {
        RepoOperationState::Merging
    } else if git_dir.join("CHERRY_PICK_HEAD").exists() {
        RepoOperationState::CherryPicking
    } else if git_dir.join("REVERT_HEAD").exists() {
        RepoOperationState::Reverting
    } else {
        RepoOperationState::Normal
    }
}

/// Parse NUL-delimited output from `git status --porcelain=v2 --branch --untracked-files=all -z`.
pub fn parse_porcelain_v2_z(repo_path: &str, raw: &[u8]) -> GitResult<RepoStatusSnapshot> {
    let mut snapshot = RepoStatusSnapshot {
        repo_path: repo_path.to_string(),
        ..Default::default()
    };

    let mut entries = raw.split(|b| *b == 0);

    while let Some(entry_bytes) = entries.next() {
        if entry_bytes.is_empty() {
            continue;
        }
        let entry = String::from_utf8_lossy(entry_bytes);

        if let Some(header) = entry.strip_prefix("# ") {
            parse_branch_header(header, &mut snapshot.branch);
            continue;
        }

        if let Some(rest) = entry.strip_prefix("? ") {
            snapshot.unstaged.push(WorkingFileChange {
                path: rest.to_string(),
                original_path: None,
                kind: FileChangeKind::Untracked,
            });
            continue;
        }

        if entry.starts_with("1 ") {
            // Format: 1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>
            let mut parts = entry.splitn(9, ' ');
            let _tag = parts.next();
            let xy = parts.next().unwrap_or("..");
            let path = parts.nth(6).unwrap_or("").to_string();
            let mut chars = xy.chars();
            let x = chars.next().unwrap_or('.');
            let y = chars.next().unwrap_or('.');

            if let Some(kind) = map_status_code(x) {
                snapshot.staged.push(WorkingFileChange {
                    path: path.clone(),
                    original_path: None,
                    kind,
                });
            }
            if let Some(kind) = map_status_code(y) {
                snapshot.unstaged.push(WorkingFileChange {
                    path,
                    original_path: None,
                    kind,
                });
            }
            continue;
        }

        if entry.starts_with("2 ") {
            // Format: 2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path>\0<origPath>\0
            let mut parts = entry.splitn(10, ' ');
            let _tag = parts.next();
            let xy = parts.next().unwrap_or("..");
            let path = parts.nth(7).unwrap_or("").to_string();
            let orig_path = entries
                .next()
                .map(|b| String::from_utf8_lossy(b).into_owned());

            let mut chars = xy.chars();
            let x = chars.next().unwrap_or('.');
            let y = chars.next().unwrap_or('.');

            if let Some(kind) = map_status_code(x) {
                snapshot.staged.push(WorkingFileChange {
                    path: path.clone(),
                    original_path: orig_path.clone(),
                    kind,
                });
            }
            if let Some(kind) = map_status_code(y) {
                snapshot.unstaged.push(WorkingFileChange {
                    path,
                    original_path: orig_path,
                    kind,
                });
            }
            continue;
        }

        if entry.starts_with("u ") {
            // Format: u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>
            let mut parts = entry.splitn(11, ' ');
            let path = parts.nth(10).unwrap_or("").to_string();
            snapshot.conflicted.push(WorkingFileChange {
                path,
                original_path: None,
                kind: FileChangeKind::Conflicted,
            });
        }
    }

    Ok(snapshot)
}

fn parse_branch_header(header: &str, branch: &mut BranchHeadInfo) {
    if let Some(oid) = header.strip_prefix("branch.oid ") {
        if oid == "(initial)" {
            branch.is_unborn = true;
            branch.oid = None;
        } else {
            branch.oid = Some(oid.to_string());
        }
    } else if let Some(head) = header.strip_prefix("branch.head ") {
        if head == "(detached)" {
            branch.is_detached = true;
            branch.head = "HEAD (detached)".to_string();
        } else {
            branch.head = head.to_string();
        }
    } else if let Some(upstream) = header.strip_prefix("branch.upstream ") {
        branch.upstream = Some(upstream.to_string());
    } else if let Some(ab) = header.strip_prefix("branch.ab ") {
        for token in ab.split_whitespace() {
            if let Some(a) = token.strip_prefix('+') {
                branch.ahead = a.parse().unwrap_or(0);
            } else if let Some(b) = token.strip_prefix('-') {
                branch.behind = b.parse().unwrap_or(0);
            }
        }
    }
}

fn map_status_code(c: char) -> Option<FileChangeKind> {
    match c {
        '.' => None,
        'A' => Some(FileChangeKind::Added),
        'M' => Some(FileChangeKind::Modified),
        'D' => Some(FileChangeKind::Deleted),
        'R' => Some(FileChangeKind::Renamed),
        'C' => Some(FileChangeKind::Copied),
        'T' => Some(FileChangeKind::TypeChanged),
        'U' => Some(FileChangeKind::Conflicted),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_branch_and_changes_from_porcelain_v2_nul() {
        let sample = b"# branch.oid 1a2b3c4d\0# branch.head main\0# branch.upstream origin/main\0# branch.ab +2 -1\01 MM N... 100644 100644 100644 aaaa bbbb src/main.rs\02 R. N... 100644 100644 100644 cccc dddd R100 src/new_name.rs\0src/old_name.rs\0? README.md\0";
        let parsed = parse_porcelain_v2_z("/tmp/demo", sample).expect("valid porcelain v2");

        assert_eq!(parsed.branch.head, "main");
        assert_eq!(parsed.branch.ahead, 2);
        assert_eq!(parsed.branch.behind, 1);
        assert_eq!(parsed.operation_state, RepoOperationState::Normal);
        assert_eq!(parsed.staged.len(), 2);
        assert_eq!(parsed.unstaged.len(), 2);
        assert_eq!(parsed.staged[1].path, "src/new_name.rs");
        assert_eq!(
            parsed.staged[1].original_path.as_deref(),
            Some("src/old_name.rs")
        );
        assert_eq!(parsed.unstaged[1].kind, FileChangeKind::Untracked);
    }
}
