// A toolbar row that keeps the main buttons that fit, in their order, and puts the rest behind a ⋯
// menu: the Git graph's toolbar in a thin pane, where its labelled row was cut off at the right.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ContextMenu } from "../shim/ui.js";
import { toolBtn } from "./util";

export interface BarItem {
  label: string;
  title?: string;
  icon: LucideIcon;
  /** Drawn on the bar in place of the icon: a spinner while it runs. */
  face?: ReactNode;
  /** `at`: where a menu of its own opens, under its button or, from the ⋯ menu, under ⋯. */
  run: (at: DOMRect) => void;
  disabled?: boolean;
  style?: CSSProperties;
  /** On the bar while it fits; the rest always go behind ⋯. */
  main?: boolean;
}

/** A 28px button and the 2px gap after it. */
const SLOT = 30;

export function OverflowBar({ start, items }: { start?: ReactNode; items: BarItem[] }) {
  const bar = useRef<HTMLDivElement>(null), lead = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(Infinity);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    // The lead (a repo picker, a file's name) keeps its own width, so the room left cannot
    // depend on how many buttons are shown.
    const ro = new ResizeObserver(() => setRoom(el.clientWidth - 12 - (lead.current?.offsetWidth ?? 0)));
    ro.observe(el);
    if (lead.current) ro.observe(lead.current);
    return () => ro.disconnect();
  }, []);
  const fit = Math.floor(room / SLOT);
  const main = items.filter((i) => i.main);
  const shown = main.length === items.length && main.length <= fit ? main : main.slice(0, Math.max(0, fit - 1));
  const rest = items.filter((i) => !shown.includes(i));
  return (
    <div ref={bar} className="flex shrink-0 items-center gap-0.5 border-b border-subtle px-1.5 py-1">
      {start && <div ref={lead} className="flex min-w-0 shrink-0 items-center" style={{ maxWidth: "50%" }}>{start}</div>}
      <div className="ml-auto flex items-center gap-0.5">
        {shown.map((i) => (
          <button key={i.label} title={i.title ?? i.label} disabled={i.disabled} style={i.style}
            onClick={(e) => i.run(e.currentTarget.getBoundingClientRect())} className={toolBtn}>
            {i.face ?? <i.icon size={14} />}
          </button>
        ))}
        {rest.length > 0 && (
          <button title="More" onClick={(e) => setMenu(e.currentTarget.getBoundingClientRect())} className={toolBtn}>
            <MoreHorizontal size={14} />
          </button>
        )}
      </div>
      {menu && (
        <ContextMenu x={menu.right} y={menu.bottom + 4} alignRight onClose={() => setMenu(null)}
          items={rest.map((i) => ({ label: i.label, icon: i.icon, disabled: i.disabled, onClick: () => i.run(menu) }))} />
      )}
    </div>
  );
}
