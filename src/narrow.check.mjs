// node src/narrow.check.mjs: when the graph goes narrow, and what its rows show then, compiled from the real source.
import assert from "node:assert/strict";
import { build } from "esbuild";

const entry = new URL("./narrow.ts", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const out = await build({ entryPoints: [entry], bundle: true, write: false, format: "esm", platform: "node" });
const o = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

// Not measured yet: the wide rows, so a first paint does not flash the narrow ones.
assert.equal(o.rowLayout(0, 128, 1, 3), "wide");
// A 340px pane with the 128px ref column and three lanes is narrow; a 900px one is not.
assert.equal(o.rowLayout(340, 128, 1, 3), "narrow");
assert.equal(o.rowLayout(900, 128, 1, 3), "wide");
// Zoomed in, the same width holds fewer design px, so it goes narrow sooner.
assert.equal(o.rowLayout(420, 128, 1, 3), "wide");
assert.equal(o.rowLayout(420, 128, 1.5, 3), "narrow");
// Too thin for any message: the graph alone. Many lanes get there sooner.
assert.equal(o.rowLayout(120, 128, 1, 3), "graph");
assert.equal(o.rowLayout(200, 128, 1, 3), "narrow");
assert.equal(o.rowLayout(200, 128, 1, 8), "graph");
// Short of room for the date, the row keeps its message and drops the date before the graph goes alone.
assert.equal(o.rowLayout(160, 128, 1, 3), "tight");
assert.equal(o.rowLayout(288, 128, 1.54, 3), "tight");
// With the ref column dragged shut, the same width can stay wide.
assert.equal(o.rowLayout(340, 0, 1, 3), "wide");

// The side panel goes under the graph when beside it the graph would keep under 320px.
assert.equal(o.stackPanel(0, 300), false, "not measured yet");
assert.equal(o.stackPanel(340, 300), true);
assert.equal(o.stackPanel(1200, 300), false);

assert.equal(o.shortDate("02 Dec 2026", 2026), "02 Dec");
assert.equal(o.shortDate("17 Mar 2025", 2026), "Mar 2025");
assert.equal(o.shortDate("", 2026), "");

// An older Deck sends no time: git's date, no time of day.
assert.deepEqual(o.when({ date: "02 Dec 2026" }), { date: "02 Dec 2026", time: "" });
const t = new Date(2026, 11, 2, 9, 5).getTime() / 1000; // local 09:05
assert.deepEqual(o.when({ date: "x", time: t }), { date: "02 Dec 2026", time: "09:05" });

const tree = [
  { kind: "dir", children: [{ kind: "file", row: "a/x" }, { kind: "dir", children: [{ kind: "file", row: "a/b/y" }] }] },
  { kind: "file", row: "z" },
];
assert.deepEqual(o.treeOrder(tree), ["a/x", "a/b/y", "z"]);

console.log("narrow.check.mjs: all assertions passed");
