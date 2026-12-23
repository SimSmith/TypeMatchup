// The search data, pokemon.txt: every Pokémon and variant with its types, from
// the Pokémon Showdown dex (MIT) as packaged by @pkmn/dex. It is generated on
// every build, so updating the Pokémon is a version bump of that dependency.
import { Dex } from "@pkmn/dex";

/** The types in the order the module (src/app.hex) numbers them. */
export const TYPES = [
  "Normal", "Fire", "Water", "Electric", "Grass", "Ice",
  "Fighting", "Poison", "Ground", "Flying", "Psychic", "Bug",
  "Rock", "Ghost", "Dragon", "Dark", "Steel", "Fairy",
];

const REGIONS = { Alola: "Alolan", Galar: "Galarian", Hisui: "Hisuian", Paldea: "Paldean" };
const SPECIES = { "Nidoran-F": "Nidoran♀", "Nidoran-M": "Nidoran♂" };

/** The name players know a form by: ("Tauros", "Paldea-Blaze") → "Paldean Tauros (Blaze)". */
export function displayName(species, forme) {
  const parts = forme ? forme.split(/-(?=[A-Z])/) : [];
  const take = (word) => {
    const i = parts.indexOf(word);
    if (i >= 0) parts.splice(i, 1);
    return i >= 0;
  };
  let name = SPECIES[species] ?? species;
  if (take("Mega")) name = ["Mega", name, ...["X", "Y", "Z"].filter(take)].join(" ");
  else if (take("Gmax")) name = `Gigantamax ${name}`;
  else if (take("Primal")) name = `Primal ${name}`;
  // Pikachu's "Alola" is a cap, not a regional form.
  else if (species !== "Pikachu") {
    const region = Object.keys(REGIONS).find(take);
    if (region) name = `${REGIONS[region]} ${name}`;
  }
  const rest = parts.map((p) => (p === "F" ? "Female" : p === "M" ? "Male" : p)).join(" ");
  return rest ? `${name} (${rest})` : name;
}

/** [name, type] or [name, type, type] per Pokémon, in National Pokédex order. */
export function pokemonList() {
  return Dex.species.all()
    // Leave out the fan-made ones. Everything official stays, in any game.
    .filter((s) => s.isNonstandard !== "CAP" && s.isNonstandard !== "Custom")
    // The dex spells "é" as two code points; NFC joins them.
    .map((s) => [displayName(s.baseSpecies, s.forme).normalize("NFC"), ...s.types]);
}

export const pokemonJSON = () => JSON.stringify(pokemonList());

// The module's memory map gives the pack 64 KiB and room for 4096 entries.
const PACK_BYTES = 0x10000, PACK_ENTRIES = 4096;

/**
 * pokemon.txt, the list as the module reads it, per Pokémon: a letter per type
 * from "A" ("S" for no second type), the name's length in bytes as a
 * character from " ", then the name. Printable text, so hosts compress it.
 */
export function pokemonPack() {
  const letter = (type) => {
    const i = type === undefined ? TYPES.length : TYPES.indexOf(type);
    if (i < 0) throw new Error(`Unknown type ${type}`);
    return String.fromCharCode(65 + i);
  };
  const rows = pokemonList();
  const pack = rows.map(([name, first, second]) => {
    const length = Buffer.byteLength(name);
    if (length > 63) throw new Error(`${name} is too long for the pack`);
    return letter(first) + letter(second) + String.fromCharCode(32 + length) + name;
  }).join("");
  if (rows.length > PACK_ENTRIES || Buffer.byteLength(pack) > PACK_BYTES) {
    throw new Error(`The Pokémon list (${rows.length} entries) no longer fits the module's memory map.`);
  }
  return pack;
}
