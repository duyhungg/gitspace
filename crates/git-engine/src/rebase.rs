use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{GitError, GitResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RebaseTodoAction {
    Pick,
    Reword,
    Squash,
    Fixup,
    Drop,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RebaseStepInput {
    pub oid: String,
    pub action: RebaseTodoAction,
    /// Optional updated commit message when `action == Reword` (or custom squash message).
    pub new_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RebaseCommitEntry {
    pub oid: String,
    pub short_oid: String,
    pub subject: String,
    pub author_name: String,
    pub author_timestamp: i64,
}

/// Convert a filesystem path to POSIX forward-slash notation so Git's `sh` (on both macOS and
/// Git for Windows) parses paths cleanly without interpreting Windows `\` as escape characters.
pub fn to_git_sh_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

/// Build a deterministic, zero-Vim `git-rebase-todo` script from user-ordered `RebaseStepInput` items.
///
/// * `Pick` -> `pick <oid>`
/// * `Reword` -> `pick <oid>` followed by `exec git commit --amend -F "<msg_file>"`
/// * `Squash` -> `squash <oid>` (combined non-interactively via `-c core.editor=true`), plus optional amend file
/// * `Fixup` -> `fixup <oid>`
/// * `Drop` -> `drop <oid>`
pub fn build_rebase_todo_script(
    steps: &[RebaseStepInput],
    scratch_dir: &Path,
) -> GitResult<(String, Vec<(PathBuf, String)>)> {
    if steps.is_empty() {
        return Err(GitError::ParseError(
            "Interactive rebase requires at least one commit step".to_string(),
        ));
    }

    // Validate that the first non-dropped commit is not Squash/Fixup (cannot squash into nothing)
    if let Some(first_kept) = steps.iter().find(|s| s.action != RebaseTodoAction::Drop) {
        if matches!(
            first_kept.action,
            RebaseTodoAction::Squash | RebaseTodoAction::Fixup
        ) {
            return Err(GitError::ParseError(
                "The oldest kept commit in an interactive rebase cannot be Squash or Fixup."
                    .to_string(),
            ));
        }
    }

    let mut script = String::new();
    let mut message_files: Vec<(PathBuf, String)> = Vec::new();

    for (idx, step) in steps.iter().enumerate() {
        let oid = step.oid.trim();
        if oid.is_empty() || !oid.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(GitError::ParseError(format!(
                "Invalid commit OID in rebase plan: '{}'",
                oid
            )));
        }

        match step.action {
            RebaseTodoAction::Pick => {
                script.push_str(&format!("pick {}\n", oid));
            }
            RebaseTodoAction::Reword => {
                script.push_str(&format!("pick {}\n", oid));
                if let Some(msg) = step
                    .new_message
                    .as_ref()
                    .map(|m| m.trim())
                    .filter(|m| !m.is_empty())
                {
                    let msg_path = scratch_dir.join(format!("gitspace-reword-{}.txt", idx));
                    let sh_path = to_git_sh_path(&msg_path);
                    script.push_str(&format!("exec git commit --amend -F \"{}\"\n", sh_path));
                    message_files.push((msg_path, format!("{}\n", msg)));
                }
            }
            RebaseTodoAction::Squash => {
                script.push_str(&format!("squash {}\n", oid));
                if let Some(msg) = step
                    .new_message
                    .as_ref()
                    .map(|m| m.trim())
                    .filter(|m| !m.is_empty())
                {
                    let msg_path = scratch_dir.join(format!("gitspace-squash-{}.txt", idx));
                    let sh_path = to_git_sh_path(&msg_path);
                    script.push_str(&format!("exec git commit --amend -F \"{}\"\n", sh_path));
                    message_files.push((msg_path, format!("{}\n", msg)));
                }
            }
            RebaseTodoAction::Fixup => {
                script.push_str(&format!("fixup {}\n", oid));
            }
            RebaseTodoAction::Drop => {
                script.push_str(&format!("drop {}\n", oid));
            }
        }
    }

    // If every single commit was dropped, emit `noop` so Git doesn't treat empty todo as abort!
    if steps.iter().all(|s| s.action == RebaseTodoAction::Drop) {
        script.push_str("noop\n");
    }

    Ok((script, message_files))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_headless_rebase_todo_with_reword_exec_and_rejects_leading_squash() {
        let scratch = Path::new("/tmp/repo/.git/gitspace-rebase");
        let bad = vec![RebaseStepInput {
            oid: "1111111".to_string(),
            action: RebaseTodoAction::Squash,
            new_message: None,
        }];
        assert!(build_rebase_todo_script(&bad, scratch).is_err());

        let valid = vec![
            RebaseStepInput {
                oid: "1111111".to_string(),
                action: RebaseTodoAction::Reword,
                new_message: Some("feat: updated first commit".to_string()),
            },
            RebaseStepInput {
                oid: "2222222".to_string(),
                action: RebaseTodoAction::Fixup,
                new_message: None,
            },
            RebaseStepInput {
                oid: "3333333".to_string(),
                action: RebaseTodoAction::Drop,
                new_message: None,
            },
        ];

        let (todo, files) = build_rebase_todo_script(&valid, scratch).expect("valid todo");
        assert!(todo.contains("pick 1111111\n"));
        assert!(todo.contains("exec git commit --amend -F \"/tmp/repo/.git/gitspace-rebase/gitspace-reword-0.txt\"\n"));
        assert!(todo.contains("fixup 2222222\n"));
        assert!(todo.contains("drop 3333333\n"));
        assert_eq!(files.len(), 1);
    }
}
