import { ChevronDown, ChevronRight, Terminal } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ProgressPayload } from "../lib/api";

export function LogConsole({
  logs,
  open,
  onToggle,
  status,
  progress,
  className = "",
}: {
  logs: string[];
  open: boolean;
  onToggle: () => void;
  status: string;
  progress: ProgressPayload | null;
  className?: string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs, open]);

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.current / progress.total) * 100))
      : 0;
  const showProgress = progress !== null && progress.total > 0 && progress.current < progress.total;

  return (
    <div className={`flex min-h-0 flex-col border-t border-line bg-panel/50 ${className}`}>
      {/* Header / status */}
      <div className="flex items-center gap-2.5 border-b border-line px-3.5 py-2.5">
        <span className="relative flex size-2 shrink-0">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />
          <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-medium text-zinc-300">{status}</p>
          {showProgress && (
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-accent to-accent2 transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="whitespace-nowrap text-[11px] text-zinc-500">
                {progress.current}/{progress.total}
              </span>
            </div>
          )}
        </div>
        <button
          onClick={onToggle}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
          title={open ? "Collapse log" : "Expand log"}
        >
          <Terminal className="size-3.5" />
          Log
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </button>
      </div>

      {/* Log body */}
      {open && (
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto bg-black/20 px-3.5 py-2.5 font-mono text-[11px] leading-[1.7] text-zinc-400"
        >
          {logs.length === 0 ? (
            <div className="text-zinc-600">No log output yet.</div>
          ) : (
            logs.map((line, i) => (
              <div key={i} className="whitespace-pre-wrap break-all">
                <span className="text-zinc-600">{line.slice(0, 10)}</span>
                <span
                  className={
                    line.includes("FAILED") || line.includes("ERROR") || line.includes("WARNING")
                      ? "text-red-300"
                      : line.includes("UPDATED") || line.includes("Installed") || line.includes("added")
                        ? "text-emerald-300"
                        : line.includes("SKIPPED")
                          ? "text-amber-300"
                          : ""
                  }
                >
                  {line.slice(10)}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
