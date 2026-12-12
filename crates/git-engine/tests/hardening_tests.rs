use source_space_git_engine::gitflow::{GitFlowConfig, GitFlowKind};
use source_space_git_engine::ops::GraphQueryOptions;
use source_space_git_engine::GitEngine;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

fn make_temp_repo_dir(prefix: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("gitspace_{}_{}", prefix, nanos));
    std::fs::create_dir_all(&dir).expect("create temp repo dir");
    dir
}

#[tokio::test]
async fn test_pickaxe_reflog_gitflow_notes_and_index_lock() {
    let engine = GitEngine::new().expect("GitEngine::new");
    let repo_dir = make_temp_repo_dir("hardening");

    // 1. Init unborn repo & verify empty commit graph / reflog do not error
    engine
        .init_repository(&repo_dir, "main")
        .await
        .expect("init_repository");
    engine
        .set_identity(&repo_dir, "Git Space Tester", "tester@gitspace.dev", false)
        .await
        .expect("set_identity");

    let empty_graph = engine
        .commit_graph(&repo_dir, GraphQueryOptions::default())
        .await
        .expect("unborn commit_graph");
    assert!(empty_graph.is_empty());

    let empty_reflog = engine
        .get_reflog(&repo_dir, Some("HEAD"), Some(50))
        .await
        .expect("unborn get_reflog");
    assert!(empty_reflog.is_empty());

    // 2. Create two commits & verify Pickaxe (-S and -G)
    std::fs::write(repo_dir.join("app.txt"), "hello world\n").unwrap();
    engine
        .stage_files(&repo_dir, &["app.txt".to_string()])
        .await
        .unwrap();
    engine
        .create_commit(&repo_dir, "initial commit", false, false)
        .await
        .unwrap();

    std::fs::write(repo_dir.join("app.txt"), "hello world\nfn magic_pickaxe_token() {}\n").unwrap();
    engine
        .stage_files(&repo_dir, &["app.txt".to_string()])
        .await
        .unwrap();
    engine
        .create_commit(&repo_dir, "add magic token", false, false)
        .await
        .unwrap();

    let pickaxe_hits = engine
        .commit_graph(
            &repo_dir,
            GraphQueryOptions {
                code_search: Some("magic_pickaxe_token".to_string()),
                code_search_mode: Some("string".to_string()),
                ..GraphQueryOptions::default()
            },
        )
        .await
        .expect("pickaxe -S");
    assert_eq!(pickaxe_hits.len(), 1);
    assert_eq!(pickaxe_hits[0].subject, "add magic token");

    let regex_hits = engine
        .commit_graph(
            &repo_dir,
            GraphQueryOptions {
                code_search: Some("fn magic_.*token".to_string()),
                code_search_mode: Some("regex".to_string()),
                ..GraphQueryOptions::default()
            },
        )
        .await
        .expect("pickaxe -G");
    assert_eq!(regex_hits.len(), 1);

    // 3. Verify Reflog contains commits
    let reflog = engine
        .get_reflog(&repo_dir, Some("HEAD"), Some(50))
        .await
        .expect("get_reflog");
    assert!(reflog.len() >= 2);

    // 4. Verify Branch Notes round-trip
    engine
        .set_branch_note(&repo_dir, "main", Some("- [x] Verified note"))
        .await
        .expect("set_branch_note");
    let branches = engine.list_branches(&repo_dir).await.unwrap();
    let main_branch = branches.iter().find(|b| b.name == "main").unwrap();
    assert_eq!(main_branch.note.as_deref(), Some("- [x] Verified note"));

    // 5. Verify Native Git Flow (Init -> Start Feature -> Finish Feature)
    let cfg = engine
        .gitflow_init(&repo_dir, GitFlowConfig::default())
        .await
        .expect("gitflow_init");
    assert!(cfg.initialized);

    let created = engine
        .gitflow_start(&repo_dir, GitFlowKind::Feature, "demo-auth")
        .await
        .expect("gitflow_start");
    assert_eq!(created, "feature/demo-auth");

    std::fs::write(repo_dir.join("auth.txt"), "oauth\n").unwrap();
    engine
        .stage_files(&repo_dir, &["auth.txt".to_string()])
        .await
        .unwrap();
    engine
        .create_commit(&repo_dir, "feat: auth", false, false)
        .await
        .unwrap();

    engine
        .gitflow_finish(&repo_dir, GitFlowKind::Feature, "demo-auth", true, None)
        .await
        .expect("gitflow_finish");

    // 6. Verify stale .git/index.lock recovery
    let lock_file = repo_dir.join(".git").join("index.lock");
    std::fs::write(&lock_file, "").unwrap();
    assert!(lock_file.exists());
    let cleared = engine.clear_index_lock(&repo_dir).await.expect("clear_index_lock");
    assert!(cleared);
    assert!(!lock_file.exists());

    let _ = std::fs::remove_dir_all(&repo_dir);
}
