// node src/log.check.mjs: the log's order follows the setting, a later page keeps the first one's, and the
// commit-date log is read right from a real repository made for the check.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

const entry = new URL("./log.ts", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const names = ["configRead", "gitLogGraph", "gitRun"];
const out = await build({
  entryPoints: [entry], bundle: true, write: false, format: "esm", platform: "node",
  plugins: [{ name: "bridge", setup(b) {
    b.onResolve({ filter: /shim\/bridge/ }, () => ({ path: "bridge", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: names.map((n) => `export const ${n} = (...a) => globalThis.stub.${n}(...a);`).join("\n") }));
  } }],
});

const repo = mkdtempSync(join(tmpdir(), "deck-git-log-"));
const T = 1_700_000_000;
const git = (args, author = T, commit = author) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
  { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_DATE: `${author} +0000`, GIT_COMMITTER_DATE: `${commit} +0000` } });
const commit = (subject, author, at) => git(["commit", "-q", "--allow-empty", "-m", subject], author, at);

let settings = JSON.stringify({ commitOrder: "author" }), stash = "";
const calls = [];
globalThis.stub = {
  configRead: async () => settings,
  gitLogGraph: async (...a) => { calls.push(a); return [{ hash: "a" }, { hash: "b" }]; },
  // The stash is a commit shaped like one, named here: the check runs no stash command.
  gitRun: async (dir, args) => (args[0] === "stash" ? stash : git(args)),
};
try {
  const m = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

  const first = await m.logGraph("repo", "file", ["main"]);
  assert.deepEqual(calls.at(-1), ["repo", 0, "file", ["main"]], "author date is read by Deck");
  assert.equal(await m.orderChanged(first), false);
  settings = ""; // nothing saved: commit date
  assert.equal(await m.orderChanged(first), true, "the setting moved under a loaded log");
  await m.nextLogPage("repo", [...first, { hash: "c" }]);
  assert.deepEqual(calls.at(-1), ["repo", 3, undefined, undefined], "the next page keeps the first page's order");
  assert.equal(await m.orderChanged([]), false, "an empty log has nothing to reread");

  git(["init", "-q", "-b", "main"]);
  assert.deepEqual(await m.logGraph(repo), [], "a repository with no commits");
  commit("base", T);
  git(["checkout", "-q", "-b", "side"]);
  git(["commit", "-q", "--allow-empty", "-m", "rebased | é", "-m", "two\n\nlines"], T + 100, T + 900);
  git(["checkout", "-q", "main"]);
  commit("newer", T + 500);
  const count = calls.length;
  const log = await m.logGraph(repo);
  assert.deepEqual(log.map((c) => [c.subject, c.time - T]), [["rebased | é", 900], ["newer", 500], ["base", 0]], "a rebased branch is at the top, dated by its rebase");
  assert.equal(calls.length, count, "Deck's own log is not asked");
  assert.deepEqual([log[0].body, log[0].email, log[0].author, log[0].refs], ["two\n\nlines", "t@t", "t", ["side"]]);
  assert.deepEqual([log[1].refs, log[0].parents, log[2].parents], [["HEAD -> main"], [log[2].hash], []]);
  assert.match(log[0].date, /^\d\d \w{3} \d{4}$/);
  assert.equal(await m.orderChanged(log), false);
  assert.deepEqual((await m.nextLogPage(repo, log.slice(0, 1))).map((c) => c.subject), ["newer", "base"], "the next page");
  assert.deepEqual((await m.logGraph(repo, undefined, ["main"])).map((c) => c.subject), ["newer", "base"], "the branch filter");

  const tree = git(["rev-parse", "HEAD^{tree}"]).trim(), head = git(["rev-parse", "HEAD"]).trim();
  const index = git(["commit-tree", tree, "-p", head, "-m", "index on main"], T + 1000).trim();
  stash = git(["commit-tree", tree, "-p", head, "-p", index, "-m", "WIP"], T + 1000).trim() + "\n";
  const withStash = await m.logGraph(repo);
  assert.deepEqual(withStash.map((c) => c.subject), ["WIP", "rebased | é", "newer", "base"], "a stash shows, its index commit does not");
  assert.deepEqual([withStash[0].refs, withStash[0].parents], [["stash@{0}"], [head]]);
} finally { rmSync(repo, { recursive: true, force: true }); }

console.log("log.check.mjs: all assertions passed");
