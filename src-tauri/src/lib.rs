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
            commands::open_repository,
            commands::close_repository,
            commands::get_repo_status,
            commands::get_commit_graph,
            commands::get_file_diff,
            commands::stage_files,
            commands::unstage_files,
            commands::apply_hunk_or_lines,
            commands::create_commit,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SourceSpace Tauri application");
}
