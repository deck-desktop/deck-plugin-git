// One commit on the phone: what it says, large (on a phone you read a commit, you rarely change it), who and when,
// its branches, and the files it changed, each opening its diff. What can be done with it is in its ⋯ sheet: check
// it out, start a branch there, revert it.
import { useEffect, useState } from "react";
import { ChevronRight, GitBranch, MoreHorizontal, Undo2, LocateFixed } from "lucide-react";
import { gitCommitFiles, type CommitFile, type GraphCommit } from "../../shim/bridge.js";
import { gitBranchAt, gitCheckoutDetach, gitRevert } from "../git";
import { failure } from "../notice";
import { Avatar } from "../avatar";
import { Bar, Group, MenuRow, Sheet, ago, dirOf, nameOf } from "./parts";
import type { Repo } from "./useRepo";

const TONE: Record<string, string> = { A: "#4ade80", M: "#fbbf24", D: "#f87171", R: "#60a5fa", C: "#60a5fa" };

export function MobileCommit({ repo, c, onBack, onDiff }: { repo: Repo; c: GraphCommit; onBack: () => void; onDiff: (f: CommitFile, files: CommitFile[]) => void }) {
  const { root, reload } = repo;
  const [files, setFiles] = useState<CommitFile[] | null>(null);
  const [menu, setMenu] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    gitCommitFiles(root, c.hash).then((f) => { if (live) setFiles(f); }, (e) => { console.warn("[git] reading a commit's files failed", e); if (live) setFiles([]); });
    return () => { live = false; };
  }, [root, c.hash]);
  const act = async (what: string, run: () => Promise<unknown>) => {
    setMenu(false);
    try { await run(); } catch (e) { failure(`Could not ${what}`, String((e as Error)?.message ?? e)); } finally { void reload(); }
  };
  const adds = files?.reduce((n, f) => n + f.adds, 0) ?? 0, dels = files?.reduce((n, f) => n + f.dels, 0) ?? 0;
  const refs = c.refs.filter((r) => r !== "HEAD" && !r.endsWith("/HEAD")).map((r) => r.replace(/^HEAD -> /, "").replace(/^tag: /, ""));

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <Bar title={<span className="font-mono">{c.hash.slice(0, 7)}</span>} back="Git" onBack={onBack}
        right={<button onClick={() => setMenu(true)} aria-label="More" className="grid h-10 w-10 place-items-center" style={{ color: "var(--accent)" }}><MoreHorizontal size={21} /></button>} />
      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        <div className="px-4 pt-4">
          <div className="text-[18px] font-semibold leading-snug text-text-primary">{c.subject}</div>
          {c.body.trim() && <p className="mt-2 whitespace-pre-wrap text-[14px] leading-[1.5] text-text-secondary">{c.body.trim()}</p>}
          <div className="mt-4 flex items-center gap-2.5">
            <Avatar root={root} name={c.author} email={c.email} className="h-8 w-8 shrink-0 rounded-full text-[12px]" />
            <span className="min-w-0 flex-1 text-[14px] text-text-primary">
              <span className="block truncate">{c.author}</span>
              <span className="block text-[12px] text-text-muted">{c.date}{c.time ? ` · ${ago(c.time)} ago` : ""}{c.parents.length > 1 ? " · a merge" : ""}</span>
            </span>
          </div>
          {refs.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {refs.map((r) => <span key={r} className="rounded-[5px] px-1.5 font-mono text-[11px] leading-[18px]" style={{ background: "color-mix(in srgb, var(--accent) 18%, transparent)", color: "var(--accent)" }}>{r}</span>)}
            </div>
          )}
        </div>
        <Group title={files ? `${files.length} file${files.length === 1 ? "" : "s"}` : "Files"}
          action={files && <span><span style={{ color: "#4ade80" }}>+{adds}</span> <span style={{ color: "#f87171" }}>−{dels}</span></span>}>
          {!files ? <div className="px-4 py-3 text-[14px] text-text-muted">Reading…</div>
            : files.map((f) => (
              <button key={f.rel} onClick={() => onDiff(f, files)} className="flex w-full items-center gap-3 border-t border-subtle px-4 py-2.5 text-left first:border-t-0">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE[f.letter] ?? "#a1a1aa" }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14.5px] text-text-primary">{nameOf(f.rel)}</span>
                  {dirOf(f.rel) && <span className="block truncate text-[11.5px] text-text-muted">{dirOf(f.rel)}</span>}
                </span>
                <span className="shrink-0 text-[12px]"><span style={{ color: "#4ade80" }}>+{f.adds}</span> <span style={{ color: "#f87171" }}>−{f.dels}</span></span>
                <ChevronRight size={15} className="shrink-0 text-text-muted" />
              </button>
            ))}
        </Group>
      </div>
      {menu && (
        <Sheet title={c.hash.slice(0, 7)} onClose={() => setMenu(false)}>
          <div className="mx-3 mt-2 overflow-hidden rounded-[12px] bg-card">
            <MenuRow icon={<LocateFixed size={19} />} label="Check out" note="This commit, without a branch" onClick={() => void act("check it out", () => gitCheckoutDetach(root, c.hash))} />
            <MenuRow icon={<GitBranch size={19} />} label="New branch here" note="Named next" onClick={() => { setMenu(false); setNaming(""); }} />
            <MenuRow icon={<Undo2 size={19} />} label="Revert" note="A new commit that undoes it" onClick={() => void act("revert it", () => gitRevert(root, c.hash))} />
          </div>
        </Sheet>
      )}
      {naming !== null && (
        <Sheet title="New branch here" onClose={() => setNaming(null)}>
          <form className="flex gap-2 px-3 pt-2" onSubmit={(e) => { e.preventDefault(); const n = naming.trim(); if (n) { setNaming(null); void act("make the branch", () => gitBranchAt(root, n, c.hash)); } }}>
            <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} placeholder="feature/name"
              className="h-11 min-w-0 flex-1 rounded-[12px] border border-strong bg-app px-3 font-mono text-[14.5px] text-text-primary outline-none" />
            <button disabled={!naming.trim()} className="h-11 shrink-0 rounded-full px-4 text-[14.5px] font-medium text-white disabled:opacity-40" style={{ background: "var(--accent)" }}>Make it</button>
          </form>
        </Sheet>
      )}
    </div>
  );
}
