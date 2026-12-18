// The phone's first screen: the branch you are on with fetch, pull and push, then the history as one graph, drawn
// by the PC graph's own rows (GitGraph.tsx buildViewModels, RowGraph), enlarged for a finger. The uncommitted changes
// are its first row, as on the PC; a tap pushes them, or a commit; the branch chip opens the branches' sheet.
import { useMemo, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { Button, Sheet, useNav } from "../../shim/mobile.js";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, GitBranch, RefreshCw } from "lucide-react";
import type { GraphCommit } from "../../shim/bridge.js";
import { buildViewModels, RowGraph, WORKTREE } from "../GitGraph";
import { NARROW_LANE } from "../narrow";
import { ago } from "./parts";
import { useRepoNow } from "./useRepo";
import { MobileChanges } from "./MobileChanges";
import { MobileCommit } from "./MobileCommit";
import { MobileBranches } from "./MobileBranches";

/** How much larger than the PC's 28px rows they are drawn: about 45px, a finger's tap. */
const ZOOM = 1.6, ROW = 28 * ZOOM;
/** The most lanes drawn: enough for a few branches merging at once (a release merging its features), with the
 *  message still keeping over half the row. A lane past it is cut off at the graph's edge. */
const MAX_LANES = 6;
/** How many rows either side a row's graph width follows. */
const NEAR = 4;

/** A commit's branches and tags, as its pills: "HEAD -> main" is main, "tag: v1" is v1. */
const pills = (refs: string[]) => refs.filter((r) => r !== "HEAD" && !r.endsWith("/HEAD")).map((r) => r.replace(/^HEAD -> /, "").replace(/^tag: /, "tag:"));

