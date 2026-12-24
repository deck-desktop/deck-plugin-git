// What the phone's screens read of a repository, and the few actions on the whole of it (fetch, pull, push): the
// repository of the tab's folder, its history, its uncommitted files and where its branch is against its remote. Read
// again whenever the repository moves (watch.ts, the PC graph's watcher) or one of the plugin's own actions says so.
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { gitInfo, gitRepos, gitStatus, type GitInfo, type GitStatusRow, type GraphCommit } from "../../shim/bridge.js";
import { gitFetch, gitPull, gitPullRebase, gitPush } from "../git";
import { logGraph, nextLogPage } from "../log";
import { GIT_CHANGED } from "../WorkPanel";
import { useRepoWatch } from "../watch";
import { projectFolders } from "../folders";
import { toast } from "../../shim/mobile.js";

export interface Repo {
  root: string; commits: GraphCommit[]; changes: GitStatusRow[]; info: GitInfo; busy: boolean; error: string;
  /** Read it all again. */ reload: () => Promise<void>;
  /** The next page of history. */ more: () => Promise<void>;
  run: (what: "fetch" | "pull" | "rebase" | "push") => Promise<void>;
}

const NONE: GitInfo = { branch: "", has_remote: false, ahead: 0, behind: 0 };

export function useRepo(cwd: string): Repo | null {
  const [root, setRoot] = useState<string | null>(null);
  const [commits, setCommits] = useState<GraphCommit[]>([]);
  const [changes, setChanges] = useState<GitStatusRow[]>([]);
  const [info, setInfo] = useState<GitInfo>(NONE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The repository the tab's folder is in, or the first one below it.
  useEffect(() => {
    let live = true;
    gitRepos(projectFolders(cwd)[0] ?? cwd).then((r) => { if (live) { setRoot(r[0] ?? ""); if (!r[0]) setError("No git repository in this folder."); } },
      (e) => { if (live) { setRoot(""); setError(String(e?.message ?? e)); } });
    return () => { live = false; };
  }, [cwd]);

  const reload = async () => {
    if (!root) return;
    const [c, s, i] = await Promise.all([
      logGraph(root, undefined, undefined, commits).catch((e) => { console.warn("[git] reading the history failed", e); return null; }),
      gitStatus(root).catch(() => null), // between two git commands: the next read has it
      gitInfo(root).catch(() => null),
    ]);
    if (c) setCommits(c);
    if (s) setChanges(s);
    if (i) setInfo(i);
  };
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => { void latest.current(); }, [root]);
  // Moved by anything: a commit on the PC, an agent, a pull.
  const onScreen = useRef(true);
  useRepoWatch(root ?? "", onScreen);
  useEffect(() => {
    const on = (e: Event) => { if (!(e as CustomEvent).detail || (e as CustomEvent).detail === root) void latest.current(); };
    addEventListener(GIT_CHANGED, on);
    return () => removeEventListener(GIT_CHANGED, on);
  }, [root]);

  if (root === null) return null;
  return {
    root, commits, changes, info, busy, error, reload,
    more: async () => {
      const next = await nextLogPage(root, commits).catch(() => []);
      if (next.length) setCommits((c) => [...c, ...next]);
    },
    run: async (what) => {
      setBusy(true);
      try { await (what === "fetch" ? gitFetch(root) : what === "pull" ? gitPull(root) : what === "rebase" ? gitPullRebase(root) : gitPush(root)); }
      // A push or pull already said why it failed, in its own card (told, notice.ts); only fetch is quiet.
      catch (e) { if (what === "fetch") toast(`Could not fetch: ${String((e as Error)?.message ?? e)}`, "error"); }
      finally { setBusy(false); void latest.current(); }
    },
  };
}

/** The repository the phone's screens read, live: a screen pushed earlier still sees it change. */
export const RepoContext = createContext<Repo | null>(null);
export const useRepoNow = () => useContext(RepoContext)!;
