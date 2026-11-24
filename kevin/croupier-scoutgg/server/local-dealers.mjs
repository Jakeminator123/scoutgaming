// Kevin 29 Oct ("still images, we need the idle ones"): the server reads the dealers' idle lists from public/dealers.js,
// which adds a local-only dealer (Adebayor) only when globalThis.LOCAL_DEALERS names him. Set that here, from the env,
// before dealers.js is imported, or the server lays no idle chain under his lines and he speaks on the still.
import { loadEnv } from './env.mjs';
loadEnv();
globalThis.LOCAL_DEALERS = (process.env.LOCAL_DEALERS ?? '').split(',').map(s => s.trim()).filter(Boolean);
// and which of his idle takes are built (v2/meta.json picks), so dealers.js lists only clips that exist
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
try {
  const m = JSON.parse(readFileSync(fileURLToPath(new URL('../public/media/dealers/adebayor/v2/meta.json', import.meta.url)), 'utf8'));
  globalThis.LOCAL_DEALERS_IDLES = Object.keys(m.picks ?? {}).filter(t => !/^(pos|hole|flip)/.test(t));
} catch { globalThis.LOCAL_DEALERS_IDLES = null; }

// Kevin 22 Nov ("hon har fastnat"): the dealers built live in Klippstudio (build-bank-dealer.py: Skorpion Betsson, Betsson-dam)
// need their idle lists on the server too, or it lays no wait under the player's turn and they stand as a still until he
// acts. The same facts /local-dealers.js sends the page: each one's current build folder, landing frames, card tracks and
// the idle takes that build has. The server reads them once at its start; the page asks again on every load.
const LIVE_IDLES = ["andas", "andasb", "djupandetag", "blickvanster", "blickhoger", "blickhogerb", "huvud", "huvudb", "fingrar", "handflator", "handknack", "handknapp", "handbjud", "handgnid"];
export function liveDealers(ids, publicDir) {
  const live = {};
  for (const id of ids ?? []) {
    try {
      const base = path.join(publicDir, "media", "dealers", id), cur = JSON.parse(readFileSync(path.join(base, "current.json"), "utf8"));
      // a test server may play another build of a dealer than the one current.json names (LOCAL_BUILD_<id>=<folder>): a new
      // build is looked at there before it is switched on for the table Kevin plays at (24 Nov, the regenerated deal takes)
      const forced = process.env[`LOCAL_BUILD_${id}`]; if (forced) { cur.dir = forced; cur.v = `${cur.v ?? 0}-${forced.slice(-6)}`; }
      const dir = path.join(base, cur.dir), m = JSON.parse(readFileSync(path.join(dir, "meta.json"), "utf8"));
      let tracks = null; try { tracks = JSON.parse(readFileSync(path.join(dir, "tracks.json"), "utf8")); } catch {}   // dealt-card tracks (build-bank-dealer.py)
      // Kevin 23 Nov (the new Skorpion, filmed from higher up at a table of his own): a build may carry his own table picture
      // (plate.png: the game's rooms hold a table shot from a low camera, his body ended 90 px above their rail) and takes
      // that end or start at rest on film (meta restEnd, restStart, as Paow's hole card and turn), which the page must know
      let plate = false; try { statSync(path.join(dir, "plate.png")); plate = true; } catch {}
      // and the same table widened for the desktop table (plate-wide.jpg, laid out as rooms-wide/ is: desk.css)
      let wide = false; try { statSync(path.join(dir, "plate-wide.jpg")); wide = plate; } catch {}
      // Kevin 23 Nov ("with customazations options i added more backgrounds"): his table in LAYERS (table/: the felt's light,
      // what lies on it, and a wall per room; ny-dealer-bilder/script/live_table.py), so the page can put it together in the
      // room and the felt colour chosen for the table (public/own-table.js). table.json names the rooms and each one's own felt.
      let table = null;
      try {
        const t = JSON.parse(readFileSync(path.join(dir, "table", "table.json"), "utf8"));
        const rooms = (t.rooms ?? []).filter(r => /^[a-z0-9]{1,24}$/.test(r?.id ?? "") && /^#[0-9a-f]{6}$/i.test(r?.felt ?? "")).map(r => ({ id: r.id, name: String(r.name ?? r.id).slice(0, 40), felt: r.felt.toLowerCase() }));
        if (plate && rooms.length && Number.isFinite(t.railTop) && Number.isFinite(t.wideTop)) table = { railTop: t.railTop, wideTop: t.wideTop, rooms };
        // the layers' sizes, and his own desktop frame (public/desk-mode.js setFrame) and phone drop, when the table says so
        const pair = v => Array.isArray(v) && v.length === 2 && v.every(n => Number.isInteger(n) && n > 0 && n < 8000) ? v : null;
        if (table && pair(t.frame)) table.frame = t.frame;
        if (table && pair(t.wide)) table.wide = t.wide;
        const dk = t.desk;
        if (table && dk && [dk.k, dk.row0, dk.wideRows, dk.wideY].every(Number.isFinite)) table.desk = { k: dk.k, row0: dk.row0, wideRows: dk.wideRows, wideY: dk.wideY };
        if (table && Number.isFinite(t.phoneDrop) && t.phoneDrop > 0 && t.phoneDrop < 600) table.phoneDrop = t.phoneDrop;
        // his shadows on the felt through the key (public/dealer-layer.js shade): the felt's first row, its green there and at the frame's foot, strength
        if (table && Array.isArray(t.shade) && t.shade.length === 4 && t.shade.every(Number.isFinite) && t.shade[3] >= 0 && t.shade[3] <= 1) table.shade = t.shade;
      } catch {}
      // Kevin 23 Nov ("we need paows iddle clips as well"): a build may carry Paow's set of resting clips under her names (meta
      // sets: vanta = pieces of a second while a player decides, lugn = calm with the head still, huvud = a tilt, a nod, a
      // glance; each [name, frames]). Only the ones whose files are there.
      let sets = null;
      if (m.sets && typeof m.sets === "object") {
        const has = k => { try { statSync(path.join(dir, k + ".mp4")); return true; } catch { return false; } };
        const list = v => (Array.isArray(v) ? v : []).filter(e => Array.isArray(e) && /^[a-z]+[0-9]+$/.test(e[0] ?? "") && Number.isInteger(e[1]) && e[1] > 0 && e[1] < 120 && has(e[0])).map(e => [e[0], e[1]]);
        const s = { vanta: list(m.sets.vanta), lugn: list(m.sets.lugn), huvud: list(m.sets.huvud) };
        if (s.vanta.length || s.lugn.length || s.huvud.length) sets = s;
      }
      // Kevin 24 Nov ("really a opensource tool made for this"): the build keyed by CorridorKey (script/ck_key.py) in ck/: the
      // page plays it only when ck/ready.json says CorridorKey made it and ck/ holds every clip of the build and the rest still.
      // (CK_ALLOW_FAKE=1, a test server only: also the numpy stand-in ck_key.py --fake writes.)
      let ck = false;
      try {
        const r = JSON.parse(readFileSync(path.join(dir, "ck", "ready.json"), "utf8"));
        const here = n => { try { return statSync(path.join(dir, "ck", n)).size > 0; } catch { return false; } };
        const clips = readdirSync(dir).filter(f => f.endsWith(".mp4"));
        ck = (r.source === "corridorkey" || (r.source === "fake" && process.env.CK_ALLOW_FAKE === "1")) && clips.length > 0 && clips.every(here) && here("vila.png");
      } catch {}
      // Kevin 24 Nov 09:30 ("she dosent talk i hear"): the dealer's own table calls in his own voice (repliker/<lang>/<id>.mp4, the
      // sound alone in repliker-ljud/<lang>/<id>.m4a; ny-dealer-bilder/script/live_calls.py). The languages holding both, and a
      // version from their folders' newest change, so the page plays his calls as it does Paow's (public/dealers.js lines).
      const holds = (d, ext) => { try { return readdirSync(d).some(f => f.endsWith(ext)); } catch { return false; } };
      let lines = null;
      try {
        const rd = path.join(base, "repliker"), ld = path.join(base, "repliker-ljud");
        const langs = readdirSync(rd).filter(l => /^[a-z]{2}$/.test(l) && holds(path.join(rd, l), ".mp4") && holds(path.join(ld, l), ".m4a")).sort();
        if (langs.length) lines = { langs, v: Math.floor(Math.max(...langs.flatMap(l => [statSync(path.join(rd, l)).mtimeMs, statSync(path.join(ld, l)).mtimeMs])) / 1000) };
      } catch {}
      live[id] = { dir: cur.dir, v: cur.v, land: m.land ?? {}, tracks, empty: !(cur.chosen ?? []).length, plate, wide, ...(table ? { table } : {}), ...(sets ? { sets } : {}), ...(ck ? { ck: true } : {}), ...(lines ? { lines: lines.langs, linesV: lines.v } : {}), in: m.in ?? 39, restStart: m.restStart ?? [], restEnd: m.restEnd ?? [],
        // meta "drop": resting takes the build has but that do not play (Kevin 24 Nov on Skorpion Live: "hes breathing very heavy":
        // his andas, andasb and djupandetag breathe a whole breath in 1.6 s; the files stay, for the lips and to bring them back)
        idles: LIVE_IDLES.filter(k => !(Array.isArray(m.drop) && m.drop.includes(k))).filter(k => { try { statSync(path.join(dir, k + ".mp4")); return true; } catch { return false; } }) };
    } catch {}
  }
  return live;
}
globalThis.LOCAL_LIVE = liveDealers(globalThis.LOCAL_DEALERS, fileURLToPath(new URL('../public', import.meta.url)));
