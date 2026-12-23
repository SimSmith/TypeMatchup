// What a keystroke costs, from the query to the results' markup, in the original
// JavaScript, in optimized JavaScript (fast-search.js) and in the WebAssembly
// module. Also checks that all three give the same markup for every query.
//
//   node bench/search.js
import assert from "node:assert/strict";
import { cpus } from "node:os";
import * as reference from "../reference/search.js";
import { optionsHTML } from "../reference/view.js";
import * as fast from "./fast-search.js";
import { pokemonList, pokemonPack } from "../scripts/pokemon.js";
import { instantiate } from "../scripts/wasm.js";

const rows = pokemonList();
const app = await instantiate();
app.load(pokemonPack());
const lists = { reference: reference.index(rows), fast: fast.index(rows) };

const implementations = {
  "original JS": (q) => optionsHTML(reference.search(lists.reference, q).slice(0, 50), 0),
  "optimized JS": (q) => fast.optionsHTML(fast.search(lists.fast, q).slice(0, 50), 0),
  "WebAssembly": (q) => { app.query(q); return app.view(5); },
};

// Keystrokes of people typing names, a third of them with a typo.
let seed = 7;
const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
const session = [];
for (let i = 0; i < 300; i++) {
  let name = rows[random(rows.length)][0].toLowerCase();
  if (i % 3 === 0 && name.length > 3) {
    const k = 1 + random(name.length - 2);
    name = [name.slice(0, k) + name.slice(k + 1), name.slice(0, k) + "e" + name.slice(k),
      name.slice(0, k) + name[k + 1] + name[k] + name.slice(k + 2)][random(3)];
  }
  for (let n = 1; n <= name.length; n++) session.push(name.slice(0, n));
}

for (const q of [...session, ...rows.map(([name]) => name)]) {
  const expected = implementations["original JS"](q);
  assert.equal(implementations["optimized JS"](q), expected, q);
  assert.equal(implementations.WebAssembly(q), expected, q);
}

function time(run, queries) {
  const times = queries.map((q) => {
    const start = performance.now();
    run(q);
    return (performance.now() - start) * 1000;
  }).sort((a, b) => a - b);
  const at = (share) => times[Math.min(times.length - 1, Math.floor(share * times.length))];
  return { mean: times.reduce((a, b) => a + b, 0) / times.length, p50: at(0.5), p95: at(0.95), p99: at(0.99) };
}
/** The median time of one query, measured in batches. */
function one(run, q) {
  const batches = Array.from({ length: 40 }, () => {
    const start = performance.now();
    for (let i = 0; i < 25; i++) run(q);
    return ((performance.now() - start) * 1000) / 25;
  }).sort((a, b) => a - b);
  return batches[20];
}

// Warm up every implementation on every query before measuring.
for (let i = 0; i < 2; i++) for (const run of Object.values(implementations)) for (const q of session) run(q);

console.log(`Node ${process.versions.node} (V8 ${process.versions.v8.split("-")[0]}), ${cpus()[0].model}, microseconds per keystroke\n`);
const names = Object.keys(implementations);
console.log(`${"query".padEnd(18)}${names.map((n) => n.padStart(14)).join("")}`);
for (const q of ["a", "char", "charizard", "vulpix alola", "zard", "gyrados", "rayquazza", "chraizard", "pikachoo", "mega gardevior", "xqzzzzz"]) {
  console.log(`${JSON.stringify(q).padEnd(18)}${names.map((n) => one(implementations[n], q).toFixed(1).padStart(14)).join("")}`);
}
console.log(`\nA typing session, ${session.length} keystrokes:`);
const stats = names.map((n) => time(implementations[n], session));
for (const [label, key] of [["mean", "mean"], ["median", "p50"], ["95th percentile", "p95"], ["99th percentile", "p99"]]) {
  console.log(`${label.padEnd(18)}${stats.map((s) => s[key].toFixed(1).padStart(14)).join("")}`);
}
