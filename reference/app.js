import { TYPES } from "./types.js";
import { initialState, sections, hintText, optionsHTML } from "./view.js";
import { index, search } from "./search.js";

const state = { ...initialState, selected: [] };

const $ = (id) => document.getElementById(id);
const els = {
  slots: $("slots"), clear: $("clear"), picker: $("picker"), hint: $("hint"),
  matchups: $("matchups"), search: $("search"), options: $("options"), status: $("search-status"),
};

// The markup each section holds. index.html is prerendered from the initial
// state, so opening the page without a selection writes nothing to the DOM.
const shown = sections(initialState);

// ---------- state <-> URL ----------

function readHash() {
  // Formats: #defending/fire+flying, #attacking/fire, and after a search
  // #defending/fire+dragon/mega-charizard-x. Links from the removed full chart
  // (#chart/attacking/fire, #chart/fire) still work.
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  if (parts[0] === "chart") parts.shift();
  if (parts[0] === "attacking" || parts[0] === "defending") state.mode = parts.shift();
  const [types = "", pokemon = ""] = parts;
  const picked = types
    .split("+")
    .map((t) => TYPES.find((x) => x.toLowerCase() === t.toLowerCase()))
    .filter(Boolean);
  state.selected = [...new Set(picked)].slice(0, 2);
  state.pokemon = pokemon;
}

function writeHash() {
  const types = state.selected.map((t) => t.toLowerCase()).join("+");
  const hash = [`#${state.mode}`, types, state.pokemon].join("/");
  history.replaceState(null, "", hash.replace(/\/+$/, ""));
}

// ---------- search ----------

const MAX_OPTIONS = 50;
let list = null; // the searchable Pokémon, once pokemon.json has arrived
let loading = null;
let query = ""; // what is being searched for; "" when the results are closed
let matches = [];
let active = 0; // the highlighted result

// Fetched after the first paint, so it costs the page's first load nothing.
function loadPokemon() {
  loading ||= fetch("/pokemon.json")
    .then((response) => {
      if (!response.ok) throw new Error(`pokemon.json: ${response.status}`);
      return response.json();
    })
    .then((rows) => {
      list = index(rows);
      render();
      showOptions();
    })
    .catch((error) => {
      console.error(error);
      loading = null; // the next keystroke tries again
      showOptions();
    });
}

function showOptions() {
  matches = list ? search(list, query).slice(0, MAX_OPTIONS) : [];
  els.options.innerHTML = optionsHTML(matches, active);
  els.options.hidden = !matches.length;
  els.search.setAttribute("aria-expanded", String(matches.length > 0));
  if (matches.length) els.search.setAttribute("aria-activedescendant", `option-${active}`);
  else els.search.removeAttribute("aria-activedescendant");

  let status = "";
  if (query.trim() && !matches.length) {
    if (list) status = "No Pokémon found.";
    else status = loading ? "Loading Pokémon…" : "Couldn’t load the Pokémon list. Type again to retry.";
  }
  els.status.textContent = status;
}

// The search box names the Pokémon whose types are selected. A link's slug
// counts only if that Pokémon has the link's types.
function showName() {
  const entry = list?.find((p) => p.slug === state.pokemon);
  const fits = entry && [...entry.types].sort().join() === [...state.selected].sort().join();
  if (list && !fits) state.pokemon = "";
  if (query) return; // don't overwrite what is being typed
  els.search.value = fits ? entry.name : "";
  // Still focused (after Escape, say): keep it selected, so typing replaces it.
  if (document.activeElement === els.search) els.search.select();
}

function closeSearch() {
  query = "";
  showOptions();
  showName();
}

function pick({ types, slug }) {
  state.selected = [...types];
  state.pokemon = slug;
  els.search.blur(); // closes the results, and a phone's keyboard
  render();
}

els.search.addEventListener("focus", () => {
  loadPokemon();
  els.search.select(); // so typing replaces the current name
});
els.search.addEventListener("blur", closeSearch);
els.search.addEventListener("input", () => {
  query = els.search.value;
  active = 0;
  if (!query) { state.pokemon = ""; writeHash(); } // the box was emptied
  loadPokemon();
  showOptions();
  els.options.scrollTop = 0;
});
els.search.addEventListener("keydown", (e) => {
  if (e.isComposing) return;
  if (e.key === "Escape") {
    e.preventDefault(); // a search input would empty itself
    closeSearch();
  } else if (!matches.length) {
    return;
  } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    active = (active + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length;
    showOptions();
    els.options.children[active].scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter") {
    e.preventDefault();
    pick(matches[active]);
  }
});
// Pressing on a result must not blur the box, which would close the results.
els.options.addEventListener("mousedown", (e) => e.preventDefault());
els.options.addEventListener("click", (e) => {
  const option = e.target.closest("[data-i]");
  if (option) pick(matches[option.dataset.i]);
});

// ---------- actions ----------

function toggleType(type) {
  const i = state.selected.indexOf(type);
  if (i >= 0) state.selected.splice(i, 1);
  else if (state.selected.length < 2) state.selected.push(type);
  else state.selected[1] = type; // replace the second pick
  state.pokemon = ""; // the types are no longer the searched Pokémon's
  render();
}

// ---------- render ----------

function render() {
  document.querySelectorAll("[data-mode]").forEach((b) =>
    b.setAttribute("aria-checked", String(b.dataset.mode === state.mode)));
  els.clear.hidden = state.selected.length === 0;

  const hint = hintText(state);
  if (els.hint.textContent !== hint) els.hint.textContent = hint;
  for (const [id, html] of Object.entries(sections(state))) {
    if (shown[id] !== html) els[id].innerHTML = shown[id] = html;
  }
  showName();
  writeHash();
}

// ---------- events ----------

document.addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  if (btn.dataset.type) toggleType(btn.dataset.type);
  else if (btn.dataset.remove) toggleType(btn.dataset.remove);
  else if (btn.dataset.mode) { state.mode = btn.dataset.mode; render(); }
  else if (btn.id === "clear") { state.selected = []; state.pokemon = ""; render(); }
});

window.addEventListener("hashchange", () => { readHash(); render(); });

readHash();
render();
loadPokemon();
