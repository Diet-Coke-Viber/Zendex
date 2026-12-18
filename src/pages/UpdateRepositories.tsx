import { motion } from "framer-motion";
import { Folder, GitBranch, RefreshCw, ShieldCheck } from "lucide-react";
import { useMemo, useState, type MutableRefObject } from "react";
import {
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  Modal,
  PageHeader,
  SearchInput,
} from "../components/ui";
import {
  api,
  errMsg,
  type RepoUpdateResult,
  type ScanResult,
} from "../lib/api";

function statusChip(r: RepoUpdateResult) {
  switch (r.status) {
    case "updated":
      return <Chip tone="green">Updated{r.behind ? ` · ${r.behind} commit${r.behind > 1 ? "s" : ""}` : ""}</Chip>;
    case "current":
      return <Chip tone="zinc">Up to date</Chip>;
    case "skipped":
      return <Chip tone="amber">Skipped</Chip>;
    case "failed":
      return <Chip tone="red">Failed</Chip>;
  }
}

export function UpdateRepositoriesPage({
  scan,
  busy,
  setBusy,
  setStatus,
  onChanged,
  updateAllTriggerRef,
}: {
  scan: ScanResult | null;
  busy: boolean;
  setBusy: (b: boolean) => void;
  setStatus: (s: string) => void;
  onChanged: () => Promise<void>;
  updateAllTriggerRef: MutableRefObject<() => void>;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Record<string, RepoUpdateResult>>({});
  const [confirmAll, setConfirmAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);

  const repos = useMemo(() => {
    const all = scan?.repositories ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (r) => r.name.toLowerCase().includes(q) || r.path.toLowerCase().includes(q)
    );
  }, [scan, query]);

  async function runUpdate(paths: string[]) {
    setError(null);
    setSummary(null);
    setBusy(true);
    setStatus(
      paths.length === 1 ? `Updating ${paths[0].split(/[\\/]/).pop()}…` : `Updating ${paths.length} repositories…`
    );
    try {
      const out = await api.updateRepositories(paths);
      setResults((prev) => {
        const next = { ...prev };
        for (const r of out) next[r.path] = r;
        return next;
      });
      const c = {
        updated: out.filter((r) => r.status === "updated").length,
        current: out.filter((r) => r.status === "current").length,
        skipped: out.filter((r) => r.status === "skipped").length,
        failed: out.filter((r) => r.status === "failed").length,
      };
      setSummary(
        `Updated: ${c.updated} · Already current: ${c.current} · Skipped: ${c.skipped} · Failed: ${c.failed}`
      );
      setStatus("Update complete — see log for details.");
      await onChanged();
    } catch (e) {
      setError(errMsg(e));
      setStatus("Update failed — see log for details.");
    } finally {
      setBusy(false);
    }
  }

  const totalRepos = scan?.repositories.length ?? 0;
  updateAllTriggerRef.current = () => {
    if (!busy && totalRepos > 0) setConfirmAll(true);
  };

  return (
    <div>
      <PageHeader
        title="Update Repositories"
        description="Fetch and fast-forward every repository in your library safely. Local changes, detached HEADs, missing upstreams, and diverged branches are skipped — never force-reset."
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Chip>{totalRepos} repositories detected</Chip>
        <Chip tone="indigo">{scan?.packages.length ?? 0} skill packages</Chip>
        {(scan?.repositories ?? []).filter((r) => r.dirty).length > 0 && (
          <Chip tone="amber">{(scan?.repositories ?? []).filter((r) => r.dirty).length} with local changes</Chip>
        )}
        {scan && scan.repositoriesWithoutPackages.length > 0 && (
          <Chip tone="zinc">
            {scan.repositoriesWithoutPackages.length} without skill packages
          </Chip>
        )}
      </div>

      <div className="mb-4 max-w-md">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search repositories…"
        />
      </div>

      {summary && (
        <div className="mb-4">
          <Banner tone="info">{summary}</Banner>
        </div>
      )}
      {error && (
        <div className="mb-4">
          <Banner tone="error">{error}</Banner>
        </div>
      )}

      {totalRepos === 0 ? (
        <EmptyState
          icon={Folder}
          title="No repositories yet"
          description="Clone a repository from the Add Repository tab and it will appear here automatically."
        />
      ) : repos.length === 0 ? (
        <EmptyState
          icon={RefreshCw}
          title="No matches"
          description="No repositories match your search."
        />
      ) : (
        <div className="space-y-2">
          {repos.map((repo, i) => {
            const r = results[repo.path];
            return (
              <motion.div
                key={repo.path}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i * 0.03, 0.3), duration: 0.2 }}
              >
                <Card className="flex items-center gap-3.5 px-4 py-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] border border-line">
                    <Folder className="size-4.5 text-zinc-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-zinc-100">{repo.name}</span>
                      {repo.branch ? (
                        <Chip tone="indigo">
                          <GitBranch className="size-3" />
                          {repo.branch}
                        </Chip>
                      ) : (
                        <Chip tone="amber">detached HEAD</Chip>
                      )}
                      {repo.dirty && <Chip tone="amber">local changes</Chip>}
                      {!repo.hasPackage && <Chip>no skill package</Chip>}
                      {r && statusChip(r)}
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[12px] text-zinc-500" title={repo.path}>
                      {repo.path}
                    </p>
                    {r && <p className="mt-0.5 text-[13px] text-zinc-400">{r.message}</p>}
                  </div>
                  <Button
                    variant="secondary"
                    className="shrink-0 px-3 py-2 text-[13px]"
                    disabled={busy}
                    onClick={() => runUpdate([repo.path])}
                  >
                    <RefreshCw className="size-3.5" />
                    Update
                  </Button>
                </Card>
              </motion.div>
            );
          })}
        </div>
      )}

      <div className="mt-5 flex items-start gap-3 rounded-xl border border-line bg-white/[0.02] px-4 py-3.5">
        <ShieldCheck className="mt-0.5 size-4.5 shrink-0 text-emerald-400" />
        <p className="text-[13px] leading-relaxed text-zinc-500">
          Updates use <span className="font-mono text-zinc-300">fetch --prune</span> followed by{" "}
          <span className="font-mono text-zinc-300">merge --ff-only</span>. If a branch has diverged,
          it is skipped and reported in the log — your local work is never discarded.
        </p>
      </div>

      <Modal
        open={confirmAll}
        onClose={() => setConfirmAll(false)}
        title={`Update all ${totalRepos} repositories?`}
        subtitle="Safe fast-forward only — nothing is force-reset."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmAll(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setConfirmAll(false);
                runUpdate((scan?.repositories ?? []).map((r) => r.path));
              }}
            >
              <RefreshCw className="size-4" />
              Update All
            </Button>
          </>
        }
      >
        <p className="leading-relaxed text-zinc-400">
          Repositories with local changes, a detached HEAD, no upstream branch, or diverged
          branches will be skipped and reported in the log.
        </p>
      </Modal>
    </div>
  );
}
