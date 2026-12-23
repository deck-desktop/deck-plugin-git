// The graph's log, in the order Settings › Git says (`commitOrder`): by commit date, which a
// rebase or an amend moves to now (the order of GitLab's graph), read here, or by author date, which Deck reads.
import { configRead, gitLogGraph, gitRun, type GraphCommit } from "../shim/bridge.js";

type Order = "author" | "commit";
/** Commits per page, as many as Deck's gitLogGraph gives. */
const PAGE = 2000;

/** The order each loaded log was read in, by its first commit, which later pages leave in place. */
const orders = new WeakMap<GraphCommit, Order>();

const setting = (): Promise<Order> => configRead("settings")
  .then((t) => (t.trim() && JSON.parse(t).commitOrder === "author" ? "author" as const : "commit" as const))
  .catch((e) => { console.warn("[git] settings load failed", e); return "commit" as const; });

/** gitLogGraph by commit date, with the same rows (log_graph_sync in Deck's git.rs), each dated by its commit date. */
async function byCommitDate(dir: string, skip: number, rel?: string, refs?: string[]): Promise<GraphCommit[]> {
  // Every stash by its hash: refs/stash is only the latest one, so it is left out of --all.
  const stashes = rel ? [] : (await gitRun(dir, ["stash", "list", "--format=%H"]).catch(() => "")).split("\n").map((h) => h.trim()).filter(Boolean);
  const picked = (refs ?? []).filter((r) => r.trim());
  const out = await gitRun(dir, ["log", "--exclude=refs/stash", "--date-order", "-n", String(PAGE), "--skip", String(skip),
    "--date=format:%d %b %Y", "--pretty=format:%H%x1f%P%x1f%an%x1f%cd%x1f%s%x1f%D%x1f%b%x1f%ae%x1f%ct%x1e",
    ...(rel ? ["--follow", "--", rel] : [...(picked.length ? picked : ["--all"]), ...stashes])]);
  // A stash's second and third parents hold its index and untracked files: not commits to show.
  const inner = new Set<string>();
  const rows = out.split("\x1e").map((r) => r.replace(/^\n+/, "")).filter((r) => r.trim()).map((r): GraphCommit => {
    const [hash, ps, author, date, subject, names, body, email, time] = r.split("\x1f");
    const parents = ps.split(" ").filter(Boolean);
    const at = stashes.indexOf(hash);
    const tips = names.split(", ").map((n) => n.trim()).filter((n) => n && !(at >= 0 && n.includes("stash")));
    if (at >= 0) { tips.unshift(`stash@{${at}}`); parents.splice(1).forEach((p) => inner.add(p)); }
    return { hash, parents, author, email, date, subject, body: body.trim(), refs: tips, time: Number(time) || 0 };
  });
  return rows.filter((r) => !inner.has(r.hash));
}

const read = (order: Order | undefined, dir: string, skip: number, rel?: string, refs?: string[]) =>
  (order === "commit" ? byCommitDate : gitLogGraph)(dir, skip, rel, refs);

/** The first page of the log. */
export async function logGraph(dir: string, rel?: string, refs?: string[]): Promise<GraphCommit[]> {
  const order = await setting();
  const log = await read(order, dir, 0, rel, refs);
  if (log[0]) orders.set(log[0], order);
  return log;
}

/** The page after `log`, in the order `log` was read in: in another, commits would repeat or go missing. */
export const nextLogPage = (dir: string, log: GraphCommit[], rel?: string, refs?: string[]) =>
  read(log[0] && orders.get(log[0]), dir, log.length, rel, refs);

/** Whether `log` was read in another order than the setting now asks for. */
export async function orderChanged(log: GraphCommit[]): Promise<boolean> {
  const was = log[0] && orders.get(log[0]);
  return !!was && was !== await setting();
}
