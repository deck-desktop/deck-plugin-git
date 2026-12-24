// node src/log.check.mjs: the log's order follows the setting, a later page keeps the first one's, and the
// commit-date log is read right from a real repository made for the check.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

const entry = new URL("./log.ts", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const names = ["configRead", "gitRun"];
const out = await build({
  entryPoints: [entry], bundle: true, write: false, format: "esm", platform: "node",
  plugins: [{ name: "bridge", setup(b) {
    b.onResolve({ filter: /shim\/bridge/ }, () => ({ path: "bridge", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: names.map((n) => `export const ${n} = (...a) => globalThis.stub.${n}(...a);`).join("\n") }));
  } }],
});

const repo = mkdtempSync(join(tmpdir(), "deck-git-log-"));
const T = 1_700_000_000;
const git = (args, author = T, commit = author, input = undefined) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
  { encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"], maxBuffer: 1e9, env: { ...process.env, GIT_AUTHOR_DATE: `${author} +0000`, GIT_COMMITTER_DATE: `${commit} +0000` } });
const commit = (subject, author, at) => git(["commit", "-q", "--allow-empty", "-m", subject], author, at);

let settings = "", stash = "";
globalThis.stub = {
  configRead: async () => settings,
  // The stash is a commit shaped like one, named here: the check runs no stash command.
  gitRun: async (dir, args) => (args[0] === "stash" ? stash : git(args)),
};
try {
  const m = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

  assert.equal(await m.orderChanged([]), false, "an empty log has nothing to reread");

  git(["init", "-q", "-b", "main"]);
  assert.deepEqual(await m.logGraph(repo), [], "a repository with no commits");
  commit("base", T);
  git(["checkout", "-q", "-b", "side"]);
  git(["commit", "-q", "--allow-empty", "-m", "rebased | é", "-m", "two\n\nlines"], T + 100, T + 900);
  git(["checkout", "-q", "main"]);
  commit("newer", T + 500);
  const log = await m.logGraph(repo);
  assert.deepEqual(log.map((c) => [c.subject, c.time - T]), [["rebased | é", 900], ["newer", 500], ["base", 0]], "a rebased branch is at the top, dated by its rebase");
  assert.deepEqual([log[0].body, log[0].email, log[0].author, log[0].refs], ["two\n\nlines", "t@t", "t", ["side"]]);
  assert.deepEqual([log[1].refs, log[0].parents, log[2].parents], [["HEAD -> main"], [log[2].hash], []]);
  assert.match(log[0].date, /^\d\d \w{3} \d{4}$/);
  assert.equal(await m.orderChanged(log), false);
  settings = JSON.stringify({ commitOrder: "author" });
  assert.equal(await m.orderChanged(log), true, "the setting moved under a loaded log");
  assert.deepEqual((await m.logGraph(repo)).map((c) => [c.subject, c.time - T]), [["newer", 500], ["rebased | é", 100], ["base", 0]], "by author date");
  settings = "";
  // A filter on a branch since deleted keeps the rest, and one named like a file is the branch.
  assert.deepEqual(await m.liveRefs(repo, ["side", "gone"]), ["side"]);
  git(["branch", "docs", "main"]); writeFileSync(join(repo, "docs"), "");
  assert.equal((await m.logGraph(repo, undefined, ["docs"])).length, 2);
  git(["branch", "-D", "docs"]);
  assert.deepEqual((await m.logGraph(repo, undefined, ["main"])).map((c) => c.subject), ["newer", "base"], "the branch filter");

  const tree = git(["rev-parse", "HEAD^{tree}"]).trim(), head = git(["rev-parse", "HEAD"]).trim();
  const index = git(["commit-tree", tree, "-p", head, "-m", "index on main"], T + 1000).trim();
  stash = git(["commit-tree", tree, "-p", head, "-p", index, "-m", "WIP"], T + 1000).trim() + ` ${head} ${index}\n`;
  const withStash = await m.logGraph(repo);
  assert.deepEqual(withStash.map((c) => c.subject), ["WIP", "rebased | é", "newer", "base"], "a stash shows, its index commit does not");
  assert.deepEqual([withStash[0].refs, withStash[0].parents], [["stash@{0}"], [head]]);
  assert.equal(m.hasMore(withStash), false);

  // Past one page, with the stash's index commit among the first: every commit once, none missing.
  let s = "";
  for (let i = 0; i < 2500; i++) s += `commit refs/heads/long\ncommitter t <t@t> ${T - 9000 + i} +0000\ndata 1\nc\n`;
  git(["fast-import", "--quiet"], T, T, s);
  const page = await m.logGraph(repo);
  assert.equal(page.length, 1999, "the index commit is read but not shown");
  assert.equal(m.hasMore(page), true, "a stash does not hide that there is more");
  const whole = [...page, ...await m.nextLogPage(repo, page)];
  assert.equal(m.hasMore(whole), false);
  assert.equal(new Set(whole.map((c) => c.hash)).size, whole.length);
  assert.equal(whole.length, 2504);
  assert.deepEqual(await m.nextLogPage(repo, whole), []);
  assert.equal((await m.logGraph(repo, undefined, undefined, whole)).length, 2504, "read again, as much as was loaded");
} finally { rmSync(repo, { recursive: true, force: true }); }

console.log("log.check.mjs: all assertions passed");
