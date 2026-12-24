// node git.check.mjs — the Git plugin's operations (src/git.ts) against real git.
//
// git.ts builds each operation's git command and runs it through Deck's gitRun. Here gitRun is a
// stand-in with the same contract as the Rust command (git -C <dir> <args>; stdout, or stderr and
// stdout as the error), so what is checked is the commands git.ts builds, in a scratch repo.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { build } from "esbuild";

globalThis.__gitRun = async (dir, args) => {
  try {
    return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  } catch (e) {
    throw [e.stderr, e.stdout].map((x) => String(x ?? "").trim()).filter(Boolean).join("\n") || `git exited with ${e.status}`;
  }
};
globalThis.__fsWrite = async (path, text) => writeFileSync(path, text);
globalThis.__fsList = async (dir) => readdirSync(dir, { withFileTypes: true }).map((d) => ({ name: d.name, path: join(dir, d.name), dir: d.isDirectory(), mtimeMs: 0 }));
// Deck's own git commands as plain git, and the notifications kept, to be looked at.
globalThis.__notes = [];
const shim = { name: "shim", setup(b) {
  b.onResolve({ filter: /shim\/bridge\.js$/ }, () => ({ path: "bridge", namespace: "shim" }));
  b.onResolve({ filter: /shim\/ui\.js$/ }, () => ({ path: "ui", namespace: "shim" }));
  b.onLoad({ filter: /^bridge$/, namespace: "shim" }, () => ({ contents: [
    "const run = (...a) => globalThis.__gitRun(...a);",
    "export const gitRun = run; export const fsList = (...a) => globalThis.__fsList(...a); export const fsWrite = (...a) => globalThis.__fsWrite(...a);",
    "export const gitCheckout = (d, n) => run(d, ['checkout', n]); export const gitCheckoutNew = (d, n) => run(d, ['checkout', '-b', n]);",
    "export const gitCheckoutTrack = (d, r) => run(d, ['checkout', '--track', r]); export const gitCheckoutDetach = (d, r) => run(d, ['checkout', '--detach', r]);",
    "export const gitDiscard = (d, p) => run(d, ['checkout', '--', ...p]);",
  ].join("\n") }));
  b.onLoad({ filter: /^ui$/, namespace: "shim" }, () => ({ contents:
    "export const notify = (n) => globalThis.__notes.push(n); export const dismissNotification = (s, k) => globalThis.__notes.push({ dismissed: k });" }));
} };
/** The notifications since the last call, as "title | body". */
const notes = () => globalThis.__notes.splice(0).map((n) => (n.dismissed ? `dismissed` : `${n.title} | ${n.body}`));
const entry = new URL("./src/git.ts", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const out = await build({ entryPoints: [entry], bundle: true, write: false, format: "esm", platform: "node", plugins: [shim] });
const g = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

const dir = mkdtempSync(join(tmpdir(), "deck-git-"));
const bare = mkdtempSync(join(tmpdir(), "deck-git-remote-"));
const sh = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
const write = (f, t) => writeFileSync(join(dir, f), t);
try {
  sh("init", "-q", "-b", "main");
  sh("config", "user.name", "t"); sh("config", "user.email", "t@t"); sh("config", "core.autocrlf", "false");

  // Smart commit: nothing staged, so it stages everything first. A blank message is refused.
  write("a.txt", "one\n");
  await assert.rejects(g.gitCommit(dir, "  "), /empty commit message/);
  await g.gitCommit(dir, "first");
  assert.equal(sh("log", "--format=%s"), "first");
  // Every action says what it did, on which branch, in which repository.
  const repo = basename(dir);
  assert.deepEqual(notes(), [`Committed to main | ${repo}: first`]);
  // Something staged: only that is committed.
  write("a.txt", "two\n"); write("b.txt", "b\n");
  await g.gitStage(dir, ["b.txt"]);
  await g.gitCommit(dir, "add b");
  assert.equal(sh("show", "--name-only", "--format="), "b.txt");
  await g.gitStage(dir, []);
  await g.gitUnstage(dir, ["a.txt"]);
  assert.equal(sh("diff", "--cached", "--name-only"), "");
  await g.gitCommitAmend(dir, "add b, amended");
  assert.equal(sh("log", "-1", "--format=%s"), "add b, amended");
  await g.gitCommitAmend(dir, "");
  assert.equal(sh("log", "-1", "--format=%s"), "add b, amended", "a blank amend keeps the message");
  // Staging is not news; the commit and the two amends are.
  assert.deepEqual(notes(), [`Committed to main | ${repo}: add b`, `Amended the last commit | ${repo}`, `Amended the last commit | ${repo}`]);

  // HEAD, branches, tags.
  const head = await g.gitHead(dir);
  assert.equal(head.branch, "main"); assert.match(head.hash, /^[0-9a-f]{40}$/);
  await g.gitBranchAt(dir, "feature", "HEAD~1");
  assert.equal((await g.gitHead(dir)).branch, "feature");
  await g.gitBranchRename(dir, "feature", "feat");
  await g.gitTag(dir, "v1", "HEAD");
  await g.gitTag(dir, "v2", "HEAD", "annotated");
  assert.equal(sh("cat-file", "-t", "v2"), "tag"); assert.equal(sh("cat-file", "-t", "v1"), "commit");
  await g.gitTagDelete(dir, "v1");
  assert.deepEqual(notes().map((n) => n.split(" | ")[0]), ["Created feature", "Renamed feature to feat", "Tagged HEAD as v1", "Tagged HEAD as v2", "Deleted tag v1"]);
  assert.deepEqual(await g.gitRemotes(dir), []);
  sh("checkout", "-q", "main");
  await g.gitBranchDelete(dir, "feat", true);
  assert.equal(sh("branch", "--list", "feat"), "");

  // The stash.
  write("a.txt", "stashed\n");
  await g.gitStash(dir, "", "wip");
  assert.match(sh("stash", "list"), /wip/);
  await g.gitStashPop(dir, 0);
  assert.equal(sh("stash", "list"), "");
  await g.gitStash(dir); await g.gitStashDrop(dir); await g.gitStashClear(dir);
  sh("checkout", "--", ".");

  // A conflicting merge: the error carries git's CONFLICT line, the repo reports "merge", and
  // abort puts it back.
  sh("checkout", "-q", "-b", "other");
  write("a.txt", "theirs\n"); sh("commit", "-qam", "theirs");
  sh("checkout", "-q", "main");
  write("a.txt", "ours\n"); sh("commit", "-qam", "ours");
  await assert.rejects(g.gitMergeAs(dir, "other", "no-ff"), /CONFLICT/);
  assert.equal(await g.gitPendingOp(dir), "merge");
  await g.gitAbortOp(dir, "merge");
  assert.equal(await g.gitPendingOp(dir), "");
  // Resolved and continued.
  await g.gitMergeAs(dir, "other", "no-ff").catch(() => {});
  write("a.txt", "both\n"); sh("add", "a.txt");
  await g.gitContinueOp(dir, "merge");
  assert.equal(await g.gitPendingOp(dir), "");
  assert.equal(sh("rev-list", "--parents", "-n", "1", "HEAD").split(" ").length, 3, "a merge commit");
  // Reverting a merge picks its first parent.
  await g.gitRevert(dir, "HEAD");
  assert.match(sh("log", "-1", "--format=%s"), /^Revert/);

  // A squash merge is one commit with the branch's changes.
  sh("checkout", "-q", "-b", "sq"); write("c.txt", "c\n"); sh("add", "c.txt"); sh("commit", "-qm", "c");
  sh("checkout", "-q", "main");
  await g.gitMergeAs(dir, "sq", "squash");
  assert.equal(sh("show", "--name-only", "--format="), "c.txt");
  assert.equal(sh("rev-list", "--parents", "-n", "1", "HEAD").split(" ").length, 2, "not a merge commit");

  // Ranges and reset.
  assert.deepEqual(await g.gitRangeSubjects(dir, "main~1", "main"), [sh("log", "-1", "--format=%s")]);
  assert.match(await g.gitMergeBase(dir, "main", "sq"), /^[0-9a-f]{40}$/);
  await g.gitUndoCommit(dir);
  assert.equal(sh("diff", "--cached", "--name-only"), "c.txt", "undo keeps the changes staged");
  await g.gitResetTo(dir, "HEAD", "hard");
  assert.equal(sh("status", "--porcelain"), "");
  // A stopped cherry-pick, seen from a subfolder: the old check read <dir>\.git, which a
  // subfolder does not have; git.ts asks git where the repo's folder is.
  sh("checkout", "-q", "other");
  execFileSync("git", ["-C", dir, "config", "advice.mergeConflict", "false"]);
  await assert.rejects(g.gitCherryPick(dir, "main~2"), /CONFLICT|conflict/);
  execFileSync("git", ["-C", dir, "status"]); // the repo really is mid cherry-pick
  const sub = join(dir, "sub"); execFileSync(process.execPath, ["-e", `require("fs").mkdirSync(${JSON.stringify(sub)})`]);
  assert.equal(await g.gitPendingOp(sub), "cherry-pick");
  await g.gitAbortOp(sub, "cherry-pick");
  assert.equal(await g.gitPendingOp(dir), "");

  // One change staged from a diff: the index takes the new text, the file on disk is untouched,
  // and the entry keeps its mode.
  sh("checkout", "-q", "main");
  write("idx.txt", "a\nb\nc\n");
  sh("add", "idx.txt"); sh("commit", "-qm", "idx");
  write("idx.txt", "a\nB\nc\nd\n");
  await g.gitSetIndexContent(dir, "idx.txt", "a\nB\nc\n");
  assert.equal(sh("show", ":idx.txt"), "a\nB\nc");
  assert.equal(sh("diff", "--unified=0", "--", "idx.txt").split("\n").filter((l) => /^[+-][^+-]/.test(l)).join(","), "+d");
  assert.match(sh("ls-files", "-s", "--", "idx.txt"), /^100644 /);

  // Push with nowhere to push: a card while it runs, then an error card in its place, kept.
  notes();
  await assert.rejects(g.gitPush(dir));
  const failed = globalThis.__notes.splice(0);
  assert.deepEqual(failed.map((n) => [n.kind, n.title]), [["activity", "Pushing main…"], ["error", "Pushing main failed"]]);
  assert.equal(failed[0].key, failed[1].key, "the error card replaces the running one");
  // A branch never pushed: gitPush sets its upstream on the remote, and that is one push, said once.
  sh("init", "-q", "--bare", bare);
  sh("remote", "add", "origin", bare);
  await g.gitPush(dir);
  assert.equal(sh("rev-parse", "--abbrev-ref", "main@{upstream}"), "origin/main");
  assert.deepEqual(notes().map((n) => n.split(" | ")[0]), ["Pushing main…", "Pushed main"]);
  await g.gitPull(dir);
  assert.deepEqual(notes().map((n) => n.split(" | ")[0]), ["Pulling main…", "main is up to date"]);
  // A tag on a commit no branch holds is fetched too, and a tag moved on the remote does not fail the fetch.
  const only = sh("commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "release only");
  sh("tag", "moved"); sh("push", "-q", "origin", `${only}:refs/tags/release`, `${only}:refs/tags/moved`);
  const warn = console.warn, warned = [];
  console.warn = (...a) => warned.push(a.join(" "));
  try { await g.gitFetch(dir); } finally { console.warn = warn; }
  assert.equal(sh("log", "-1", "--format=%s", "release"), "release only");
  assert.equal(sh("rev-parse", "moved"), sh("rev-parse", "main"), "the local tag is left as it was");
  assert.match(warned.join(), /tags failed/);

  // A second remote is fetched too.
  const other = join(bare, "other.git"); execFileSync("git", ["init", "-q", "--bare", other]);
  sh("push", "-q", other, "main:refs/heads/elsewhere"); sh("remote", "add", "two", other);
  console.warn = () => {};
  try { await g.gitFetch(dir); } finally { console.warn = warn; }
  assert.equal(sh("rev-parse", "two/elsewhere"), sh("rev-parse", "main"));

  // A tag and a branch of one name are each pushed as what they are.
  sh("branch", "same"); sh("tag", "same", "main~1");
  await g.gitTagPush(dir, "origin", "same"); await g.gitPushBranch(dir, "origin", "same");
  assert.equal(sh("ls-remote", "origin", "refs/tags/same").slice(0, 40), sh("rev-parse", "main~1"));
  await g.gitBranchDeleteRemote(dir, "origin", "same");
  assert.equal(sh("ls-remote", "origin", "refs/heads/same"), "");
  assert.notEqual(sh("ls-remote", "origin", "refs/tags/same"), "");

  // An amended commit is refused, then forced; a remote commit this branch never had is not overwritten, even fetched.
  await g.gitPush(dir);
  const old = sh("log", "-1", "--format=%h %s");
  sh("commit", "-q", "--amend", "--allow-empty", "-m", "rewritten");
  await assert.rejects(g.gitPush(dir), /non-fast-forward/);
  assert.deepEqual(await g.gitReplaced(dir), [old]);
  await g.gitPushForce(dir);
  assert.equal(sh("rev-parse", "origin/main"), sh("rev-parse", "main"));
  const theirs = sh("commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "someone else's");
  sh("push", "-q", bare, `${theirs}:refs/heads/main`); sh("fetch", "-q", "origin");
  sh("commit", "-q", "--amend", "--allow-empty", "-m", "rewritten again");
  await assert.rejects(g.gitPushForce(dir), /rejected/);

  // A merge is cherry-picked as what it brought in.
  sh("checkout", "-q", "-B", "side2", "main"); write("n.txt", "n\n"); sh("add", "n.txt"); sh("commit", "-qm", "n");
  sh("checkout", "-q", "-B", "joined", "main"); sh("merge", "-q", "--no-ff", "--no-edit", "side2");
  sh("checkout", "-q", "-B", "target", "main");
  await g.gitCherryPick(dir, "joined");
  assert.equal(sh("show", "--name-only", "--format="), "n.txt");

  // A squash merge stopped on conflicts is an operation to continue or abandon, like a merge.
  sh("checkout", "-q", "-B", "sqa", "main"); write("a.txt", "sqa\n"); sh("commit", "-qam", "squashed work");
  sh("checkout", "-q", "main"); write("a.txt", "mine\n"); sh("commit", "-qam", "mine");
  await assert.rejects(g.gitMergeAs(dir, "sqa", "squash"), /CONFLICT|conflict/);
  assert.equal(await g.gitPendingOp(dir), "squash");
  await g.gitAbortOp(dir, "squash");
  assert.equal(await g.gitPendingOp(dir), "");
  assert.equal(sh("status", "--porcelain", "-uno"), "");
  assert.deepEqual(readdirSync(join(dir, ".git")).filter((f) => f === "SQUASH_MSG"), []);
  await g.gitMergeAs(dir, "sqa", "squash").catch(() => {});
  write("a.txt", "both\n"); sh("add", "a.txt");
  await g.gitContinueOp(dir, "squash");
  assert.equal(await g.gitPendingOp(dir), "");
  assert.match(sh("log", "-1", "--format=%B"), /squashed work/);
  assert.doesNotMatch(sh("log", "-1", "--format=%B"), /^#/m);

  // The latest stash is known by its commit; stashing nothing leaves it as it was.
  assert.equal(await g.gitStashTip(dir), "");
} finally {
  rmSync(dir, { recursive: true, force: true });
  rmSync(bare, { recursive: true, force: true });
}

console.log("git.check.mjs: ok");
