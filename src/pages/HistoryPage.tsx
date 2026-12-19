import { FolderOpen, History, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  Modal,
  PageHeader,
  Spinner,
} from "../components/ui";
import { api, errMsg, type HistoryEntry } from "../lib/api";

function statusChip(status: string) {
  if (status === "installed") return <Chip tone="green">Installed</Chip>;
  if (status === "skipped") return <Chip tone="amber">Skipped</Chip>;
  if (status === "failed") return <Chip tone="red">Failed</Chip>;
  return <Chip>{status}</Chip>;
}

export function HistoryPage({ setStatus }: { setStatus: (s: string) => void }) {
  const [rows, setRows] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busyLocal, setBusyLocal] = useState(false);

  async function load() {
    try {
      setRows(await api.listInstallHistory());
    } catch (e) {
      setError(errMsg(e));
      setRows([]);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function clear() {
    setConfirmClear(false);
    setBusyLocal(true);
    try {
      await api.clearInstallHistory();
      await load();
      setStatus("Install history cleared.");
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusyLocal(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Install History"
        description="Every skill install attempt is recorded here — what was installed, where it went, and when."
        right={
          rows && rows.length > 0 ? (
            <Button variant="danger" disabled={busyLocal} onClick={() => setConfirmClear(true)}>
              <Trash2 className="size-4" />
              Clear History
            </Button>
          ) : undefined
        }
      />

      {error && (
        <div className="mb-4">
          <Banner tone="error">{error}</Banner>
        </div>
      )}

      {rows === null ? (
        <div className="flex items-center justify-center py-24">
          <Spinner className="size-7" />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={History}
          title="No installs yet"
          description="Once you install skills from the Install Skills tab, each install will be recorded here."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-[12px] uppercase tracking-wide text-zinc-500">
                  <th className="px-4 py-3 font-medium">Skill</th>
                  <th className="px-4 py-3 font-medium">Package</th>
                  <th className="px-4 py-3 font-medium">Project</th>
                  <th className="px-4 py-3 font-medium">Came from (library)</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">When (UTC)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-line/60 last:border-0 hover:bg-white/[0.02]">
                    <td className="px-4 py-2.5 font-mono text-[13px] text-zinc-100">{r.skillName}</td>
                    <td className="px-4 py-2.5 text-zinc-300">{r.packageName}</td>
                    <td className="max-w-[260px] truncate px-4 py-2.5 font-mono text-[12px] text-zinc-500" title={r.projectPath}>
                      {r.projectPath}
                    </td>
                    <td className="max-w-[260px] px-4 py-2.5 font-mono text-[12px] text-zinc-500">
                      {r.sourcePath ? (
                        <span className="block truncate" title={r.sourcePath}>
                          {r.sourcePath}
                          {r.sourceCommit ? <span className="text-zinc-600"> · {r.sourceCommit.slice(0, 7)}</span> : null}
                        </span>
                      ) : (
                        "—"
                      )}
                      {(r.destPath || r.projectPath) && (
                        <button
                          className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200 cursor-pointer"
                          onClick={async () => {
                            try {
                              await api.openPath(r.destPath ?? r.projectPath);
                            } catch (e) {
                              setError(errMsg(e));
                            }
                          }}
                        >
                          <FolderOpen className="size-3" /> Open installed folder
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-2.5">{statusChip(r.status)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[12px] text-zinc-500">
                      {r.createdAt}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Clear install history?"
        subtitle="This permanently deletes all recorded install history."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={clear} loading={busyLocal}>
              Clear History
            </Button>
          </>
        }
      >
        <p className="leading-relaxed text-zinc-400">
          Installed skills themselves are not affected — only this history list is emptied.
        </p>
      </Modal>
    </div>
  );
}
