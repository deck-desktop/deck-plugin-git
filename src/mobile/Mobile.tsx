// The Git plugin's tab on Deck's phone app (the `Mobile` export): one screen at a time, as the phone wants: the graph,
// then the changes or a commit, then a file's diff, each with a way back; the branches as a sheet over the graph.
// Designed on the board "Deck mobile", page "Git on the phone". It runs on the phone, in a sandboxed frame of Deck's
// phone app, from this same plugin.js: its bridge calls (the git commands) go to the PC, through this plugin's
// permissions, so it uses only the bridge, never Deck's terminals, editor or ui. Where it is is kept per pane while the
// frame lives.
import { useState } from "react";
import type { CommitFile, GitStatusRow, GraphCommit } from "../../shim/bridge.js";
import { MobileGraph } from "./MobileGraph";
import { MobileChanges } from "./MobileChanges";
import { MobileCommit } from "./MobileCommit";
import { MobileDiff, type DiffOf } from "./MobileDiff";
import { MobileBranches } from "./MobileBranches";
import { useRepo } from "./useRepo";

type Screen = { kind: "graph" } | { kind: "changes" } | { kind: "commit"; c: GraphCommit } | { kind: "diff"; of: DiffOf; from: "changes" | "commit" };
const kept = new Map<string, Screen[]>();

export function Mobile({ cwd, paneId }: { cwd: string; paneId?: string }) {
  const key = paneId ?? cwd;
  const [stack, setStack] = useState<Screen[]>(() => kept.get(key) ?? [{ kind: "graph" }]);
  const [branches, setBranches] = useState(false);
  const repo = useRepo(cwd);
  const go = (s: Screen[]) => { kept.set(key, s); setStack(s); };
  const push = (s: Screen) => go([...stack, s]);
  const back = () => go(stack.length > 1 ? stack.slice(0, -1) : stack);
  const top = stack[stack.length - 1];

  if (!repo) return <p className="px-4 py-4 text-[14px] text-text-muted">Finding the repository…</p>;
  if (repo.error && !repo.root) return <p className="px-4 py-4 text-[14px] text-text-muted">{repo.error}</p>;
  return (
    <div className="relative flex h-full min-h-0 flex-col bg-app text-text-primary">
      {top.kind === "graph" && <MobileGraph repo={repo} onOpen={(c) => push({ kind: "commit", c })} onChanges={() => push({ kind: "changes" })} onBranches={() => setBranches(true)} />}
      {top.kind === "changes" && <MobileChanges repo={repo} onBack={back} onDiff={(row: GitStatusRow, list: GitStatusRow[]) => push({ kind: "diff", of: { work: row, list }, from: "changes" })} />}
      {top.kind === "commit" && <MobileCommit repo={repo} c={top.c} onBack={back} onDiff={(file: CommitFile, list: CommitFile[]) => push({ kind: "diff", of: { commit: top.c, file, list }, from: "commit" })} />}
      {top.kind === "diff" && <MobileDiff repo={repo} of={top.of} back={"commit" in top.of ? top.of.commit.hash.slice(0, 7) : "Changes"}
        onBack={back} onGo={(of) => go([...stack.slice(0, -1), { kind: "diff", of, from: top.from }])} />}
      {branches && <MobileBranches repo={repo} onClose={() => setBranches(false)} />}
    </div>
  );
}
