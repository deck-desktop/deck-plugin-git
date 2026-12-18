// The uncommitted changes on the phone (pushed over the graph, titled "Changes" in the app bar): the files not staged
// and the staged ones, each staged or unstaged with one big button, its name pushing its diff; and the commit box at
// the bottom, as the chat's message box sits. With nothing staged, committing stages everything first, as the PC's
// "Stage all and commit" does. A failure shows as the kit's toast.
import { useState } from "react";
import { Check, ChevronRight, Minus, Plus } from "lucide-react";
import type { GitStatusRow } from "../../shim/bridge.js";
import { Button, Group, toast, useNav } from "../../shim/mobile.js";
import { gitCommit, gitStage, gitUnstage } from "../git";
import { dirOf, nameOf } from "./parts";
import { useRepoNow } from "./useRepo";
import { MobileDiff } from "./MobileDiff";

/** What a status letter means, and its colour. */
const KIND: Record<string, [string, string]> = { M: ["#fbbf24", "M"], A: ["#4ade80", "A"], U: ["#4ade80", "U"], "?": ["#4ade80", "U"], D: ["#f87171", "D"], R: ["#60a5fa", "R"], C: ["#60a5fa", "C"] };

export function MobileChanges() {
  const { root, changes, info, reload } = useRepoNow(), nav = useNav();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const act = async (what: string, run: () => Promise<unknown>) => {
    setBusy(true);
    try { await run(); } catch (e) { toast(`Could not ${what}: ${String((e as Error)?.message ?? e)}`, "error"); } finally { setBusy(false); void reload(); }
  };
  const staged = changes.filter((r) => r.staged), unstaged = changes.filter((r) => !r.staged);
  const commit = () => act("commit", async () => {
    if (!staged.length) await gitStage(root, []);
    await gitCommit(root, msg.trim());
    setMsg("");
    toast("Committed");
  });

  const list = (rows: GitStatusRow[], isStaged: boolean) => rows.map((r) => {
    const [color, letter] = KIND[r.letter] ?? ["#a1a1aa", r.letter];
    return (
      <div key={(isStaged ? "s:" : "w:") + r.rel} className="flex items-center gap-3 border-t border-subtle py-1.5 pl-4 pr-2 first:border-t-0">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-[6px] text-[11px] font-bold" style={{ background: color + "26", color }}>{letter}</span>
        <button onClick={() => nav.push(<MobileDiff of={{ work: r, list: changes }} />, nameOf(r.rel))} className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14.5px] text-text-primary">{nameOf(r.rel)}</span>
            {dirOf(r.rel) && <span className="block truncate text-[11.5px] text-text-muted">{dirOf(r.rel)}</span>}
          </span>
          <ChevronRight size={15} className="shrink-0 text-text-muted" />
        </button>
        <button disabled={busy} onClick={() => act(isStaged ? "unstage it" : "stage it", () => (isStaged ? gitUnstage(root, [r.rel]) : gitStage(root, [r.rel])))}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-elev disabled:opacity-40" style={{ color: isStaged ? "var(--text-secondary)" : "var(--accent)" }}
          aria-label={isStaged ? `Unstage ${r.rel}` : `Stage ${r.rel}`}>
          {isStaged ? <Minus size={17} /> : <Plus size={17} />}
        </button>
      </div>
    );
  });
  const link = (label: string, run: () => void) => <button disabled={busy} onClick={run} className="disabled:opacity-40" style={{ color: "var(--accent)" }}>{label}</button>;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {!changes.length && <p className="px-5 py-5 text-[14px] text-text-muted">Nothing to commit: the working tree matches HEAD.</p>}
        {unstaged.length > 0 && <Group title={`Not staged · ${unstaged.length}`} action={link("Stage all", () => void act("stage", () => gitStage(root, [])))}>{list(unstaged, false)}</Group>}
        {staged.length > 0 && <Group title={`Staged · ${staged.length}`} action={link("Unstage all", () => void act("unstage", () => gitUnstage(root, staged.map((r) => r.rel))))}>{list(staged, true)}</Group>}
      </div>
      {changes.length > 0 && (
        <div className="shrink-0 border-t border-subtle bg-panel px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-2.5">
          <div className="mb-2 truncate px-1 text-[12px] text-text-muted">On <span className="font-mono text-text-secondary">{info.branch || "detached HEAD"}</span>{staged.length ? "" : " · commits every file"}</div>
          <div className="flex items-end gap-2">
            <textarea value={msg} onChange={(e) => setMsg(e.target.value)} rows={1} placeholder="What changed"
              className="max-h-32 min-h-11 flex-1 resize-none rounded-[22px] border border-strong bg-app px-4 py-2.5 text-[16px] text-text-primary outline-none [field-sizing:content] placeholder:text-text-muted" />
            <Button kind="primary" icon={<Check size={17} />} disabled={!msg.trim() || busy} onClick={() => void commit()}>Commit {staged.length || changes.length}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
