//! Library scanning: find Git repositories under the library root and
//! discover which of them contain installable skill packages.

use crate::git::git_sync;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

/// Candidate skill roots inside a repository, in priority order.
/// The first root that contains skill folders wins (same rule as the
/// original PowerShell version).
const SKILL_ROOTS: [&str; 4] = [
    ".opencode\\skills",
    ".agents\\skills",
    ".claude\\skills",
    "skills",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillEntry {
    pub name: String,
    /// Absolute path of the skill folder.
    pub full_name: String,
    /// Path to the SKILL.md (or alternate skill file) inside the folder.
    pub skill_file: Option<String>,
    /// True for Graphify's `skill-opencode.md`, which is converted to
    /// `SKILL.md` at install time.
    pub alternate_skill_file: bool,
    /// Short one-line description extracted from SKILL.md frontmatter/content.
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillPackage {
    pub name: String,
    pub path: String,
    pub skills: Vec<SkillEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoInfo {
    pub name: String,
    pub path: String,
    pub branch: Option<String>,
    pub dirty: bool,
    pub has_package: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub library_root: String,
    pub packages: Vec<SkillPackage>,
    pub repositories: Vec<RepoInfo>,
    /// Names of repositories that contain no discoverable skill package.
    pub repositories_without_packages: Vec<String>,
}

pub fn repo_name(path: &Path) -> String {
    path.file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string_lossy().to_string())
}

/// Every directory under `root` (recursively) that contains a `.git`
/// entry. Nested repositories are included, matching the old scan.
pub fn find_repositories(root: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = Vec::new();
    let walker = WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| e.file_name() != ".git");
    for entry in walker.flatten() {
        if entry.depth() == 0 {
            continue;
        }
        let path = entry.path();
        if path.is_dir() && path.join(".git").exists() {
            found.push(path.to_path_buf());
        }
    }
    found.sort();
    found.dedup();
    found
}

fn truncate_one_line(s: &str, max: usize) -> String {
    let one = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if one.chars().count() <= max {
        return one;
    }
    let mut out: String = one.chars().take(max.saturating_sub(1)).collect();
    out.push('…');
    out
}

/// Extract a short one-line description from a SKILL.md file.
/// Prefers YAML frontmatter `description:`; falls back to the first
/// meaningful paragraph line.
fn extract_description(skill_md: &Path) -> Option<String> {
    let text = std::fs::read_to_string(skill_md).ok()?;
    let lines: Vec<&str> = text.lines().collect();
    if lines.is_empty() {
        return None;
    }

    // YAML frontmatter
    if lines[0].trim() == "---" {
        let mut i = 1usize;
        let mut desc: Option<String> = None;
        while i < lines.len() {
            let line = lines[i];
            if line.trim() == "---" || line.trim() == "..." {
                break;
            }
            if let Some(rest) = line.strip_prefix("description:") {
                let val = rest.trim();
                if val == "|" || val == ">" || val == "|-" || val == ">-" {
                    // Folded/block: collect following indented lines.
                    let mut parts: Vec<String> = Vec::new();
                    i += 1;
                    while i < lines.len() {
                        let l = lines[i];
                        if l.starts_with(' ') || l.starts_with('\t') {
                            let t = l.trim();
                            if !t.is_empty() {
                                parts.push(t.to_string());
                            }
                            i += 1;
                        } else {
                            break;
                        }
                    }
                    let joined = parts.join(" ");
                    if !joined.trim().is_empty() {
                        desc = Some(joined);
                    }
                    continue;
                } else {
                    let cleaned = val.trim_matches('"').trim_matches('\'').trim().to_string();
                    if !cleaned.is_empty() {
                        desc = Some(cleaned);
                    }
                }
            }
            // Skip nested block content for other keys (rough but safe).
            i += 1;
        }
        if let Some(d) = desc {
            let d = d.trim().to_string();
            if !d.is_empty() {
                return Some(truncate_one_line(&d, 160));
            }
        }
    }

    // Fallback: first non-empty, non-frontmatter, non-heading line.
    let in_frontmatter = lines.first().map(|l| l.trim() == "---").unwrap_or(false);
    let mut seen_close = false;
    for line in &lines {
        let t = line.trim();
        if in_frontmatter && !seen_close {
            if t == "---" || t == "..." {
                seen_close = true;
            }
            continue;
        }
        if t.is_empty() || t.starts_with('#') || t == "---" || t.starts_with("```") {
            continue;
        }
        // Skip common metadata lines.
        if t.to_lowercase().starts_with("name:") || t.to_lowercase().starts_with("version:") {
            continue;
        }
        return Some(truncate_one_line(t, 160));
    }
    None
}

fn discover_skills(repo: &Path) -> Vec<SkillEntry> {
    let mut skills: Vec<SkillEntry> = Vec::new();

    for rel in SKILL_ROOTS {
        let candidate = repo.join(rel);
        if !candidate.is_dir() {
            continue;
        }
        let mut here: Vec<SkillEntry> = Vec::new();
        if let Ok(entries) = std::fs::read_dir(&candidate) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_dir() {
                    continue;
                }
                let skill_md = path.join("SKILL.md");
                if skill_md.is_file() {
                    here.push(SkillEntry {
                        name: entry.file_name().to_string_lossy().to_string(),
                        full_name: path.to_string_lossy().to_string(),
                        skill_file: Some(skill_md.to_string_lossy().to_string()),
                        alternate_skill_file: false,
                        description: extract_description(&skill_md),
                    });
                }
            }
        }
        if !here.is_empty() {
            here.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
            skills = here;
            break;
        }
    }

    // Graphify ships its OpenCode skill as `graphify/skill-opencode.md`
    // instead of a SKILL.md folder. Surface it as a normal skill.
    let has_graphify = skills.iter().any(|s| s.name.eq_ignore_ascii_case("graphify"));
    if !has_graphify {
        let walker = WalkDir::new(repo).follow_links(false).into_iter().filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            name != ".git" && name != "node_modules"
        });
        for entry in walker.flatten() {
            let path = entry.path();
            if path.is_file() && entry.file_name().to_string_lossy() == "skill-opencode.md" {
                if let Some(parent) = path.parent() {
                    skills.push(SkillEntry {
                        name: "graphify".to_string(),
                        full_name: parent.to_string_lossy().to_string(),
                        skill_file: Some(path.to_string_lossy().to_string()),
                        alternate_skill_file: true,
                        description: extract_description(path),
                    });
                }
                break;
            }
        }
    }

    skills.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    skills
}

