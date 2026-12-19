//! Zendex — a calm index for all your AI skills. Tauri backend.
//!
//! Commands exposed to the React frontend:
//! - Library scanning and clone preview/clone
//! - Skill install planning and staged installation
//! - Safe (fast-forward-only) repository updates
//! - Recent projects, install history, settings, opening folders

mod db;
mod git;
mod installer;
mod scanner;
mod updater;

use rusqlite::Connection;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

pub struct AppState {
    conn: Mutex<Connection>,
    library_root: Mutex<PathBuf>,
}

const LIBRARY_SETTING_KEY: &str = "library_root";

fn default_library_root() -> PathBuf {
    // Never fall back to the current directory (which could be the app's
    // installation folder). Documents\Zendex is the explicit default.
    dirs::document_dir()
        .or_else(|| dirs::home_dir())
        .map(|base| base.join("Zendex"))
        .unwrap_or_else(|| PathBuf::from(r"C:\Zendex"))
}

/// If the new DB has no library setting yet, try migrating it from the
/// pre-rename app data folder so an existing library is not "forgotten".
fn migrate_legacy_library_setting(new_conn: &Connection) {
    if db::get_setting(new_conn, LIBRARY_SETTING_KEY).is_some() {
        return;
    }
    let Some(config_dir) = dirs::config_dir() else { return };
    let old_db = config_dir
        .join("dev.aicentral.skillmanager")
        .join("skill-manager.db");
    if !old_db.exists() {
        return;
    }
    if let Ok(old_conn) = rusqlite::Connection::open(&old_db) {
        if let Some(value) = db::get_setting(&old_conn, LIBRARY_SETTING_KEY) {
            let _ = db::set_setting(new_conn, LIBRARY_SETTING_KEY, &value);
        }
    }
}

/// Use the saved library root only when it still exists. If it was deleted,
/// renamed, or is otherwise unavailable, fall back to the default.
fn resolve_library_root(saved: Option<String>) -> PathBuf {
    if let Some(value) = saved {
        let p = PathBuf::from(value.trim());
        if !value.trim().is_empty() && p.is_dir() {
            return p;
        }
    }
    default_library_root()
}

fn library_root(state: &AppState) -> PathBuf {
    state
        .library_root
        .lock()
        .map(|p| p.clone())
        .unwrap_or_else(|_| default_library_root())
}

/// Remove characters that are unsafe in a Windows folder name.
fn sanitize_folder_name(raw: &str) -> String {
    raw.chars()
        .filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'))
        .filter(|c| !c.is_control())
        .collect::<String>()
        .trim_matches(|c| c == ' ' || c == '.' || c == '-')
        .to_string()
}

/// Derive the repository folder name from a clone URL
/// (handles `https://…/owner/repo.git`, `git@host:owner/repo.git`, etc.).
fn folder_name_from_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim().trim_end_matches('/');
    let tail = trimmed
        .split(|c| c == '/' || c == ':' || c == '\\')
        .filter(|s| !s.is_empty())
        .last()
        .unwrap_or("");
    let without_git = tail.strip_suffix(".git").unwrap_or(tail);
    let safe = sanitize_folder_name(without_git);
    if safe.is_empty() {
        return Err("Could not determine a safe folder name from the URL.".to_string());
    }
    Ok(safe)
}

