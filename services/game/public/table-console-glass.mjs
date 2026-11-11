// Frostat glas under spelkonsolen (Jakob 11 november 2026): scenen fyller fönstret och konsolen ligger ovanpå som glas
// över golvet och bordets ben. Glaset är en liten stillbild av scenen bakom konsolen, suddad en gång och ritad i en
// egen canvas i konsolen. Den kostar ingenting per filmruta: `backdrop-filter` över filmytan skulle målas om i varje
// ruta och hacka på telefoner. Bilden tas om när bakgrund, bord eller fönsterstorlek ändras (shared-room-view.mjs).
// Går scenen inte att läsa (ingen bild än, en tom ruta) behåller konsolen sin halvgenomskinliga toning
// (table-console.css), så glaset är aldrig ett krav för att konsolen ska gå att läsa.
// Kontrast (R5): toningen över stillbilden väljs efter bildens ljusaste delar, så texten håller 4,5:1 även över ett
// ljust golv.

/** Canvas px per CSS px of the still, and the CSS px of scene drawn outside the console so the blur has no hard edge. */
export const GLASS_SCALE = 1 / 8, GLASS_PAD = 24;
const BLUR_PX = 16, RETRIES_MS = [0, 350, 1200, 3500];
// The film draws at its own pace (25 frames a second on a 60 Hz screen): a frame in which it drew nothing reads as
// empty, so an empty still is tried again in the next frames, this many times at most.
const EMPTY_FRAMES = 12;
// The console's own tint (table-console.css .tc-glass::after) is this dark before the measured tone is added.
const TINT = .25, BACKDROP_MAX = .34, TONE_MIN = .3, TONE_MAX = .82, TONE_DEFAULT = .5;

/**
 * The tone (0..1 alpha of the dark layer over the still) that keeps the console's text readable: the backdrop's
 * brightest tenth, after the tint and the tone, stays below BACKDROP_MAX. `pixels` is RGBA bytes.
 * Returns null for a still that shows nothing (transparent, or the black of a cleared drawing buffer).
 */
export function glassTone(pixels) {
  const bins = new Array(32).fill(0); let opaque = 0, peak = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 200) continue;
    const luma = (.2126 * pixels[i] + .7152 * pixels[i + 1] + .0722 * pixels[i + 2]) / 255;
    bins[Math.min(31, Math.floor(luma * 32))]++; opaque++; peak = Math.max(peak, pixels[i], pixels[i + 1], pixels[i + 2]);
  }
  if (opaque < pixels.length / 8 || peak < 6) return null;
  let rest = opaque * .1, bright = 31;
  for (; bright > 0; bright--) { rest -= bins[bright]; if (rest <= 0) break; }
  const backdrop = (bright + 1) / 32, dark = 1 - Math.min(1, BACKDROP_MAX / backdrop);
  return Math.max(TONE_MIN, Math.min(TONE_MAX, 1 - (1 - dark) / (1 - TINT)));
}

// Where an element draws its picture: object-fit contain inside its own box, as the scene's planes and the composed
// film are styled (styles.css .presentation-plane, .presentation-composed-film).
function contained(node, width, height) {
  const box = node.getBoundingClientRect?.();
  if (!box?.width || !box.height || !(width > 0) || !(height > 0)) return null;
  const fit = Math.min(box.width / width, box.height / height);
  return { left: box.left + (box.width - width * fit) / 2, top: box.top + (box.height - height * fit) / 2, width: width * fit, height: height * fit };
}

/**
 * Mounts the glass in `host` (the console) over `scene`. refresh() takes a new still soon (and again a few times
 * while pictures load); close() removes it. Without a canvas or a readable scene nothing shows and the host keeps
 * `data-glass` unset.
 */
