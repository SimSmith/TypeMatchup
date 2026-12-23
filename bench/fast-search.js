// The original search (reference/search.js) rewritten to be as fast as I could
// make it in plain JavaScript, so that the benchmark compares WebAssembly with
// good JavaScript and not only with simple JavaScript. It does what the module
// does: bit-parallel edit distance (Hyyrö), typed arrays for the names, no
// per-entry allocations, and results grouped by rank instead of sorted.
import { words } from "../reference/search.js";
import { TYPES } from "../reference/types.js";
import { optionsHTML as referenceHTML } from "../reference/view.js";

export { words };

// Each type's badge, made once (the original computes its text colour each time).
const BADGES = Object.fromEntries(TYPES.map((type) =>
  [type, referenceHTML([{ name: "", types: [type] }], 0).match(/<span class="badge"[^]*?<\/span>/)[0]]));

/** reference/view.js's optionsHTML, with the badges ready made. */
export function optionsHTML(matches, active) {
  let html = "";
  for (let i = 0; i < matches.length; i++) {
    const { name, types } = matches[i];
    html += `<li role="option" id="option-${i}" data-i="${i}" aria-selected="${i === active}"><span class="name">${name}</span>`
      + BADGES[types[0]] + (types.length > 1 ? BADGES[types[1]] : "") + "</li>";
  }
  return html;
}

const ALIASES = { gmax: "gigantamax" };
const WORD_BITS = 32; // names' words are at most 28 letters

export function index(rows) {
  const entries = rows.map(([name, ...types]) => {
    const w = words(name);
    const joined = w.join("");
    return { name, types, words: w, joined, slug: w.join("-"), codes: w.map(bytes), joinedCodes: bytes(joined) };
  });
  return entries;
}

function bytes(word) {
  const out = new Uint8Array(word.length);
  for (let i = 0; i < word.length; i++) out[i] = word.charCodeAt(i);
  return out;
}

export function search(list, query) {
  const q = words(query);
  for (let i = 0; i < q.length; i++) q[i] = ALIASES[q[i]] ?? q[i];
  if (!q.length) return [];
  const joined = q.join("");
  const ranks = [[], [], [], []];
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const at = p.joined.indexOf(joined);
    if (at === 0) ranks[p.joined.length === joined.length ? 0 : 1].push(p);
    else if (startsWords(q, p.words)) ranks[2].push(p);
    else if (at > 0) ranks[3].push(p);
  }
  const found = ranks[0].concat(ranks[1], ranks[2], ranks[3]);
  return found.length ? found : misspelled(list, q);
}

function startsWords(q, ws) {
  outer: for (let i = 0; i < q.length; i++) {
    for (let j = 0; j < ws.length; j++) if (ws[j].startsWith(q[i])) continue outer;
    return false;
  }
  return true;
}

// PEQ[c] has bit i set if letter i of the typed word is c (letters and digits).
const PEQ = new Int32Array(128);

/** prefix * 100 + whole, or -1 if the word is more than `allowed` edits away. */
function score(m, word, allowed) {
  const n = word.length;
  if (m - n > allowed) return -1;
  let vp = -1, vn = 0, d0 = 0, pmPrev = 0, distance = m, prefix = m;
  const last = 1 << (m - 1);
  for (let j = 0; j < n; j++) {
    const pm = PEQ[word[j]];
    const tr = ((~d0 & pm) << 1) & pmPrev;
    d0 = ((((pm & vp) + vp) | 0) ^ vp) | pm | vn | tr;
    let hp = vn | ~(d0 | vp);
    const hn = d0 & vp;
    if (hp & last) distance++;
    else if (hn & last) distance--;
    hp = (hp << 1) | 1;
    vp = (hn << 1) | ~(d0 | hp);
    vn = hp & d0;
    pmPrev = pm;
    if (distance < prefix) prefix = distance;
  }
  return prefix <= allowed ? prefix * 100 + distance : -1;
}

const typosAllowed = (length) => (length < 4 ? 0 : length < 7 ? 1 : 2);

function misspelled(list, q) {
  const totals = new Int32Array(list.length); // -1 once some word is too far
  for (const part of q) {
    const m = part.length, allowed = typosAllowed(m);
    if (m > WORD_BITS - 1) return []; // longer than any word by more than two
    for (let i = 0; i < m; i++) PEQ[part.charCodeAt(i)] |= 1 << i;
    for (let k = 0; k < list.length; k++) {
      if (totals[k] < 0) continue;
      const p = list[k];
      let best = -1;
      for (let w = 0; w < p.codes.length; w++) {
        const s = score(m, p.codes[w], allowed);
        if (s >= 0 && (best < 0 || s < best)) best = s;
      }
      if (best < 0) best = score(m, p.joinedCodes, allowed);
      totals[k] = best < 0 ? -1 : totals[k] + best;
    }
    for (let i = 0; i < m; i++) PEQ[part.charCodeAt(i)] = 0;
  }
  // Closest first; equal totals keep Pokédex order.
  const found = [];
  for (let k = 0; k < list.length; k++) if (totals[k] >= 0) found.push(k);
  found.sort((a, b) => totals[a] - totals[b] || a - b);
  return found.map((k) => list[k]);
}
