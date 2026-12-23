import { test } from "node:test";
import assert from "node:assert/strict";
import { displayName, pokemonList } from "../scripts/pokemon.js";
import { index, search, words } from "../reference/search.js";
import { TYPES } from "../reference/types.js";

const rows = pokemonList();
const list = index(rows);
const types = (name) => list.find((p) => p.name === name)?.types.join("/");
const names = (query, limit) => search(list, query).slice(0, limit).map((p) => p.name);

test("form names are the ones players know", () => {
  assert.equal(displayName("Charizard", "Mega-X"), "Mega Charizard X");
  assert.equal(displayName("Meowstic", "F-Mega"), "Mega Meowstic (Female)");
  assert.equal(displayName("Tauros", "Paldea-Blaze"), "Paldean Tauros (Blaze)");
  assert.equal(displayName("Urshifu", "Rapid-Strike-Gmax"), "Gigantamax Urshifu (Rapid Strike)");
  assert.equal(displayName("Groudon", "Primal"), "Primal Groudon");
  assert.equal(displayName("Pikachu", "Alola"), "Pikachu (Alola)", "a cap, not a regional form");
});

test("the data has every Pokémon and variant, with valid types", () => {
  assert.ok(rows.length >= 1400, `only ${rows.length} rows`);
  for (const [name, ...t] of rows) {
    assert.ok(t.length === 1 || t.length === 2, name);
    for (const type of t) assert.ok(TYPES.includes(type), `${name} has type ${type}`);
    // Names are written into markup as they are.
    assert.doesNotMatch(name, /[<>&"]/);
  }
  assert.equal(types("Bulbasaur"), "Grass/Poison");
  assert.equal(types("Pecharunt"), "Poison/Ghost");
  assert.equal(types("Mega Charizard X"), "Fire/Dragon");
  assert.equal(types("Alolan Vulpix"), "Ice");
  assert.equal(types("Galarian Weezing"), "Poison/Fairy");
  assert.equal(types("Hisuian Zoroark"), "Normal/Ghost");
  assert.equal(types("Rotom (Wash)"), "Electric/Water");
  assert.equal(types("MissingNo."), undefined, "fan-made Pokémon are left out");
});

test("every Pokémon has its own link slug", () => {
  const seen = new Map();
  for (const { name, slug } of list) {
    assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, name);
    assert.ok(!seen.has(slug), `${name} and ${seen.get(slug)} share the slug ${slug}`);
    seen.set(slug, name);
  }
});

test("the best match comes first, and variants follow their Pokémon", () => {
  assert.deepEqual(names("charizard"), ["Charizard", "Mega Charizard X", "Mega Charizard Y", "Gigantamax Charizard"]);
  assert.deepEqual(names("mew", 2), ["Mew", "Mewtwo"]);
  assert.deepEqual(names("zard", 1), ["Charizard"]);
});

test("search ignores case, word order, accents and punctuation", () => {
  assert.equal(names("VULPIX alola")[0], "Alolan Vulpix");
  assert.equal(names("charizard x")[0], "Mega Charizard X");
  assert.equal(names("gmax pika")[0], "Gigantamax Pikachu");
  assert.equal(names("flabebe")[0], "Flabébé");
  assert.equal(names("mrmime")[0], "Mr. Mime");
  assert.equal(names("farfetchd")[0], "Farfetch’d");
  assert.equal(names("type null")[0], "Type: Null");
  assert.equal(names("nidoran f")[0], "Nidoran♀");
  assert.deepEqual(words("Kommo-o"), ["kommo", "o"]);
});

test("a misspelled name still finds the Pokémon", () => {
  assert.equal(names("gyrados")[0], "Gyarados");
  assert.equal(names("rayquazza")[0], "Rayquaza");
  assert.equal(names("pikachoo")[0], "Pikachu");
  assert.equal(names("bulbsaur")[0], "Bulbasaur");
  assert.equal(names("chraizard")[0], "Charizard", "swapped letters are one typo");
  assert.equal(names("mega gardevior")[0], "Mega Gardevoir");
  assert.equal(names("garchmp")[0], "Garchomp");
});

test("typos are only forgiven when nothing matches as typed", () => {
  assert.deepEqual(names("mew"), search(list, "mew").map((p) => p.name));
  assert.ok(search(list, "mew").every((p) => p.joined.includes("mew")));
  assert.deepEqual(names("xqz"), []);
});

test("nothing matches an empty or unknown query", () => {
  assert.deepEqual(names(""), []);
  assert.deepEqual(names(" - "), []);
  assert.deepEqual(names("agumon"), []);
});
