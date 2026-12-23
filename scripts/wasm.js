// Reads src/app.hex, the hand-authored WebAssembly module. The bytes are already
// all there: this only turns the hex text into binary, as `zero pack` does
// (test/wasm.test.js checks that the two agree, and verifies the module).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const source = fileURLToPath(new URL("../src/app.hex", import.meta.url));

/** Each line is `offset: bytes ; comment`, the offset optional. */
export function decodeHex(text) {
  const bytes = [];
  for (const [i, line] of text.split("\n").entries()) {
    let code = line.split(";", 1)[0];
    const ruler = code.match(/^\s*([0-9a-f]+):/);
    if (ruler) {
      if (parseInt(ruler[1], 16) !== bytes.length) throw new Error(`app.hex:${i + 1}: offset ${ruler[1]} does not match the bytes above`);
      code = code.slice(ruler[0].length);
    }
    for (const token of code.split(/\s+/).filter(Boolean)) {
      if (!/^([0-9a-f]{2})+$/.test(token)) throw new Error(`app.hex:${i + 1}: "${token}" is not hex`);
      for (let k = 0; k < token.length; k += 2) bytes.push(parseInt(token.slice(k, k + 2), 16));
    }
  }
  return Buffer.from(bytes);
}

export const moduleBytes = () => decodeHex(readFileSync(source, "utf8"));

// The module's memory map, as in src/shim.js.
const IN = 0x1000, OUT = 0x8000, DATA = 0x10000;

/** Instantiates the module and wraps its exports the way src/shim.js drives them. */
export async function instantiate(bytes = moduleBytes()) {
  const { instance } = await WebAssembly.instantiate(bytes);
  const w = instance.exports;
  const memory = new Uint8Array(w.memory.buffer);
  const encoder = new TextEncoder(), decoder = new TextDecoder();
  const put = (text) => encoder.encodeInto(text, memory.subarray(IN, IN + 1023)).written;
  const read = (length) => decoder.decode(memory.subarray(OUT, OUT + length));
  return {
    exports: w,
    memory,
    view: (i) => read(w.view(i)),
    /** The name for the search box, or null while a query is open. */
    name: () => {
      const length = w.view(7);
      return length < 0 ? null : read(length);
    },
    route: (hash) => w.route(put(hash)),
    act: (action) => w.act(put(action)),
    query: (text) => w.query(!text ? 0 : text.trim() ? put(text.normalize("NFD")) : -1),
    load(pack) {
      const bytes = Buffer.from(pack);
      memory.set(bytes, DATA);
      w.data(bytes.length);
    },
  };
}
