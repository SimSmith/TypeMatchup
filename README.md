# Type Matchup

A small web app to check Pokémon type effectiveness (Gen 6+ chart, 18 types). The app is **WebAssembly written by hand, one instruction at a time**, with [zerolang](https://github.com/vercel-labs/zerolang): no source language, compiler or assembler. It has no runtime dependencies. The whole app is a single `index.html` that arrives in the first network round trip; the Pokémon search data follows in one more file.

- **Search** – find any Pokémon or variant (Mega, regional, Gigantamax and other forms) to get its types and matchups. Words can come in any order (`vulpix alola`), and accents and punctuation don't matter (`mrmime`, `flabebe`). If nothing matches, small typos are forgiven (`gyrados`).
- **Defending** – pick one or two types for the defending Pokémon and see every attacking type grouped by damage multiplier (×4, ×2, ×1, ×½, ×¼, ×0).
- **Attacking** – pick one or two move types and see how they hit each type. With two types, the best multiplier is shown (coverage), with a "via" note for which type gets it.
- The URL updates as you pick (e.g. `/#defending/water+flying`), so results can be shared or bookmarked. After a search it also names the Pokémon (`/#defending/fire+dragon/mega-charizard-x`).

## WebAssembly instead of JavaScript

`src/app.hex` is the app: reading and writing the URL hash, the selection, the markup of every section, the Pokémon search with its ranking and typo forgiveness, and keyboard navigation. WebAssembly can't touch the page, so `src/shim.js` (about 130 lines of code) passes it the hash, keystrokes and clicks, puts the markup it returns into the DOM and fetches the data. The module imports nothing.

The original JavaScript app is kept unchanged in `reference/`. `npm test` compares the two for every selection, thousands of URL hashes and button presses, and more than 4,000 search queries, and `bench/e2e.js` drives both pages in Chromium with random clicks and keys, comparing everything on screen after each step.

### Does it beat JavaScript?

**At searching, yes, once the search was rebuilt around SIMD, which JavaScript doesn't have. At loading, it ties. In size, it loses.** The first version of the module, without SIMD, was slower than the optimized JavaScript on correctly spelled names.

The original search is written for clarity, not speed, so beating it says little about WebAssembly. The benchmarks therefore include a third version: the original app with its search rewritten in the fastest JavaScript I could write, using the same bit-parallel edit distance (`bench/fast-search.js`). All three give identical markup.

A keystroke, from query to results markup, in Node 22 (`node bench/search.js`, µs):

| query | original JS | optimized JS | WebAssembly |
| --- | ---: | ---: | ---: |
| `char` | 76 | 30 | 13 |
| `charizard` | 60 | 20 | 11 |
| `vulpix alola` | 56 | 24 | 10 |
| `gyrados` (needs typo forgiveness) | 4290 | 267 | 32 |
| `rayquazza` (misspelled) | 4950 | 196 | 32 |
| typing session, mean | 730 | 80 | 30 |
| typing session, 95th percentile | 4280 | 293 | 61 |

In Chromium at 4× CPU slowdown, on the built pages (`node bench/browser.js`, medians of 15 fresh loads):

| | original JS | optimized JS | WebAssembly |
| --- | ---: | ---: | ---: |
| `index.html` transferred (brotli 4) | 6.9 KB | 7.3 KB | 10.1 KB |
| first paint, 1.6 Mbit/s | 224 ms | 244 ms | 224 ms |
| shared link's selection shown | 246 ms | 250 ms | 255 ms |
| search data loaded | 440 ms | 434 ms | 435 ms |
| first keystroke | 19 ms | 15 ms | 13 ms |
| median keystroke | 4.2 ms | 4.1 ms | 2.9 ms |
| 95th percentile keystroke | 24 ms | 9.6 ms | 8.0 ms |
| 59 keystrokes, total script time | 495 ms | 302 ms | 236 ms |
| JS heap afterwards | 1.3 MB | 1.8 MB | 0.7 MB, plus 0.4 MB of wasm memory |

- **Search alone** (Node) is up to 3× faster than the optimized JavaScript on correctly typed names, and 4–8× on misspelled ones (60–170× the original). Prefix matching looks for a word's first letter at 16 positions at once and compares 16 bytes at once. The typo search scores 8 words at once in `i16x8` lanes, looking up letters with `i8x16.swizzle`.
- **In the browser the lead over optimized JavaScript shrinks to 1.2–1.4×.** About half of a keystroke there is the browser laying out the results, which costs the same whatever wrote the markup.
- **Indexing the list** takes 0.15 ms against 0.7 ms (1.2 ms optimized), even though the module also lays the names out for SIMD. Rendering a selection's matchups takes 6.5 µs against 22 µs (9 µs once the original caches its colours), all far too fast to notice.
- **The page is about 45% bigger** (8.8 KB against 6.0 KB at the best brotli quality), mostly the module as hex. It still fits the first round trip.
- **The other cost isn't in the tables.** Every instruction and length in the module is written by hand. Changing it is far slower than changing JavaScript.

SIMD needs Chrome 91, Firefox 89 or Safari 16.4 at least. The build already targeted newer versions of Chrome and Firefox and the same Safari, but an older browser that could run the JavaScript app gets only the prerendered picker from this one.

## Run locally

```sh
npm install     # dev dependencies only: esbuild and the Pokémon data
npm run dev     # http://localhost:3000, rebuilt on every reload (PORT to override)
npm test        # the module against reference/, its verification (with zero), search, the page budget and IW10
npm run build   # writes dist/ and enforces the first-load budget
```

The browser checks need Playwright, which is not a dependency (`npm i --no-save playwright`):

```sh
node bench/reference.js          # the JavaScript pages, into dist-reference/ and dist-optimized/
node bench/e2e.js [steps] [seed] # same screen as reference after every random step
node bench/browser.js [runs]     # load, typing and memory
node bench/search.js             # search alone, in Node
```

## Changing the module

`src/app.hex` is bytes as hex, each line annotated with its offset and instruction. Changes are made by editing those bytes, as zerolang intends; nothing in this repository generates them. Each function body starts with its length (a 5-byte LEB128 number), and so does each section, so update them with the code. The header comment describes the memory layout.

Install the `zero` CLI (v0.15.0, from [its releases](https://github.com/vercel-labs/zerolang/releases); check the download against `CHECKSUMS.txt`) on your `PATH`, or point `ZERO` at it, and `npm test` also checks that:

- every comment matches its bytes (`zero lint`);
- the module is valid (`zero validate-wasm`);
- every loop terminates and every memory access stays in bounds (`zero verify-wasm-leaf`, profile `zerolang-wasm32-browser-v1`).

`zero fmt --target wasm32-core --file src/app.hex` rewrites the offsets after an edit. The build needs none of this: `scripts/wasm.js` only turns the hex into binary.

## Performance budget

The page must fit in TCP's initial congestion window (IW10): 10 segments × 1460 B, minus 600 B for headers and TLS/HTTP framing. That leaves **14,000 B for `index.html`**. Vercel compresses responses on the fly and does not document the level, so `npm run build` and `npm test` fail if the page is larger at any brotli quality or gzip level.

The build inlines everything the app needs into `index.html`: the minified CSS, one minified script (the shim, with the module as hex, which compresses better than base64), and the SVG favicon as a `data:` URL. It is 8.8 KB at the best brotli quality and 12.1 KB at the worst (brotli 0); the build prints the exact sizes. The manifest, PNG icons and `favicon.ico` stay separate files: nothing on the page waits for them, and browsers use them only to install the app, add it to a home screen, or show a tab icon where SVG favicons are unsupported.

The build also prerenders the opening view (empty slots, hint and the 18-type picker) by instantiating the module and asking it for those sections. The first paint is complete without waiting for the script. The app writes a section only when its markup changes, so opening the page without a selection changes nothing in the DOM. The script is a classic inline `<script>` at the end of `<body>`, which compiles the module synchronously, so a shared link like `/#defending/water+flying` renders its selection as soon as the page has arrived.

`pokemon.txt` is the exception, because it can't fit: it is 8.3 KB at best and 10.6 KB at worst, on top of the page. The script fetches it after the page has arrived, so the first paint and the type picker never wait for it. A search typed before it arrives shows "Loading Pokémon…", and a failed load is retried at the next keystroke.

On a throttled phone profile (4× CPU slowdown, 1.6 Mbit/s, 150 ms round trips), an earlier version served as four files (`index.html`, `styles.css`, `app.js`, then `types.js`) took three round trips. They painted at about 385 ms with an empty picker, which filled in at about 540 ms. One request paints the finished page at about 235 ms.

`test/iw10.test.js` is the regression test for the first round trip itself. It serves the built page the way Vercel does: HTTP/2 over TLS 1.3, with the response headers Vercel sent for this page, compressed at each encoding's worst level. A proxy counts the bytes the server puts on the TCP connection for that response. The test fails if they exceed 14,600 B, or if headers and framing take more than the 600 B the budget leaves for them. A pre-shared key gives a real TLS connection without a certificate, so the test needs no network. Today the response is at most 12.4 KB on the wire, about 300 B of it headers and framing.

To keep the budget, add markup and CSS sparingly; the build prints all sizes.

## Pokémon data

`scripts/pokemon.js` generates `pokemon.txt` on every build from [`@pkmn/dex`](https://github.com/pkmn/ps), which packages the [Pokémon Showdown](https://github.com/smogon/pokemon-showdown) dex (both MIT). No data file is committed, and the app never calls a third-party service. It holds a name and one or two types for every official Pokémon and variant, including ones that exist only in some games, as compact text the module reads directly (the format is described in `scripts/pokemon.js`). Fan-made entries are left out. The script also turns Showdown's names (`Tauros-Paldea-Blaze`) into the familiar ones (`Paldean Tauros (Blaze)`).

To pick up new Pokémon or forms:

```sh
npm install --save-dev --save-exact @pkmn/dex@latest
npm test
```

## Structure

| File | Purpose |
| --- | --- |
| `src/app.hex` | The app: hand-written WebAssembly |
| `src/shim.js` | The only JavaScript: events and DOM updates around the module, and fetching the data |
| `src/index.html`, `src/styles.css` | Page shell (with placeholders the build fills) and styling |
| `scripts/wasm.js` | Reads `src/app.hex` and drives the module in Node, for the build and the tests |
| `scripts/page.js` | Page assembly: inlining, prerendering, size measurement and the budget |
| `scripts/pokemon.js` | Generates `pokemon.txt` from the dex |
| `scripts/build.js`, `scripts/dev.js` | Production build to `dist/` and the local dev server |
| `reference/` | The original JavaScript app, the module's oracle in tests and benchmarks |
| `bench/` | Browser parity check, benchmarks, and the optimized JavaScript search they compare with |
| `icons/`, `favicon.ico`, `site.webmanifest` | Browser and home-screen icons, with editable SVG sources |
| `test/` | `node --test` checks: the module against `reference/` and its verification, the data, the built page and its size on the wire (`iw10.test.js`) |

## App icon

The icon shows the super-effective cycle **Water → Fire → Grass → Water**.
There are two SVG sources with the same artwork:

| Source | Used for |
| --- | --- |
| `icons/icon.svg` | Browser favicon (scalable, inlined into `index.html` by the build) and the manifest's `any` icons. A rounded tile with the artwork filling most of it, so it stays legible at tab size. |
| `icons/icon-maskable.svg` | The manifest's `maskable` icons and the 180 px Apple touch icon. A full-bleed square with the artwork inside the central 80% safe circle; the OS applies its own shape. |

`favicon.ico` (16/32/48 px) at the site root is the fallback for browsers and
tools that don't use the SVG.

If you edit the artwork, change it in both SVGs. Then install Inkscape and
ImageMagick and run `scripts/generate-icons.sh`. Commit the exported PNGs and ICO
with the SVGs. This is a development-only step: the deployment build inlines
`icons/icon.svg` itself and copies the exported files as they are.

## Deploy to Vercel

Import the repository in Vercel with the framework preset **Other**. The included `vercel.json` runs `npm ci` and `npm run build` and serves `dist/`, so a page over budget fails the deployment. Every push deploys automatically. `dist/` holds `index.html` (the whole app), `pokemon.txt`, the manifest and the icons it links.
