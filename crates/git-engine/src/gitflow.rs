use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GitFlowKind {
    Feature,
    Release,
    Hotfix,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitFlowConfig {
    pub initialized: bool,
    pub main_branch: String,
    pub develop_branch: String,
    pub feature_prefix: String,
    pub release_prefix: String,
    pub hotfix_prefix: String,
    pub version_tag_prefix: String,
}

impl Default for GitFlowConfig {
    fn default() -> Self {
        Self {
            initialized: false,
            main_branch: "main".to_string(),
            develop_branch: "develop".to_string(),
            feature_prefix: "feature/".to_string(),
            release_prefix: "release/".to_string(),
            hotfix_prefix: "hotfix/".to_string(),
            version_tag_prefix: "v".to_string(),
        }
    }
}

impl GitFlowConfig {
    pub fn prefix_for(&self, kind: GitFlowKind) -> &str {
        match kind {
            GitFlowKind::Feature => &self.feature_prefix,
            GitFlowKind::Release => &self.release_prefix,
            GitFlowKind::Hotfix => &self.hotfix_prefix,
        }
    }

    pub fn base_branch_for(&self, kind: GitFlowKind) -> &str {
        match kind {
            GitFlowKind::Feature | GitFlowKind::Release => &self.develop_branch,
            GitFlowKind::Hotfix => &self.main_branch,
        }
    }

    pub fn normalize_branch_name(&self, kind: GitFlowKind, raw_name: &str) -> (String, String) {
        let trimmed = raw_name.trim();
        let prefix = self.prefix_for(kind);
        if !prefix.is_empty() && trimmed.starts_with(prefix) {
            let short = trimmed.trim_start_matches(prefix).to_string();
            (trimmed.to_string(), short)
        } else {
            (format!("{}{}", prefix, trimmed), trimmed.to_string())
        }
    }
}

/// Parse output of `git config --local --get-regexp ^gitflow\.`.
pub fn parse_gitflow_config(raw: &str) -> GitFlowConfig {
    let mut cfg = GitFlowConfig::default();
    let mut has_master = false;
    let mut has_develop = false;

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Some((key, val)) = trimmed.split_once(char::is_whitespace) else {
            continue;
        };
        let value = val.trim().to_string();
        match key {
            "gitflow.branch.master" => {
                if !value.is_empty() {
                    cfg.main_branch = value;
                    has_master = true;
                }
            }
            "gitflow.branch.develop" => {
                if !value.is_empty() {
                    cfg.develop_branch = value;
                    has_develop = true;
                }
            }
            "gitflow.prefix.feature" => cfg.feature_prefix = value,
            "gitflow.prefix.release" => cfg.release_prefix = value,
            "gitflow.prefix.hotfix" => cfg.hotfix_prefix = value,
            "gitflow.prefix.versiontag" => cfg.version_tag_prefix = value,
            _ => {}
        }
    }

    cfg.initialized = has_master && has_develop;
    cfg
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_standard_gitflow_config() {
        let raw = "\
gitflow.branch.master main
gitflow.branch.develop develop
gitflow.prefix.feature feature/
gitflow.prefix.release release/
gitflow.prefix.hotfix hotfix/
gitflow.prefix.versiontag v
";
        let cfg = parse_gitflow_config(raw);
        assert!(cfg.initialized);
        assert_eq!(cfg.main_branch, "main");
        assert_eq!(cfg.develop_branch, "develop");
        assert_eq!(
            cfg.normalize_branch_name(GitFlowKind::Feature, "auth"),
            ("feature/auth".to_string(), "auth".to_string())
        );
        assert_eq!(
            cfg.normalize_branch_name(GitFlowKind::Feature, "feature/auth"),
            ("feature/auth".to_string(), "auth".to_string())
        );
    }
}