pub fn scan(root: &Path) -> ScanResult {
    let repo_paths = find_repositories(root);

    let mut packages: Vec<SkillPackage> = Vec::new();
    let mut packaged: HashSet<String> = HashSet::new();
    for repo in &repo_paths {
        let skills = discover_skills(repo);
        if !skills.is_empty() {
            let name = repo_name(repo);
            packaged.insert(repo.to_string_lossy().to_lowercase());
            packages.push(SkillPackage {
                name,
                path: repo.to_string_lossy().to_string(),
                skills,
            });
        }
    }
    packages.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

    let mut repositories: Vec<RepoInfo> = Vec::new();
    let mut without: Vec<String> = Vec::new();
    for repo in &repo_paths {
        let name = repo_name(repo);
        let has_package = packaged.contains(&repo.to_string_lossy().to_lowercase());
        if !has_package {
            without.push(name.clone());
        }
        let (bcode, branch) = git_sync(repo, &["symbolic-ref", "--quiet", "--short", "HEAD"]);
        let (scode, status) = git_sync(repo, &["status", "--porcelain"]);
        repositories.push(RepoInfo {
            name,
            path: repo.to_string_lossy().to_string(),
            branch: if bcode == 0 && !branch.is_empty() {
                Some(branch)
            } else {
                None // detached HEAD
            },
            dirty: scode == 0 && !status.is_empty(),
            has_package,
        });
    }
    repositories.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    without.sort();

    ScanResult {
        library_root: root.to_string_lossy().to_string(),
        packages,
        repositories,
        repositories_without_packages: without,
    }
}
