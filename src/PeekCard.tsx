// A commit row's whole say, in a card beside it: the graph-only rows (narrow.ts) have room for
// nothing but the lanes, so hovering one shows what the row would have read.
import type { ReactNode } from "react";
import { createPortal } from "../shim/react-dom.js";
import { Avatar } from "./avatar";
import { when } from "./narrow";
import type { GraphCommit } from "../shim/bridge.js";

export function PeekCard({ at, root, commit, subject, refs, real }: {
  at: { rect: DOMRect; doc: Document }; root: string; commit: GraphCommit;
  /** What the row's message would say (the uncommitted row has its own). */
  subject: string;
  /** The row's refs as pills, or nothing. */
  refs: ReactNode;
  /** A commit, with an author and a hash; not the uncommitted row. */
  real: boolean;
}) {
  const { rect, doc } = at;
  const win = doc.defaultView ?? window;
  const width = 300;
  // Beside the row, on the side with room: a thin pane usually sits at the window's right edge.
  const left = rect.left >= width + 16 ? rect.left - width - 6 : Math.min(rect.right + 6, win.innerWidth - width - 8);
  const low = rect.top > win.innerHeight - 220;
  return createPortal(
    <div className="pointer-events-none fixed z-[120] flex animate-[menu-in_110ms_ease-out] flex-col gap-2 rounded-[10px] border border-subtle bg-card p-3 shadow-2xl"
      style={{ left, width, ...(low ? { bottom: win.innerHeight - rect.bottom } : { top: Math.max(8, rect.top - 8) }) }}>
      {real && (
        <div className="flex items-center gap-2">
          <Avatar root={root} name={commit.author} email={commit.email} className="size-6 shrink-0 rounded-full" />
          <span className="min-w-0 truncate text-[12.5px] text-text-primary">{commit.author}</span>
          <span className="ml-auto shrink-0 text-[11px] text-text-muted">{[when(commit).date, when(commit).time].filter(Boolean).join(", ")}</span>
        </div>
      )}
      <div className="break-words text-[13px] font-medium leading-snug text-text-primary">{subject}</div>
      {refs}
      {real && (
        <div className="flex items-center gap-1.5 text-[11px] text-text-muted">
          <span className="rounded bg-elev px-1.5 font-mono text-text-secondary">{commit.hash.slice(0, 7)}</span>
          {commit.parents[0] && <span>parent {commit.parents[0].slice(0, 7)}</span>}
          {commit.parents.length > 1 && <span>+{commit.parents.length - 1}</span>}
        </div>
      )}
    </div>,
    doc.body,
  );
}
