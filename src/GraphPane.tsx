// Git Graph as a pane: the graph, the commit it has open in a sidebar, and a file's diff in place
// of the graph until you go back. No tab bar — a pane is short of room, and one diff at a time
// is what the sidebar's file list is for.
//
// The editor's graph tab hands a clicked file to the editor around it. A pane has no editor
// around it, and switching to the workspace's editor took the graph off screen while you were
// still reading it — so the pane carries the two pieces of the editor it needs: the Commit panel
// and a read-only diff per file.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { motion } from "framer-motion";
import { getPending, subscribePending, takePending } from "./pending";
import { ArrowLeft, ChevronLeft, ChevronRight, FolderGit2, X } from "lucide-react";
import { GitGraph, commitFileSides, WORKTREE } from "./GitGraph";
import { isOtherWork, OTHER_WORK } from "./worktreehomes";
import { WorkPanel, statusFileSides, rowKey } from "./WorkPanel";
import { PrList, PrView } from "./PrReview";
import { CommitPanel } from "./CommitPanel";
import { CommitModal } from "./CommitModal";
import { MonacoDiff, applyLineChanges, type HunkAction } from "../shim/ui.js";
import { fsWrite } from "../shim/bridge.js";
import { gitSetIndexContent } from "./git";
import { GIT_CHANGED } from "./WorkPanel";
import { MediaDiff, mediaKind } from "../shim/ui.js";
import { ConflictView } from "./ConflictView";
import { baseName, toolBtn } from "./util";
import { RepoSelect, RepoTabs, useRepoList, useRepoTabs } from "./RepoTabs";
import { projectFolders, uniqueRepos } from "./folders";
import { useLayout } from "../shim/terminals.js";
import { FileIcon } from "../shim/ui.js";
import { buildChangeTree } from "../shim/ui.js";
import { stackPanel, treeOrder } from "./narrow";
import { ConfirmDialog, type ConfirmState } from "../shim/ui.js";
import { useResize } from "../shim/ui.js";
import { useEditorSettings } from "../shim/ui.js";
import { logGraph } from "./log";
import { commitFiles } from "./commitfiles";
import { themeById, useIconThemesVersion } from "../shim/ui.js";
import { gitRepos, gitFileBytes, type CommitFile, type GraphCommit, type GitStatusRow } from "../shim/bridge.js";
import { failedDialog, FIX_STARTED } from "./ErrorText";

/** `media`: an image, video, audio file or font, shown through the media viewer, not as text. */
interface Diff {
  id: string; title: string; path: string; base: string; mod: string;
  /** An uncommitted file's diff, which can stage, unstage and revert one change at a time. */
  row?: GitStatusRow;
  v?: number;
  media?: { file: string; old: Uint8Array; nu?: Uint8Array; gone: boolean; labels: [string, string] };
  /** A conflicted file ("!"), resolved in ConflictView rather than shown as a diff. */
  conflict?: GitStatusRow;
}
interface CommitView { hash: string; files: CommitFile[]; log: GraphCommit[]; meta: GraphCommit | null }

// Per pane (per folder in a Deck too old to say which pane), kept across mounts: a pane unmounts on every tab or workspace switch, and coming
// back to find the diffs you had open gone is losing your place. View state, so not on disk.
const kept = new Map<string, { diff: Diff | null; commit: CommitView | null; repo: string; file: string | null;
  prsOpen: boolean; pr: number | null; prTitle: string; treeView: boolean; sideW: number }>();

/** The way back from a diff or a pull request to the graph: a labelled toolbar button. */
const backBtn = "flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-[12px] text-text-secondary transition-colors hover:bg-white/5 hover:text-text-primary";

