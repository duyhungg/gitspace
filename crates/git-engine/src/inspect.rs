use serde::{Deserialize, Serialize};

use crate::status::FileChangeKind;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitFileDelta {
    pub path: String,
    pub original_path: Option<String>,
    pub kind: FileChangeKind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitDetails {
    pub oid: String,
    pub short_oid: String,
    pub parents: Vec<String>,
    pub author_name: String,
    pub author_email: String,
    pub author_timestamp: i64,
    pub committer_name: String,
    pub committer_email: String,
    pub committer_timestamp: i64,
    pub subject: String,
    pub body: String,
    pub files: Vec<CommitFileDelta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlameLine {
    pub line_number: usize,
    pub oid: String,
    pub short_oid: String,
    pub author_name: String,
    pub author_timestamp: i64,
    pub summary: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictChunk {
    pub index: usize,
    pub start_line: usize,
    pub end_line: usize,
    pub ours_label: String,
    pub theirs_label: String,
    pub ours_lines: Vec<String>,
    pub theirs_lines: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictFileDetails {
    pub file_path: String,
    pub base_content: Option<String>,
    pub ours_content: Option<String>,
    pub theirs_content: Option<String>,
    pub working_content: String,
    pub chunks: Vec<ConflictChunk>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "strategy", content = "content", rename_all = "camelCase")]
pub enum ConflictResolution {
    Ours,
    Theirs,
    Manual(String),
}

pub const COMMIT_DETAIL_HEADER_FORMAT: &str =
    "%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%cn%x1f%ce%x1f%ct%x1f%s%x1f%b";

pub fn parse_commit_header_and_files(header_raw: &str, diff_tree_z: &[u8]) -> CommitDetails {
    let fields: Vec<&str> = header_raw.splitn(11, '\x1f').collect();
    let get = |i: usize| fields.get(i).copied().unwrap_or("").trim().to_string();

    let parents = fields
        .get(2)
        .copied()
        .unwrap_or("")
        .split_whitespace()
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .collect();

    let files = parse_diff_tree_name_status_z(diff_tree_z);

    CommitDetails {
        oid: get(0),
        short_oid: get(1),
        parents,
        author_name: get(3),
        author_email: get(4),
        author_timestamp: get(5).parse::<i64>().unwrap_or(0),
        committer_name: get(6),
        committer_email: get(7),
        committer_timestamp: get(8).parse::<i64>().unwrap_or(0),
        subject: get(9),
        body: fields
            .get(10)
            .copied()
            .unwrap_or("")
            .trim_end()
            .to_string(),
        files,
    }
}

/// Parse NUL-separated output of `git diff-tree --root --no-commit-id --name-status -r -z -M <oid>`.
pub fn parse_diff_tree_name_status_z(raw: &[u8]) -> Vec<CommitFileDelta> {
    let mut tokens = raw.split(|b| *b == 0);
    let mut deltas = Vec::new();

    while let Some(status_bytes) = tokens.next() {
        if status_bytes.is_empty() {
            continue;
        }
        let status = String::from_utf8_lossy(status_bytes);
        let code = status.chars().next().unwrap_or('M');

        if code == 'R' || code == 'C' {
            let orig = tokens
                .next()
                .map(|b| String::from_utf8_lossy(b).into_owned())
                .unwrap_or_default();
            let new_path = tokens
                .next()
                .map(|b| String::from_utf8_lossy(b).into_owned())
                .unwrap_or_default();
            if !new_path.is_empty() {
                deltas.push(CommitFileDelta {
                    path: new_path,
                    original_path: Some(orig),
                    kind: if code == 'R' {
                        FileChangeKind::Renamed
                    } else {
                        FileChangeKind::Copied
                    },
                });
            }
        } else if let Some(path_bytes) = tokens.next() {
            let path = String::from_utf8_lossy(path_bytes).into_owned();
            if path.is_empty() {
                continue;
            }
            let kind = match code {
                'A' => FileChangeKind::Added,
                'D' => FileChangeKind::Deleted,
                'T' => FileChangeKind::TypeChanged,
                'U' => FileChangeKind::Conflicted,
                _ => FileChangeKind::Modified,
            };
            deltas.push(CommitFileDelta {
                path,
                original_path: None,
                kind,
            });
        }
    }

    deltas
}

/// Parse output of `git blame --line-porcelain -- <path>`.
pub fn parse_line_porcelain_blame(raw: &str) -> Vec<BlameLine> {
    let mut result = Vec::new();
    let mut current_oid = String::new();
    let mut current_author = String::new();
    let mut current_time: i64 = 0;
    let mut current_summary = String::new();
    let mut line_no: usize = 0;

    for raw_line in raw.lines() {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);

        if let Some(code) = line.strip_prefix('\t') {
            line_no += 1;
            let short_oid = current_oid.chars().take(7).collect();
            result.push(BlameLine {
                line_number: line_no,
                oid: current_oid.clone(),
                short_oid,
                author_name: current_author.clone(),
                author_timestamp: current_time,
                summary: current_summary.clone(),
                content: code.to_string(),
            });
            continue;
        }

        if let Some(author) = line.strip_prefix("author ") {
            current_author = author.to_string();
        } else if let Some(ts) = line.strip_prefix("author-time ") {
            current_time = ts.trim().parse::<i64>().unwrap_or(0);
        } else if let Some(sum) = line.strip_prefix("summary ") {
            current_summary = sum.to_string();
        } else {
            // Header line: `<40-hex-oid> <orig_line> <final_line> [<num_lines>]`
            let mut parts = line.split_whitespace();
            if let Some(first) = parts.next() {
                if first.len() >= 40 && first.chars().all(|c| c.is_ascii_hexdigit()) {
                    current_oid = first.to_string();
                }
            }
        }
    }

    result
}

/// Parse standard Git conflict markers (`<<<<<<<`, `|||||||`, `=======`, `>>>>>>>`) from a working file.
pub fn parse_conflict_markers(content: &str) -> Vec<ConflictChunk> {
    #[derive(PartialEq, Eq)]
    enum Section {
        Outside,
        Ours,
        Base,
        Theirs,
    }

    let mut chunks = Vec::new();
    let mut state = Section::Outside;
    let mut start_line = 0usize;
    let mut ours_label = String::new();
    let mut ours_lines: Vec<String> = Vec::new();
    let mut theirs_lines: Vec<String> = Vec::new();

    for (idx, raw_line) in content.lines().enumerate() {
        let line_num = idx + 1;
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);

        if state == Section::Outside {
            if let Some(label) = line.strip_prefix("<<<<<<<") {
                state = Section::Ours;
                start_line = line_num;
                ours_label = label.trim().to_string();
                ours_lines.clear();
                theirs_lines.clear();
            }
        } else if state == Section::Ours {
            if line.starts_with("|||||||") {
                state = Section::Base;
            } else if line.starts_with("=======") {
                state = Section::Theirs;
            } else {
                ours_lines.push(line.to_string());
            }
        } else if state == Section::Base {
            if line.starts_with("=======") {
                state = Section::Theirs;
            }
        } else if state == Section::Theirs {
            if let Some(t_label) = line.strip_prefix(">>>>>>>") {
                let chunk_idx = chunks.len();
                chunks.push(ConflictChunk {
                    index: chunk_idx,
                    start_line,
                    end_line: line_num,
                    ours_label: std::mem::take(&mut ours_label),
                    theirs_label: t_label.trim().to_string(),
                    ours_lines: std::mem::take(&mut ours_lines),
                    theirs_lines: std::mem::take(&mut theirs_lines),
                });
                state = Section::Outside;
            } else {
                theirs_lines.push(line.to_string());
            }
        }
    }

    chunks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_conflict_markers_into_chunks() {
        let sample = "\
fn greet() {
<<<<<<< HEAD
    println!(\"Hello from main\");
=======
    println!(\"Hello from feature\");
>>>>>>> feature/greeting
}
";
        let chunks = parse_conflict_markers(sample);
        assert_eq!(chunks.len(), 1);
        assert_eq!(chunks[0].ours_label, "HEAD");
        assert_eq!(chunks[0].theirs_label, "feature/greeting");
        assert_eq!(chunks[0].ours_lines, vec!["    println!(\"Hello from main\");"]);
        assert_eq!(
            chunks[0].theirs_lines,
            vec!["    println!(\"Hello from feature\");"]
        );
    }

    #[test]
    fn parses_line_porcelain_blame_output() {
        let sample = "\
0123456789abcdef0123456789abcdef01234567 1 1 1
author Alice
author-mail <alice@example.com>
author-time 1700000000
author-tz +0700
summary Initial commit
filename src/main.rs
\tfn main() {}
";
        let lines = parse_line_porcelain_blame(sample);
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].short_oid, "0123456");
        assert_eq!(lines[0].author_name, "Alice");
        assert_eq!(lines[0].content, "fn main() {}");
    }
}
