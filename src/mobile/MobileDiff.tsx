// One file's diff on the phone (pushed, its name in the app bar): one column, unified (side by side cannot fit), long
// lines wrapped so nothing scrolls sideways; the bar at the bottom steps to the previous or next file (renaming the
// screen), and for an uncommitted one stages or unstages it and goes back. A file not yet tracked shows whole, as added.
import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Minus, Plus } from "lucide-react";
import { fsRead, gitRun, type CommitFile, type GitStatusRow, type GraphCommit } from "../../shim/bridge.js";
import { gitStage, gitUnstage } from "../git";
import { toast, useNav } from "../../shim/mobile.js";
import { dirOf, nameOf } from "./parts";
import { useRepoNow } from "./useRepo";

/** What a diff is of: an uncommitted file (of the Changes list) or a file of a commit (of its list). */
export type DiffOf = { work: GitStatusRow; list: GitStatusRow[] } | { commit: GraphCommit; file: CommitFile; list: CommitFile[] };
type Line = { kind: "+" | "-" | " " | "@"; text: string; n?: number };

/** A unified diff's lines from its hunks on, each new-side line numbered. */
export function parseDiff(text: string): Line[] {
  const out: Line[] = [];
  let n = 0, started = false;
  for (const l of text.split(/\r?\n/)) {
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(l);
    if (h) { started = true; n = Number(h[1]); out.push({ kind: "@", text: l }); continue; }
    if (!started || l.startsWith("\\")) continue;
    const kind = l[0] === "+" ? "+" : l[0] === "-" ? "-" : " ";
    out.push({ kind, text: l.slice(1), ...(kind === "-" ? {} : { n: n++ }) });
  }
  return kind0(out);
}
// A trailing empty context line is the text's last newline, not a line.
const kind0 = (ls: Line[]) => (ls.length && ls[ls.length - 1].kind === " " && !ls[ls.length - 1].text ? ls.slice(0, -1) : ls);

const TONE = { "+": ["rgb(74 222 128 / 0.10)", "#4ade80"], "-": ["rgb(248 113 113 / 0.10)", "#f87171"], " ": ["transparent", "var(--text-muted)"], "@": ["color-mix(in srgb, var(--accent) 9%, transparent)", "var(--accent)"] } as const;

export function MobileDiff({ of: first }: { of: DiffOf }) {
  const { root, reload } = useRepoNow(), nav = useNav();
  const [of, setOf] = useState(first);
  const onGo = (next: DiffOf) => { setOf(next); nav.title(nameOf("work" in next ? next.work.rel : next.file.rel)); };
  const [lines, setLines] = useState<Line[] | null>(null);
  const rel = "work" in of ? of.work.rel : of.file.rel;
  useEffect(() => {
    let live = true;
    setLines(null);
    const read = async (): Promise<Line[]> => {
      if ("work" in of) {
        const r = of.work;
        // Not tracked yet: the whole file, added.
        if (!r.staged && (r.letter === "?" || r.letter === "U")) return (await fsRead(r.path)).split(/\r?\n/).map((t, i) => ({ kind: "+" as const, text: t, n: i + 1 }));
        return parseDiff(await gitRun(root, ["diff", "--no-color", ...(r.staged ? ["--cached"] : []), "--", r.rel]));
      }
      const { commit: c, file: f } = of;
      const paths = f.old ? [f.old, f.rel] : [f.rel];
      return parseDiff(await (c.parents[0]
        ? gitRun(root, ["diff", "--no-color", c.parents[0], c.hash, "--", ...paths])
        : gitRun(root, ["show", "--format=", "--no-color", c.hash, "--", ...paths])));
    };
    read().then((l) => { if (live) setLines(l); }, (e) => { console.warn("[git] reading a diff failed", e); if (live) setLines([{ kind: "@", text: "This diff could not be read." }]); });
    return () => { live = false; };
  }, [root, rel, "work" in of ? of.work.staged : of.commit.hash]); // eslint-disable-line react-hooks/exhaustive-deps

  // Where this file is in its list, and the ones either side.
  const list: (GitStatusRow | CommitFile)[] = of.list;
  const at = list.findIndex((x) => x.rel === rel && (!("work" in of) || (x as GitStatusRow).staged === of.work.staged));
  const go = (by: number) => {
    const x = list[at + by];
    if (!x) return;
    onGo("work" in of ? { work: x as GitStatusRow, list: of.list } : { commit: of.commit, file: x as CommitFile, list: of.list });
  };
  const stage = async () => {
    if (!("work" in of)) return;
    try { await (of.work.staged ? gitUnstage(root, [rel]) : gitStage(root, [rel])); toast(of.work.staged ? "Unstaged" : "Staged"); }
    catch (e) { toast(`Could not ${of.work.staged ? "unstage" : "stage"} it: ${String((e as Error)?.message ?? e)}`, "error"); }
    void reload();
    nav.back();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 truncate border-b border-subtle px-4 py-1.5 text-[11.5px] text-text-muted">
        {dirOf(rel) || "the repository's top"}{"work" in of ? (of.work.staged ? " · staged" : " · not staged") : ` · ${of.commit.hash.slice(0, 7)}`}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto font-mono text-[11.5px] leading-[1.55]">
        {!lines ? <p className="px-4 py-3 font-sans text-[13px] text-text-muted">Reading…</p>
          : !lines.length ? <p className="px-4 py-3 font-sans text-[13px] text-text-muted">No change in its text (a mode or a binary file).</p>
          : lines.map((l, i) => (
            <div key={i} className="flex" style={{ background: TONE[l.kind][0] }}>
              {l.kind === "@" ? <span className="px-3 py-1 text-[10.5px]" style={{ color: TONE["@"][1] }}>{l.text}</span> : <>
                <span className="w-9 shrink-0 select-none pr-1.5 text-right text-[10px] text-text-muted" style={{ opacity: 0.6 }}>{l.n ?? ""}</span>
                <span className="w-3.5 shrink-0 text-center" style={{ color: TONE[l.kind][1] }}>{l.kind === " " ? "" : l.kind === "-" ? "−" : "+"}</span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-all pr-3" style={{ color: l.kind === " " ? "var(--text-secondary)" : "var(--text-primary)" }}>{l.text || " "}</span>
              </>}
            </div>
          ))}
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t border-subtle bg-panel px-3 pb-[max(10px,env(safe-area-inset-bottom))] pt-2.5">
        <button disabled={at <= 0} onClick={() => go(-1)} className="flex h-10 items-center gap-1 rounded-full bg-card px-3.5 text-[13.5px] text-text-secondary disabled:opacity-40"><ChevronUp size={16} />Prev</button>
        <span className="flex-1 text-center text-[12.5px] text-text-muted">{at + 1} of {list.length}</span>
        <button disabled={at >= list.length - 1} onClick={() => go(1)} className="flex h-10 items-center gap-1 rounded-full bg-card px-3.5 text-[13.5px] text-text-secondary disabled:opacity-40">Next<ChevronDown size={16} /></button>
        {"work" in of && (
          <button onClick={() => void stage()} className="flex h-10 items-center gap-1.5 rounded-full px-4 text-[14px] font-medium text-white" style={{ background: "var(--accent)" }}>
            {of.work.staged ? <><Minus size={16} />Unstage</> : <><Plus size={16} />Stage</>}
          </button>
        )}
      </div>
    </div>
  );
}
