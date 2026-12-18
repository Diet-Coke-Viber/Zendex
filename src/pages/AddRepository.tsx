import { motion } from "framer-motion";
import { Download, FolderPlus, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Banner,
  Button,
  Card,
  FieldLabel,
  Modal,
  PageHeader,
  TextInput,
} from "../components/ui";
import { api, errMsg, type ClonePreview } from "../lib/api";

const URL_RE = /^(https:\/\/|http:\/\/|git@|ssh:\/\/)/;

export function AddRepositoryPage({
  libraryRoot,
  busy,
  setBusy,
  setStatus,
  onChanged,
}: {
  libraryRoot: string;
  busy: boolean;
  setBusy: (b: boolean) => void;
  setStatus: (s: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<ClonePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const valid = URL_RE.test(url.trim());

  // Live destination preview as the user types.
  useEffect(() => {
    const value = url.trim();
    if (!valid || value.length < 10) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const p = await api.previewClone(value);
        if (!cancelled) {
          setPreview(p);
          setPreviewError(null);
        }
      } catch (e) {
        if (!cancelled) {
          setPreview(null);
          setPreviewError(errMsg(e));
        }
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [url, valid]);

  async function doClone() {
    setConfirmOpen(false);
    setError(null);
    setSuccess(null);
    setBusy(true);
    setStatus(`Cloning ${url.trim()}…`);
    try {
      const report = await api.cloneRepository(url.trim());
      setSuccess(
        `Repository added as ${report.folderName}. Open Install Skills to install its complete skill package.`
      );
      setStatus(`Repository added: ${report.folderName}`);
      setUrl("");
      setPreview(null);
      await onChanged();
    } catch (e) {
      setError(errMsg(e));
      setStatus("Clone failed — see log for details.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Add Repository"
        description={`Paste a Git clone URL. The repository will be cloned directly into your library:`}
      />

      <div className="-mt-3 mb-5 rounded-xl border border-line bg-white/[0.03] px-4 py-3 font-mono text-[13px] text-zinc-300 break-all">
        {libraryRoot}
      </div>

      <Card className="p-6">
        <FieldLabel>Repository URL</FieldLabel>
        <TextInput
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setSuccess(null);
            setError(null);
          }}
          placeholder="https://github.com/owner/repository.git"
          spellCheck={false}
          disabled={busy}
          onKeyDown={(e) => {
            if (e.key === "Enter" && valid && preview && !busy) setConfirmOpen(true);
          }}
        />

        {previewError && <p className="mt-2 text-sm text-red-300">{previewError}</p>}
        {preview && !previewError && (
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="mt-3 text-sm text-zinc-400"
          >
            Will clone into:{" "}
            <span className="font-mono text-[13px] text-indigo-300 break-all">
              {preview.destPath}
            </span>
          </motion.p>
        )}
        {!valid && url.trim().length > 0 && (
          <p className="mt-2 text-sm text-zinc-500">
            Enter a valid Git clone URL (https://…, git@…, or ssh://…).
          </p>
        )}

        <div className="mt-5">
          <Button
            variant="primary"
            disabled={!valid || !preview || busy}
            onClick={() => setConfirmOpen(true)}
          >
            <Download className="size-4" />
            Clone Repository into Library
          </Button>
        </div>
      </Card>

      {success && (
        <div className="mt-4">
          <Banner tone="success">{success}</Banner>
        </div>
      )}
      {error && (
        <div className="mt-4">
          <Banner tone="error">{error}</Banner>
        </div>
      )}

      <Card className="mt-5 p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-400" />
          <div className="space-y-1.5 text-sm leading-relaxed text-zinc-400">
            <p>
              <span className="font-medium text-zinc-200">Numbered, never overwritten.</span>{" "}
              Repositories are cloned into numbered folders (01-…, 02-…) so different sources never
              collide, and an existing destination is never overwritten.
            </p>
            <p>
              After cloning, open <span className="text-zinc-200">Install Skills</span> to install
              the complete skill package into a project.
            </p>
          </div>
        </div>
      </Card>

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Clone this repository?"
        subtitle="This downloads the full repository into your library."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={doClone}>
              <FolderPlus className="size-4" />
              Clone Repository
            </Button>
          </>
        }
      >
        <div className="space-y-2 font-mono text-[13px]">
          <p className="break-all text-zinc-300">{url.trim()}</p>
          <p className="text-zinc-500">
            Into:
            <span className="block break-all text-indigo-300">{preview?.destPath}</span>
          </p>
        </div>
      </Modal>
    </div>
  );
}
