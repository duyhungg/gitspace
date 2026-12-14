use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum GitError {
    #[error("System Git executable was not found on this machine. Please install Git and restart SourceSpace.")]
    GitNotFound,

    #[error("Repository path does not exist or is not a valid Git repository: {0}")]
    InvalidRepository(String),

    #[error("Git command timed out after {seconds}s: git {command}")]
    Timeout { command: String, seconds: u64 },

    #[error("Git command failed (exit code {code:?}): {stderr}")]
    CommandFailed {
        command: String,
        code: Option<i32>,
        stderr: String,
    },

    #[error("Failed to parse Git output: {0}")]
    ParseError(String),

    #[error("Invalid input: {0}")]
    InvalidInput(String),

    #[error("I/O error while executing Git: {0}")]
    Io(#[from] std::io::Error),
}

impl Serialize for GitError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        #[derive(Serialize)]
        #[serde(rename_all = "camelCase")]
        struct SerializedError {
            kind: &'static str,
            message: String,
        }

        let kind = match self {
            GitError::GitNotFound => "GIT_NOT_FOUND",
            GitError::InvalidRepository(_) => "INVALID_REPOSITORY",
            GitError::Timeout { .. } => "TIMEOUT",
            GitError::CommandFailed { .. } => "COMMAND_FAILED",
            GitError::ParseError(_) => "PARSE_ERROR",
            GitError::InvalidInput(_) => "INVALID_INPUT",
            GitError::Io(_) => "IO_ERROR",
        };

        SerializedError {
            kind,
            message: self.to_string(),
        }
        .serialize(serializer)
    }
}

pub type GitResult<T> = Result<T, GitError>;
