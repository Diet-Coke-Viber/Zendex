//! Git process helpers.
//!
//! The async runner spawns `git` directly (no shell quoting needed) and can
//! stream every output line to the frontend log as an `acsm://log` event.
//! The synchronous runner is for fast, quiet queries (branch, dirty state).

use serde_json::json;
use std::path::Path;
use std::process::{Command, Stdio};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command as TokioCommand;
use tokio::sync::mpsc;

pub const LOG_EVENT: &str = "acsm://log";
pub const PROGRESS_EVENT: &str = "acsm://progress";

#[derive(Debug, Clone)]
pub struct GitOutput {
    pub code: i32,
    pub out: String,
    pub err: String,
}

impl GitOutput {
    /// Last non-empty line of combined output — handy for short error messages.
    pub fn last_line(&self) -> String {
        self.err
            .lines()
            .chain(self.out.lines())
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .last()
            .unwrap_or_default()
            .to_string()
    }
}

pub fn emit_log(app: &AppHandle, line: &str) {
    let _ = app.emit(LOG_EVENT, line.to_string());
}

pub fn emit_progress(app: &AppHandle, current: usize, total: usize, label: &str) {
    let _ = app.emit(
        PROGRESS_EVENT,
        json!({ "current": current, "total": total, "label": label }),
    );
}

/// Run git and collect its output. When `stream` is true, every line is also
/// forwarded to the frontend log in real time.
pub async fn run_git(
    app: &AppHandle,
    cwd: &Path,
    args: &[&str],
    stream: bool,
) -> Result<GitOutput, String> {
    let mut cmd = TokioCommand::new("git");
    cmd.args(args)
        .current_dir(cwd)
        .env("GIT_TERMINAL_PROMPT", "0") // never hang on credential prompts
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Could not start git (is Git installed and on PATH?): {e}"))?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let (tx, mut rx) = mpsc::unbounded_channel::<(bool, String)>();

    if let Some(out) = stdout {
        let tx = tx.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(out).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let _ = tx.send((false, line));
            }
        });
    }
    if let Some(err) = stderr {
        let tx = tx.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(err).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let _ = tx.send((true, line));
            }
        });
    }
    drop(tx);

    let mut out_buf = String::new();
    let mut err_buf = String::new();
    while let Some((is_err, line)) = rx.recv().await {
        if is_err {
            if !err_buf.is_empty() {
                err_buf.push('\n');
            }
            err_buf.push_str(&line);
        } else {
            if !out_buf.is_empty() {
                out_buf.push('\n');
            }
            out_buf.push_str(&line);
        }
        if stream {
            let trimmed = line.trim_end();
            if !trimmed.is_empty() {
                emit_log(app, trimmed);
            }
        }
    }

    let status = child
        .wait()
        .await
        .map_err(|e| format!("Git process failed: {e}"))?;
    Ok(GitOutput {
        code: status.code().unwrap_or(-1),
        out: out_buf,
        err: err_buf,
    })
}

/// Fast synchronous git query. Returns (exit code, trimmed stdout).
pub fn git_sync(cwd: &Path, args: &[&str]) -> (i32, String) {
    let result = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .output();
    match result {
        Ok(out) => (
            out.status.code().unwrap_or(-1),
            String::from_utf8_lossy(&out.stdout).trim().to_string(),
        ),
        Err(_) => (-1, String::new()),
    }
}

/// `git --version` output, or an error if Git is not available.
pub fn git_version() -> Result<String, String> {
    let (code, out) = git_sync(Path::new("."), &["--version"]);
    if code != 0 || out.is_empty() {
        return Err(
            "Git for Windows was not found. Install Git and ensure git.exe is available on PATH."
                .to_string(),
        );
    }
    Ok(out)
}
