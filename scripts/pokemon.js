// The search data, pokemon.json: every Pokémon and variant with its types, from
// the Pokémon Showdown dex (MIT) as packaged by @pkmn/dex. It is generated on
// every build, so updating the Pokémon is a version bump of that dependency.
import { Dex } from "@pkmn/dex";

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
