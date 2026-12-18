//! Safe repository updates: fetch, then fast-forward only.
//!
//! A repository is skipped (never force-reset) when it has local changes, a
//! detached HEAD, no upstream branch, or when fast-forwarding is impossible.

use crate::git::{emit_log, emit_progress, run_git};
use crate::scanner::repo_name;
use serde::Serialize;
use std::path::Path;
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoUpdateResult {
    pub path: String,
    pub name: String,
    /// updated | current | skipped | failed
    pub status: String,
    pub message: String,
    pub behind: Option<u64>,
}

fn result(path: &str, name: &str, status: &str, message: String, behind: Option<u64>) -> RepoUpdateResult {
    RepoUpdateResult {
        path: path.to_string(),
        name: name.to_string(),
        status: status.to_string(),
        message,
        behind,
    }
}

async fn update_one(app: &AppHandle, repo_path: &str) -> RepoUpdateResult {
    let repo = Path::new(repo_path);
    let name = repo_name(repo);

    let status_out = match run_git(app, repo, &["status", "--porcelain"], false).await {
        Ok(o) => o,
        Err(e) => return result(repo_path, &name, "failed", e, None),
    };
    if status_out.code != 0 {
        let detail = status_out.last_line();
        return result(repo_path, &name, "failed", format!("git status failed: {detail}"), None);
    }
    if !status_out.out.trim().is_empty() {
        emit_log(app, &format!("SKIPPED {name} — local changes detected."));
        return result(repo_path, &name, "skipped", "Local changes detected.".into(), None);
    }

    let branch = run_git(app, repo, &["symbolic-ref", "--quiet", "--short", "HEAD"], false).await;
    match branch {
        Ok(o) if o.code == 0 && !o.out.trim().is_empty() => {}
        _ => {
            emit_log(app, &format!("SKIPPED {name} — detached HEAD."));
            return result(repo_path, &name, "skipped", "Detached HEAD.".into(), None);
        }
    }

    let upstream_out = run_git(
        app,
        repo,
        &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
        false,
    )
    .await;
    let upstream = match upstream_out {
        Ok(o) if o.code == 0 && !o.out.trim().is_empty() => o.out.trim().to_string(),
        _ => {
            emit_log(app, &format!("SKIPPED {name} — no upstream branch."));
            return result(repo_path, &name, "skipped", "No upstream branch.".into(), None);
        }
    };

    emit_log(app, &format!("{name}: fetching…"));
    let fetch = run_git(app, repo, &["fetch", "--prune"], false).await;
    match fetch {
        Ok(o) if o.code == 0 => {}
        Ok(o) => {
            let detail = o.last_line();
            return result(
                repo_path,
                &name,
                "failed",
                format!("Fetch failed: {detail}"),
                None,
            );
        }
        Err(e) => return result(repo_path, &name, "failed", e, None),
    }

    let behind_arg = format!("HEAD..{upstream}");
    let behind_out = run_git(app, repo, &["rev-list", "--count", &behind_arg], false).await;
    let behind: u64 = match behind_out {
        Ok(o) if o.code == 0 => o.out.trim().parse().unwrap_or(0),
        Ok(o) => {
            let detail = o.last_line();
            return result(
                repo_path,
                &name,
                "failed",
                format!("Could not compare revisions: {detail}"),
                None,
            );
        }
        Err(e) => return result(repo_path, &name, "failed", e, None),
    };

    if behind == 0 {
        emit_log(app, &format!("UP TO DATE {name}"));
        return result(repo_path, &name, "current", "Already up to date.".into(), Some(0));
    }

    emit_log(
        app,
        &format!("{name}: {behind} new commit(s) found. Updating…"),
    );
    match run_git(app, repo, &["merge", "--ff-only", &upstream], false).await {
        Ok(o) if o.code == 0 => {
            let msg = if o.out.trim().is_empty() {
                format!("Fast-forwarded {behind} commit(s).")
            } else {
                o.out.trim().lines().last().unwrap_or("").to_string()
            };
            emit_log(app, &format!("UPDATED {name} — {msg}"));
            result(repo_path, &name, "updated", msg, Some(behind))
        }
        Ok(o) => {
            let detail = o.last_line();
            emit_log(
                app,
                &format!("SKIPPED {name} — cannot fast-forward; no reset performed. {detail}"),
            );
            result(
                repo_path,
                &name,
                "skipped",
                format!("Cannot fast-forward (no reset performed). {detail}"),
                Some(behind),
            )
        }
        Err(e) => result(repo_path, &name, "failed", e, Some(behind)),
    }
}

pub async fn update_repositories(app: &AppHandle, repo_paths: &[String]) -> Vec<RepoUpdateResult> {
    let total = repo_paths.len();
    let mut results = Vec::with_capacity(total);
    for (i, path) in repo_paths.iter().enumerate() {
        let name = repo_name(Path::new(path));
        emit_progress(app, i, total, &format!("Updating {name}…"));
        emit_log(app, &format!("Checking {path}"));
        let r = update_one(app, path).await;
        emit_log(app, &format!("{}: {}", r.name, r.message));
        results.push(r);
        emit_progress(app, i + 1, total, &format!("Updating {name}…"));
    }
    emit_progress(app, total, total, "Update complete");
    results
}
