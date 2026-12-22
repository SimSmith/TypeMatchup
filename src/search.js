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
 * matches keep Pokédex order. If none match, the query is taken as misspelled,
 * and the names closest to it are returned.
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
  const found = best(list, rank);
  return found.length ? found : best(list, (p) => misspelling(q, p));
}

/** The entries with a rank of 0 or more, lowest first, otherwise in list order. */
function best(list, rank) {
  return list.map((p) => [rank(p), p])
    .filter(([r]) => r >= 0)
    .sort((a, b) => a[0] - b[0])
    .map(([, p]) => p);
}

// Short words allow no typos, or nearly anything would match them.
const typosAllowed = (word) => (word.length < 4 ? 0 : word.length < 7 ? 1 : 2);

/**
 * How badly the query words are misspelled for this Pokémon (lower is closer),
 * or -1 if some word is too far from every word of the name.
 */
function misspelling(q, p) {
  let total = 0;
  for (const part of q) {
    // The run-together name (for "mrmimr") only counts if no single word is
    // close: otherwise a typo could borrow letters from the next word.
    const score = closest(part, p.words) ?? closest(part, [p.joined]);
    if (score === undefined) return -1;
    total += score;
  }
  return total;
}

/** The score of the word closest to what was typed, if any is close enough. */
function closest(typed, candidates) {
  let score;
  for (const word of candidates) {
    const { prefix, whole } = distances(typed, word);
    // Typos count first; a whole word then beats the start of a longer one.
    if (prefix <= typosAllowed(typed)) score = Math.min(score ?? Infinity, prefix * 100 + whole);
  }
  return score;
}

/**
 * Edits (insert, delete, replace, or swap two neighbours) that turn `typed`
 * into the whole of `word`, and into its closest prefix, for half-typed names.
 */
export function distances(typed, word) {
  let before = [];
  let row = Array.from({ length: word.length + 1 }, (_, j) => j);
  for (let i = 1; i <= typed.length; i++) {
    const next = [i];
    for (let j = 1; j <= word.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (typed[i - 1] === word[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) {
        next[j] = Math.min(next[j], before[j - 2] + 1);
      }
    }
    before = row;
    row = next;
  }
  return { whole: row[word.length], prefix: Math.min(...row) };
}
