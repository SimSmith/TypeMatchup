// The page's only JavaScript. The app itself is the WebAssembly module in
// src/app.hex: this hands it text (the URL hash, what is typed, which button
// was pressed), puts the markup it returns into the DOM and fetches its data.
// The build inlines the module here as hex.

/* global __WASM_HEX__ */
const hex = __WASM_HEX__;
const bytes = new Uint8Array(hex.length / 2);
for (let i = 0; i < bytes.length; i++) {
  const high = hex.charCodeAt(2 * i), low = hex.charCodeAt(2 * i + 1); // 0-9a-f
  bytes[i] = ((high & 15) + (high >> 6) * 9) * 16 + (low & 15) + (low >> 6) * 9;
}

// The module's memory map, and the order of its keys and sections.
const IN = 0x1000, OUT = 0x8000, DATA = 0x10000;
const KEYS = ["Escape", "ArrowDown", "ArrowUp", "Enter"];

const $ = (id) => document.getElementById(id);
const els = {
  slots: $("slots"), clear: $("clear"), picker: $("picker"), hint: $("hint"),
  matchups: $("matchups"), search: $("search"), options: $("options"), status: $("search-status"),
};

function start(w) {
  const memory = new Uint8Array(w.memory.buffer);
  const encoder = new TextEncoder(), decoder = new TextDecoder();
  const put = (text) => encoder.encodeInto(text, memory.subarray(IN, IN + 1023)).written;
  const read = (length) => decoder.decode(memory.subarray(OUT, OUT + length));
  // 0 slots, 1 picker, 2 matchups, 3 hint, 4 URL hash, 5 search results, 6 status
  const view = (i) => read(w.view(i));

  const sections = [els.slots, els.picker, els.matchups];
  // index.html is prerendered from the module's opening state, so these match
  // the page and opening it without a selection writes nothing to the DOM.
  const shown = sections.map((_, i) => view(i));

  let loading = null;
  // Fetched after the first paint, so it costs the page's first load nothing.
  function load() {
    loading ||= (w.data(0), fetch("/pokemon.txt")
      .then((response) => {
        if (!response.ok) throw new Error(`pokemon.txt: ${response.status}`);
        return response.arrayBuffer();
      })
      .then((pack) => {
        memory.set(new Uint8Array(pack), DATA);
        w.data(pack.byteLength);
        render();
        showOptions();
      })
      .catch((error) => {
        console.error(error);
        loading = null; // the next keystroke tries again
        w.data(-1);
        showOptions();
      }));
  }

  function showOptions() {
    els.options.innerHTML = view(5);
    const count = w.matches.value;
    els.options.hidden = !count;
    els.search.setAttribute("aria-expanded", String(count > 0));
    if (count) els.search.setAttribute("aria-activedescendant", `option-${w.active.value}`);
    else els.search.removeAttribute("aria-activedescendant");
    els.status.textContent = view(6);
  }

  // The search box names the Pokémon whose types are selected. View 7 also
  // drops a link's slug that doesn't have the link's types, and is -1 while a
  // query is open, so that what is being typed isn't overwritten.
  function showName() {
    const length = w.view(7);
    if (length < 0) return;
    els.search.value = read(length);
    // Still focused (after Escape, say): keep it selected, so typing replaces it.
    if (document.activeElement === els.search) els.search.select();
  }

  function render() {
    const mode = w.mode.value ? "attacking" : "defending";
    document.querySelectorAll("[data-mode]").forEach((b) =>
      b.setAttribute("aria-checked", String(b.dataset.mode === mode)));
    els.clear.hidden = !w.selected.value;
    const hint = view(3);
    if (els.hint.textContent !== hint) els.hint.textContent = hint;
    sections.forEach((element, i) => {
      const html = view(i);
      if (shown[i] !== html) element.innerHTML = shown[i] = html;
    });
    showName();
    writeHash();
  }

  const readHash = () => w.route(put(location.hash));
  const writeHash = () => history.replaceState(null, "", view(4));

  els.search.addEventListener("focus", () => {
    load();
    els.search.select(); // so typing replaces the current name
  });
  els.search.addEventListener("blur", () => {
    w.close();
    showOptions();
    showName();
  });
  els.search.addEventListener("input", () => {
    const text = els.search.value;
    // 0: emptied; -1: only spaces. NFD splits accents off, as the module expects.
    w.query(!text ? 0 : text.trim() ? put(text.normalize("NFD")) : -1);
    if (!text) writeHash();
    load();
    showOptions();
    els.options.scrollTop = 0;
  });
  els.search.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    const changed = w.key(KEYS.indexOf(e.key)); // 0 nothing, 1 closed, 2 moved, 3 picked
    if (!changed) return;
    e.preventDefault(); // a search input would empty itself on Escape
    if (changed === 3) {
      els.search.blur(); // closes the results, and a phone's keyboard
      render();
      return;
    }
    showOptions();
    if (changed === 1) showName();
    else els.options.children[w.active.value].scrollIntoView({ block: "nearest" });
  });
  // Pressing on a result must not blur the box, which would close the results.
  els.options.addEventListener("mousedown", (e) => e.preventDefault());
  els.options.addEventListener("click", (e) => {
    const option = e.target.closest("[data-i]");
    if (!option) return;
    w.pick(Number(option.dataset.i));
    els.search.blur();
    render();
  });

  document.addEventListener("click", (e) => {
    const button = e.target.closest("button");
    // A type to add or remove, a mode, or "clear".
    const action = button && (button.dataset.type || button.dataset.remove || button.dataset.mode || button.id);
    if (!action) return;
    w.act(put(action));
    render();
  });
  window.addEventListener("hashchange", () => {
    readHash();
    render();
  });

  readHash();
  render();
  load();
}

// Compiled synchronously, so a shared link's selection renders as soon as the
// page has arrived. A browser that refuses that on the main thread compiles later.
let instance;
try {
  instance = new WebAssembly.Instance(new WebAssembly.Module(bytes));
} catch {
  WebAssembly.instantiate(bytes).then((result) => start(result.instance.exports));
}
if (instance) start(instance.exports);