/// Next numbered folder (`01-Name`, `02-Name`, …) like the original app used.
fn next_repository_folder(library_root: &Path, repo_name: &str) -> String {
    let mut max = 0u32;
    if let Ok(entries) = std::fs::read_dir(library_root) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if let Some(prefix) = name.split('-').next() {
                if let Ok(n) = prefix.parse::<u32>() {
                    if prefix.chars().all(|c| c.is_ascii_digit()) && n > max {
                        max = n;
                    }
                }
            }
        }
    }
    format!("{:02}-{}", max + 1, repo_name)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClonePreview {
    pub folder_name: String,
    pub dest_path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloneReport {
    pub folder_name: String,
    pub dest_path: String,
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[tauri::command]
async fn scan_library(state: State<'_, AppState>) -> Result<scanner::ScanResult, String> {
    let root = library_root(&state);
    tokio::task::spawn_blocking(move || {
        std::fs::create_dir_all(&root)
            .map_err(|e| format!("Could not create library folder {}: {e}", root.display()))?;
        Ok(scanner::scan(&root))
    })
    .await
    .map_err(|e| format!("Scan task failed: {e}"))?
}

#[tauri::command]
fn get_library_root(state: State<'_, AppState>) -> String {
    library_root(&state).to_string_lossy().to_string()
}

#[tauri::command]
fn set_library_root(state: State<'_, AppState>, path: String) -> Result<String, String> {
    let trimmed = path.trim().trim_matches('"');
    if trimmed.is_empty() {
        return Err("No folder was selected.".to_string());
    }
    let root = PathBuf::from(trimmed);
    std::fs::create_dir_all(&root)
        .map_err(|e| format!("Could not create {}: {e}", root.display()))?;
    if !root.is_dir() {
        return Err("The selected library path is not a folder.".to_string());
    }
    {
        let conn = state.conn.lock().map_err(|_| "Database lock error".to_string())?;
        db::set_setting(&conn, LIBRARY_SETTING_KEY, &root.to_string_lossy())?;
    }
    *state
        .library_root
        .lock()
        .map_err(|_| "State lock error".to_string())? = root.clone();
    Ok(root.to_string_lossy().to_string())
}

#[tauri::command]
fn preview_clone(state: State<'_, AppState>, url: String) -> Result<ClonePreview, String> {
    let name = folder_name_from_url(&url)?;
    let folder = next_repository_folder(&library_root(&state), &name);
    let dest = library_root(&state).join(&folder);
    Ok(ClonePreview {
        folder_name: folder,
        dest_path: dest.to_string_lossy().to_string(),
    })
}

#[tauri::command]
async fn clone_repository(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
) -> Result<CloneReport, String> {
    let url = url.trim().to_string();
    if !(url.starts_with("https://") || url.starts_with("http://") || url.starts_with("git@") || url.starts_with("ssh://")) {
        return Err(
            "Paste a valid Git clone URL (for example, https://github.com/owner/repository.git)."
                .to_string(),
        );
    }
    let root = library_root(&state);
    std::fs::create_dir_all(&root)
        .map_err(|e| format!("Could not create library folder {}: {e}", root.display()))?;

    let name = folder_name_from_url(&url)?;
    let folder = next_repository_folder(&root, &name);
    let dest = root.join(&folder);
    if dest.exists() {
        return Err(format!(
            "This folder already exists and will not be overwritten:\n{}\nUse Update Repositories if it is already a Git checkout.",
            dest.display()
        ));
    }

    git::emit_log(&app, &format!("Cloning {url}"));
    git::emit_log(&app, &format!("Into: {}", dest.display()));
    let out = git::run_git(&app, &root, &["clone", "--", &url, &dest.to_string_lossy()], true).await?;
    if out.code != 0 {
        let detail = out.last_line();
        git::emit_log(&app, &format!("ADD FAILED: git clone failed (exit {}). {detail}", out.code));
        return Err(format!("git clone failed (exit {}). {detail}", out.code));
    }
    git::emit_log(&app, &format!("Repository added: {folder}"));
    Ok(CloneReport {
        folder_name: folder,
        dest_path: dest.to_string_lossy().to_string(),
    })
}

#[tauri::command]
async fn plan_install(
    app: AppHandle,
    project_path: String,
    selections: Vec<installer::SkillSelection>,
    target_kind: String,
) -> Result<installer::PlanResult, String> {
    tokio::task::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let conn = state.conn.lock().map_err(|_| "Database lock error".to_string())?;
        installer::plan_install(&project_path, &selections, &target_kind, &conn)
    })
    .await
    .map_err(|e| format!("Plan task failed: {e}"))?
}

#[tauri::command]
async fn install_skills_cmd(
    app: AppHandle,
    project_path: String,
    selections: Vec<installer::SkillSelection>,
    replace_names: Vec<String>,
    target_kind: String,
) -> Result<installer::InstallReport, String> {
    tokio::task::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let conn = state.conn.lock().map_err(|_| "Database lock error".to_string())?;
        installer::install_skills(&app, &conn, &project_path, &selections, &replace_names, &target_kind)
    })
    .await
    .map_err(|e| format!("Install task failed: {e}"))?
}

#[tauri::command]
async fn update_repositories_cmd(
    app: AppHandle,
    repo_paths: Vec<String>,
) -> Result<Vec<updater::RepoUpdateResult>, String> {
    if repo_paths.is_empty() {
        return Err("No repositories were selected to update.".to_string());
    }
    Ok(updater::update_repositories(&app, &repo_paths).await)
}

