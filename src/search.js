// Finding Pokémon by name, as pure functions over the rows of pokemon.json.

// What players type for a word the names spell differently.
const ALIASES = { gmax: "gigantamax" };

/** A name as lowercase words without accents or punctuation: "Mr. Mime" → ["mr", "mime"]. */
export function words(name) {
  return name.replace(/♀/g, " f").replace(/♂/g, " m")
    .normalize("NFD").replace(/[\u0300-\u036f'’.:%]/g, "")
    .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/** The searchable list: each row with its words, and a slug for links. */
export function index(rows) {
  return rows.map(([name, ...types]) => {
    const w = words(name);
    return { name, types, words: w, joined: w.join(""), slug: w.join("-") };
  });
}

/**
 * The Pokémon matching the query, best first: the exact name, then names that
 * start with it, then names with a word starting with each query word (in any
 * order, so "vulpix alola" works), then names containing it anywhere. Equal
 * matches keep Pokédex order.
 */
export function search(list, query) {
  const q = words(query).map((w) => ALIASES[w] ?? w);
  if (!q.length) return [];
  const joined = q.join("");
  const rank = (p) => {
    if (p.joined === joined) return 0;
    if (p.joined.startsWith(joined)) return 1;
    if (q.every((part) => p.words.some((w) => w.startsWith(part)))) return 2;
    return p.joined.includes(joined) ? 3 : -1;
  };
  return list.map((p) => [rank(p), p])
    .filter(([r]) => r >= 0)
    .sort((a, b) => a[0] - b[0])
    .map(([, p]) => p);
}