export default function GraphPane({ cwd, paneId }: { cwd: string; paneId?: string }) {
  // Two Git panes in one workspace share a folder, so each keeps its place by its pane.
  const place = paneId ?? cwd;
  const k = kept.get(place);
  const [diff, setDiff] = useState<Diff | null>(k?.diff ?? null);
  const [commit, setCommit] = useState<CommitView | null>(k?.commit ?? null);
  // The pull-request list in the side panel (in place of the commit), and the one being reviewed
  // in the main area (in place of the graph).
  const [prsOpen, setPrsOpen] = useState(k?.prsOpen ?? false);
  const [prTitle, setPrTitle] = useState(k?.prTitle ?? "");
  const [pr, setPr] = useState<number | null>(k?.pr ?? null);
  // One file's history: the graph filtered to it (repo-relative path), or null for the whole graph.
  const [file, setFile] = useState<string | null>(k?.file ?? null);
  const showFile = (rel: string) => { setFile(rel); setDiff(null); setPr(null); };
  // The repo shown. The workspace folder is often not one: it may sit inside a repo (git's paths
  // are relative to that repo's top, not to the folder) or hold several side by side. So the
  // graph works on a repo's top level, and a folder with more than one gets a picker.
  const [repos, setRepos] = useState<string[] | null>(null);
  const [repo, setRepo] = useState(k?.repo ?? "");
  // Every folder of the project (folders.ts): a project of several shows all their repos, its own first.
  useLayout(); // the project's folders can change while the pane is open
  const folders = projectFolders(cwd).join("|");
  useEffect(() => {
    void Promise.all(folders.split("|").map((f) => gitRepos(f).catch(() => [] as string[])))
      .then((lists) => {
        const r = uniqueRepos(lists);
        setRepos(r); setRepo((cur) => (r.includes(cur) ? cur : r[0] ?? ""));
      });
  }, [folders]);
  const pickRepo = (r: string) => { setRepo(r); setCommit(null); setDiff(null); setPr(null); setFile(null); };
  const repoTabs = useRepoTabs();
  // The repos in the order you dragged the tabs into, less the tabs you closed, for the tabs; the
  // dropdown (which lists the closed ones too, having no + to bring them back). Closing the open
  // one opens its neighbour.
  const list = useRepoList(cwd, repos ?? []);
  const hideRepo = (r: string) => {
    const at = list.shown.indexOf(r);
    list.hide(r);
    if (r === repo) pickRepo(list.shown[at + 1] ?? list.shown[at - 1] ?? r);
  };
  const [busy, setBusy] = useState(false);
  // The folder whose uncommitted changes the side panel lists: ours, or another worktree's from its row.
  const workRoot = commit && isOtherWork(commit.hash) ? commit.hash.slice(OTHER_WORK.length) : repo;
  // An agent changes its worktree without telling anyone: its list is read again every 5s while shown.
  const [workTick, setWorkTick] = useState(0);
  useEffect(() => {
    if (workRoot === repo) return;
    const id = setInterval(() => { if (!document.hidden) setWorkTick((n) => n + 1); }, 5000);
    return () => clearInterval(id);
  }, [workRoot, repo]);
  const [treeView, setTreeView] = useState(k?.treeView ?? true);
  // The graph asks before a reset or a branch delete, and refuses the action with no one to ask
  // through — in the editor that is the editor's dialog, here it is this one.
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  // A fix pressed in an error (ErrorText) runs in a terminal tab or a card: the error goes.
  useEffect(() => { const close = () => setConfirm(null); window.addEventListener(FIX_STARTED, close); return () => window.removeEventListener(FIX_STARTED, close); }, []);
  const [sideW, sideDrag] = useResize({ initial: k?.sideW ?? 300, min: 160, max: 520, direction: "horizontal", invert: true });
  // A thin pane has no room for the side panel: it opens over the whole window instead (CommitModal).
  // Decided by the pane's width, never the graph's, which the panel's own move would change back.
  const paneRef = useRef<HTMLDivElement>(null);
  const [stack, setStack] = useState(false);
  useEffect(() => {
    const el = paneRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setStack(stackPanel(e.contentRect.width, sideW)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [sideW]);
  // Closing the panel in its dialog closes the diff in it too; beside the graph, the diff stays.
  const closeCommit = () => { setCommit(null); setPrsOpen(false); if (stack) setDiff(null); };
  useEffect(() => { kept.set(place, { diff, commit, repo, file, prsOpen, pr, prTitle, treeView, sideW }); }, [place, diff, commit, repo, file, prsOpen, pr, prTitle, treeView, sideW]);
  // A commit Deck asked for (the Editor's blame hash): open its repo, unfiltered, with the commit
  // expanded in the graph and its files in the side panel.
  const [focusHash, setFocusHash] = useState<string | undefined>(undefined);
  const request = useSyncExternalStore(subscribePending, getPending);
  useEffect(() => {
    if (!request || repos === null) return;
    const want = request.root.replace(/\\/g, "/").replace(/\/$/, "").toLowerCase();
    const match = repos.find((r) => r.replace(/\\/g, "/").replace(/\/$/, "").toLowerCase() === want);
    // A commit of a repo this workspace does not hold is left for a pane that does.
    if (want && !match) return;
    takePending();
    if (match && match !== repo) setRepo(match);
    setFile(null); setDiff(null); setPr(null); setPrsOpen(false);
    setFocusHash(request.hash);
    void showCommitIn(match ?? repo, request.hash);
  }, [request, repos]);

  const settings = useEditorSettings();
  useIconThemesVersion();
  const theme = themeById(settings.iconTheme);

  // The log is fetched once and reused while stepping, as the editor's Commit panel does.
  // `preset` is the graph's uncommitted row, which git has no commit to look up for.
  const showCommit = (hash: string, log?: GraphCommit[], preset?: { files: CommitFile[]; meta: GraphCommit }) =>
    showCommitIn(repo, hash, log, preset);
  // The repo is passed rather than read, so a request can open a commit in the repo it is
  // switching to before that state has landed.
  async function showCommitIn(inRepo: string, hash: string, log?: GraphCommit[], preset?: { files: CommitFile[]; meta: GraphCommit }) {
    if (preset) { setCommit({ hash, files: preset.files, log: [], meta: preset.meta }); return; }
    setBusy(true);
    const [files, theLog] = await Promise.all([
      commitFiles(inRepo, hash).catch((e) => { console.warn("[git] commit files load failed", e); return [] as CommitFile[]; }),
      log ? Promise.resolve(log) : logGraph(inRepo).catch((e) => { console.warn("[git] log load failed", e); return [] as GraphCommit[]; }),
    ]);
    setCommit({ hash, files, log: theLog, meta: theLog.find((c) => c.hash === hash) ?? null });
    setBusy(false);
  };

  // A file's diff takes the graph's place; the sidebar stays, so the next file is one click away.
  const openDiff = async (hash: string, parent: string | undefined, f: CommitFile) => {
    if (mediaKind(f.rel) && hash !== WORKTREE) {
      const [nu, old] = await Promise.all([
        gitFileBytes(repo, hash, f.rel).catch(() => new Uint8Array()),
        parent ? gitFileBytes(repo, parent, f.old ?? f.rel).catch(() => new Uint8Array()) : Promise.resolve(new Uint8Array()),
      ]);
      setDiff({ id: `${hash}:${f.rel}`, path: `${hash}:${f.rel}`, base: "", mod: "", title: `${baseName(f.rel)} (${hash.slice(0, 7)})`,
        media: { file: f.rel, old, nu, gone: false, labels: [parent ? parent.replace(/\^$/, "").slice(0, 7) : "Before", hash.slice(0, 7)] } });
      return;
    }
    const { mod, base, title } = await commitFileSides(repo, hash, parent, f);
    setDiff({ id: `${hash}:${f.rel}`, path: `${hash}:${f.rel}`, base, mod, title });
  };
  // An uncommitted file: staged and unstaged are separate diffs.
  const openStatusDiff = async (r: GitStatusRow, repo = workRoot) => {
    const key = `${WORKTREE}:${rowKey(r)}`;
    if (r.letter === "!") { setDiff({ id: key, path: key, base: "", mod: "", title: `${baseName(r.rel)} (Conflicts)`, conflict: r }); return; }
    if (mediaKind(r.rel)) {
      // Staged: HEAD against the index. Unstaged: the index against the file on disk.
      const [old, nu] = await Promise.all([
        gitFileBytes(repo, r.staged ? "HEAD" : "", r.rel).catch(() => new Uint8Array()),
        r.staged ? gitFileBytes(repo, "", r.rel).catch(() => new Uint8Array()) : Promise.resolve(undefined),
      ]);
      setDiff({ id: key, path: key, base: "", mod: "", title: `${baseName(r.rel)} (${r.staged ? "Staged" : "Working Tree"})`,
        media: { file: r.path, old, nu, gone: r.letter === "D", labels: r.staged ? ["HEAD", "Staged"] : ["Staged", "Working Tree"] } });
      return;
    }
    const { mod, base, title, utf8 } = await statusFileSides(repo, r);
    // `v`: read again after a change is staged or reverted, so the diff is rebuilt with the new sides.
    setDiff({ id: key, path: key, base, mod, title, row: utf8 ? r : undefined, v: Date.now() });
  };

  /**
   * One change at a time, from the diff's gutter. A working-tree diff is the index against the
   * file: stage puts one change into the index, revert takes it out of the file. A staged diff is
   * HEAD against the index: unstage takes one change back out of the index. Each writes the whole
   * new text, made by applying just that change (applyLineChanges), and the diff is read again.
   */
  const hunkAction = (r: GitStatusRow): HunkAction => {
    const done = async () => {
      window.dispatchEvent(new CustomEvent(GIT_CHANGED, { detail: workRoot }));
      await openStatusDiff(r);
    };
    const fail = (what: string) => (e: unknown) => {
      console.warn(`[git] ${what} failed`, e);
      setConfirm(failedDialog(`${what} failed`, e, workRoot));
    };
    // A change the other way round: the left side's lines laid over the right side's.
    const flip = (c: Parameters<HunkAction["run"]>[0]) => ({
      originalStartLineNumber: c.modifiedStartLineNumber, originalEndLineNumber: c.modifiedEndLineNumber,
      modifiedStartLineNumber: c.originalStartLineNumber, modifiedEndLineNumber: c.originalEndLineNumber, charChanges: undefined,
    });
    if (r.staged) return {
      label: "−", unstage: true,
      run: (c, m) => void gitSetIndexContent(workRoot, r.rel, applyLineChanges(m.modified, m.original, [flip(c)])).then(done, fail("Unstaging the change")),
    };
    return {
      label: "+", unstage: false,
      run: (c, m) => void gitSetIndexContent(workRoot, r.rel, applyLineChanges(m.original, m.modified, [c])).then(done, fail("Staging the change")),
      revert: (c, m) => setConfirm({
        title: "Revert this change?", confirmLabel: "Revert", danger: true,
        body: "These lines go back to their staged text, in the file on disk. This cannot be undone here.",
        onConfirm: () => void fsWrite(r.path, applyLineChanges(m.modified, m.original, [flip(c)])).then(done, fail("Reverting the change")),
      }),
    };
  };

  // A commit's diff steps to the file before or after it, in the order its panel lists them.
  const order = commit && diff?.id.startsWith(`${commit.hash}:`) && commit.hash !== WORKTREE && !isOtherWork(commit.hash)
    ? (treeView ? treeOrder(buildChangeTree(commit.files)) : commit.files) : [];
  const at = commit ? order.findIndex((f) => diff?.id === `${commit.hash}:${f.rel}`) : -1;
  const stepFile = (d: 1 | -1) => {
    const f = order[at + d];
    if (f && commit) void openDiff(commit.hash, commit.meta?.parents[0] ?? `${commit.hash}^`, f);
  };

  // The file's diff: in the pane in place of the graph, or in the dialog beside the panel.
  const paneDiff = stack ? null : diff;
  const diffBar = diff && (
    <div className="flex h-9 shrink-0 items-center gap-2 border-b border-subtle px-1.5 text-[12.5px]">
      {!stack && (
        <button onClick={() => setDiff(null)} title="Back to the graph (Esc)" className={backBtn}>
          <ArrowLeft size={13} /> Graph
        </button>
      )}
      <FileIcon icon={theme.file(baseName(diff.path))} size={15} />
      <span className="min-w-0 flex-1 truncate text-text-primary" title={diff.path}>{diff.title}</span>
      {at >= 0 && order.length > 1 && (
        <>
          <span className="shrink-0 text-[11px] tabular-nums text-text-muted">{at + 1} / {order.length}</span>
          <button onClick={() => stepFile(-1)} disabled={at === 0} title="Previous file" className={toolBtn + " disabled:opacity-40"}><ChevronLeft size={14} /></button>
          <button onClick={() => stepFile(1)} disabled={at === order.length - 1} title="Next file" className={toolBtn + " disabled:opacity-40"}><ChevronRight size={14} /></button>
        </>
      )}
      <button onClick={() => setDiff(null)} title="Close" className={toolBtn}><X size={14} /></button>
    </div>
  );
  const diffBody = diff && (
    <>
      {diff?.media && (
        <MediaDiff key={diff.id} path={diff.media.file} oldBytes={diff.media.old} newBytes={diff.media.nu}
          gone={diff.media.gone} oldLabel={diff.media.labels[0]} newLabel={diff.media.labels[1]} />
      )}
      {diff?.conflict && (
        <ConflictView key={diff.id} root={repo} row={diff.conflict} onConfirm={setConfirm} onResolved={() => setDiff(null)} />
      )}
      {diff && !diff.media && !diff.conflict && (
        <MonacoDiff key={`${diff.id}:${diff.v ?? 0}`} path={diff.path} head={diff.base} work={diff.mod}
          sideBySide={settings.diffSideBySide} readOnly rev={0} onChange={() => {}}
          hunkAction={diff.row ? hunkAction(diff.row) : undefined} />
      )}
    </>
  );
  const panelBody = (
    <>
      {prsOpen ? (
        <PrList root={repo} selected={pr} onOpen={(n, title) => { setPr(n); setPrTitle(title); setDiff(null); if (stack) setPrsOpen(false); }} onClose={() => setPrsOpen(false)} />
      ) : commit && (commit.hash === WORKTREE || isOtherWork(commit.hash)) ? (
        <WorkPanel key={workRoot} root={workRoot} polled={workRoot === repo ? undefined : workTick} theme={theme} onConfirm={setConfirm}
          selected={diff?.id.startsWith(`${WORKTREE}:`) ? diff.id.slice(WORKTREE.length + 1) : undefined}
          treeView={treeView} onToggleTree={() => setTreeView((t) => !t)}
          onOpenFile={(r) => void openStatusDiff(r)} onClose={closeCommit}
          onFileHistory={(r) => showFile(r.rel)}
          // In the workspace's editor, as a ctrl-clicked path in a terminal opens: Terminals
          // claims the event and switches to that editor.
          onEditFile={(r) => window.dispatchEvent(new CustomEvent("deck-term-open", { detail: { path: r.path }, cancelable: true }))} />
      ) : commit && <CommitPanel
        view={commit} root={repo} busy={busy} treeView={treeView} onToggleTree={() => setTreeView((t) => !t)} theme={theme}
        onOpenFile={(f) => void openDiff(commit.hash, commit.meta?.parents[0] ?? `${commit.hash}^`, f)}
        // The working-tree file, in the workspace's editor tab — as the uncommitted rows do.
        onEditFile={(f) => window.dispatchEvent(new CustomEvent("deck-term-open", { detail: { path: `${repo}/${f.rel}` }, cancelable: true }))}
        onClose={closeCommit}
        // The file whose diff is open (its id is `<hash>:<rel>`), else the one whose history shows.
        onFileHistory={(f) => showFile(f.rel)}
        activeRel={diff?.id.startsWith(`${commit.hash}:`) ? diff.id.slice(commit.hash.length + 1) : file ?? undefined}
      />}
    </>
  );

  return (
    // Esc leaves a diff or a pull request from anywhere in the pane — the side panel included,
    // where the click that opened it left the focus. A field that used Esc itself (search) has
    // already handled it.
    <div ref={paneRef} className={"flex min-h-0 min-w-0 flex-1" + (stack ? " flex-col" : "")} onKeyDown={(e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (diff) { e.preventDefault(); setDiff(null); } else if (pr != null) { e.preventDefault(); setPr(null); }
      else if (stack && (commit || prsOpen)) { e.preventDefault(); closeCommit(); }
    }}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Several repos under this folder, as tabs: above the graph, while it shows. */}
        {repoTabs && repos && repos.length > 1 && !paneDiff && pr == null && <RepoTabs repos={list.shown} hidden={list.hidden} repo={repo} onPick={pickRepo} onReorder={list.reorder} onHide={hideRepo} onShow={list.show} />}
        {pr != null && !paneDiff && (
          <div className="flex h-9 shrink-0 items-center gap-2 border-b border-subtle px-1.5 text-[12.5px]">
            <button onClick={() => setPr(null)} title="Back to the graph (Esc)" className={backBtn}>
              <ArrowLeft size={13} /> Graph
            </button>
            <span className="min-w-0 flex-1 truncate font-medium text-text-primary">{prTitle || `#${pr}`}</span>
            <button onClick={() => setPr(null)} title="Close" className={toolBtn}><X size={14} /></button>
          </div>
        )}
        {paneDiff && diffBar}
        <div className="relative min-h-0 flex-1">
          {/* Hidden rather than unmounted while a diff is showing, so going back to the graph
              keeps its scroll position. */}
          <div className={paneDiff || pr != null ? "hidden" : "h-full"}>
            {repos === null ? null
              : !repo ? (
                <div className="flex h-full items-center justify-center px-6">
                  <div className="flex max-w-sm items-start gap-2.5 rounded-[8px] border border-subtle bg-elev px-3 py-3 text-[12px] leading-relaxed text-text-muted">
                    <FolderGit2 size={16} className="mt-0.5 shrink-0" />
                    <span>No git repository in this folder. Open the workspace on a folder that holds one, or run <span className="font-mono text-text-secondary">git init</span> in a terminal here, to see its history.</span>
                  </div>
                </div>
              )
              // Keyed: the graph reads its state once on mount, so a new repo needs a new graph.
              : <GitGraph key={`${repo}:${file ?? ""}`} root={repo} onConfirm={setConfirm}
                  rel={file ?? undefined} onClearFile={() => setFile(null)} focusHash={focusHash}
                  onOpenCommit={(c, files, log) => { setPrsOpen(false);
                    // In the dialog the diff sits beside the panel: another commit's would read as this one's.
                    if (stack) setDiff(null);
                    // Another worktree's uncommitted row: its own folder's changes, in the same panel as ours.
                    if (isOtherWork(c.hash)) { setCommit({ hash: c.hash, files: [], log: [], meta: c }); return; }
                    void showCommit(c.hash, log, files && { files, meta: c }); }}
                  onShowPrs={() => setPrsOpen(true)}
                  // Several repos under this folder, as a dropdown: it sits at the toolbar's left.
                  toolbarStart={repos.length > 1 && !repoTabs && <RepoSelect cwd={cwd} repos={[...list.shown, ...list.hidden]} repo={repo} onPick={pickRepo} />} />}
          </div>
          {pr != null && !paneDiff && (
            <PrView key={`${repo}:${pr}`} root={repo} remote="origin" number={pr} theme={theme} onConfirm={setConfirm}
              onOpenCommit={(oid) => { setPrsOpen(false); void showCommit(oid); }} />
          )}
          {paneDiff && diffBody}
        </div>
      </div>
      {/* On the right, as GitKraken has it: the graph reads left to right into the details. A thin
          pane has no room for it beside or under the graph, so there it opens over the whole window,
          a file's diff beside it. */}
      {(commit || prsOpen) && (stack ? (
        <CommitModal doc={paneRef.current?.ownerDocument ?? document} onClose={closeCommit} panel={panelBody}
          diff={diff && <>{diffBar}<div className="relative min-h-0 flex-1">{diffBody}</div></>} />
      ) : (
        <>
          <div {...sideDrag} title="Drag to resize"
            className="my-3 w-1.5 shrink-0 cursor-col-resize rounded-full transition-colors hover:bg-[var(--accent)]" />
          {/* Slides in from the right as it opens. Its width stays a style, not animated, so a drag
              of the gutter follows the pointer. */}
          <motion.div className="my-1.5 mr-1.5 flex min-h-0 shrink-0 flex-col overflow-hidden rounded-[3px] border border-subtle bg-panel" style={{ width: sideW }}
            initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.18, ease: "easeOut" }}>
            {panelBody}
          </motion.div>
        </>
      ))}
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
