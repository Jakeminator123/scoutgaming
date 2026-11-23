// A dealer at a table of his own, in the room and the felt colour chosen for the table (Kevin 23 Nov 2026: "make sure i can
// see it in the klippstudio ... with customazations options i added more backgrounds", "we need to improve the table").
//
// The game's four rooms are stills that hold Emil's table, shot from a low camera; a dealer filmed from the live-casino
// camera has his own table picture (dealers.js plate). That picture comes in LAYERS (ny-dealer-bilder/script/live_table.py,
// in his build folder's table/), each as large as the page's frame (1080 x 1920) and once more for the desktop table's wide
// picture (2560 x 1440, desk.css):
//   rooms/<id>.jpg, <id>-wide.jpg   the room's wall, from the top down to the rail (railTop / wideTop rows)
//   (table.json desk: his own desktop frame, desk-mode.js setFrame, and which frame rows the wide picture covers)
//   shade.jpg, shade-wide.jpg       the felt's light and grain, MULTIPLIED into the felt's colour from the rail down
//   table.png, table-wide.png       what lies on the felt: the rail, the print, the 3D shoe with its shadow (clear elsewhere)
// Put together here: wall, colour x shade, top layer. The felt is the room's own (rooms[].felt) unless the table has a colour
// chosen (table-style.js writes it to #stage[data-felt-color], as it does for the game's rooms). The results are data:
// URLs: the page's CSP takes pictures from 'self' and data: only (desk-felt.js).
import { ownRoom, chooseOwnRoom } from './dealers.js';

const pictures = new Map();
const picture = src => {
  if (!pictures.has(src)) pictures.set(src, new Promise((ok, no) => { const i = new Image(); i.decoding = 'async'; i.onload = () => ok(i); i.onerror = () => { pictures.delete(src); no(new Error(`no picture ${src}`)); }; i.src = src; }));
  return pictures.get(src);
};

// One picture W x H: the wall down to row `top`, the felt from there, the top layer over everything.
export async function composeTable({ W, H, top, wall, shade, layer, colour }) {
  const [w, s, l] = await Promise.all([picture(wall), picture(shade), picture(layer)]);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.drawImage(w, 0, 0, W, top);
  g.save(); g.beginPath(); g.rect(0, top, W, H - top); g.clip();   // multiply paints its source where the canvas is still clear: keep it to the felt
  g.fillStyle = colour; g.fillRect(0, top, W, H - top);
  g.globalCompositeOperation = 'multiply'; g.drawImage(s, 0, 0, W, H);
  g.restore(); g.globalCompositeOperation = 'source-over';
  g.drawImage(l, 0, 0, W, H);
  return cv.toDataURL('image/jpeg', .92);
}

// The dealer's table kept up to date on the page: `still` is the stage's room picture, `stage` carries the felt colour.
// Returns { room(), setRoom(id) } for the settings' room buttons; null for a dealer without a layered table.
export function ownTable(dealer, { still, stage, desk = () => globalThis.deskMode } = {}) {
  const t = dealer?.ownTable; if (!t?.rooms?.length) return null;
  const html = document.documentElement; html.dataset.ownTable = dealer.id;   // table-style.js and desk-felt.js leave his felt alone
  const v = `?v=${t.v}`, [FW, FH] = t.frame ?? [1080, 1920], [WW, WH] = t.wide ?? [2560, 1440];
  let room = ownRoom(dealer), job = 0, shown = '';
  if (t.desk) desk()?.setFrame?.(t.desk);                               // his own desktop frame: his whole head in the window (desk-mode.js)
  const felt = () => /^#[0-9a-f]{6}$/i.test(stage?.dataset.feltColor ?? '') ? stage.dataset.feltColor : room.felt;
  async function paint() {
    const colour = felt(), want = `${room.id}|${colour}`;
    if (want === shown) return;
    const mine = ++job;
    try {
      const [tall, wide] = await Promise.all([
        composeTable({ W: FW, H: FH, top: t.railTop, wall: `${t.dir}rooms/${room.id}.jpg${v}`, shade: `${t.dir}shade.jpg${v}`, layer: `${t.dir}table.png${v}`, colour }),
        composeTable({ W: WW, H: WH, top: t.wideTop, wall: `${t.dir}rooms/${room.id}-wide.jpg${v}`, shade: `${t.dir}shade-wide.jpg${v}`, layer: `${t.dir}table-wide.png${v}`, colour }),
      ]);
      if (mine !== job) return;                                       // a newer choice came while these loaded
      shown = want;
      if (still) still.src = tall;
      desk()?.setRoom({ id: `${dealer.id}:${room.id}`, wide });
      html.dataset.ownRoom = room.id;
    } catch (e) { console.warn('own table:', e?.message ?? e); }       // the flat picture stays
  }
  if (stage) new MutationObserver(paint).observe(stage, { attributes: true, attributeFilter: ['data-felt-color'] });
  paint();
  return {
    room: () => room,
    setRoom(id) { const r = t.rooms.find(x => x.id === id); if (!r) return false; room = r; chooseOwnRoom(dealer, id); paint(); return true; },
    painted: () => shown,
  };
}
