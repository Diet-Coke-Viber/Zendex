import { AnimatePresence, motion } from "framer-motion";
import { LoaderCircle, Search, X, type LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

// ---------------------------------------------------------------------------
// Button
// ---------------------------------------------------------------------------

type BtnVariant = "primary" | "secondary" | "ghost" | "danger" | "success";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: BtnVariant;
  loading?: boolean;
}

const btnStyles: Record<BtnVariant, string> = {
  primary:
    "bg-gradient-to-r from-accent to-accent2 text-white shadow-[0_8px_24px_-8px_rgb(99_102_241/0.7)] hover:brightness-110 disabled:from-zinc-700 disabled:to-zinc-700 disabled:shadow-none",
  secondary:
    "bg-white/[0.06] text-zinc-200 border border-line hover:bg-white/[0.1]",
  ghost: "text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]",
  danger: "bg-red-500/90 text-white hover:bg-red-500",
  success:
    "bg-gradient-to-r from-emerald-500 to-green-600 text-white shadow-[0_8px_24px_-8px_rgb(16_185_129/0.6)] hover:brightness-110 disabled:from-zinc-700 disabled:to-zinc-700 disabled:shadow-none",
};

export function Button({
  variant = "secondary",
  loading,
  disabled,
  className = "",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${btnStyles[variant]} ${className}`}
    >
      {loading && <LoaderCircle className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Card / PageHeader
// ---------------------------------------------------------------------------

export function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`rounded-2xl border border-line bg-panel ${className}`}>{children}</div>
  );
}

export function PageHeader({
  title,
  description,
  right,
}: {
  title: string;
  description: string;
  right?: ReactNode;
}) {
  return (
    <div className="mb-6 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[22px] font-semibold tracking-tight text-zinc-50">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-zinc-400">{description}</p>
      </div>
      {right && <div className="shrink-0 pt-1">{right}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export function TextInput({ className = "", ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...rest}
      className={`w-full rounded-xl border border-line bg-white/[0.04] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 transition-all ${className}`}
    />
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-xl border border-line bg-white/[0.04] py-2.5 pl-10 pr-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 transition-all"
      />
    </div>
  );
}

export function FieldLabel({ children }: { children: ReactNode }) {
  return (
    <label className="mb-2 block text-[13px] font-medium text-zinc-300">{children}</label>
  );
}

// ---------------------------------------------------------------------------
// Checkbox (custom, premium)
// ---------------------------------------------------------------------------

export function Checkbox({
  checked,
  indeterminate,
  onToggle,
  disabled,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className={`flex size-5 shrink-0 items-center justify-center rounded-md border transition-all duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
        checked || indeterminate
          ? "border-accent bg-accent shadow-[0_0_10px_rgb(99_102_241/0.5)]"
          : "border-white/20 bg-white/[0.04] hover:border-white/40"
      }`}
      aria-checked={indeterminate ? "mixed" : checked}
      role="checkbox"
    >
      {indeterminate ? (
        <span className="h-[2px] w-2.5 rounded bg-white" />
      ) : checked ? (
        <svg viewBox="0 0 12 12" className="size-3 fill-none stroke-white stroke-2">
          <path d="M2.5 6.5 4.8 8.8 9.5 3.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : null}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Chip / Badge
// ---------------------------------------------------------------------------

type ChipTone = "zinc" | "green" | "amber" | "red" | "indigo";

const chipStyles: Record<ChipTone, string> = {
  zinc: "bg-white/[0.06] text-zinc-400 border-white/10",
  green: "bg-emerald-500/10 text-emerald-300 border-emerald-500/25",
  amber: "bg-amber-500/10 text-amber-300 border-amber-500/25",
  red: "bg-red-500/10 text-red-300 border-red-500/25",
  indigo: "bg-indigo-500/10 text-indigo-300 border-indigo-500/25",
};

export function Chip({
  tone = "zinc",
  children,
  className = "",
}: {
  tone?: ChipTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${chipStyles[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Card className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-white/[0.05] border border-line">
        <Icon className="size-6 text-zinc-400" />
      </div>
      <h3 className="text-base font-medium text-zinc-100">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-zinc-500">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Banner (success / error / info)
// ---------------------------------------------------------------------------

export function Banner({
  tone,
  children,
}: {
  tone: "success" | "error" | "info";
  children: ReactNode;
}) {
  const styles = {
    success: "border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-200",
    error: "border-red-500/30 bg-red-500/[0.08] text-red-200",
    info: "border-indigo-500/30 bg-indigo-500/[0.08] text-indigo-200",
  }[tone];
  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${styles}`}
    >
      {children}
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  closeable = true,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  closeable?: boolean;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px]"
          onClick={() => closeable && onClose()}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ type: "spring", stiffness: 400, damping: 32 }}
            className="w-full max-w-lg rounded-2xl border border-line bg-panel2 p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h2 className="text-base font-semibold text-zinc-50">{title}</h2>
                {subtitle && <p className="mt-0.5 text-sm text-zinc-500">{subtitle}</p>}
              </div>
              {closeable && (
                <button
                  onClick={onClose}
                  className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
            <div className="text-sm text-zinc-300">{children}</div>
            {footer && <div className="mt-6 flex justify-end gap-2.5">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Spinner({ className = "size-5" }: { className?: string }) {
  return <LoaderCircle className={`${className} animate-spin text-zinc-400`} />;
}
