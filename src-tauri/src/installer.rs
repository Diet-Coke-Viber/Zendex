//! Skill installation: duplicate checking, existing-skill detection, and
//! staged installs with backups and rollback.
//!
//! Each skill is copied to a staging folder inside the target first, the
//! staged result is verified (must contain SKILL.md), an existing folder is
//! moved to the backup area, and only then is staging moved into place.
//! If the final move fails, the backup is restored.

use crate::db;
use crate::git::{emit_log, emit_progress};
use crate::scanner::SkillEntry;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::AppHandle;

static STAGE_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillSelection {
    pub package_name: String,
    pub package_path: String,
    pub skills: Vec<SkillEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Duplicate {
    pub name: String,
    pub owners: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanResult {
    pub target_dir: String,
    pub skill_count: usize,
    /// Skill names that already exist at the destination.
    pub existing: Vec<String>,
    /// Duplicate skill names across the selected packages (blocks install).
    pub duplicates: Vec<Duplicate>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallResultItem {
    pub name: String,
    pub status: String, // installed | skipped | failed
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallReport {
    pub installed: usize,
    pub skipped: usize,
    pub failed: usize,
    pub backup_root: Option<String>,
    pub results: Vec<InstallResultItem>,
}

struct Task {
    package_name: String,
    skill: SkillEntry,
}

fn flatten(selections: &[SkillSelection]) -> Vec<Task> {
    let mut tasks = Vec::new();
    for sel in selections {
        for skill in &sel.skills {
            tasks.push(Task {
                package_name: sel.package_name.clone(),
                skill: skill.clone(),
            });
        }
    }
    tasks
}

fn target_dir(project: &Path) -> PathBuf {
    project.join(".opencode").join("skills")
}

pub fn plan_install(project_path: &str, selections: &[SkillSelection]) -> Result<PlanResult, String> {
    let project = Path::new(project_path);
    if project_path.trim().is_empty() || !project.is_dir() {
        return Err("Enter or browse to an existing project folder.".to_string());
    }
    let tasks = flatten(selections);
    if tasks.is_empty() {
        return Err("Select at least one skill to install.".to_string());
    }

    // Duplicate names (case-insensitive) across all selected skills.
    let mut by_name: HashMap<String, (String, Vec<String>)> = HashMap::new();
    for task in &tasks {
        let key = task.skill.name.to_lowercase();
        let entry = by_name
            .entry(key)
            .or_insert_with(|| (task.skill.name.clone(), Vec::new()));
        entry.1.push(task.package_name.clone());
    }
    let mut duplicates: Vec<Duplicate> = by_name
        .values()
        .filter(|(_, owners)| owners.len() > 1)
        .map(|(name, owners)| Duplicate {
            name: name.clone(),
            owners: owners.clone(),
        })
        .collect();
    duplicates.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

    let target = target_dir(project);
    let mut existing = Vec::new();
    for task in &tasks {
        if target.join(&task.skill.name).exists() && !existing.contains(&task.skill.name) {
            existing.push(task.skill.name.clone());
        }
    }

    Ok(PlanResult {
        target_dir: target.to_string_lossy().to_string(),
        skill_count: tasks.len(),
        existing,
        duplicates,
    })
}

fn copy_dir(src: &Path, dst: &Path) -> Result<(), String> {
    std::fs::create_dir_all(dst)
        .map_err(|e| format!("Could not create {}: {e}", dst.display()))?;
    let entries =
        std::fs::read_dir(src).map_err(|e| format!("Could not read {}: {e}", src.display()))?;
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let from = entry.path();
        let to = dst.join(entry.file_name());
        let ft = entry.file_type().map_err(|e| e.to_string())?;
        if ft.is_dir() && !ft.is_symlink() {
            copy_dir(&from, &to)?;
        } else {
            std::fs::copy(&from, &to)
                .map_err(|e| format!("Could not copy {} -> {}: {e}", from.display(), to.display()))?;
        }
    }
    Ok(())
}

fn next_stage_name() -> String {
    let n = STAGE_COUNTER.fetch_add(1, Ordering::SeqCst);
    format!(".staging-{}-{}", std::process::id(), n)
}

#[allow(clippy::too_many_arguments)]
fn install_one(
    task: &Task,
    target: &Path,
    backup_root: &Path,
    replace: bool,
    backup_made: &mut bool,
) -> Result<String, String> {
    let name = &task.skill.name;
    let src = Path::new(&task.skill.full_name);
    let dest = target.join(name);
    let exists = dest.exists();

    if exists && !replace {
        return Ok("skipped".to_string());
    }

    let stage = target.join(next_stage_name());
    let result = (|| -> Result<(), String> {
        copy_dir(src, &stage)?;

        // Graphify conversion: skill-opencode.md becomes SKILL.md.
        if task.skill.alternate_skill_file {
            if let Some(skill_file) = &task.skill.skill_file {
                let rel = Path::new(skill_file)
                    .strip_prefix(src)
                    .map_err(|_| format!("Skill file is outside its folder: {skill_file}"))?;
                let copied = stage.join(rel);
                if !copied.is_file() {
                    return Err(format!(
                        "OpenCode skill file was not copied: {}",
                        rel.display()
                    ));
                }
                let skill_md = stage.join("SKILL.md");
                if skill_md.exists() {
                    std::fs::remove_file(&skill_md).map_err(|e| e.to_string())?;
                }
                std::fs::rename(&copied, &skill_md).map_err(|e| e.to_string())?;
            }
        }

        if !stage.join("SKILL.md").is_file() {
            return Err("Staged folder does not contain SKILL.md after platform conversion."
                .to_string());
        }

        let mut backup_path: Option<PathBuf> = None;
        if exists {
            let backup = backup_root.join(&task.package_name).join(name);
            if let Some(parent) = backup.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            std::fs::rename(&dest, &backup)
                .map_err(|e| format!("Could not back up existing skill '{name}': {e}"))?;
            *backup_made = true;
            backup_path = Some(backup);
        }

        if let Err(e) = std::fs::rename(&stage, &dest) {
            // Roll back so the user is never left without the previous skill.
            if let Some(backup) = &backup_path {
                if backup.exists() && !dest.exists() {
                    let _ = std::fs::rename(backup, &dest);
                }
            }
            return Err(format!("Could not move staged skill into place: {e}"));
        }
        Ok(())
    })();

    if result.is_err() && stage.exists() {
        let _ = std::fs::remove_dir_all(&stage);
    }
    result?;
    Ok("installed".to_string())
}

pub fn install_skills(
    app: &AppHandle,
    conn: &Connection,
    project_path: &str,
    selections: &[SkillSelection],
    replace_names: &[String],
) -> Result<InstallReport, String> {
    let project = Path::new(project_path);
    if project_path.trim().is_empty() || !project.is_dir() {
        return Err("Enter or browse to an existing project folder.".to_string());
    }
    let tasks = flatten(selections);
    if tasks.is_empty() {
        return Err("Select at least one skill to install.".to_string());
    }

    let target = target_dir(project);
    std::fs::create_dir_all(&target)
        .map_err(|e| format!("Could not create {}: {e}", target.display()))?;
    let backup_root = project
        .join(".opencode")
        .join("skill-installer-backups")
        .join(db::compact_timestamp());

    let replace_set: HashSet<String> = replace_names
        .iter()
        .map(|n| n.to_lowercase())
        .collect();

    emit_log(
        app,
        &format!(
            "Installing {} skill(s) into {}",
            tasks.len(),
            target.display()
        ),
    );

    let total = tasks.len();
    let (mut ok, mut skip, mut bad) = (0usize, 0usize, 0usize);
    let mut backup_made = false;
    let mut results = Vec::new();

    for (i, task) in tasks.iter().enumerate() {
        let name = &task.skill.name;
        emit_progress(app, i, total, &format!("Installing {name}…"));
        emit_log(app, &format!("Installing {name} (from {})…", task.package_name));

        let replace = replace_set.contains(&name.to_lowercase());
        match install_one(task, &target, &backup_root, replace, &mut backup_made) {
            Ok(status) if status == "installed" => {
                ok += 1;
                results.push(InstallResultItem {
                    name: name.clone(),
                    status: "installed".into(),
                    message: "Installed complete skill folder.".into(),
                });
                emit_log(app, &format!("Installed complete skill folder: {name}"));
                let _ = db::add_history(conn, name, &task.package_name, project_path, "installed");
            }
            Ok(_) => {
                skip += 1;
                results.push(InstallResultItem {
                    name: name.clone(),
                    status: "skipped".into(),
                    message: "Skipped — existing skill kept.".into(),
                });
                emit_log(app, &format!("Skipped {name}"));
                let _ = db::add_history(conn, name, &task.package_name, project_path, "skipped");
            }
            Err(e) => {
                bad += 1;
                results.push(InstallResultItem {
                    name: name.clone(),
                    status: "failed".into(),
                    message: e.clone(),
                });
                emit_log(app, &format!("FAILED {name}: {e}"));
                let _ = db::add_history(conn, name, &task.package_name, project_path, "failed");
            }
        }
        emit_progress(app, i + 1, total, &format!("Installing {name}…"));
    }

    let _ = db::touch_recent_project(conn, project_path);
    emit_progress(app, total, total, "Install complete");

    Ok(InstallReport {
        installed: ok,
        skipped: skip,
        failed: bad,
        backup_root: if backup_made {
            Some(backup_root.to_string_lossy().to_string())
        } else {
            None
        },
        results,
    })
}
