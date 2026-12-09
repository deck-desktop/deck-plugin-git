// The narrow layout's arithmetic: when a graph or a pane is too thin for the wide rows and the side
// panel, and what the narrow rows show instead. Kept out of GitGraph.tsx so it can be checked alone.

/** The space between lanes in the narrow rows (16 in the wide ones). An r=7 avatar still clears the next lane. */
export const NARROW_LANE = 14;

/** How a commit list lays out its rows: today's, the narrow ones, the narrow ones without their date, or the graph alone. */
export type RowLayout = "wide" | "narrow" | "tight" | "graph";

/**
 * The rows for a commit list this wide (screen px). Narrow when, beside the ref column and the
 * lanes, the message would get under 160px; the date goes next, and the graph alone only when even
 * the dateless row would leave the message under 60px. The ref column is counted even though the narrow rows hide it, so hiding it cannot
 * flip the answer back on the next measure.
 */
export function rowLayout(listW: number, refCol: number, S: number, lanes: number): RowLayout {
  if (!listW) return "wide";
  if ((listW - refCol) / S - (8 + lanes * 16 + 16 + 8 + 8) >= 160) return "wide";
  // The narrow row: its lanes and the gaps, then about 48px of short date and its gap.
  const message = listW / S - (8 + lanes * NARROW_LANE + NARROW_LANE + 8 + 8);
  return message - 56 >= 60 ? "narrow" : message >= 60 ? "tight" : "graph";
}

/** Whether the side panel goes under the graph rather than beside it: beside, the graph would keep under 320px. */
export function stackPanel(paneW: number, sideW: number): boolean {
  return paneW > 0 && paneW - sideW < 320;
}

/** A commit's date ("02 Dec 2026", as git gives it) cut short for a narrow row: the year only when it is not this one. */
export function shortDate(date: string, year = new Date().getFullYear()): string {
  const [d, m, y] = date.split(" ");
  if (!m) return date;
  return !y || Number(y) === year ? `${d} ${m}` : `${m} ${y}`;
}

/** A commit's day and time of day, in this PC's zone: from `time` (Unix seconds, Deck 1.24 and
 *  later), or its `date` as git gave it with no time when an older Deck sends none. */
export function when(c: { date: string; time?: number }): { date: string; time: string } {
  if (!c.time) return { date: c.date, time: "" };
  const d = new Date(c.time * 1000);
  return {
    date: d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }),
    time: d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
  };
}

type Node<T> = { kind: "dir"; children: Node<T>[] } | { kind: "file"; row: T };
/** The files of a change tree in the order the tree draws them, top to bottom. */
export function treeOrder<T>(nodes: Node<T>[]): T[] {
  return nodes.flatMap((n) => (n.kind === "file" ? [n.row] : treeOrder(n.children)));
}
