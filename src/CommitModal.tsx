// The commit panel in a thin pane: a dialog over the whole window rather than a strip under the
// graph, with a file's diff beside the panel, so neither is squeezed to the pane's width.
import type { ReactNode } from "react";
import { createPortal } from "../shim/react-dom.js";

export function CommitModal({ doc, onClose, panel, diff }: {
  /** The pane's document: a pane in a floating window opens its dialog there. */
  doc: Document; onClose: () => void; panel: ReactNode;
  /** The open file's diff, beside the panel. */
  diff?: ReactNode;
}) {
  // Under ConfirmDialog (z 300), which the panel's own actions ask through.
  return createPortal(
    <div className="fixed inset-0 flex items-center justify-center" onClick={onClose}
      style={{ zIndex: 200, background: "rgb(0 0 0 / 0.5)", backdropFilter: "blur(2px)" }}>
      <div className="flex overflow-hidden rounded-[12px] border border-subtle bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}
        style={{ width: diff ? "min(1400px, 94vw)" : "min(520px, 94vw)", height: diff ? "88vh" : "min(760px, 88vh)" }}>
        <div className={"flex min-h-0 flex-col " + (diff ? "shrink-0 border-r border-subtle" : "min-w-0 flex-1")} style={diff ? { width: 340 } : undefined}>
          {panel}
        </div>
        {diff && <div className="flex min-h-0 min-w-0 flex-1 flex-col">{diff}</div>}
      </div>
    </div>,
    doc.body,
  );
}
