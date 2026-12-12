pub mod commands;
pub mod state;

use crate::state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new())
        .invoke_handler(tauri::generate_handler![
            commands::get_git_environment,
            commands::get_command_log,
            commands::clear_command_log,
            commands::open_repository,
            commands::init_repository,
            commands::clone_repository,
            commands::close_repository,
            commands::get_git_identity,
            commands::set_git_identity,
            commands::get_repo_status,
            commands::get_commit_graph,
            commands::get_commit_details,
            commands::get_commit_file_diff,
            commands::get_file_diff,
            commands::get_file_blame,
            commands::stage_files,
            commands::unstage_files,
            commands::discard_files,
            commands::apply_hunk_or_lines,
            commands::create_commit,
            commands::checkout_ref,
            commands::create_branch,
            commands::set_branch_note,
            commands::delete_branch,
            commands::rename_branch,
            commands::merge_branch,
            commands::rebase_onto,
            commands::cherry_pick_commit,
            commands::revert_commit,
            commands::reset_to_commit,
            commands::continue_or_abort_operation,
            commands::create_tag,
            commands::delete_tag,
            commands::add_remote,
            commands::remove_remote,
            commands::fetch_remote,
            commands::pull_remote,
            commands::push_remote,
            commands::create_stash,
            commands::get_stash_diff,
            commands::apply_stash,
            commands::drop_stash,
            commands::get_conflict_details,
            commands::resolve_conflict,
            commands::update_submodules,
            commands::list_rebase_commits,
            commands::run_interactive_rebase,
            commands::add_gitignore_rule,
            commands::add_worktree,
            commands::remove_worktree,
            commands::get_lfs_status,
            commands::pull_lfs,
            commands::get_image_diff,
            commands::reveal_in_finder,
            commands::open_in_terminal,
            commands::open_in_editor,
            commands::open_external_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Git Space Tauri application");
}
