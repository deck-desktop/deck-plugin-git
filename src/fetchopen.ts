// How often opening the graph fetches from the remote (Settings › Git, `fetchOnOpen`): at most once
// per that many seconds per repo, 0 every time, or never.
import { configRead } from "../shim/bridge.js";

/** When each repo was last fetched on opening the graph. */
const lastFetch = new Map<string, number>();

/** Whether opening the graph on `root` should fetch now; if so, it counts as fetched. */
export async function fetchOnOpenDue(root: string): Promise<boolean> {
  const v = await configRead("settings")
    .then((t) => (t.trim() ? JSON.parse(t).fetchOnOpen : undefined))
    .catch((e) => { console.warn("[git] settings load failed", e); return undefined; });
  if (v === "off") return false;
  const secs = Number(v ?? 60);
  if (Date.now() - (lastFetch.get(root) ?? 0) < (Number.isFinite(secs) ? secs : 60) * 1000) return false;
  lastFetch.set(root, Date.now());
  return true;
}
