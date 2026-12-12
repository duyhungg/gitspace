use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::error::{GitError, GitResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DiffLineKind {
    Context,
    Addition,
    Deletion,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    pub index: usize,
    pub kind: DiffLineKind,
    pub old_lineno: Option<u32>,
    pub new_lineno: Option<u32>,
    pub content: String,
    pub has_newline: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffHunk {
    pub index: usize,
    pub header: String,
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    pub old_path: String,
    pub new_path: String,
    pub is_binary: bool,
    pub header_lines: Vec<String>,
    pub hunks: Vec<DiffHunk>,
}

/// Parse standard Unified Diff output from `git diff --no-color --no-ext-diff`.
pub fn parse_unified_diff(raw: &str) -> Vec<FileDiff> {
    let mut files: Vec<FileDiff> = Vec::new();
    let mut current_file: Option<FileDiff> = None;
    let mut current_hunk: Option<DiffHunk> = None;
    let mut old_cursor: u32 = 0;
    let mut new_cursor: u32 = 0;

    for raw_line in raw.lines() {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);

        if line.starts_with("diff --git ") {
            if let Some(mut f) = current_file.take() {
                if let Some(h) = current_hunk.take() {
                    f.hunks.push(h);
                }
                files.push(f);
            }
            let (old_path, new_path) = extract_diff_git_paths(line);
            current_file = Some(FileDiff {
                old_path,
                new_path,
                is_binary: false,
                header_lines: vec![line.to_string()],
                hunks: Vec::new(),
            });
            continue;
        }

        let Some(file) = current_file.as_mut() else {
            continue;
        };

        if line.starts_with("@@ ") {
            if let Some(h) = current_hunk.take() {
                file.hunks.push(h);
            }
            if let Some((old_start, old_lines, new_start, new_lines)) = parse_hunk_header(line) {
                old_cursor = old_start;
                new_cursor = new_start;
                let hunk_index = file.hunks.len();
                current_hunk = Some(DiffHunk {
                    index: hunk_index,
                    header: line.to_string(),
                    old_start,
                    old_lines,
                    new_start,
                    new_lines,
                    lines: Vec::new(),
                });
            }
            continue;
        }

        if let Some(hunk) = current_hunk.as_mut() {
            if line == r"\ No newline at end of file" {
                if let Some(last) = hunk.lines.last_mut() {
                    last.has_newline = false;
                }
                continue;
            }

            let line_idx = hunk.lines.len();
            if let Some(added) = line.strip_prefix('+') {
                hunk.lines.push(DiffLine {
                    index: line_idx,
                    kind: DiffLineKind::Addition,
                    old_lineno: None,
                    new_lineno: Some(new_cursor),
                    content: added.to_string(),
                    has_newline: true,
                });
                new_cursor += 1;
            } else if let Some(deleted) = line.strip_prefix('-') {
                hunk.lines.push(DiffLine {
                    index: line_idx,
                    kind: DiffLineKind::Deletion,
                    old_lineno: Some(old_cursor),
                    new_lineno: None,
                    content: deleted.to_string(),
                    has_newline: true,
                });
                old_cursor += 1;
            } else {
                let context = line.strip_prefix(' ').unwrap_or(line);
                hunk.lines.push(DiffLine {
                    index: line_idx,
                    kind: DiffLineKind::Context,
                    old_lineno: Some(old_cursor),
                    new_lineno: Some(new_cursor),
                    content: context.to_string(),
                    has_newline: true,
                });
                old_cursor += 1;
                new_cursor += 1;
            }
        } else {
            if line.starts_with("Binary files ") || line.starts_with("GIT binary patch") {
                file.is_binary = true;
            }
            if let Some(old_p) = line.strip_prefix("--- ") {
                file.old_path = old_p.strip_prefix("a/").unwrap_or(old_p).to_string();
            } else if let Some(new_p) = line.strip_prefix("+++ ") {
                file.new_path = new_p.strip_prefix("b/").unwrap_or(new_p).to_string();
            }
            file.header_lines.push(line.to_string());
        }
    }

    if let Some(mut f) = current_file {
        if let Some(h) = current_hunk {
            f.hunks.push(h);
        }
        files.push(f);
    }

    files
}

/// Build a valid Unified Diff patch for a single hunk, or for a subset of selected line indices
/// within that hunk, suitable for `git apply --cached --unidiff-zero -`.
///
/// * When `is_unstaging` is `false` (staging from working tree -> index):
///   - Unselected `Addition` lines are omitted.
///   - Unselected `Deletion` lines become `Context` lines (because they still exist in the index).
/// * When `is_unstaging` is `true` (unstaging from index -> HEAD via `--reverse` or forward patch):
///   We generate a forward patch representing the changes to revert with `git apply --cached --reverse --unidiff-zero -`:
///   - Unselected `Deletion` lines are omitted.
///   - Unselected `Addition` lines become `Context` lines (because they remain in the index).
pub fn build_partial_hunk_patch(
    file: &FileDiff,
    hunk_index: usize,
    selected_lines: Option<&[usize]>,
    is_unstaging: bool,
) -> GitResult<String> {
    let hunk = file
        .hunks
        .get(hunk_index)
        .ok_or_else(|| GitError::ParseError(format!("Hunk index {} out of bounds", hunk_index)))?;

    let selection: Option<HashSet<usize>> =
        selected_lines.map(|indices| indices.iter().copied().collect());

    let mut body_lines: Vec<(char, &DiffLine)> = Vec::new();
    let mut old_count: u32 = 0;
    let mut new_count: u32 = 0;
    let mut has_effective_change = false;

    for line in &hunk.lines {
        let is_selected = selection
            .as_ref()
            .map(|set| set.contains(&line.index))
            .unwrap_or(true);

        match line.kind {
            DiffLineKind::Context => {
                body_lines.push((' ', line));
                old_count += 1;
                new_count += 1;
            }
            DiffLineKind::Addition => {
                if is_selected {
                    body_lines.push(('+', line));
                    new_count += 1;
                    has_effective_change = true;
                } else if is_unstaging {
                    // When applying with `--reverse` on the index, unselected additions already live in the index.
                    body_lines.push((' ', line));
                    old_count += 1;
                    new_count += 1;
                }
            }
            DiffLineKind::Deletion => {
                if is_selected {
                    body_lines.push(('-', line));
                    old_count += 1;
                    has_effective_change = true;
                } else if !is_unstaging {
                    // When staging into the index, unselected deletions remain present in the index.
                    body_lines.push((' ', line));
                    old_count += 1;
                    new_count += 1;
                }
            }
        }
    }

    if !has_effective_change {
        return Err(GitError::ParseError(
            "No addition or deletion lines were selected to stage/unstage".to_string(),
        ));
    }

    let mut patch = String::new();
    for header in &file.header_lines {
        patch.push_str(header);
        patch.push('\n');
    }

    patch.push_str(&format!(
        "@@ -{},{} +{},{} @@\n",
        hunk.old_start, old_count, hunk.new_start, new_count
    ));

    for (prefix, line) in body_lines {
        patch.push(prefix);
        patch.push_str(&line.content);
        patch.push('\n');
        if !line.has_newline {
            patch.push_str("\\ No newline at end of file\n");
        }
    }

    Ok(patch)
}

fn extract_diff_git_paths(line: &str) -> (String, String) {
    let rest = line.strip_prefix("diff --git ").unwrap_or("");
    let mut parts = rest.splitn(2, " b/");
    let first = parts.next().unwrap_or("");
    let old_path = first.strip_prefix("a/").unwrap_or(first).to_string();
    let new_path = parts.next().unwrap_or(&old_path).to_string();
    (old_path, new_path)
}

fn parse_hunk_header(line: &str) -> Option<(u32, u32, u32, u32)> {
    // Example: @@ -10,5 +10,7 @@ fn example()
    let after_prefix = line.strip_prefix("@@ -")?;
    let end_idx = after_prefix.find(" @@")?;
    let range_part = &after_prefix[..end_idx];
    let mut sides = range_part.split(" +");
    let (old_start, old_lines) = parse_range_pair(sides.next()?)?;
    let (new_start, new_lines) = parse_range_pair(sides.next()?)?;
    Some((old_start, old_lines, new_start, new_lines))
}

fn parse_range_pair(spec: &str) -> Option<(u32, u32)> {
    if let Some((start_s, count_s)) = spec.split_once(',') {
        Some((start_s.parse().ok()?, count_s.parse().ok()?))
    } else {
        Some((spec.parse().ok()?, 1))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_DIFF: &str = "\
diff --git a/src/app.rs b/src/app.rs
index 1111111..2222222 100644
--- a/src/app.rs
+++ b/src/app.rs
@@ -1,4 +1,5 @@
 fn main() {
-    println!(\"old\");
+    println!(\"new 1\");
+    println!(\"new 2\");
 }
";

    #[test]
    fn parses_hunks_and_builds_single_line_stage_patch() {
        let files = parse_unified_diff(SAMPLE_DIFF);
        assert_eq!(files.len(), 1);
        let file = &files[0];
        assert_eq!(file.hunks.len(), 1);
        assert_eq!(file.hunks[0].lines.len(), 5);

        // Select only line index 2 (`+    println!("new 1");`), leaving deletion (idx 1) and second addition (idx 3) unstaged.
        let patch = build_partial_hunk_patch(file, 0, Some(&[2]), false).expect("valid line patch");
        assert!(patch.contains("@@ -1,3 +1,4 @@"));
        assert!(patch.contains("     println!(\"old\");\n"));
        assert!(patch.contains("+    println!(\"new 1\");\n"));
        assert!(!patch.contains("new 2"));
    }
}
