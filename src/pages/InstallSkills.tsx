import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronDown,
  PackageOpen,
  Search,
  Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import {
  Banner,
  Button,
  Card,
  Checkbox,
  Chip,
  EmptyState,
  Modal,
  PageHeader,
  SearchInput,
  Spinner,
} from "../components/ui";
import {
  api,
  errMsg,
  TARGET_KIND_DIRS,
  type InstallReport,
  type PlanResult,
  type ScanResult,
  type SkillPackage,
  type SkillSelection,
  type TargetKind,
} from "../lib/api";

const keyOf = (pkgPath: string, skillName: string) => `${pkgPath}::${skillName}`;

export function InstallSkillsPage({
  scan,
  busy,
  setBusy,
  setStatus,
  onChanged,
  project,
  selected,
  setSelected,
  installTriggerRef,
  onInstalled,
  targetKind,
}: {
  scan: ScanResult | null;
  busy: boolean;
  setBusy: (b: boolean) => void;
  setStatus: (s: string) => void;
  onChanged: () => Promise<void>;
  project: string;
  selected: Set<string>;
  setSelected: React.Dispatch<React.SetStateAction<Set<string>>>;
  installTriggerRef: MutableRefObject<() => void>;
  onInstalled: () => Promise<void>;
  targetKind: TargetKind;
}) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<InstallReport | null>(null);
  const [plan, setPlan] = useState<PlanResult | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [pending, setPending] = useState<SkillSelection[]>([]);
  const [replaceChecked, setReplaceChecked] = useState<Set<string>>(new Set());
  const autoExpanded = useRef(false);

  // Expand the first package once, on first scan.
  useEffect(() => {
    if (scan && scan.packages.length > 0 && !autoExpanded.current) {
      autoExpanded.current = true;
      setExpanded(new Set([scan.packages[0].path]));
    }
  }, [scan]);

  const filtered = useMemo(() => {
    const pkgs = scan?.packages ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return pkgs.map((p) => ({ pkg: p, skills: p.skills }));
    return pkgs
      .map((p) => ({
        pkg: p,
        skills: p.name.toLowerCase().includes(q)
          ? p.skills
          : p.skills.filter(
              (s) =>
                s.name.toLowerCase().includes(q) ||
                (s.description ?? "").toLowerCase().includes(q)
            ),
      }))
      .filter((x) => x.skills.length > 0);
  }, [scan, query]);

  const totalSkillCount = useMemo(
    () => (scan?.packages ?? []).reduce((n, p) => n + p.skills.length, 0),
    [scan]
  );

  const selectedCount = selected.size;

  function toggleSkill(pkg: SkillPackage, skillName: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      const k = keyOf(pkg.path, skillName);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  }

  function togglePackage(pkg: SkillPackage) {
    const keys = pkg.skills.map((s) => keyOf(pkg.path, s.name));
    const allOn = keys.length > 0 && keys.every((k) => selected.has(k));
    setSelected((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (allOn) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  }

  function selectAll() {
    if (!scan) return;
    const all = new Set<string>();
    for (const pkg of scan.packages) {
      for (const s of pkg.skills) all.add(keyOf(pkg.path, s.name));
    }
    setSelected(all);
  }

  function clearSelection() {
    setSelected(new Set());
  }

  function toggleExpanded(path: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function buildSelections(): SkillSelection[] {
    if (!scan) return [];
    const out: SkillSelection[] = [];
    for (const pkg of scan.packages) {
      const skills = pkg.skills.filter((s) => selected.has(keyOf(pkg.path, s.name)));
      if (skills.length > 0) {
        out.push({ packageName: pkg.name, packagePath: pkg.path, skills });
      }
    }
    return out;
  }

  async function openPlan() {
    setError(null);
    setReport(null);
    if (selectedCount === 0) {
      setError("Select at least one skill to install.");
      return;
    }
    if (!project.trim()) {
      setError(`Choose a project folder first — skills are installed into its ${TARGET_KIND_DIRS[targetKind]} folder.`);
      return;
    }
    const selections = buildSelections();
    setBusy(true);
    try {
      const p = await api.planInstall(project.trim(), selections, targetKind);
      setPlan(p);
      setPending(selections);
      // Replace by default — except skills you edited locally, which stay
      // unchecked until you explicitly choose to overwrite them.
      const edited = new Set(p.existingDetails.filter((d) => d.locallyEdited).map((d) => d.name));
      setReplaceChecked(new Set(p.existing.filter((n) => !edited.has(n))));
      setPlanOpen(true);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  // Expose the install trigger to the right-side panel.
  installTriggerRef.current = () => {
    if (!busy) void openPlan();
  };

  async function confirmInstall() {
    if (!plan) return;
    setPlanOpen(false);
    setError(null);
    setBusy(true);
    setStatus(`Installing ${plan.skillCount} skill(s)…`);
    try {
      const rep = await api.installSkills(project.trim(), pending, [...replaceChecked], targetKind);
      setReport(rep);
      setStatus(
        `Install complete — Installed: ${rep.installed} | Skipped: ${rep.skipped} | Failed: ${rep.failed}`
      );
      if (rep.installed > 0) {
        setSelected(new Set());
      }
      await onInstalled();
      await onChanged();
    } catch (e) {
      setError(errMsg(e));
      setStatus("Install failed — see log for details.");
    } finally {
      setBusy(false);
    }
  }

  if (!scan) {
    return (
      <div className="flex items-center justify-center py-24">
        <Spinner className="size-7" />
      </div>
    );
  }

  const hasDuplicates = (plan?.duplicates.length ?? 0) > 0;

  return (
    <div>
      <PageHeader
        title="Install Skills"
        description={`Select individual skills or whole packages. Complete skill folders are copied into your project's ${TARGET_KIND_DIRS[targetKind]} folder (a copy, not a link — library updates never silently change your project). Replaced skills are backed up before installation.`}
      />

      {scan.packages.length === 0 ? (
        <EmptyState
          icon={PackageOpen}
          title="No skill packages found"
          description={
            scan.repositories.length === 0
              ? "Your library is empty. Clone a repository from the Add Repository tab first."
              : `Repositories were found but none contain a SKILL.md package (looked in .opencode\\skills, .agents\\skills, .claude\\skills, and skills).${scan.repositoriesWithoutPackages.length ? ` Without packages: ${scan.repositoriesWithoutPackages.join(", ")}.` : ""}`
          }
        />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="min-w-[260px] max-w-md flex-1">
              <SearchInput value={query} onChange={setQuery} placeholder="Search packages or skills…" />
            </div>
            <div className="ml-auto flex items-center gap-2">
              <Button
                variant="secondary"
                className="px-3 py-2 text-[13px]"
                disabled={busy || totalSkillCount === 0}
                onClick={selectAll}
              >
                Select all
              </Button>
              {selectedCount > 0 && (
                <Button
                  variant="ghost"
                  className="px-3 py-2 text-[13px]"
                  disabled={busy}
                  onClick={clearSelection}
                >
                  Clear ({selectedCount})
                </Button>
              )}
            </div>
          </div>

          {error && (
            <div className="mb-4">
              <Banner tone="error">{error}</Banner>
            </div>
          )}
          {report && (
            <div className="mb-4">
              <Banner tone={report.failed > 0 ? "error" : "success"}>
                Installed: {report.installed} · Skipped: {report.skipped} · Failed: {report.failed}
                {report.backupRoot && (
                  <span className="mt-1 block break-all font-mono text-[12px] opacity-80">
                    Backups: {report.backupRoot}
                  </span>
                )}
              </Banner>
            </div>
          )}

          {filtered.length === 0 ? (
            <EmptyState icon={Search} title="No matches" description="No packages or skills match your search." />
          ) : (
            <div className="space-y-2.5">
              {filtered.map(({ pkg, skills }) => {
                const keys = pkg.skills.map((s) => keyOf(pkg.path, s.name));
                const onCount = keys.filter((k) => selected.has(k)).length;
                const allOn = onCount === pkg.skills.length && onCount > 0;
                const someOn = onCount > 0 && !allOn;
                const isOpen = expanded.has(pkg.path);
                return (
                  <Card key={pkg.path} className="overflow-hidden">
                    <div className="flex items-center gap-3 px-4 py-3">
                      <Checkbox
                        checked={allOn}
                        indeterminate={someOn}
                        onToggle={() => togglePackage(pkg)}
                        disabled={busy}
                      />
                      <button
                        className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                        onClick={() => toggleExpanded(pkg.path)}
                      >
                        <span className="truncate text-sm font-medium text-zinc-100">{pkg.name}</span>
                        <Chip tone={onCount > 0 ? "indigo" : "zinc"}>
                          {onCount > 0
                            ? `${onCount}/${pkg.skills.length} selected`
                            : `${pkg.skills.length} skill${pkg.skills.length !== 1 ? "s" : ""}`}
                        </Chip>
                        <ChevronDown
                          className={`ml-auto size-4 shrink-0 text-zinc-500 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
                        />
                      </button>
                    </div>

                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
                        >
                          <div className="border-t border-line px-4 py-1.5">
                            {skills.map((skill) => {
                              const k = keyOf(pkg.path, skill.name);
                              const on = selected.has(k);
                              return (
                                <button
                                  key={skill.name}
                                  onClick={() => !busy && toggleSkill(pkg, skill.name)}
                                  className={`flex w-full items-start gap-3 rounded-lg px-2 py-2.5 text-left transition cursor-pointer ${
                                    on ? "bg-indigo-500/[0.08]" : "hover:bg-white/[0.04]"
                                  } ${busy ? "opacity-50 cursor-not-allowed" : ""}`}
                                >
                                  <div className="pt-0.5">
                                    <Checkbox
                                      checked={on}
                                      onToggle={() => toggleSkill(pkg, skill.name)}
                                      disabled={busy}
                                    />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className={`text-sm ${on ? "font-medium text-zinc-50" : "text-zinc-200"}`}>
                                        {skill.name}
                                      </span>
                                      {skill.alternateSkillFile && (
                                        <Chip tone="indigo">
                                          <Sparkles className="size-3" />
                                          OpenCode format
                                        </Chip>
                                      )}
                                    </div>
                                    <p className="mt-0.5 line-clamp-2 text-[13px] leading-relaxed text-zinc-500">
                                      {skill.description || "No description available."}
                                    </p>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Plan / confirm modal */}
      <Modal
        open={planOpen}
        onClose={() => setPlanOpen(false)}
        title={hasDuplicates ? "Duplicate skill names" : "Confirm install"}
        subtitle={hasDuplicates ? undefined : "Review before anything is copied."}
        footer={
          hasDuplicates ? (
            <Button variant="secondary" onClick={() => setPlanOpen(false)}>
              Back to selection
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setPlanOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button variant="success" onClick={confirmInstall} loading={busy}>
                Install {plan?.skillCount ?? 0} skill{(plan?.skillCount ?? 0) !== 1 ? "s" : ""}
              </Button>
            </>
          )
        }
      >
        {plan && hasDuplicates ? (
          <div className="space-y-3">
            <p className="leading-relaxed text-zinc-400">
              The same skill name exists in more than one selected package. Choose only one source
              for each skill, then try again:
            </p>
            <div className="space-y-1.5">
              {plan.duplicates.map((d) => (
                <div key={d.name} className="rounded-lg border border-red-500/25 bg-red-500/[0.07] px-3 py-2 text-[13px]">
                  <span className="font-mono font-medium text-red-200">{d.name}</span>
                  <span className="text-zinc-400"> — in {d.owners.join(", ")}</span>
                </div>
              ))}
            </div>
          </div>
        ) : plan ? (
          <div className="space-y-3.5">
            <div className="space-y-1.5 text-[13px]">
              <p className="text-zinc-400">
                Install <span className="font-medium text-zinc-100">{plan.skillCount} skill(s)</span> into:
              </p>
              <p className="break-all font-mono text-indigo-300">{plan.targetDir}</p>
            </div>
            {plan.existing.length > 0 ? (
              <div>
                <p className="mb-2 text-[13px] leading-relaxed text-zinc-400">
                  These skills already exist in the project. Checked skills will be replaced (a
                  backup is made first); unchecked skills keep the current version. Skills you
                  edited locally are left unchecked — check one only if you want to overwrite your edits.
                </p>
                <div className="max-h-44 space-y-1 overflow-y-auto">
                  {plan.existing.map((name) => {
                    const on = replaceChecked.has(name);
                    const detail = plan.existingDetails.find((d) => d.name === name);
                    return (
                      <button
                        key={name}
                        onClick={() =>
                          setReplaceChecked((prev) => {
                            const next = new Set(prev);
                            if (next.has(name)) next.delete(name);
                            else next.add(name);
                            return next;
                          })
                        }
                        className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/[0.05] cursor-pointer"
                      >
                        <Checkbox
                          checked={on}
                          onToggle={() =>
                            setReplaceChecked((prev) => {
                              const next = new Set(prev);
                              if (next.has(name)) next.delete(name);
                              else next.add(name);
                              return next;
                            })
                          }
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-mono text-[13px] text-zinc-200" title={detail?.sourcePath ?? undefined}>
                            {name}
                          </span>
                          {detail?.sourcePath && (
                            <span className="block truncate font-mono text-[11px] text-zinc-500" title={detail.sourcePath}>
                              from {detail.sourcePath}
                            </span>
                          )}
                        </span>
                        {detail?.locallyEdited && <Chip tone="red">You edited this copy</Chip>}
                        {!detail?.locallyEdited && detail?.updateAvailable && <Chip tone="indigo">Newer in library</Chip>}
                        {detail?.tracked && !detail.locallyEdited && !detail.updateAvailable && <Chip tone="green">Same as library</Chip>}
                        <Chip tone={on ? "amber" : "zinc"}>{on ? "will replace" : "keep existing"}</Chip>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <p className="text-[13px] text-zinc-500">No existing skills will be replaced.</p>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
