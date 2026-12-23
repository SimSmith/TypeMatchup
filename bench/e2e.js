// Behaviour parity in a real browser: serves the WebAssembly page (dist/) and
// the original JavaScript page (dist-reference/), does the same random things
// to both and compares everything visible after every step.
//
//   npm run build && node bench/reference.js && node bench/e2e.js [steps] [seed]
//
// Needs Playwright (not a dependency of this project: npm i --no-save playwright).
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { pokemonList, TYPES } from "../scripts/pokemon.js";
import { serve } from "./serve.js";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = fileURLToPath(new URL("..", import.meta.url));
const steps = Number(process.argv[2] ?? 1500);
let seed = Number(process.argv[3] ?? 1);
const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
const pick = (items) => items[random(items.length)];

const names = pokemonList().map(([name]) => name);
const letters = "abcdefghijklmnopqrstuvwxyz";
function query() {
  let q = pick(names).toLowerCase();
  if (random(3) === 0) q = q.slice(0, 1 + random(q.length));
  if (random(4) === 0) q = q.split(" ").reverse().join(" ");
  for (let k = random(4) === 0 ? 1 + random(2) : 0; k > 0 && q.length > 1; k--) {
    const i = random(q.length - 1);
    q = pick([q.slice(0, i) + q.slice(i + 1), q.slice(0, i) + pick(letters) + q.slice(i),
      q.slice(0, i) + q[i + 1] + q[i] + q.slice(i + 2), q.slice(0, i) + pick(letters) + q.slice(i + 1)]);
  }
  return random(12) === 0 ? pick(["gmax ", "  ", "é", "♀", "’", ".", "x", "q q", "zzzz", "-"]) + q : q;
}

const snapshot = () => {
  const $ = (id) => document.getElementById(id);
  const search = $("search");
  return {
    slots: $("slots").innerHTML, picker: $("picker").innerHTML, matchups: $("matchups").innerHTML,
    hint: $("hint").textContent, clear: $("clear").hidden,
    modes: [...document.querySelectorAll("[data-mode]")].map((b) => b.getAttribute("aria-checked")).join(),
    value: search.value, selection: `${search.selectionStart}-${search.selectionEnd}`,
    options: $("options").innerHTML, optionsHidden: $("options").hidden, scrollTop: $("options").scrollTop,
    expanded: search.getAttribute("aria-expanded"), active: search.getAttribute("aria-activedescendant"),
    status: $("search-status").textContent, hash: location.hash, scrolled: scrollY,
    focus: document.activeElement.id || document.activeElement.tagName,
  };
};