export function createConsoleGlass({ document, view = document?.defaultView, scene, host }) {
  const idle = { refresh() {}, close() {} };
  if (!scene || !host || typeof document?.createElement !== 'function' || typeof view?.requestAnimationFrame !== 'function'
    || typeof host.prepend !== 'function' || typeof scene.querySelector !== 'function') return idle;
  const wrap = document.createElement('div'); wrap.className = 'tc-glass'; wrap.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas'), context = canvas.getContext?.('2d');
  if (!context) return idle;
  const small = document.createElement('canvas'), smallContext = small.getContext('2d', { willReadFrequently: true });
  const baked = 'filter' in context;
  if (!baked) wrap.classList.add('tc-glass-soft');
  // The film is drawn with WebGL, whose picture is gone once the frame is shown. A still is therefore taken inside the
  // frame, after every frame callback has drawn: a resize observer's callback runs there, so a probe changes size.
  const probe = document.createElement('i'); probe.className = 'tc-glass-probe';
  wrap.append(canvas, probe); host.prepend(wrap);
  let closed = false, due = false, key = '', empty = 0;
  const timers = new Set();
  const observer = typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(() => { if (due) { due = false; capture(); } }) : null;
  observer?.observe(probe);
  const off = () => { delete host.dataset.glass; host.style.removeProperty('--tc-glass-tone'); key = ''; };

  function sources() {
    const film = scene.querySelector('canvas.presentation-composed-film');
    if (film?.width > 0 && film.height > 0) return [{ node: film, box: contained(film, film.width, film.height) }];
    // Without the composed film the scene's own planes show: the background, then the table.
    return [...scene.querySelectorAll('img.presentation-plane')].filter(node => node.complete && node.naturalWidth > 0 && node.style?.visibility !== 'hidden')
      .map(node => ({ node, box: contained(node, node.naturalWidth, node.naturalHeight) }));
  }
  function capture() {
    if (closed) return;
    const area = host.getBoundingClientRect(), stage = scene.getBoundingClientRect();
    // A console below the scene (the scene gave way to its top) has nothing behind it.
    const over = Math.min(area.bottom, stage.bottom) - Math.max(area.top, stage.top);
    const drawn = sources().filter(source => source.box);
    if (!(area.width > 0) || over < area.height / 2 || !drawn.length) { off(); return; }
    const left = area.left - GLASS_PAD, top = area.top - GLASS_PAD;
    const width = Math.max(2, Math.ceil((area.width + 2 * GLASS_PAD) * GLASS_SCALE)), height = Math.max(2, Math.ceil((area.height + 2 * GLASS_PAD) * GLASS_SCALE));
    small.width = width; small.height = height;
    try {
      for (const { node, box } of drawn) {
        // First the part behind the console stretched over the whole still, so the blur meets no empty edge; then
        // the picture where it really is.
        const k = (node.width || node.naturalWidth) / box.width;
        const sx = Math.max(0, (area.left - box.left) * k), sy = Math.max(0, (area.top - box.top) * k);
        const sw = Math.min((node.width || node.naturalWidth) - sx, area.width * k), sh = Math.min((node.height || node.naturalHeight) - sy, area.height * k);
        if (node === drawn[0].node && sw > 1 && sh > 1) smallContext.drawImage(node, sx, sy, sw, sh, 0, 0, width, height);
        smallContext.drawImage(node, (box.left - left) * GLASS_SCALE, (box.top - top) * GLASS_SCALE, box.width * GLASS_SCALE, box.height * GLASS_SCALE);
      }
    } catch { off(); return; }
    let tone = TONE_DEFAULT;
    // A picture from another origin cannot be read back; it is still drawn, with the default tone.
    try { tone = glassTone(smallContext.getImageData(0, 0, width, height).data); } catch { /* keep the default */ }
    if (tone === null) { if (!key) off(); if (++empty <= EMPTY_FRAMES) attempt(); return; }
    empty = 0;
    canvas.width = width; canvas.height = height;
    if (baked) context.filter = `blur(${BLUR_PX * GLASS_SCALE}px) saturate(1.3)`;
    context.drawImage(small, 0, 0);
    if (baked) context.filter = 'none';
    host.style.setProperty('--tc-glass-tone', tone.toFixed(2)); host.dataset.glass = 'on';
    key = `${Math.round(area.width)}x${Math.round(area.height)}`;
  }
  function attempt() {
    if (closed) return;
    view.requestAnimationFrame(() => {
      if (closed) return;
      if (!observer) { capture(); return; }
      due = true; probe.style.height = probe.style.height === '2px' ? '1px' : '2px';
    });
  }
  return {
    refresh() {
      if (closed) return;
      for (const timer of timers) view.clearTimeout?.(timer);
      timers.clear();
      empty = 0;
      for (const ms of RETRIES_MS) { if (!ms) { attempt(); continue; }
        const timer = view.setTimeout?.(() => { timers.delete(timer); empty = 0; attempt(); }, ms); if (timer !== undefined) timers.add(timer); }
    },
    close() {
      if (closed) return; closed = true;
      for (const timer of timers) view.clearTimeout?.(timer);
      timers.clear(); observer?.disconnect(); off(); wrap.remove();
    },
  };
}
