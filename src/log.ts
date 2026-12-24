// The graph's log, a page at a time, in the order Settings › Git says (`commitOrder`): by commit date, which a
// rebase or an amend moves to now (the order of GitLab's graph), or by author date. Each row is dated by the same.
import { configRead, gitRun, type GraphCommit } from "../shim/bridge.js";

type Order = "author" | "commit";
/** Commits per page. */
const PAGE = 2000;

/** How a loaded log was read, by its first commit, which later pages leave in place. `read`: how many commits git
 *  gave, which is more than the rows shown when there are stashes; `more`: whether git may have others. */
const pages = new WeakMap<GraphCommit, { order: Order; read: number; more: boolean }>();

const setting = (): Promise<Order> => configRead("settings")
  .then((t) => (t.trim() && JSON.parse(t).commitOrder === "author" ? "author" as const : "commit" as const))
  .catch((e) => { console.warn("[git] settings load failed", e); return "commit" as const; });

async function readLog(dir: string, order: Order, skip: number, count: number, rel?: string, refs?: string[]) {
  // Every stash by its hash: refs/stash is only the latest one, so it is left out of --all. A stash's second and
  // third parents hold its index and untracked files: not commits to show.
  const stashes = rel ? [] : (await gitRun(dir, ["stash", "list", "--format=%H %P"]).catch(() => ""))
    .split("\n").map((l) => l.trim().split(" ")).filter((l) => l[0]);
  const at = new Map(stashes.map(([h], i) => [h, i])), inner = new Set(stashes.flatMap((s) => s.slice(2)));
  const d = order === "commit" ? "c" : "a";
  const out = await gitRun(dir, ["log", "--exclude=refs/stash", order === "commit" ? "--date-order" : "--author-date-order",
    "-n", String(count), "--skip", String(skip), "--date=format:%d %b %Y",
    `--pretty=format:%H%x1f%P%x1f%an%x1f%${d}d%x1f%s%x1f%D%x1f%b%x1f%ae%x1f%${d}t%x1e`,
    // The -- at the end: a branch named like a folder is the branch.
    ...(rel ? ["--follow", "--", rel] : [...(refs?.length ? refs : ["--all"]), ...at.keys(), "--"])]);
  const all = out.split("\x1e").map((r) => r.replace(/^\n+/, "")).filter((r) => r.trim()).map((r): GraphCommit => {
    const [hash, ps, author, date, subject, names, body, email, time] = r.split("\x1f");
    const parents = ps.split(" ").filter(Boolean), n = at.get(hash);
    let tips = names.split(", ").map((t) => t.trim()).filter(Boolean);
    if (n !== undefined) { tips = [`stash@{${n}}`, ...tips.filter((t) => !t.includes("stash"))]; parents.splice(1); }
    return { hash, parents, author, email, date, subject, body: body.trim(), refs: tips, time: Number(time) || 0 };
  });
  return { rows: all.filter((r) => !inner.has(r.hash)), read: all.length, more: all.length === count };
}

/** The first page of the log; read again over `had`, as many commits as that one had loaded. */
export async function logGraph(dir: string, rel?: string, refs?: string[], had?: GraphCommit[]): Promise<GraphCommit[]> {
  const order = await setting();
  const { rows, read, more } = await readLog(dir, order, 0, Math.max(PAGE, (had?.[0] && pages.get(had[0])?.read) ?? 0), rel, refs);
  if (rows[0]) pages.set(rows[0], { order, read, more });
  return rows;
}

/** Whether there are commits after `log`. */
export const hasMore = (log: GraphCommit[]) => !!(log[0] && pages.get(log[0])?.more);

/** The page after `log`, in the order `log` was read in: in another, commits would repeat or go missing. */
export async function nextLogPage(dir: string, log: GraphCommit[], rel?: string, refs?: string[]): Promise<GraphCommit[]> {
  const p = log[0] && pages.get(log[0]);
  if (!p?.more) return [];
  const next = await readLog(dir, p.order, p.read, PAGE, rel, refs);
  p.read += next.read;
  p.more = next.more;
  return next.rows;
}

/** Whether `log` was read in another order than the setting now asks for. */
export async function orderChanged(log: GraphCommit[]): Promise<boolean> {
  const p = log[0] && pages.get(log[0]);
  return !!p && p.order !== await setting();
}

/** The refs of a branch filter that still exist: git refuses the whole log over one that was deleted. */
export async function liveRefs(dir: string, refs: string[]): Promise<string[]> {
  const live = await Promise.all(refs.map((r) => gitRun(dir, ["rev-parse", "--verify", "-q", `${r}^{commit}`]).then(() => true, () => false)));
  return refs.filter((_, i) => live[i]);
}
