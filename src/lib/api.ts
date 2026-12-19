import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";

// ---------------------------------------------------------------------------
// Types mirroring the Rust DTOs
// ---------------------------------------------------------------------------

export interface SkillEntry {
  name: string;
  fullName: string;
  skillFile: string | null;
  alternateSkillFile: boolean;
  description: string | null;
}

export interface SkillPackage {
  name: string;
  path: string;
  skills: SkillEntry[];
}

export interface RepoInfo {
  name: string;
  path: string;
  branch: string | null;
  dirty: boolean;
  hasPackage: boolean;
}

export interface ScanResult {
  libraryRoot: string;
  packages: SkillPackage[];
  repositories: RepoInfo[];
  repositoriesWithoutPackages: string[];
}

export interface ClonePreview {
  folderName: string;
  destPath: string;
}

export interface CloneReport {
  folderName: string;
  destPath: string;
}

export interface SkillSelection {
  packageName: string;
  packagePath: string;
  skills: SkillEntry[];
}

export type TargetKind = "opencode" | "claude" | "agents";

export const TARGET_KIND_DIRS: Record<TargetKind, string> = {
  opencode: ".opencode\\skills",
  claude: ".claude\\skills",
  agents: ".agents\\skills",
};

export interface Duplicate {
  name: string;
  owners: string[];
}

export interface ExistingSkillDetail {
  name: string;
  destPath: string;
  sourcePath: string | null;
  sourceCommit: string | null;
  locallyEdited: boolean;
  updateAvailable: boolean;
  tracked: boolean;
}

export interface PlanResult {
  targetDir: string;
  skillCount: number;
  existing: string[];
  existingDetails: ExistingSkillDetail[];
  duplicates: Duplicate[];
}

export interface InstallResultItem {
  name: string;
  status: "installed" | "skipped" | "failed";
  message: string;
}

export interface InstallReport {
  installed: number;
  skipped: number;
  failed: number;
  backupRoot: string | null;
  results: InstallResultItem[];
}

export interface RepoUpdateResult {
  path: string;
  name: string;
  status: "updated" | "current" | "skipped" | "failed";
  message: string;
  behind: number | null;
}

export interface HistoryEntry {
  id: number;
  skillName: string;
  packageName: string;
  projectPath: string;
  status: string;
  createdAt: string;
  sourcePath: string | null;
  destPath: string | null;
  sourceCommit: string | null;
}

export interface ProgressPayload {
  current: number;
  total: number;
  label: string;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

export const api = {
  scan: () => invoke<ScanResult>("scan_library"),
  getLibraryRoot: () => invoke<string>("get_library_root"),
  setLibraryRoot: (path: string) => invoke<string>("set_library_root", { path }),
  previewClone: (url: string) => invoke<ClonePreview>("preview_clone", { url }),
  cloneRepository: (url: string) => invoke<CloneReport>("clone_repository", { url }),
  planInstall: (projectPath: string, selections: SkillSelection[], targetKind: TargetKind = "opencode") =>
    invoke<PlanResult>("plan_install", { projectPath, selections, targetKind }),
  installSkills: (projectPath: string, selections: SkillSelection[], replaceNames: string[], targetKind: TargetKind = "opencode") =>
    invoke<InstallReport>("install_skills_cmd", { projectPath, selections, replaceNames, targetKind }),
  updateRepositories: (repoPaths: string[]) =>
    invoke<RepoUpdateResult[]>("update_repositories_cmd", { repoPaths }),
  listRecentProjects: () => invoke<string[]>("list_recent_projects"),
  clearRecentProjects: () => invoke<void>("clear_recent_projects"),
  listInstallHistory: () => invoke<HistoryEntry[]>("list_install_history"),
  clearInstallHistory: () => invoke<void>("clear_install_history"),
  openPath: (path: string) => invoke<void>("open_path", { path }),
  gitVersion: () => invoke<string>("git_version"),
};

// ---------------------------------------------------------------------------
// Events (streamed logs + progress from the Rust backend)
// ---------------------------------------------------------------------------

export function listenLogs(cb: (line: string) => void): Promise<UnlistenFn> {
  return listen<string>("acsm://log", (e) => cb(e.payload));
}

export function listenProgress(cb: (p: ProgressPayload) => void): Promise<UnlistenFn> {
  return listen<ProgressPayload>("acsm://progress", (e) => cb(e.payload));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Open a folder picker. Returns the chosen path or null if cancelled. */
export async function pickFolder(initialPath?: string): Promise<string | null> {
  const result = await open({
    directory: true,
    multiple: false,
    title: "Choose a folder",
    defaultPath: initialPath,
  });
  if (Array.isArray(result)) return result[0] ?? null;
  return result ?? null;
}

// ---------------------------------------------------------------------------
// Zendex self-update check (GitHub Releases — read-only, no auto-install)
// ---------------------------------------------------------------------------

export interface AppUpdateInfo {
  latestVersion: string;
  releaseUrl: string;
  releaseName: string;
}

const GITHUB_RELEASES_LATEST =
  "https://api.github.com/repos/Diet-Coke-Viber/Zendex/releases/latest";

function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Returns info only when a newer GitHub Release exists; null otherwise
 *  (including when no release has been published yet or offline). */
export async function checkForAppUpdate(currentVersion: string): Promise<AppUpdateInfo | null> {
  try {
    const res = await fetch(GITHUB_RELEASES_LATEST, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { tag_name?: string; name?: string; html_url?: string };
    if (!data.tag_name || !data.html_url) return null;
    const latestVersion = data.tag_name.replace(/^v/, "");
    if (compareVersions(latestVersion, currentVersion) <= 0) return null;
    return {
      latestVersion,
      releaseUrl: data.html_url,
      releaseName: data.name || data.tag_name,
    };
  } catch {
    return null;
  }
}

/** Extract a readable message from a Tauri invoke rejection. */
export function errMsg(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return String(e);
}
