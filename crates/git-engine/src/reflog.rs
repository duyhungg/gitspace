use serde::{Deserialize, Serialize};

pub const GIT_REFLOG_FORMAT: &str = "%gd%x1f%H%x1f%h%x1f%gs%x1f%s%x1f%ct";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReflogEntry {
    pub selector: String,
    pub oid: String,
    pub short_oid: String,
    pub action: String,
    pub message: String,
    pub commit_subject: String,
    pub timestamp: i64,
}

fn classify_reflog_action(message: &str) -> String {
    let lower = message.trim().to_ascii_lowercase();
    if lower.starts_with("commit") {
        "commit".to_string()
    } else if lower.starts_with("checkout") {
        "checkout".to_string()
    } else if lower.starts_with("reset") {
        "reset".to_string()
    } else if lower.starts_with("rebase") {
        "rebase".to_string()
    } else if lower.starts_with("merge") {
        "merge".to_string()
    } else if lower.starts_with("cherry-pick") {
        "cherry-pick".to_string()
    } else if lower.starts_with("pull") {
        "pull".to_string()
    } else if lower.starts_with("revert") {
        "revert".to_string()
    } else if lower.starts_with("branch") {
        "branch".to_string()
    } else {
        "other".to_string()
    }
}

/// Parse NUL-separated (`-z`) output of `git reflog show <ref> --format=%gd%x1f%H%x1f%h%x1f%gs%x1f%s%x1f%ct`.
pub fn parse_reflog_z(raw: &[u8]) -> Vec<ReflogEntry> {
    let text = String::from_utf8_lossy(raw);
    let mut entries = Vec::new();

    for record in text.split('\0') {
        let trimmed = record.trim();
        if trimmed.is_empty() {
            continue;
        }
        let cols: Vec<&str> = trimmed.split('\x1f').collect();
        if cols.len() < 6 {
            continue;
        }
        let selector = cols[0].trim().to_string();
        let oid = cols[1].trim().to_string();
        let short_oid = cols[2].trim().to_string();
        let message = cols[3].trim().to_string();
        let commit_subject = cols[4].trim().to_string();
        let timestamp = cols[5].trim().parse::<i64>().unwrap_or(0);
        let action = classify_reflog_action(&message);

        entries.push(ReflogEntry {
            selector,
            oid,
            short_oid,
            action,
            message,
            commit_subject,
            timestamp,
        });
    }

    entries
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_reflog_records() {
        let sample = b"HEAD@{0}\x1f1111111111111111111111111111111111111111\x1f1111111\x1freset: moving to HEAD~1\x1ffix: login\x1f1700000100\0HEAD@{1}\x1f2222222222222222222222222222222222222222\x1f2222222\x1fcommit (amend): update ui\x1fupdate ui\x1f1700000050\0";
        let entries = parse_reflog_z(sample);
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].selector, "HEAD@{0}");
        assert_eq!(entries[0].action, "reset");
        assert_eq!(entries[0].short_oid, "1111111");
        assert_eq!(entries[1].action, "commit");
        assert_eq!(entries[1].commit_subject, "update ui");
    }
}
