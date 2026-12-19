//! SQLite storage for settings, recent project folders, and install history.

use rusqlite::{params, Connection};
use serde::Serialize;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

pub fn init(path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(path).map_err(|e| format!("Could not open database: {e}"))?;
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS settings (
            key   TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS recent_projects (
            path       TEXT PRIMARY KEY,
            last_used  INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS install_history (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            skill_name   TEXT NOT NULL,
            package_name TEXT NOT NULL,
            project_path TEXT NOT NULL,
            status       TEXT NOT NULL,
            created_at   TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS installed_skills (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            skill_name    TEXT NOT NULL,
            package_name  TEXT NOT NULL,
            package_path  TEXT NOT NULL,
            source_path   TEXT NOT NULL,
            project_path  TEXT NOT NULL,
            dest_path     TEXT NOT NULL UNIQUE,
            target_kind   TEXT NOT NULL,
            source_commit TEXT,
            content_hash  TEXT,
            installed_at  TEXT NOT NULL DEFAULT (datetime('now'))
        );
        ",
    )
    .map_err(|e| format!("Could not initialise database: {e}"))?;
    // Migrate older databases: history gains provenance columns.
    for col in ["source_path", "dest_path", "source_commit"] {
        if !has_column(&conn, "install_history", col)? {
            conn.execute_batch(&format!(
                "ALTER TABLE install_history ADD COLUMN {col} TEXT"
            ))
            .map_err(|e| format!("Could not migrate database: {e}"))?;
        }
    }
    Ok(conn)
}

fn has_column(conn: &Connection, table: &str, column: &str) -> Result<bool, String> {
    let sql = format!("PRAGMA table_info({table})");
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("Could not read database schema: {e}"))?;
    let names = stmt
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|e| e.to_string())?;
    for name in names {
        if name.map_err(|e| e.to_string())? == column {
            return Ok(true);
        }
    }
    Ok(false)
}

#[derive(Debug, Clone)]
pub struct InstalledRecord {
    pub skill_name: String,
    pub package_name: String,
    pub package_path: String,
    pub source_path: String,
    pub project_path: String,
    pub dest_path: String,
    pub target_kind: String,
    pub source_commit: Option<String>,
    pub content_hash: Option<String>,
}

pub fn upsert_installed(conn: &Connection, r: &InstalledRecord) -> Result<(), String> {
    conn.execute(
        "INSERT INTO installed_skills (skill_name, package_name, package_path, source_path, project_path, dest_path, target_kind, source_commit, content_hash) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9) ON CONFLICT(dest_path) DO UPDATE SET skill_name=excluded.skill_name, package_name=excluded.package_name, package_path=excluded.package_path, source_path=excluded.source_path, project_path=excluded.project_path, target_kind=excluded.target_kind, source_commit=excluded.source_commit, content_hash=excluded.content_hash, installed_at=datetime('now')",
        params![r.skill_name, r.package_name, r.package_path, r.source_path, r.project_path, r.dest_path, r.target_kind, r.source_commit, r.content_hash],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Debug, Clone)]
pub struct StoredInstalled {
    pub source_path: String,
    pub source_commit: Option<String>,
    pub content_hash: Option<String>,
}

pub fn get_installed(conn: &Connection, dest_path: &str) -> Option<StoredInstalled> {
    conn.query_row(
        "SELECT source_path, source_commit, content_hash FROM installed_skills WHERE dest_path = ?1",
        params![dest_path],
        |row| {
            Ok(StoredInstalled {
                source_path: row.get(0)?,
                source_commit: row.get(1)?,
                content_hash: row.get(2)?,
            })
        },
    )
    .ok()
}

pub fn get_setting(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row("SELECT value FROM settings WHERE key = ?1", params![key], |row| {
        row.get::<_, String>(0)
    })
    .ok()
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_recent_projects(conn: &Connection) -> Vec<String> {
    let mut stmt = match conn.prepare(
        "SELECT path FROM recent_projects ORDER BY last_used DESC LIMIT 12",
    ) {
        Ok(s) => s,
        Err(_) => return Vec::new(),
    };
    let rows = stmt.query_map([], |row| row.get::<_, String>(0));
    match rows {
        Ok(rows) => rows.filter_map(|r| r.ok()).collect(),
        Err(_) => Vec::new(),
    }
}

pub fn touch_recent_project(conn: &Connection, path: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO recent_projects (path, last_used) VALUES (?1, ?2)
         ON CONFLICT(path) DO UPDATE SET last_used = excluded.last_used",
        params![path, unix_now() as i64],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn clear_recent_projects(conn: &Connection) -> Result<(), String> {
    conn.execute("DELETE FROM recent_projects", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: i64,
    pub skill_name: String,
    pub package_name: String,
    pub project_path: String,
    pub status: String,
    pub created_at: String,
    pub source_path: Option<String>,
    pub dest_path: Option<String>,
    pub source_commit: Option<String>,
}

pub fn add_history(
    conn: &Connection,
    skill_name: &str,
    package_name: &str,
    project_path: &str,
    status: &str,
    source_path: Option<&str>,
    dest_path: Option<&str>,
    source_commit: Option<&str>,
) -> Result<(), String> {
    conn.execute(
        "INSERT INTO install_history (skill_name, package_name, project_path, status, source_path, dest_path, source_commit)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![skill_name, package_name, project_path, status, source_path, dest_path, source_commit],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_history(conn: &Connection) -> Vec<HistoryEntry> {
    let mut stmt = match conn.prepare(
        "SELECT id, skill_name, package_name, project_path, status, created_at, source_path, dest_path, source_commit
         FROM install_history ORDER BY id DESC LIMIT 300",
    ) {
        Ok(s) => s,
        Err(_) => return Vec::new(),
    };
    let rows = stmt.query_map([], |row| {
        Ok(HistoryEntry {
            id: row.get(0)?,
            skill_name: row.get(1)?,
            package_name: row.get(2)?,
            project_path: row.get(3)?,
            status: row.get(4)?,
            created_at: row.get(5)?,
            source_path: row.get(6)?,
            dest_path: row.get(7)?,
            source_commit: row.get(8)?,
        })
    });
    match rows {
        Ok(rows) => rows.filter_map(|r| r.ok()).collect(),
        Err(_) => Vec::new(),
    }
}

pub fn clear_history(conn: &Connection) -> Result<(), String> {
    conn.execute("DELETE FROM install_history", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Seconds since the Unix epoch (UTC).
pub fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Convert unix seconds (UTC) to (year, month, day, hour, minute, second).
/// Uses Howard Hinnant's civil-from-days algorithm — no chrono dependency.
fn civil_from_unix(secs: u64) -> (i64, u32, u32, u32, u32, u32) {
    let days = (secs / 86_400) as i64;
    let tod = secs % 86_400;
    let (hour, minute, second) = (
        (tod / 3600) as u32,
        ((tod % 3600) / 60) as u32,
        (tod % 60) as u32,
    );
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100 + yoe / 400);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let year = if month <= 2 { y + 1 } else { y };
    (year, month, day, hour, minute, second)
}

/// `YYYYMMDD-HHMMSS` in UTC — used for backup folder names.
pub fn compact_timestamp() -> String {
    let (y, mo, d, h, mi, s) = civil_from_unix(unix_now());
    format!("{y:04}{mo:02}{d:02}-{h:02}{mi:02}{s:02}")
}
