// The WebAssembly module (src/app.hex) against the original JavaScript app in
// reference/: the same markup, hash and search results for the same input.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pokemonList, pokemonPack, TYPES as PACK_TYPES } from "../scripts/pokemon.js";
import { instantiate } from "../scripts/wasm.js";
import { TYPES } from "../reference/types.js";
import { sections, hintText, optionsHTML } from "../reference/view.js";
import { index, search } from "../reference/search.js";

const list = index(pokemonList());
const pack = pokemonPack();
const MAX_OPTIONS = 50;

// A small seeded generator, so a failure can be reproduced.
let seed = 1;
const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
const any = (items) => items[random(items.length)];

/** How reference/app.js reads and writes the URL hash. */
function fromHash(hash, mode = "defending") {
  const parts = hash.replace(/^#\/?/, "").split("/");
  if (parts[0] === "chart") parts.shift();
  if (parts[0] === "attacking" || parts[0] === "defending") mode = parts.shift();
  const [types = "", pokemon = ""] = parts;
  const picked = types.split("+").map((t) => TYPES.find((x) => x.toLowerCase() === t.toLowerCase())).filter(Boolean);
  return { mode, selected: [...new Set(picked)].slice(0, 2), pokemon };
}
const toHash = ({ mode, selected, pokemon }) =>
  [`#${mode}`, selected.map((t) => t.toLowerCase()).join("+"), pokemon].join("/").replace(/\/+$/, "");

/** Everything the page shows apart from the search. */
function same(app, state, message) {
  const expected = sections(state);
  assert.equal(app.view(0), expected.slots, message);
  assert.equal(app.view(1), expected.picker, message);
  assert.equal(app.view(2), expected.matchups, message);
  assert.equal(app.view(3), hintText(state), message);
  assert.equal(app.view(4), toHash(state), message);
  assert.equal(app.exports.selected.value, state.selected.length, message);
  assert.equal(app.exports.mode.value, state.mode === "attacking" ? 1 : 0, message);
}

test("the module numbers the types as the type chart does", () => {
  assert.deepEqual(PACK_TYPES, TYPES);
});

test("every selection of types renders exactly as before, in both modes", async () => {
  const app = await instantiate();
  const pairs = [[], ...TYPES.map((a) => [a]), ...TYPES.flatMap((a) => TYPES.filter((b) => b !== a).map((b) => [a, b]))];
  for (const mode of ["defending", "attacking"]) {
    for (const selected of pairs) {
      const state = { mode, selected, pokemon: "" };
      app.route(toHash(state));
      same(app, state, toHash(state));
    }
  }
});

test("links are read as before", async () => {
  const app = await instantiate();
  const segments = ["", "chart", "attacking", "defending", "nonsense", "fire", "FIRE+water", "fire+fire", "fire+water+grass",
    "grass++ice", "+", "dragon+x+fairy", "mega-charizard-x", "a b", "%20"];
  let mode = "defending";
  for (let i = 0; i < 3000; i++) {
    const parts = Array.from({ length: random(5) }, () => any(segments));
    const hash = any(["", "#", "#/", "##"]) + parts.join("/");
    app.route(hash);
    const state = fromHash(hash, mode);
    mode = state.mode; // kept when a link has none
    same(app, state, JSON.stringify(hash));
  }
});

test("buttons change the selection as before", async () => {
  const app = await instantiate();
  let state = { mode: "defending", selected: [], pokemon: "" };
  app.route("#defending/fire+dragon/mega-charizard-x"); // the first change drops the Pokémon
  state = fromHash("#defending/fire+dragon/mega-charizard-x");
  for (let i = 0; i < 3000; i++) {
    const action = random(8) === 0 ? any(["clear", "attacking", "defending"]) : any(TYPES);
    app.act(action);
    if (action === "clear") state = { ...state, selected: [], pokemon: "" };
    else if (action === "attacking" || action === "defending") state = { ...state, mode: action };
    else {
      const selected = [...state.selected], at = selected.indexOf(action);
      if (at >= 0) selected.splice(at, 1);
      else if (selected.length < 2) selected.push(action);
      else selected[1] = action;
      state = { ...state, selected, pokemon: "" };
    }
    same(app, state, `after ${action}`);
  }
});

/** Names, parts of names and misspellings of them, and some noise. */
function queries(count) {
  const letters = "abcdefghijklmnopqrstuvwxyz";
  const noise = ["gmax ", "gigantamax ", "é", "♀", "♂", "’", ".", ":", "%", "-", "x", " ", "q q", "zzzz", "0", "π", "ａ", "İ", "K"];
  return Array.from({ length: count }, () => {
    let q = any(list).name;
    if (random(2)) q = q.toLowerCase();
    if (random(3) === 0) q = q.slice(0, 1 + random(q.length));
    if (random(5) === 0) q = q.slice(random(q.length));
    if (random(4) === 0) q = q.split(" ").reverse().join(" ");
    for (let k = random(3) === 0 ? 1 + random(3) : 0; k > 0 && q.length > 1; k--) {
      const i = random(q.length - 1);
      q = any([q.slice(0, i) + q.slice(i + 1), q.slice(0, i) + any(letters) + q.slice(i),
        q.slice(0, i) + q[i + 1] + q[i] + q.slice(i + 2), q.slice(0, i) + any(letters) + q.slice(i + 1)]);
    }
    return random(10) === 0 ? any(noise) + q + (random(2) ? any(noise) : "") : q;
  });
}

test("search finds and ranks the same Pokémon", async () => {
  const app = await instantiate();
  app.load(pack);
  const cases = ["", " ", " - ", "a", "e", "mega", "gmax", "mr mime", "type null", "nidoran f", "nidoran♀", "Flabébé",
    "farfetch'd", "agumon", "xqz", "pikachu pikachu", "a a a a a a a a a a a a a a a a a a a a", "x".repeat(70),
    "char ".repeat(30), ...list.map((p) => p.name), ...queries(2000),
    // Run-together names with a typo or two: long query words, which the module
    // scores differently past 16 letters, and names matched only when joined.
    ...list.filter((p) => p.words.length > 1).flatMap((p) => {
      const j = p.joined, k = 1 + random(j.length - 2);
      return [j.slice(0, k) + j.slice(k + 1), j.slice(0, k) + j[k + 1] + j[k] + j.slice(k + 2) + "q"];
    })];
  let typos = 0;
  for (const q of cases) {
    app.query(q);
    const matches = search(list, q).slice(0, MAX_OPTIONS);
    const message = JSON.stringify(q);
    assert.equal(app.view(5), optionsHTML(matches, 0), message);
    assert.equal(app.exports.matches.value, matches.length, message);
    assert.equal(app.view(6), q.trim() && !matches.length ? "No Pokémon found." : "", message);
    if (matches.length && !matches[0].joined.includes(q.toLowerCase().replace(/[^a-z0-9]/g, ""))) typos++;
  }
  assert.ok(typos > 100, `only ${typos} of the queries needed typo forgiveness`);
});

test("arrows move through the results, Enter or a click picks one", async () => {
  const app = await instantiate();
  app.load(pack);
  const [KEY_ESCAPE, KEY_DOWN, KEY_UP, KEY_ENTER] = [0, 1, 2, 3];
  for (const q of ["char", "mega", "pikachoo", "rotom", "zard"]) {
    const matches = search(list, q).slice(0, MAX_OPTIONS);
    app.query(q);
    let active = 0;
    for (let i = 0; i < 60; i++) {
      const key = any([KEY_DOWN, KEY_UP]);
      assert.equal(app.exports.key(key), 2);
      active = (active + (key === KEY_DOWN ? 1 : matches.length - 1)) % matches.length;
      assert.equal(app.exports.active.value, active);
      assert.equal(app.view(5), optionsHTML(matches, active));
    }
    assert.equal(app.exports.key(-1), 0, "other keys are left to the page");
    assert.equal(app.name(), null, "what is typed stays while the results are open");
    if (random(2)) assert.equal(app.exports.key(KEY_ENTER), 3);
    else app.exports.pick(active);
    app.exports.close(); // as the shim's blur() does
    const { name, types, slug } = matches[active];
    const state = { mode: "defending", selected: types, pokemon: slug };
    assert.equal(app.name(), name);
    same(app, state, name);
    assert.equal(app.view(5), "", "picking closes the results");
    assert.equal(app.exports.key(KEY_ENTER), 0, "no results, nothing to pick");
    assert.equal(app.exports.key(KEY_ESCAPE), 1);
  }
});

test("a link's Pokémon is named only if it has the link's types", async () => {
  const app = await instantiate();
  app.route("#defending/dragon+fire/mega-charizard-x");
  assert.equal(app.name(), "", "unknown until the list arrives");
  assert.equal(app.view(4), "#defending/dragon+fire/mega-charizard-x", "and kept until then");
  app.load(pack);
  assert.equal(app.name(), "Mega Charizard X");
  assert.equal(app.view(4), "#defending/dragon+fire/mega-charizard-x");
  for (const hash of ["#defending/fire/mega-charizard-x", "#defending/fire+flying/charizar", "#attacking/water/nobody"]) {
    app.route(hash);
    assert.equal(app.name(), "", hash);
    assert.equal(app.view(4), toHash({ ...fromHash(hash), pokemon: "" }), hash);
  }
});

test("a search before the list arrives says so, and runs when it does", async () => {
  const app = await instantiate();
  app.exports.data(0);
  app.query("pika");
  assert.equal(app.view(6), "Loading Pokémon…");
  assert.equal(app.view(5), "");
  app.exports.data(-1);
  assert.equal(app.view(6), "Couldn’t load the Pokémon list. Type again to retry.");
  app.exports.data(0);
  app.load(pack);
  assert.equal(app.view(6), "");
  assert.equal(app.view(5), optionsHTML(search(list, "pika").slice(0, MAX_OPTIONS), 0));
});
