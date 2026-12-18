import { Clock, FolderOpen, Library, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Banner,
  Button,
  Card,
  Chip,
  FieldLabel,
  Modal,
  PageHeader,
} from "../components/ui";
import { api, errMsg, pickFolder } from "../lib/api";

export function SettingsPage({
  libraryRoot,
  packageCount,
  repoCount,
  onLibraryChanged,
  setStatus,
}: {
  libraryRoot: string;
  packageCount: number;
  repoCount: number;
  onLibraryChanged: () => Promise<void>;
  setStatus: (s: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busyLocal, setBusyLocal] = useState(false);
  const [recents, setRecents] = useState<string[]>([]);
  const [confirmClearRecents, setConfirmClearRecents] = useState(false);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  async function loadRecents() {
    try {
      setRecents(await api.listRecentProjects());
    } catch {
      setRecents([]);
    }
  }

  useEffect(() => {
    loadRecents();
  }, []);

  async function changeLibrary() {
    setError(null);
    setSuccess(null);
    const picked = await pickFolder(libraryRoot);
    if (!picked) return;
    if (picked === libraryRoot) return;
    setBusyLocal(true);
    try {
      const root = await api.setLibraryRoot(picked);
      setSuccess(`Library moved to ${root}. The library has been rescanned.`);
      setStatus(`Library location changed: ${root}`);
      await onLibraryChanged();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusyLocal(false);
    }
  }

  async function openLibrary() {
    try {
      await api.openPath(libraryRoot);
    } catch (e) {
      setError(errMsg(e));
    }
  }

  async function clearRecents() {
    setConfirmClearRecents(false);
    try {
      await api.clearRecentProjects();
      await loadRecents();
      setSuccess("Recent project folders cleared.");
    } catch (e) {
      setError(errMsg(e));
    }
  }

  async function clearHistory() {
    setConfirmClearHistory(false);
    try {
      await api.clearInstallHistory();
      setSuccess("Install history cleared.");
      setStatus("Install history cleared.");
    } catch (e) {
      setError(errMsg(e));
    }
  }

  return (
    <div>
      <PageHeader
        title="Settings"
        description="Library location, recent projects, and app information."
      />

      {success && (
        <div className="mb-4">
          <Banner tone="success">{success}</Banner>
        </div>
      )}
      {error && (
        <div className="mb-4">
          <Banner tone="error">{error}</Banner>
        </div>
      )}

      <div className="space-y-4">
        {/* Library */}
        <Card className="p-5">
          <div className="flex items-start gap-3.5">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 border border-indigo-500/25">
              <Library className="size-5 text-indigo-300" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-zinc-100">Skill Library</h3>
              <p className="mt-0.5 text-sm text-zinc-500">
                Repositories are cloned here and scanned for skill packages.
              </p>
              <p className="mt-2.5 break-all rounded-lg border border-line bg-black/25 px-3 py-2 font-mono text-[12px] text-zinc-300">
                {libraryRoot}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <Chip tone="indigo">{packageCount} packages</Chip>
                <Chip>{repoCount} repositories</Chip>
              </div>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <Button variant="primary" onClick={changeLibrary} loading={busyLocal}>
                  <FolderOpen className="size-4" />
                  Change Library Folder…
                </Button>
                <Button variant="secondary" onClick={openLibrary}>
                  Open in Explorer
                </Button>
              </div>
              <p className="mt-3 text-[13px] leading-relaxed text-zinc-500">
                By default the library lives in{" "}
                <span className="font-mono text-zinc-400">Documents\Zendex</span>, so it
                stays writable and survives app reinstalls. Changing the folder takes effect
                immediately — no restart needed.
              </p>
            </div>
          </div>
        </Card>

        {/* Recent projects */}
        <Card className="p-5">
          <div className="flex items-start gap-3.5">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] border border-line">
              <Clock className="size-5 text-zinc-300" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-zinc-100">Recent Project Folders</h3>
              <p className="mt-0.5 text-sm text-zinc-500">
                Projects you have installed skills into, most recent first.
              </p>
              {recents.length === 0 ? (
                <p className="mt-3 text-sm text-zinc-500">No recent projects yet.</p>
              ) : (
                <>
                  <div className="mt-3 space-y-1.5">
                    {recents.map((r) => (
                      <p key={r} className="truncate rounded-lg border border-line bg-black/25 px-3 py-2 font-mono text-[12px] text-zinc-400" title={r}>
                        {r}
                      </p>
                    ))}
                  </div>
                  <Button
                    variant="ghost"
                    className="mt-3 px-2 py-1.5 text-[13px]"
                    onClick={() => setConfirmClearRecents(true)}
                  >
                    <Trash2 className="size-3.5" />
                    Clear recent projects
                  </Button>
                </>
              )}
            </div>
          </div>
        </Card>

        {/* Data */}
        <Card className="p-5">
          <div className="flex items-start gap-3.5">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] border border-line">
              <RotateCcw className="size-5 text-zinc-300" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-zinc-100">App Data</h3>
              <p className="mt-0.5 text-sm leading-relaxed text-zinc-500">
                Settings, recent projects, and install history are stored in a local SQLite
                database in the app data folder. Clearing history does not remove installed skills.
              </p>
              <Button
                variant="danger"
                className="mt-3.5"
                onClick={() => setConfirmClearHistory(true)}
              >
                <Trash2 className="size-4" />
                Clear Install History
              </Button>
            </div>
          </div>
        </Card>

        {/* About */}
        <Card className="p-5">
          <img
            src="/zendex-logo.svg"
            alt="Zendex banner"
            className="mb-4 h-52 w-full rounded-xl bg-[#101614] object-contain"
          />
          <h3 className="text-sm font-semibold text-zinc-100">Zendex</h3>
          <p className="mt-0.5 text-sm text-zinc-500">
            A calm index for all your AI skills · Version 0.1.0 · Tauri 2 + React 19
          </p>
          <p className="mt-2 text-[13px] leading-relaxed text-zinc-500">
            Skills only — no MCP servers, plugins, or dependencies are installed. Add Git
            repositories, install complete skill packages into any project, and update the whole
            library safely from one place.
          </p>
        </Card>
      </div>

      <Modal
        open={confirmClearRecents}
        onClose={() => setConfirmClearRecents(false)}
        title="Clear recent projects?"
        subtitle="The remembered project folders will be forgotten."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmClearRecents(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={clearRecents}>
              Clear Recents
            </Button>
          </>
        }
      >
        <p className="leading-relaxed text-zinc-400">
          This only clears the quick-pick list on the Install Skills tab. No files are deleted.
        </p>
      </Modal>

      <Modal
        open={confirmClearHistory}
        onClose={() => setConfirmClearHistory(false)}
        title="Clear install history?"
        subtitle="This permanently deletes all recorded install history."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmClearHistory(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={clearHistory}>
              Clear History
            </Button>
          </>
        }
      >
        <p className="leading-relaxed text-zinc-400">
          Installed skills themselves are not affected — only the history list is emptied.
        </p>
      </Modal>
    </div>
  );
}
