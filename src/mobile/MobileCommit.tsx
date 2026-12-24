// One commit on the phone (pushed over the graph, its short hash in the app bar): what it says, large (on a phone you
// read a commit, you rarely change it), who and when, its branches, the files it changed, each pushing its diff, and
// what can be done with it: check it out, start a branch there (named in a sheet), revert it.
import { useEffect, useState } from "react";
import { ChevronRight, GitBranch, LocateFixed, Undo2 } from "lucide-react";
import { AnimatePresence } from "framer-motion";
import { type CommitFile, type GraphCommit } from "../../shim/bridge.js";
import { Button, Group, Row, Sheet, toast, useNav } from "../../shim/mobile.js";
import { gitBranchAt, gitCheckoutDetach, gitRevert } from "../git";
import { Avatar } from "../avatar";
import { commitFiles } from "../commitfiles";
import { ago, dirOf, nameOf } from "./parts";
import { useRepoNow } from "./useRepo";
import { MobileDiff } from "./MobileDiff";

const TONE: Record<string, string> = { A: "#4ade80", M: "#fbbf24", D: "#f87171", R: "#60a5fa", C: "#60a5fa" };

export function MobileCommit({ c }: { c: GraphCommit }) {
  const { root, reload } = useRepoNow(), nav = useNav();
  const [files, setFiles] = useState<CommitFile[] | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    commitFiles(root, c.hash).then((f) => { if (live) setFiles(f); }, (e) => { console.warn("[git] reading a commit's files failed", e); if (live) setFiles([]); });
    return () => { live = false; };
  }, [root, c.hash]);
  const act = async (what: string, done: string, run: () => Promise<unknown>) => {
    try { await run(); toast(done); } catch (e) { toast(`Could not ${what}: ${String((e as Error)?.message ?? e)}`, "error"); } finally { void reload(); }
  };
  const adds = files?.reduce((n, f) => n + f.adds, 0) ?? 0, dels = files?.reduce((n, f) => n + f.dels, 0) ?? 0;
  const refs = c.refs.filter((r) => r !== "HEAD" && !r.endsWith("/HEAD")).map((r) => r.replace(/^HEAD -> /, "").replace(/^tag: /, ""));

  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-[max(20px,env(safe-area-inset-bottom))]">
      <div className="px-5 pt-4">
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
            <button key={f.rel} onClick={() => nav.push(<MobileDiff of={{ commit: c, file: f, list: files }} />, nameOf(f.rel))}
              className="flex w-full items-center gap-3 border-t border-subtle px-4 py-2.5 text-left first:border-t-0 active:bg-white/5">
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
      <Group title="With this commit">
        <Row icon={<LocateFixed size={19} />} label="Check out" chevron={false} note="This commit, without a branch" onClick={() => void act("check it out", `At ${c.hash.slice(0, 7)}`, () => gitCheckoutDetach(root, c.hash))} />
        <Row icon={<GitBranch size={19} />} label="New branch here" note="Named next" onClick={() => setNaming("")} />
        <Row icon={<Undo2 size={19} />} label="Revert" chevron={false} note="A new commit that undoes it" onClick={() => void act("revert it", "Reverted", () => gitRevert(root, c.hash))} />
      </Group>
      <AnimatePresence>
        {naming !== null && (
          <Sheet title="New branch here" onClose={() => setNaming(null)}>
            <form className="flex gap-2 px-4 pt-1 pb-[max(16px,env(safe-area-inset-bottom))]" onSubmit={(e) => { e.preventDefault(); const n = naming.trim(); if (n) { setNaming(null); void act("make the branch", `Made ${n}`, () => gitBranchAt(root, n, c.hash)); } }}>
              <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} placeholder="feature/name"
                className="h-11 min-w-0 flex-1 rounded-[12px] border border-strong bg-app px-3 font-mono text-[15px] text-text-primary outline-none" />
              <Button kind="primary" type="submit" disabled={!naming.trim()}>Make it</Button>
            </form>
          </Sheet>
        )}
      </AnimatePresence>
    </div>
  );
}