#[tauri::command]
fn list_recent_projects(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let conn = state.conn.lock().map_err(|_| "Database lock error".to_string())?;
    Ok(db::list_recent_projects(&conn))
}

#[tauri::command]
fn clear_recent_projects(state: State<'_, AppState>) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|_| "Database lock error".to_string())?;
    db::clear_recent_projects(&conn)
}

#[tauri::command]
fn list_install_history(state: State<'_, AppState>) -> Result<Vec<db::HistoryEntry>, String> {
    let conn = state.conn.lock().map_err(|_| "Database lock error".to_string())?;
    Ok(db::list_history(&conn))
}

#[tauri::command]
fn clear_install_history(state: State<'_, AppState>) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|_| "Database lock error".to_string())?;
    db::clear_history(&conn)
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    let p = Path::new(path.trim().trim_matches('"'));
    if !p.exists() {
        return Err(format!("Path does not exist: {}", p.display()));
    }
    std::process::Command::new("explorer.exe")
        .arg(p.as_os_str())
        .spawn()
        .map_err(|e| format!("Could not open folder: {e}"))?;
    Ok(())
}

#[tauri::command]
fn git_version() -> Result<String, String> {
    git::git_version()
}

// ---------------------------------------------------------------------------
// App entry point
// ---------------------------------------------------------------------------

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Could not resolve app data folder: {e}"))?;
            std::fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
            let conn = db::init(&data_dir.join("zendex.db"))?;

            migrate_legacy_library_setting(&conn);
            let saved = db::get_setting(&conn, LIBRARY_SETTING_KEY);
            let root = resolve_library_root(saved);
            std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
            // Persist the resolved root so future launches are deterministic.
            let _ = db::set_setting(&conn, LIBRARY_SETTING_KEY, &root.to_string_lossy());

            app.manage(AppState {
                conn: Mutex::new(conn),
                library_root: Mutex::new(root.clone()),
            });

            // Ensure the main window uses the bundled (new) icon.
            if let Some(window) = app.get_webview_window("main") {
                if let Some(icon) = app.default_window_icon() {
                    let _ = window.set_icon(icon.clone());
                }
            }

            // System tray with the app icon.
            {
                use tauri::menu::{Menu, MenuItem};
                use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

                let open_item = MenuItem::with_id(app, "open", "Open Zendex", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let quit_item = MenuItem::with_id(app, "quit", "Quit Zendex", true, None::<&str>)
                    .map_err(|e| e.to_string())?;
                let menu = Menu::with_items(app, &[&open_item, &quit_item])
                    .map_err(|e| e.to_string())?;

                let mut tray = TrayIconBuilder::with_id("zendex-tray")
                    .tooltip("Zendex — a calm index for all your AI skills")
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_menu_event(|app, event| match event.id().as_ref() {
                        "open" => {
                            if let Some(window) = app.get_webview_window("main") {
                                let _ = window.show();
                                let _ = window.unminimize();
                                let _ = window.set_focus();
                            }
                        }
                        "quit" => app.exit(0),
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            let app = tray.app_handle();
                            if let Some(window) = app.get_webview_window("main") {
                                let _ = window.show();
                                let _ = window.unminimize();
                                let _ = window.set_focus();
                            }
                        }
                    });
                if let Some(icon) = app.default_window_icon() {
                    tray = tray.icon(icon.clone());
                }
                tray.build(app).map_err(|e| e.to_string())?;
            }

            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                git::emit_log(&handle, "Zendex ready — a calm index for all your AI skills.");
                git::emit_log(&handle, &format!("Library: {}", root.display()));
                match git::git_version() {
                    Ok(v) => git::emit_log(&handle, &format!("Git detected: {v}")),
                    Err(e) => git::emit_log(&handle, &format!("WARNING: {e}")),
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            scan_library,
            get_library_root,
            set_library_root,
            preview_clone,
            clone_repository,
            plan_install,
            install_skills_cmd,
            update_repositories_cmd,
            list_recent_projects,
            clear_recent_projects,
            list_install_history,
            clear_install_history,
            open_path,
            git_version
        ])
        .run(tauri::generate_context!())
        .expect("error while running Zendex");
}
