import { AnimatePresence, motion } from "framer-motion";
import {
  Clock,
  FolderOpen,
  History,
  PackageOpen,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { LogConsole } from "./components/LogConsole";
import { Banner, Button, Card, Chip, FieldLabel, TextInput } from "./components/ui";
import { getVersion } from "@tauri-apps/api/app";
import {
  api,
  checkForAppUpdate,
  errMsg,
  listenLogs,
  listenProgress,
  pickFolder,
  TARGET_KIND_DIRS,
  type AppUpdateInfo,
  type ProgressPayload,
  type ScanResult,
  type TargetKind,
} from "./lib/api";
import { AddRepositoryPage } from "./pages/AddRepository";
import { HistoryPage } from "./pages/HistoryPage";
import { InstallSkillsPage } from "./pages/InstallSkills";
import { SettingsPage } from "./pages/SettingsPage";
import { UpdateRepositoriesPage } from "./pages/UpdateRepositories";

type PageId = "add" | "install" | "update" | "history" | "settings";

const NAV: { id: PageId; label: string; icon: LucideIcon }[] = [
  { id: "add", label: "Add Repository", icon: Plus },
  { id: "install", label: "Install Skills", icon: PackageOpen },
  { id: "update", label: "Update Repositories", icon: RefreshCw },
  { id: "history", label: "Install History", icon: History },
  { id: "settings", label: "Settings", icon: Settings },
];

function timePrefix(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `[${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}] `;
}

export default function App() {
  const [page, setPage] = useState<PageId>("install");
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [logOpen, setLogOpen] = useState(true);
  const [status, setStatus] = useState("Ready");
  const [progress, setProgress] = useState<ProgressPayload | null>(null);
  const [busy, setBusy] = useState(false);

  // Install state lifted so the right rail can control it.
  const [appUpdate, setAppUpdate] = useState<AppUpdateInfo | null>(null);
  const [targetKind, setTargetKind] = useState<TargetKind>("opencode");
  const [project, setProject] = useState("");
  const [recents, setRecents] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const installTriggerRef = useRef<() => void>(() => {});
  const updateAllTriggerRef = useRef<() => void>(() => {});

  const addLog = useCallback((line: string) => {
    setLogs((prev) => {
      const next = [...prev, timePrefix() + line];
      return next.length > 1500 ? next.slice(next.length - 1500) : next;
    });
  }, []);

  const refreshScan = useCallback(async () => {
    setScanning(true);
    try {
      const result = await api.scan();
      setScan(result);
      setScanError(null);
      setStatus(
        `Found ${result.packages.length} skill package(s) · ${result.repositories.length} repositories.`
      );
    } catch (e) {
      setScanError(errMsg(e));
      setStatus("Library scan failed — see log.");
      addLog(`SCAN FAILED: ${errMsg(e)}`);
    } finally {
      setScanning(false);
    }
  }, [addLog]);

  const refreshRecents = useCallback(async () => {
    try {
      setRecents(await api.listRecentProjects());
    } catch {
      setRecents([]);
    }
  }, []);

  useEffect(() => {
    let unlistenLog: (() => void) | undefined;
    let unlistenProgress: (() => void) | undefined;
    listenLogs((line) => addLog(line)).then((fn) => (unlistenLog = fn));
    listenProgress((p) => setProgress(p)).then((fn) => (unlistenProgress = fn));
    refreshScan();
    refreshRecents();
    api
      .gitVersion()
      .then((v) => addLog(`Git detected: ${v}`))
      .catch((e) => addLog(`WARNING: ${errMsg(e)}`));
    // Zendex self-update check: on launch, against GitHub Releases.
    getVersion()
      .then((v) => checkForAppUpdate(v))
      .then((u) => {
        if (u) setAppUpdate(u);
      })
      .catch(() => {});
    return () => {
      unlistenLog?.();
      unlistenProgress?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openLibrary() {
    if (!scan) return;
    try {
      await api.openPath(scan.libraryRoot);
    } catch (e) {
      addLog(`Could not open library folder: ${errMsg(e)}`);
    }
  }

  async function browseProject() {
    const picked = await pickFolder(project || undefined);
    if (picked) setProject(picked);
  }

  const selectedCount = selected.size;
  const selectedPkgCount = (() => {
    if (!scan) return 0;
    return scan.packages.filter((p) =>
      p.skills.some((s) => selected.has(`${p.path}::${s.name}`))
    ).length;
  })();

  const showContextPanel = page === "install" || page === "update";

  return (
    <div className="flex h-screen overflow-hidden bg-app font-sans text-zinc-200">
      {/* Sidebar */}
      <aside className="flex w-[252px] shrink-0 flex-col border-r border-line bg-panel/60">
        <div className="flex items-center gap-3 px-5 pb-5 pt-5">
          <img
            src="/zendex-icon.svg"
            alt="Zendex logo"
            className="size-10 rounded-[10px] shadow-[0_8px_24px_-6px_rgb(0_0_0/0.7)]"
          />
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold tracking-tight text-zinc-50">Zendex</p>
            <p className="truncate text-[12px] font-medium text-zinc-400">Index for all your skills</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3">
          {NAV.map((item) => {
            const active = page === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                disabled={busy}
                onClick={() => setPage(item.id)}
                className={`relative flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  active
                    ? "bg-white/[0.07] text-zinc-50"
                    : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="nav-indicator"
                    className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#5FD3A5]"
                    transition={{ type: "spring", stiffness: 500, damping: 40 }}
                  />
                )}
                <Icon className={`size-[18px] ${active ? "text-[#5FD3A5]" : ""}`} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="px-3 pb-4">
          <div className="rounded-2xl border border-line bg-white/[0.03] p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Library</p>
            <p className="mt-1.5 truncate font-mono text-[12px] text-zinc-300" title={scan?.libraryRoot ?? ""}>
              {scan?.libraryRoot ?? "Loading…"}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              {scan ? `${scan.packages.length} package(s) · ${scan.repositories.length} repositories` : "Scanning…"}
            </p>
            <div className="mt-3 flex gap-2">
              <button
                onClick={openLibrary}
                disabled={!scan || busy}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line bg-white/[0.05] px-2 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.09] disabled:opacity-40 cursor-pointer"
              >
                <FolderOpen className="size-3.5" />
                Open
              </button>
              <button
                onClick={refreshScan}
                disabled={scanning || busy}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line bg-white/[0.05] px-2 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.09] disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${scanning ? "animate-spin" : ""}`} />
                Rescan
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <main className="relative min-h-0 flex-1 overflow-y-auto">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(600px_240px_at_30%_-10%,rgb(95_211_165/0.08),transparent)]" />
          <div className="relative mx-auto w-full max-w-[980px] px-7 py-7">
            {appUpdate && (
              <div className="mb-5">
                <Banner tone="info">
                  Zendex <span className="font-medium">{appUpdate.latestVersion}</span> is available.{" "}
                  <a
                    href={appUpdate.releaseUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium underline underline-offset-2"
                  >
                    Download the update
                  </a>{" "}
                  <button
                    className="ml-2 text-zinc-400 underline underline-offset-2 cursor-pointer"
                    onClick={() => setAppUpdate(null)}
                  >
                    Dismiss
                  </button>
                </Banner>
              </div>
            )}
            {scanError && !scan && (
              <div className="mb-5">
                <Banner tone="error">
                  Library scan failed: {scanError}{" "}
                  <button className="font-medium underline underline-offset-2 cursor-pointer" onClick={refreshScan}>
                    Retry
                  </button>
                </Banner>
              </div>
            )}
            <AnimatePresence mode="wait">
              <motion.div
                key={page}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.4, 0, 0.2, 1] }}
              >
                {page === "add" && (
                  <AddRepositoryPage
                    libraryRoot={scan?.libraryRoot ?? "…"}
                    busy={busy}
                    setBusy={setBusy}
                    setStatus={setStatus}
                    onChanged={refreshScan}
                  />
                )}
                {page === "install" && (
                  <InstallSkillsPage
                    scan={scan}
                    busy={busy}
                    setBusy={setBusy}
                    setStatus={setStatus}
                    onChanged={refreshScan}
                    project={project}
                    selected={selected}
                    setSelected={setSelected}
                    installTriggerRef={installTriggerRef}
                    onInstalled={refreshRecents}
                    targetKind={targetKind}
                  />
                )}
                {page === "update" && (
                  <UpdateRepositoriesPage
                    scan={scan}
                    busy={busy}
                    setBusy={setBusy}
                    setStatus={setStatus}
                    onChanged={refreshScan}
                    updateAllTriggerRef={updateAllTriggerRef}
                  />
                )}
                {page === "history" && <HistoryPage setStatus={setStatus} />}
                {page === "settings" && (
                  <SettingsPage
                    libraryRoot={scan?.libraryRoot ?? "…"}
                    packageCount={scan?.packages.length ?? 0}
                    repoCount={scan?.repositories.length ?? 0}
                    onLibraryChanged={refreshScan}
                    setStatus={setStatus}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      {/* Right rail: context panel + log */}
      <aside className="flex w-[380px] shrink-0 flex-col border-l border-line bg-panel/40">
        {showContextPanel && (
          <div className="shrink-0 border-b border-line p-4">
            {page === "install" && (
              <div>
                <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Install destination
                </p>
                <FieldLabel>Project folder</FieldLabel>
                <TextInput
                  value={project}
                  onChange={(e) => setProject(e.target.value)}
                  placeholder="C:\\path\\to\\your\\project"
                  spellCheck={false}
                  disabled={busy}
                  className="font-mono text-[12px]"
                />
                <div className="mt-3">
                  <FieldLabel>Install into</FieldLabel>
                  <select
                    value={targetKind}
                    disabled={busy}
                    onChange={(e) => setTargetKind(e.target.value as TargetKind)}
                    className="w-full rounded-xl border border-line bg-white/[0.04] px-3.5 py-2.5 text-sm text-zinc-100 transition-all disabled:opacity-50 cursor-pointer [&>option]:bg-zinc-900"
                  >
                    <option value="opencode">OpenCode — .opencode\skills</option>
                    <option value="claude">Claude — .claude\skills</option>
                    <option value="agents">Agents — .agents\skills</option>
                  </select>
                </div>
                <div className="mt-2.5 flex gap-2">
                  <Button variant="secondary" onClick={browseProject} disabled={busy} className="px-3 py-2 text-[13px]">
                    <FolderOpen className="size-4" />
                    Browse…
                  </Button>
                  <Button
                    variant="success"
                    disabled={busy || selectedCount === 0}
                    onClick={() => installTriggerRef.current()}
                    className="flex-1 px-3 py-2 text-[13px]"
                  >
                    <PackageOpen className="size-4" />
                    Install {selectedCount > 0 ? `(${selectedCount})` : ""}
                  </Button>
                </div>

                {recents.length > 0 && (
                  <div className="mt-3">
                    <p className="mb-1.5 inline-flex items-center gap-1 text-[11px] text-zinc-500">
                      <Clock className="size-3" /> Recent projects
                    </p>
                    <div className="flex flex-col gap-1">
                      {recents.slice(0, 5).map((r) => (
                        <button
                          key={r}
                          disabled={busy}
                          onClick={() => setProject(r)}
                          title={r}
                          className={`truncate rounded-lg border px-2.5 py-1.5 text-left font-mono text-[11px] transition cursor-pointer disabled:opacity-50 ${
                            project === r
                              ? "border-[#5FD3A5]/40 bg-[#5FD3A5]/10 text-[#b8ecd6]"
                              : "border-line bg-white/[0.03] text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-200"
                          }`}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <p className="mt-3 text-[12px] leading-relaxed text-zinc-500">
                  {selectedCount === 0 ? (
                    "Select skills from the list, then install."
                  ) : (
                    <>
                      <span className="font-medium text-zinc-200">{selectedCount} skill{selectedCount !== 1 ? "s" : ""}</span>{" "}
                      from {selectedPkgCount} package{selectedPkgCount !== 1 ? "s" : ""} selected.
                    </>
                  )}
                  <span className="block mt-1 text-zinc-600">
                    Installs a <span className="font-medium text-zinc-400">copy</span> into{" "}
                    <span className="font-mono">{TARGET_KIND_DIRS[targetKind]}</span>. Replaced skills are backed up.
                  </span>
                </p>
              </div>
            )}

            {page === "update" && (
              <div>
                <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Update repositories
                </p>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  <Chip>{scan?.repositories.length ?? 0} repos</Chip>
                  <Chip tone="indigo">{scan?.packages.length ?? 0} packages</Chip>
                  {(scan?.repositories ?? []).filter((r) => r.dirty).length > 0 && (
                    <Chip tone="amber">{(scan?.repositories ?? []).filter((r) => r.dirty).length} dirty</Chip>
                  )}
                </div>
                <Button
                  variant="primary"
                  disabled={busy || (scan?.repositories.length ?? 0) === 0}
                  onClick={() => updateAllTriggerRef.current()}
                  className="w-full"
                >
                  <RefreshCw className="size-4" />
                  Update All Repositories
                </Button>
                <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-line bg-white/[0.02] px-3 py-2.5">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-400" />
                  <p className="text-[12px] leading-relaxed text-zinc-500">
                    Safe updates only: <span className="font-mono text-zinc-400">fetch --prune</span> then{" "}
                    <span className="font-mono text-zinc-400">merge --ff-only</span>. Dirty, detached, or diverged repos are skipped.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        <LogConsole
          logs={logs}
          open={logOpen}
          onToggle={() => setLogOpen((v) => !v)}
          status={status}
          progress={progress}
          className={showContextPanel ? "flex-1 border-t-0" : "flex-1 border-t-0"}
        />
      </aside>
    </div>
  );
}
