// Builds the original JavaScript app (reference/) with the same shell and
// styles as the WebAssembly page, to compare against: into dist-reference/ as it
// was, and into dist-optimized/ with its search replaced by fast-search.js.
//
//   node bench/reference.js
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { assemble, assets, bundle } from "../scripts/page.js";
import { pokemonJSON } from "../scripts/pokemon.js";
import { initialState, sections, hintText } from "../reference/view.js";

const root = fileURLToPath(new URL("..", import.meta.url));

const fastSearch = {
  name: "fast-search",
  setup(build) {
    build.onResolve({ filter: /^\.\/search\.js$/ }, () => ({ path: `${root}bench/fast-search.js` }));
    build.onResolve({ filter: /^\.\/view\.js$/ }, () => ({ path: `${root}bench/fast-view.js` }));
  },
};

export async function referencePage({ plugins = [] } = {}) {
  const view = { ...sections(initialState), hint: hintText(initialState) };
  return assemble({ view, script: await bundle("reference/app.js", { plugins }) });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [dir, plugins] of [["dist-reference", []], ["dist-optimized", [fastSearch]]]) {
    const out = `${root}${dir}`;
    const { html } = await referencePage({ plugins });
    await rm(out, { recursive: true, force: true });
    await mkdir(`${out}/icons`, { recursive: true });
    await writeFile(`${out}/index.html`, html);
    await writeFile(`${out}/pokemon.json`, pokemonJSON());
    await Promise.all(assets.map((file) => copyFile(`${root}${file}`, `${out}/${file}`)));
    console.log(`Wrote ${dir}/`);
  }
}
