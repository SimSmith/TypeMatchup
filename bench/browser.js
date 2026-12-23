// What the pages cost a visitor, in Chromium at 4× CPU slowdown (about a
// mid-range phone): the WebAssembly page, the original JavaScript page, and the
// original with its search rewritten as fast as I could (fast-search.js).
//
//   npm run build && node bench/reference.js && node bench/browser.js [runs]
//
// Needs Playwright (not a dependency of this project: npm i --no-save playwright).
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { serve } from "./serve.js";
import { instantiate } from "../scripts/wasm.js";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = fileURLToPath(new URL("..", import.meta.url));
const runs = Number(process.argv[2] ?? 15);
const pages = [["original JS", "dist-reference"], ["optimized JS", "dist-optimized"], ["WebAssembly", "dist"]];
const percentile = (values, share) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(share * values.length))];
const median = (values) => percentile(values, 0.5);
// The module's linear memory, which the JavaScript heap figures leave out.
const linearMemory = (await instantiate()).exports.memory.buffer.byteLength;

// Typed one letter at a time, each a keystroke the page handles.
const typed = ["gyrados", "charizard", "mega gardevior", "rayquazza", "vulpix alola", "pikachoo"];

const browser = await chromium.launch();
console.log(`Chromium ${browser.version()}, 4× CPU slowdown, median of ${runs} fresh page loads\n`);

async function open(url, { network = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  if (network) {
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions",
      { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
  }
  return { context, page, cdp, url };
}

/**
 * A shared link on a slow connection. The link's selection is in the page once
 * the inline script has run (DOMContentLoaded). The first paint can come
 * earlier, showing the prerendered empty view, if the page arrives in pieces.
 */
async function load(site) {
  const { context, page } = await open(site.url, { network: true });
  await page.goto(`${site.url}#defending/water+flying`);
  await page.waitForLoadState("networkidle");
  const result = await page.evaluate(() => {
    const [navigation] = performance.getEntriesByType("navigation");
    const paint = performance.getEntriesByName("first-contentful-paint")[0];
    const data = performance.getEntriesByType("resource").find((r) => /pokemon\./.test(r.name));
    return {
      bytes: navigation.encodedBodySize,
      fcp: paint.startTime,
      selection: navigation.domContentLoadedEventStart,
      ready: data.responseEnd,
    };
  });
  await context.close();
  return result;
}

/** Keystrokes on a freshly loaded page, before the engine has warmed up. */
async function keystrokes(site) {
  const { context, page, cdp } = await open(site.url);
  await page.goto(site.url);
  await page.waitForLoadState("networkidle");
  const times = await page.evaluate(async (typed) => {
    if (!crossOriginIsolated) throw new Error("not isolated");
    const input = document.getElementById("search"), options = document.getElementById("options");
    input.focus();
    const times = [];
    for (const word of typed) {
      for (let n = 1; n <= word.length; n++) {
        input.value = word.slice(0, n);
        const start = performance.now();
        input.dispatchEvent(new Event("input"));
        const handled = performance.now();
        options.offsetHeight; // lay the results out, as the next frame would
        times.push({ handled: handled - start, laidOut: performance.now() - start });
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      input.value = "";
      input.dispatchEvent(new Event("input"));
    }
    return times;
  }, typed);
  await cdp.send("HeapProfiler.collectGarbage");
  const heap = await cdp.send("Runtime.getHeapUsage");
  await context.close();
  const handled = times.map((t) => t.handled);
  return {
    first: handled[0],
    median: median(handled),
    p95: percentile(handled, 0.95),
    worst: Math.max(...handled),
    total: handled.reduce((sum, t) => sum + t, 0),
    laidOut: median(times.map((t) => t.laidOut)),
    heap: heap.usedSize,
    keystrokes: times.length,
  };
}

/** `runs` measurements of each page, alternating so that drift hits all alike. */
async function measure(run, options) {
  const sites = await Promise.all(pages.map(([, dir]) => serve(`${root}${dir}`, options)));
  const results = pages.map(() => []);
  for (let i = 0; i < runs; i++) {
    for (let k = 0; k < pages.length; k++) results[(i + k) % pages.length].push(await run(sites[(i + k) % pages.length]));
  }
  sites.forEach((site) => site.close());
  return results.map((list) => Object.fromEntries(Object.keys(list[0]).map((key) => {
    const values = list.map((r) => r[key]);
    return [key, { median: median(values), low: percentile(values, 0.25), high: percentile(values, 0.75) }];
  })));
}

// The median, with the middle half of the runs in brackets when they differ.
function table(title, rows, columns) {
  console.log(title);
  console.log(`${"".padEnd(34)}${pages.map(([name]) => name.padStart(18)).join("")}`);
  for (const [label, key, format] of rows) {
    const cell = ({ median: m, low, high }) => (format(low) === format(high) ? format(m) : `${format(m)} [${format(low).replace(/ .*/, "")}–${format(high).replace(/ .*/, "")}]`);
    console.log(`${label.padEnd(34)}${columns.map((c) => cell(c[key]).padStart(18)).join("")}`);
  }
}

const ms = (v) => `${v.toFixed(v < 10 ? 1 : 0)} ms`;
const kb = (v) => `${(v / 1000).toFixed(v < 100_000 ? 1 : 0)} KB`;

const loads = await measure(load, { compress: true });
table("Opening a shared link (1.6 Mbit/s, 150 ms round trips)", [
  ["index.html transferred (brotli 4)", "bytes", kb],
  ["first contentful paint", "fcp", ms],
  ["link's selection in the page", "selection", ms],
  ["search data loaded", "ready", ms],
], loads);

// Cross-origin isolated, so performance.now() is precise to 5 µs.
const keys = await measure(keystrokes, { headers: { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp" } });
console.log();
table(`Typing on a fresh page (${keys[0].keystrokes.median} keystrokes, ${typed.length} words, some misspelled)`, [
  ["first keystroke", "first", ms],
  ["median keystroke", "median", ms],
  ["95th percentile", "p95", ms],
  ["slowest keystroke", "worst", ms],
  ["total script time", "total", ms],
  ["median, results laid out", "laidOut", ms],
  ["JS heap afterwards", "heap", kb],
], keys);
console.log(`${"wasm linear memory, on top".padEnd(34)}${["0 KB", "0 KB", kb(linearMemory)].map((v) => v.padStart(18)).join("")}`);

await browser.close();