function action() {
  const type = pick(TYPES).toLowerCase(), other = pick(TYPES);
  const slug = pick(names).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const hash = pick([`#defending/${type}`, `#attacking/${type}+${other}`, `#chart/attacking/${type}`, `#chart/${type}`,
    `#/defending/${other}+${type}+fire`, "#attacking", `#defending//${slug}`, `#defending/${type}/${slug}`,
    "#defending/fire+dragon/mega-charizard-x", "#defending/dragon+fire/mega-charizard-x", "#attacking/water/pikachu",
    "#nonsense/water", `#${type}+${type}`, "", "#defending/ICE+fairy//x"]);
  const roll = random(100);
  // Open results can cover a button. A forced click then lands on what is on
  // top, as a tap there would.
  const press = (selector) => (p) => p.click(selector, { force: true });
  if (roll < 12) return ["click type", press(`#picker [data-type="${other}"]`)];
  if (roll < 15) return ["click slot", async (p) => { if (await p.$("#slots button")) await press("#slots button >> nth=0")(p); }];
  if (roll < 19) return ["click mode", press(`[data-mode="${pick(["defending", "attacking"])}"]`)];
  if (roll < 22) return ["click clear", async (p) => { if (await p.isVisible("#clear")) await press("#clear")(p); }];
  if (roll < 32) return ["focus", (p) => p.click("#search")];
  if (roll < 52) return ["type", ((q, focus) => async (p) => { if (focus) await p.focus("#search"); await p.keyboard.type(q); })(query().slice(0, 1 + random(14)), random(3) > 0)];
  if (roll < 56) return ["select all + type", ((q) => async (p) => { await p.click("#search"); await p.keyboard.press("Control+a"); await p.keyboard.type(q); })(query())];
  if (roll < 62) return ["backspace", ((n) => async (p) => { for (let i = 0; i < n; i++) await p.keyboard.press("Backspace"); })(1 + random(6))];
  if (roll < 75) return ["key", ((k) => (p) => p.keyboard.press(k))(pick(["ArrowDown", "ArrowDown", "ArrowUp", "Enter", "Escape", "Tab", "End"]))];
  if (roll < 82) return ["click option", ((i) => async (p) => {
    const count = await p.$$eval("#options li", (li) => li.length);
    if (count && await p.isVisible("#options")) await p.click(`#option-${i % count}`);
  })(random(50))];
  if (roll < 87) return ["click heading", (p) => p.click("h1")];
  // Wait for hashchange, which is queued, before anything else happens.
  if (roll < 96) return [`hash ${hash}`, (p) => p.evaluate((h) => { location.hash = h; return new Promise((r) => setTimeout(r)); }, hash)];
  // A fresh load: leave the page first, so this isn't a hash change on it.
  return [`load ${hash}`, async (p) => { const url = p.url().replace(/#.*/, ""); await p.goto("about:blank"); await p.goto(url + hash); await p.waitForLoadState("networkidle"); }];
}

// Keys like End animate scrolling; a click during the animation would miss.
const browser = await chromium.launch({ args: ["--disable-smooth-scrolling"] });
const sites = await Promise.all([serve(`${root}dist-reference`), serve(`${root}dist`)]);
const errors = [];
const pages = await Promise.all(sites.map(async ({ url }, i) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => errors.push(`${i ? "wasm" : "js"}: ${error.message}`));
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  return page;
}));

const history = [];
let compared = 0, optionsSeen = 0, typoSeen = 0;
for (let step = 0; step <= steps; step++) {
  const [a, b] = await Promise.all(pages.map((p) => p.evaluate(snapshot)));
  try {
    assert.deepEqual(b, a);
  } catch (error) {
    const differing = Object.fromEntries(Object.keys(a).filter((k) => a[k] !== b[k])
      .map((k) => [k, { js: String(a[k]).slice(0, 160), wasm: String(b[k]).slice(0, 160) }]));
    console.log(`difference after step ${step} (seed ${process.argv[3] ?? 1}):`, history.slice(-6), differing);
    process.exit(1);
  }
  compared++;
  if (!a.optionsHidden) optionsSeen++;
  if (!a.optionsHidden && a.value && !a.options.toLowerCase().includes(a.value.trim().toLowerCase().split(" ")[0])) typoSeen++;
  if (step === steps) break;
  const [label, act] = action();
  history.push(label);
  // One page at a time: keyboard and focus events go to the page being driven.
  for (const page of pages) { await page.bringToFront(); await act(page); }
}

// Loading and failure states, with the data delayed, refused, then allowed.
for (const [i, page] of pages.entries()) {
  const data = `**/pokemon.${i ? "txt" : "json"}`;
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  let attempts = 0;
  await page.route(data, async (route) => { attempts++; if (attempts === 1) { await gate; return route.abort(); } return route.continue(); });
  await page.goto("about:blank");
  await page.goto(sites[i].url + "#attacking/fire");
  page.states = [];
  await page.click("#search");
  await page.keyboard.type("pika");
  page.states.push(await page.evaluate(snapshot));
  release();
  await page.waitForFunction(() => document.getElementById("search-status").textContent.startsWith("Couldn"));
  page.states.push(await page.evaluate(snapshot));
  await page.keyboard.type("c");
  await page.waitForSelector("#options li");
  page.states.push(await page.evaluate(snapshot));
}
assert.deepEqual(pages[1].states, pages[0].states);
assert.match(pages[1].states[0].status, /^Loading/);
assert.match(pages[1].states[1].status, /^Couldn/);
assert.ok(!pages[1].states[2].optionsHidden);

const expected = errors.filter((e) => !/pokemon\.(txt|json)|Failed to fetch/.test(e));
assert.deepEqual(expected, [], "page errors");
console.log(`identical after ${compared} states (${optionsSeen} with results open, ${typoSeen} of them forgiving typos),`
  + " and in the loading, failure and retry states");
await browser.close();
sites.forEach((s) => s.close());
