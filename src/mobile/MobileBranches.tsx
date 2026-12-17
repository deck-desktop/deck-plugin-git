// The branches, as the kit's sheet the branch chip opens on the phone: a search, the ones on this PC (a tap checks it out),
// the remote ones (a tap checks out a local branch tracking it), and a new branch from where you are. A branch checked
// out in another worktree says so: git refuses it here, so it cannot be tapped; one held by a worktree git calls
// prunable (its folder or its link gone) is freed with `git worktree prune`, which drops only git's record, then checked out.
import { useEffect, useState } from "react";
import { Check, Cloud, GitBranch, Plus, Search } from "lucide-react";
import { gitRefs, gitRun, type GitRef } from "../../shim/bridge.js";
import { gitCheckout, gitCheckoutNew, gitCheckoutTrack } from "../git";
import { Sheet, toast } from "../../shim/mobile.js";
import { ago } from "./parts";
import { useRepoNow } from "./useRepo";

/** Each branch checked out in a worktree besides the repo's own (the first block), and whether git calls that worktree prunable. */
const held = (porcelain: string) => new Map(porcelain.replace(/\r/g, "").split(/\n\n+/).slice(1).flatMap((b) => {
  const branch = /^branch refs\/heads\/(.+)$/m.exec(b)?.[1], path = /^worktree (.+)$/m.exec(b)?.[1];
  return branch && path ? [[branch, { folder: path.split(/[\\/]/).filter(Boolean).pop() ?? path, gone: /^prunable/m.test(b) }] as const] : [];
}));

export function MobileBranches({ onClose }: { onClose: () => void }) {
  const { root, info, reload } = useRepoNow();
  const [refs, setRefs] = useState<GitRef[] | null>(null);
  const [q, setQ] = useState("");
  const [naming, setNaming] = useState<string | null>(null);
  // Branches checked out in another worktree: git refuses to check them out here too.
  const [homes, setHomes] = useState<Map<string, { folder: string; gone: boolean }>>(new Map());
  useEffect(() => {
    let live = true;
    gitRefs(root).then((r) => { if (live) setRefs(r); }, (e) => { console.warn("[git] reading the branches failed", e); if (live) setRefs([]); });
    gitRun(root, ["worktree", "list", "--porcelain"]).then((out) => { if (live) setHomes(held(out)); },
      (e) => console.warn("[git] reading the worktrees failed", e));
    return () => { live = false; };
  }, [root]);
  const act = async (what: string, run: () => Promise<unknown>) => {
    onClose();
    try { await run(); } catch (e) { toast(`Could not ${what}: ${String((e as Error)?.message ?? e)}`, "error"); } finally { void reload(); }
  };
  const match = (r: GitRef) => r.name.toLowerCase().includes(q.trim().toLowerCase());
  const local = (refs ?? []).filter((r) => r.kind === "local" && match(r)).sort((a, b) => Number(b.current) - Number(a.current) || b.time - a.time);
  const remote = (refs ?? []).filter((r) => r.kind === "remote" && !r.name.endsWith("/HEAD") && match(r)).sort((a, b) => b.time - a.time);
  const row = "flex w-full items-center gap-3 border-t border-subtle px-4 py-2.5 text-left first:border-t-0 disabled:opacity-50";

  return (
    <Sheet title="Branches" onClose={onClose} className="max-h-[88%]">
      <div className="min-h-0 flex-1 overflow-y-auto pb-[max(16px,env(safe-area-inset-bottom))]">
      <div className="mx-3 mt-2 flex h-10 items-center gap-2 rounded-[10px] bg-card px-3">
        <Search size={15} className="text-text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a branch" className="min-w-0 flex-1 bg-transparent text-[15px] text-text-primary outline-none placeholder:text-text-muted" />
      </div>
      {!refs && <p className="px-4 py-3 text-[14px] text-text-muted">Reading…</p>}
      {local.length > 0 && <>
        <div className="mx-4 mb-1.5 mt-4 text-[12.5px] font-medium text-text-muted">On this PC</div>
        <div className="mx-3 overflow-hidden rounded-[12px] bg-card">
          {local.map((r) => { const home = homes.get(r.name); return (
            <button key={r.name} disabled={!!home && !home.gone} onClick={() => (r.current ? onClose() : void act(`check out ${r.name}`, async () => { if (home?.gone) await gitRun(root, ["worktree", "prune"]); await gitCheckout(root, r.name); }))} className={row}>
              <GitBranch size={17} className="shrink-0" style={{ color: r.current ? "var(--accent)" : "var(--text-secondary)" }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[13.5px] text-text-primary">{r.name}</span>
                <span className="block truncate text-[11.5px] text-text-muted">{!home ? `${ago(r.time)} · ${r.summary}` : home.gone ? "Its worktree is gone · tap to free it" : `In the worktree ${home.folder}`}</span>
              </span>
              {r.current && <Check size={18} style={{ color: "var(--accent)" }} />}
            </button>
          ); })}
        </div>
      </>}
      {remote.length > 0 && <>
        <div className="mx-4 mb-1.5 mt-4 text-[12.5px] font-medium text-text-muted">On the remote</div>
        <div className="mx-3 overflow-hidden rounded-[12px] bg-card">
          {remote.map((r) => (
            <button key={r.name} onClick={() => void act(`check out ${r.name}`, () => gitCheckoutTrack(root, r.name))} className={row}>
              <Cloud size={17} className="shrink-0 text-text-secondary" />
              <span className="min-w-0 flex-1 truncate font-mono text-[13.5px] text-text-secondary">{r.name}</span>
            </button>
          ))}
        </div>
      </>}
      {naming === null
        ? <button onClick={() => setNaming("")} className="mx-3 mt-3 flex h-11 w-[calc(100%-24px)] items-center justify-center gap-2 rounded-[10px] bg-card text-[14.5px] text-text-primary">
            <Plus size={17} style={{ color: "var(--accent)" }} />New branch from {info.branch || "here"}
          </button>
        : <form className="mx-3 mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const n = naming.trim(); if (n) void act(`make ${n}`, () => gitCheckoutNew(root, n)); }}>
            <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} placeholder="feature/name"
              className="h-11 min-w-0 flex-1 rounded-[10px] border border-strong bg-app px-3 font-mono text-[14.5px] text-text-primary outline-none" />
            <button disabled={!naming.trim()} className="h-11 shrink-0 rounded-full px-4 text-[14.5px] font-medium text-white disabled:opacity-40" style={{ background: "var(--accent)" }}>Make it</button>
          </form>}
      </div>
    </Sheet>
  );
}