export function MobileGraph() {
  const repo = useRepoNow(), nav = useNav();
  const { root, commits, changes, info, busy, run, more } = repo;
  const [branches, setBranches] = useState(false);
  // Both sides moved: a fast-forward pull cannot work, so pull asks before rebasing.
  const [diverged, setDiverged] = useState(false);
  const onOpen = (c: GraphCommit) => nav.push(<MobileCommit c={c} />, c.hash.slice(0, 7));
  const onChanges = () => nav.push(<MobileChanges />, "Changes");
  const onBranches = () => setBranches(true);
  const [loading, setLoading] = useState(false);
  // The uncommitted row goes on HEAD's lane, as the PC graph puts it.
  const vms = useMemo(() => {
    const head = commits.find((c) => c.refs.some((r) => r === "HEAD" || r.startsWith("HEAD -> ")));
    const rows = head && changes.length
      ? [{ hash: WORKTREE, parents: [head.hash], author: "", email: "", date: "", subject: "Uncommitted changes", body: "", refs: [], time: 0 }, ...commits]
      : commits;
    return buildViewModels(rows);
  }, [commits, changes.length]);
  // Each row's graph as wide as the lanes near it use (every line crossing a row is one of its own lanes, so nothing is
  // cut), up to what a phone can give the graph: a quiet stretch of one branch leaves the message most of the row, and
  // the width eases over a few rows around a busy stretch rather than jumping at each row.
  const widths = useMemo(() => {
    const own = vms.map((v) => Math.max(1, v.input.length, v.output.length));
    return own.map((_, i) => Math.min(MAX_LANES, Math.max(...own.slice(Math.max(0, i - NEAR), i + NEAR + 1))));
  }, [vms]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Where you are, and moving it to and from the remote: always in reach. */}
      <div className="flex shrink-0 items-center gap-2 border-b border-subtle px-3 py-2">
        <button onClick={onBranches} className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full bg-card px-3">
          <GitBranch size={15} style={{ color: "var(--accent)" }} className="shrink-0" />
          <span className="truncate font-mono text-[13px] text-text-primary">{info.branch || "detached"}</span>
          <ChevronDown size={15} className="ml-auto shrink-0 text-text-muted" />
        </button>
        <button onClick={() => (info.ahead && info.behind ? setDiverged(true) : void run("pull"))} disabled={busy} className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-card px-3 text-[13px] text-text-secondary disabled:opacity-40">
          <ArrowDown size={14} />{info.behind || ""}
        </button>
        <button onClick={() => run("push")} disabled={busy} className="flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-[13px] text-white disabled:opacity-40"
          style={{ background: info.ahead ? "var(--accent)" : "var(--bg-card)", color: info.ahead ? "#fff" : "var(--text-secondary)" }}>
          <ArrowUp size={14} />{info.ahead || ""}
        </button>
        <button onClick={() => run("fetch")} disabled={busy} title="Fetch" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-card text-text-secondary disabled:opacity-40">
          <RefreshCw size={15} className={busy ? "animate-spin" : undefined} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (!loading && el.scrollTop + el.clientHeight > el.scrollHeight - 400) { setLoading(true); void more().finally(() => setLoading(false)); }
        }}>
        {!commits.length && <p className="px-4 py-4 text-[14px] text-text-muted">{busy ? "Reading the history…" : "No commits here yet."}</p>}
        {vms.map((vm, i) => {
          const lanes = widths[i];
          const c = vm.commit, work = c.hash === WORKTREE, refs = work ? [] : pills(c.refs);
          return (
            // Rows touch, each exactly the zoomed height, so the lanes run on unbroken from one to the next.
            <button key={c.hash} onClick={() => (work ? onChanges() : onOpen(c))} className="flex w-full items-center pr-3 text-left active:bg-white/5"
              style={{ height: ROW, background: work ? "rgb(251 191 36 / 0.07)" : undefined }}>
              <span className="shrink-0 overflow-hidden" style={{ zoom: ZOOM, width: (lanes + 1) * NARROW_LANE }}><RowGraph root={root} vm={vm} lanes={lanes} lane={NARROW_LANE} card={false} /></span>
              <span className="ml-1 min-w-0 flex-1">
                {refs.length > 0 && (
                  <span className="flex gap-1 overflow-hidden">
                    {refs.slice(0, 3).map((r) => (
                      <span key={r} className="shrink-0 truncate rounded-[5px] px-1.5 font-mono text-[10.5px] leading-[16px]"
                        style={r.startsWith("tag:") ? { background: "rgb(74 222 128 / 0.14)", color: "#4ade80" } : { background: "color-mix(in srgb, var(--accent) 18%, transparent)", color: "var(--accent)" }}>
                        {r.replace(/^tag:/, "")}
                      </span>
                    ))}
                  </span>
                )}
                <span className={"block truncate text-[14px] " + (work ? "italic" : "text-text-primary")} style={work ? { color: "#fbbf24" } : undefined}>
                  {work ? `Uncommitted changes · ${changes.length} file${changes.length === 1 ? "" : "s"}` : c.subject}
                </span>
              </span>
              {work ? <ChevronRight size={16} className="shrink-0 text-text-muted" /> : <span className="ml-2 shrink-0 text-[11.5px] text-text-muted">{ago(c.time)}</span>}
            </button>
          );
        })}
        {loading && <p className="px-4 py-3 text-[13px] text-text-muted">Reading more…</p>}
      </div>
      <AnimatePresence>{branches && <MobileBranches onClose={() => setBranches(false)} />}</AnimatePresence>
      <AnimatePresence>
        {diverged && (
          <Sheet title="Both sides have new commits" onClose={() => setDiverged(false)}>
            <p className="px-4 pb-3 text-[14px] leading-[1.5] text-text-secondary">
              {info.branch || "This branch"} has {info.ahead} commit{info.ahead === 1 ? "" : "s"} the remote does not, and the remote has {info.behind} it does not.
              Rebasing puts yours on top of the remote's, then you can push.
            </p>
            <div className="flex gap-2 px-4 pb-[max(16px,env(safe-area-inset-bottom))]">
              <Button onClick={() => setDiverged(false)} className="flex-1">Cancel</Button>
              <Button kind="primary" onClick={() => { setDiverged(false); void run("rebase"); }} className="flex-1">Rebase and pull</Button>
            </div>
          </Sheet>
        )}
      </AnimatePresence>
    </div>
  );
}
