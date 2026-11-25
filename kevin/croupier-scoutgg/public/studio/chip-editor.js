// The table's own chips in the Table Studio (Kevin 20 Nov: "chips måste gå att redigera"), shared by the blackjack and the
// roulette studio. 3–7 different whole amounts inside the limit's range; each chip is shown in 3D (/chip3d.js paints every
// [data-chip3d]). The server checks the same rule (server/studio-tables.mjs chipsOf, server/roulette-tables.mjs).
// mount({ chips(), preset(), range() -> [lo, hi], set(list|null) }) -> { refresh() }; set(null) = the preset's own chips.
window.ChipEditor = function mount({ chips, preset, range, set }) {
  const $ = (s) => document.querySelector(s);
  const money = (n) => "$" + Number(n).toLocaleString("en-US");
  const MIN = 3, MAX = 7;
  const err = (m) => { $("#ceErr").textContent = m; };
  const own = () => chips().join() !== preset().join();
  const apply = (list) => {
    const [lo, hi] = range();
    const v = [...new Set(list.map(Number).filter((n) => Number.isInteger(n) && n >= lo && n <= hi))].sort((a, b) => a - b);
    err(""); set(v.join() === preset().join() ? null : v);
  };
  const badAmount = () => { const [lo, hi] = range(); err(`A chip is a whole amount from ${money(lo)} to ${money(hi)}.`); };
  const ok = (n) => { const [lo, hi] = range(); return Number.isInteger(n) && n >= lo && n <= hi; };

  function refresh() {
    const row = $("#ceRow"); if (!row) return;
    const [lo, hi] = range(), list = chips();
    $("#ceHint").textContent = `${MIN}–${MAX} amounts · ${money(lo)} – ${money(hi)}${own() ? " · your own" : ""}`;
    $("#ceReset").hidden = !own();
    const key = list.join() + "|" + lo + "-" + hi;
    if (row.dataset.key === key) return;
    row.dataset.key = key; row.innerHTML = "";
    list.forEach((v, i) => {
      const c = document.createElement("div"); c.className = "ce-chip";
      c.innerHTML = `<span class="chip3d-tile" data-chip3d="${v}"></span><input type="number" inputmode="numeric" step="1" value="${v}" aria-label="Chip ${i + 1}"><button type="button" class="ce-x" aria-label="Remove chip">×</button>`;
      const inp = c.querySelector("input"), tile = c.querySelector(".chip3d-tile");
      inp.oninput = () => { const n = Number(inp.value); if (ok(n)) tile.dataset.chip3d = n; };   // the 3D chip follows while typing
      inp.onchange = () => {
        const n = Number(inp.value);
        if (!ok(n)) { badAmount(); inp.value = v; tile.dataset.chip3d = v; return; }
        if (n !== v && list.includes(n)) { err("That chip is already on the table."); inp.value = v; tile.dataset.chip3d = v; return; }
        apply(list.map((x) => (x === v ? n : x)));
      };
      c.querySelector(".ce-x").onclick = () => { if (list.length <= MIN) return err(`A table needs at least ${MIN} chips.`); apply(list.filter((x) => x !== v)); };
      row.append(c);
    });
  }
  $("#ceAddForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const list = chips(), n = Number($("#ceIn").value);
    if (!ok(n)) return badAmount();
    if (list.includes(n)) return err("That chip is already on the table.");
    if (list.length >= MAX) return err(`At most ${MAX} chips.`);
    $("#ceIn").value = ""; apply([...list, n]);
  });
  $("#ceReset")?.addEventListener("click", () => { err(""); set(null); });
  refresh();
  return { refresh };
};

// the editor's markup, for a studio page that has a place for it
window.ChipEditor.html = `<div class="chip-editor" id="chipEditor" aria-label="Table chips">
<div class="ce-h"><span class="ce-t">Chips</span><span class="ce-hint" id="ceHint"></span><button type="button" class="ce-reset" id="ceReset">Reset</button></div>
<div class="ce-row" id="ceRow"></div>
<form class="ce-add" id="ceAddForm"><input id="ceIn" type="number" inputmode="numeric" min="1" step="1" placeholder="Add a chip, e.g. 75" aria-label="New chip amount"><button type="submit">Add</button></form>
<p class="ce-err" id="ceErr" role="status"></p></div>`;
