// The pieces the phone's screens share (Mobile.tsx): the bar each screen past the graph has, a titled group of rows,
// a bottom sheet, and how long ago something was. Drawn for a finger: rows at least 44px tall, no hover.
import type { ReactNode } from "react";
import { ChevronLeft, X } from "lucide-react";

/** A screen's bar: back on the left, its title, and something on the right. */
export function Bar({ title, back, onBack, right }: { title: ReactNode; back?: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b border-subtle px-1.5">
      {onBack && (
        <button onClick={onBack} className="flex h-10 shrink-0 items-center pr-2 text-[15px]" style={{ color: "var(--accent)" }}>
          <ChevronLeft size={24} strokeWidth={2.2} />{back}
        </button>
      )}
      <span className="min-w-0 flex-1 truncate px-1 text-[15px] font-semibold text-text-primary">{title}</span>
      {right}
    </div>
  );
}

/** Rows under a small heading, on a card. */
export function Group({ title, action, children }: { title?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="mt-4">
      {(title || action) && <div className="mx-4 mb-1.5 flex items-center text-[12.5px] font-medium text-text-muted"><span className="flex-1">{title}</span>{action}</div>}
      <div className="mx-3 overflow-hidden rounded-[12px] bg-panel">{children}</div>
    </div>
  );
}

/** A sheet up from the bottom, over a dimmed screen; a tap beside it closes it. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="absolute inset-0 z-20 flex flex-col justify-end" style={{ background: "rgb(0 0 0 / 0.5)" }} onClick={onClose}>
      <div className="max-h-[85%] overflow-y-auto rounded-t-[16px] border-t border-subtle bg-panel pb-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center px-4 pb-1 pt-3">
          <span className="flex-1 text-[16px] font-semibold text-text-primary">{title}</span>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-elev text-text-secondary"><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** A row of a sheet's menu: its icon, what it does and a word more. */
export function MenuRow({ icon, label, note, danger, onClick }: { icon: ReactNode; label: string; note?: string; danger?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 border-t border-subtle px-4 py-3 text-left first:border-t-0">
      <span className="shrink-0" style={{ color: danger ? "#f87171" : "var(--accent)" }}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px]" style={{ color: danger ? "#f87171" : undefined }}>{label}</span>
        {note && <span className="block truncate text-[12px] text-text-muted">{note}</span>}
      </span>
    </button>
  );
}

/** How long ago Unix time `t` was: "12 min", "3 h", "4 d", or a date further back. */
export function ago(t: number): string {
  if (!t) return "";
  const m = Math.round((Date.now() / 1000 - t) / 60);
  if (m < 60) return `${Math.max(1, m)} min`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h`;
  if (m < 60 * 24 * 14) return `${Math.round(m / 1440)} d`;
  return new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** A file's name and the folder it is in, from its path in the repository. */
export const nameOf = (rel: string) => rel.split("/").pop() ?? rel;
export const dirOf = (rel: string) => rel.split("/").slice(0, -1).join("/");
