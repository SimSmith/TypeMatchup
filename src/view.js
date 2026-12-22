// Markup for each section, as pure functions of the app state. The app renders
// with these in the browser, and the build uses them to prerender the opening
// view into index.html, so the first paint is complete before any script runs.
import {
  TYPES, COLORS, defendingMatchups, attackingMatchups, groupByMultiplier,
} from "./types.js";

/** The state the page opens in, and the one the build prerenders. */
// `pokemon` is the slug of the searched Pokémon whose types are selected, or "".
export const initialState = Object.freeze({ selected: Object.freeze([]), mode: "defending", pokemon: "" });

function textColorFor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.3 ? "#15171c" : "#ffffff";
}

/** Inline custom properties that colour an element in a type's colours. */
const typeStyle = (type) => `--tc:${COLORS[type]};--fg:${textColorFor(COLORS[type])}`;

const multClass = (m) => `m-${String(m).replace(".", "_")}`;

function formatMult(m) {
  if (m === 0.5) return "½";
  if (m === 0.25) return "¼";
  return String(m);
}

const LABELS = {
  4: "Super effective",
  2: "Super effective",
  1: "Normal",
  0.5: "Not very effective",
  0.25: "Not very effective",
  0: "No effect",
};

export function slotsHTML(selected) {
  return [0, 1].map((i) => {
    const t = selected[i];
    if (!t) return `<span class="slot empty">${i === 0 ? "Pick a type" : "+ second type"}</span>`;
    return `<button class="slot" data-remove="${t}" style="${typeStyle(t)}" aria-label="Remove ${t}">${t}<span aria-hidden="true">×</span></button>`;
  }).join("");
}

export function pickerHTML(selected) {
  return TYPES.map((t) => {
    const on = selected.includes(t);
    return `<button class="type-btn${on ? " on" : ""}${selected.length && !on ? " dim" : ""}" data-type="${t}" aria-pressed="${on}" style="${typeStyle(t)}">${t}</button>`;
  }).join("");
}

/** Plain text (not markup) for the line above the picker. */
export function hintText({ mode }) {
  // Keep the hint unchanged as types are toggled so the picker never shifts.
  return mode === "defending"
    ? "Pick up to two defending types."
    : "Pick up to two move types.";
}

export function matchupsHTML({ selected, mode }) {
  if (!selected.length) return "";
  const rows = mode === "defending" ? defendingMatchups(selected) : attackingMatchups(selected);
  const showBy = mode === "attacking" && selected.length === 2;
  return groupByMultiplier(rows).map(({ multiplier, items }) =>
    `<div class="group ${multClass(multiplier)}"><h2><span>${LABELS[multiplier]}</span><span class="x">×${formatMult(multiplier)}</span><span class="count">${items.length}</span></h2><div class="grid">${
      items.map(({ type, by }) => {
        const sub = showBy && by.length === 1 ? `<small>via ${by[0]}</small>` : "";
        return `<div class="cell" style="${typeStyle(type)}">${type}${sub}</div>`;
      }).join("")
    }</div></div>`).join("");
}

/** The search results, with the option at `active` highlighted. */
export function optionsHTML(matches, active) {
  return matches.map(({ name, types }, i) =>
    `<li role="option" id="option-${i}" data-i="${i}" aria-selected="${i === active}"><span class="name">${name}</span>${
      types.map((t) => `<span class="badge" style="${typeStyle(t)}">${t}</span>`).join("")
    }</li>`).join("");
}

/** Markup for the sections that depend on the state, keyed by element id. */
export function sections(state) {
  return { slots: slotsHTML(state.selected), picker: pickerHTML(state.selected), matchups: matchupsHTML(state) };
}
