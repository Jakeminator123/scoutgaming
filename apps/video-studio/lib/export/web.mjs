// Export i webbläsaren (README §7): de rena delarna, utan DOM, WebCodecs eller klocka, så att planen,
// rutmärket, layouten, rutkön och manifestet prövas i node med fejkade rutor. Webbläsardelen
// (web-capture.ts) fångar fliken med Region Capture och kodar med WebCodecs; den här modulen avgör
// vad som fångas, i vilken ordning och med vilka tidsstämplar.
//
// Ingen andra renderare: scenen ritas av samma ExportView som den lokala exporten skärmdumpar, och
// stegas med samma fasta klocka (window.__videoStudio.setTime: barriären och två rAF). Varje ruta
// märks med ett rutmärke under scenen innan den fångas; en fångad bild räknas bara när märket visar
// exakt den ruta som väntas, så att ingen gammal eller halvritad bild kommer med (ingen realtid).
import { buildTimeline } from '../clipmap/timeline.mjs';
import { KINDS, mediaEntries } from '../coordinates/validate.mjs';
import { mediaExtension } from '../storage/keys.mjs';
import { AUDIO_RATE, audioPlan, buildManifest, clockStamp, dateFolder, framePlan, frameTimeMs, viewSize } from './plan-shared.mjs';

export { AUDIO_RATE };

/** Bitar i rutmärket: rutans nummer i exporten (Gray-kod, så att bara två block byts per ruta). */
export const STAMP_BITS = 16;
/** Block i märket: vitt och svart vaktblock, 16 bitar och samma 16 bitar inverterade. */
export const STAMP_BLOCKS = 2 + 2 * STAMP_BITS;
/** Märkets höjd i skärmens bildpunkter (under scenen, aldrig med i videon). */
export const STAMP_HEIGHT = 16;
export const MAX_WEB_FRAMES = 2 ** STAMP_BITS - 1;
/** Bitar per bildpunkt och ruta för H.264 (cirka 12 Mbit/s i 1920×1080, 24 fps). */
export const VIDEO_BITS_PER_PIXEL = 0.25;
export const AUDIO_BITRATE = 192_000;
export const KEYFRAME_SECONDS = 2;
export const FRAME_TIMEOUT_MS = 10_000;
export const WEB_EXPORT_PREFIX = 'exports/';

const fail = (message, code = 'web_export_invalid') => { throw Object.assign(new Error(message), { code }); };

/**
 * Planen för en scen: vy och mått som lokalt (viewSize), tidslinjen ur dealerfilen och medieindexet
 * (som scenens sida), rutorna (framePlan) och tal-klippen som kan ha ljud (audioPlan, som lokalt:
 * allt utom hasAudio: false prövas).
 */
export function webExportPlan({ scene, dealer, index = null, view = null, from = null, to = null, half = false }) {
  if (!scene?.id) fail('Ingen scen vald.');
  const chosen = view ?? scene.view ?? 'desktop';
  const [width, height] = viewSize(scene, chosen);
  const timeline = buildTimeline(scene, dealer, { framesFor: path => index?.files?.[path]?.frames ?? null });
  if (!timeline.durationFrames) fail(`Scenen ${scene.id} har ingen tidslinje (${timeline.warnings.map(w => w.message).join(' ') || 'inga klipp'}).`, 'web_export_empty');
  const plan = framePlan({ totalFrames: timeline.durationFrames, fps: timeline.fps, from, to, half, width, height });
  if (plan.frames > MAX_WEB_FRAMES) fail(`Exporten i webbläsaren tar högst ${MAX_WEB_FRAMES} rutor; välj ett kortare intervall.`, 'web_export_long');
  const audio = audioPlan(timeline, { fromFrame: plan.fromFrame, toFrame: plan.toFrame, fps: plan.fps, hasAudio: item => item.hasAudio !== false });
  return { view: chosen, ownView: (scene.view ?? 'desktop') === chosen, width, height, timeline, plan, audio };
}

/** H.264-bithastigheten för utdatans mått. */
export const videoBitrate = (width, height, fps) => Math.max(2_000_000, Math.round(width * height * fps * VIDEO_BITS_PER_PIXEL));

/**
 * Lagrets logiska sökvägar: exports/<scen>/<ÅÅÅÅMMDD-HHMMSS>[-mobil].mp4 och .json bredvid (samma
 * mobilregel som lokalt: -mobil när mobilvyn inte är scenens egen), och filnamnen för nedladdning.
 */
export function exportMediaPaths(sceneId, { view, ownView = true, now = new Date() } = {}) {
  const stem = `${dateFolder(now).replaceAll('-', '')}-${clockStamp(now)}${!ownView && view === 'mobile' ? '-mobil' : ''}`;
  const mp4 = `${WEB_EXPORT_PREFIX}${sceneId}/${stem}.mp4`, json = `${WEB_EXPORT_PREFIX}${sceneId}/${stem}.json`;
  if (mediaExtension(mp4) !== 'mp4' || mediaExtension(json) !== 'json') fail('Ogiltigt scen-id för exportens sökväg.');
  return { stem, mp4, json, download: { mp4: `${sceneId}-${stem}.mp4`, json: `${sceneId}-${stem}.json` } };
}

// --- Rutmärket -------------------------------------------------------------------------------------
const gray = n => n ^ (n >>> 1);
const fromGray = g => { let n = g; for (let shift = 1; shift < STAMP_BITS; shift <<= 1) n ^= n >>> shift; return n; };

/** Märket för rutan `index`: 1 = vitt block, 0 = svart, vänster till höger. */
export function stampPattern(index) {
  if (!Number.isSafeInteger(index) || index < 0 || index > MAX_WEB_FRAMES) fail('Rutans nummer ryms inte i märket.');
  const code = gray(index), out = new Uint8Array(STAMP_BLOCKS);
  out[0] = 1; out[1] = 0;
  for (let bit = 0; bit < STAMP_BITS; bit++) {
    const value = (code >>> (STAMP_BITS - 1 - bit)) & 1;
    out[2 + bit] = value; out[2 + STAMP_BITS + bit] = value ^ 1;
  }
  return out;
}

/**
 * Läser märket ur blockens ljushet (0–255, en per block). Ett block mellan trösklarna, fel vaktblock
 * eller en bit som inte är sin egen invers ger null: bilden är inte ett märke (eller halvritad).
 */
export function readStamp(levels, { low = 80, high = 175 } = {}) {
  if (!levels || levels.length !== STAMP_BLOCKS) return null;
  const bits = new Array(STAMP_BLOCKS);
  for (let i = 0; i < STAMP_BLOCKS; i++) {
    const value = levels[i];
    if (value >= high) bits[i] = 1; else if (value <= low) bits[i] = 0; else return null;
  }
  if (bits[0] !== 1 || bits[1] !== 0) return null;
  let code = 0;
  for (let bit = 0; bit < STAMP_BITS; bit++) {
    if (bits[2 + bit] === bits[2 + STAMP_BITS + bit]) return null;
    code = (code << 1) | bits[2 + bit];
  }
  return fromGray(code);
}

// --- Layouten på skärmen ---------------------------------------------------------------------------
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };

/**
 * Var scenen och märket ritas under exporten, i skärmens bildpunkter (dpr) och CSS-px. Scenen ritas
 * 1:1 (en bildpunkt per scenpixel) när fönstret rymmer den, annars så stor som får plats; måtten
 * behåller scenens exakta proportioner och är jämna, och läget ligger på hela, jämna bildpunkter, så
 * att fliken fångas utan omsampling vid 1:1. `upscaled` säger att videon skalas upp från fångsten.
 */
export function captureLayout({ width, height, viewportWidth, viewportHeight, dpr = 1, top = 0, margin = 8, stamp = STAMP_HEIGHT }) {
  if (!(dpr > 0) || !(viewportWidth > 0) || !(viewportHeight > 0)) fail('Fönstrets mått saknas.');
  const availW = Math.floor((viewportWidth - 2 * margin) * dpr), availH = Math.floor((viewportHeight - top - 2 * margin) * dpr) - stamp;
  const k = Math.min(1, availW / width, availH / height);
  let wp, hp;
  const g = gcd(width, height), [uw, uh] = [width / g, height / g];
  const m = 2 * Math.floor((k * g) / 2 + 1e-9);
  if (g >= 8 && m >= 2) { wp = uw * m; hp = uh * m; }
  else { const evenFloor = x => 2 * Math.floor(x / 2 + 1e-9); wp = evenFloor(width * k); hp = evenFloor(height * k); }
  if (wp < width / 4 || hp < height / 4) fail(`Fönstret är för litet för exporten (${Math.floor(viewportWidth)}×${Math.floor(viewportHeight)} CSS-px). Gör fönstret större.`, 'web_export_window');
  const evenAt = x => 2 * Math.round(x / 2);
  const left = evenAt((viewportWidth * dpr - wp) / 2), y = evenAt((top + margin) * dpr);
  return Object.freeze({
    dpr, scale: wp / width, upscaled: wp < width || hp < height,
    physical: Object.freeze({ left, top: y, width: wp, height: hp, stamp }),
    css: Object.freeze({ left: left / dpr, top: y / dpr, width: wp / dpr, height: hp / dpr, stamp: stamp / dpr }),
    /** CSS-px per scenpixel, för dukar som mäter sig själva (3D-rummet). */
    displayScale: wp / dpr / width,
  });
}

/**
 * Scenens och märkets rektanglar i en fångad bild. Har bilden exakt layoutens mått är rektanglarna
 * exakta; har webbläsaren skalat fångsten räknas de om i proportion. Fel proportioner (mer än vad
 * avrundning till jämna bildpunkter ger) betyder att fångsten inte är den beskurna scenen.
 */
export function frameRegions({ frameWidth, frameHeight, layout }) {
  const { width: wp, height: hp, stamp: sp } = layout.physical, total = hp + sp;
  const expected = wp / total, actual = frameWidth / frameHeight;
  if (!(frameWidth > 0 && frameHeight > 0) || Math.abs(actual - expected) / expected > 0.006) {
    fail(`Fångsten har fel proportioner (${frameWidth}×${frameHeight}, väntat ${wp}×${total}). Dela den här fliken, inte en annan flik eller skärm.`, 'web_export_capture_shape');
  }
  const exact = frameWidth === wp && frameHeight === total;
  const sy = frameHeight / total, sceneHeight = exact ? hp : hp * sy, stampHeight = exact ? sp : sp * sy;
  return {
    exact,
    scene: { x: 0, y: 0, width: frameWidth, height: sceneHeight },
    // Märket läses i mittersta halvan av sin höjd, så att scenens kant aldrig blandas in.
    stamp: { x: 0, y: sceneHeight + stampHeight / 4, width: frameWidth, height: stampHeight / 2 },
  };
}

// --- Rutkön och rutslingan -------------------------------------------------------------------------
/**
 * Kön mellan flikens fångst (push, en bild i taget) och exporten (take(i)). En bild utan giltigt
 * märke eller med en äldre ruta stängs direkt; den senaste bilden med märke sparas tills take frågar.
 * `stampOf(frame)` läser märket, `release(frame)` stänger en bild som inte används.
 */
export function createFrameQueue({ stampOf, release = frame => frame?.close?.(), setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let held = null, waiter = null, failure = null;
  const stats = { received: 0, unstamped: 0, stale: 0 };
  const drop = frame => { try { release(frame); } catch { /* redan stängd */ } };
  return {
    stats,
    push(frame) {
      if (failure) { drop(frame); return; }
      stats.received += 1;
      const stamp = stampOf(frame);
      if (stamp === null) { stats.unstamped += 1; drop(frame); return; }
      if (waiter && stamp === waiter.index) { const { resolve, timer } = waiter; waiter = null; clearTimer(timer); resolve(frame); return; }
      if (waiter && stamp < waiter.index) { stats.stale += 1; drop(frame); return; }
      if (held) { stats.stale += 1; drop(held.frame); }
      held = { frame, stamp };
    },
    take(index, timeoutMs = FRAME_TIMEOUT_MS) {
      if (failure) return Promise.reject(failure);
      if (waiter) return Promise.reject(new Error('take väntar redan på en ruta.'));
      if (held && held.stamp === index) { const { frame } = held; held = null; return Promise.resolve(frame); }
      if (held) { stats.stale += 1; drop(held.frame); held = null; }
      return new Promise((resolve, reject) => {
        const timer = setTimer(() => {
          waiter = null;
          reject(Object.assign(new Error(`Fliken skickade ingen bild av ruta ${index + 1} inom ${Math.round(timeoutMs / 1000)} s. Låt fliken ligga synlig och försök igen.`), { code: 'web_export_frame_timeout' }));
        }, timeoutMs);
        waiter = { index, resolve, reject, timer };
      });
    },
    fail(error) {
      failure ??= error;
      if (held) { drop(held.frame); held = null; }
      if (waiter) { const { reject, timer } = waiter; waiter = null; clearTimer(timer); reject(failure); }
    },
  };
}

/**
 * Exakt rutans bild ur kön. Flikens fångst skickar bara bilder när något ändras; tappar webbläsaren en
 * bild står allt still. Kommer bilden inte inom `stepMs` ritas märket om (`refresh`, t.ex. tomt och
 * sedan rutans märke), vilket ger en ny bild utan att scenen ändras, tills `timeoutMs` har gått.
 */
export async function takeStamped(queue, index, { refresh, stepMs = 1500, timeoutMs = FRAME_TIMEOUT_MS, now = () => Date.now() }) {
  const deadline = now() + timeoutMs;
  for (;;) {
    try { return await queue.take(index, Math.max(1, Math.min(stepMs, deadline - now()))); }
    catch (error) {
      if (error?.code !== 'web_export_frame_timeout') throw error;
      if (now() >= deadline) {
        throw Object.assign(new Error(`Fliken skickade ingen bild av ruta ${index + 1} inom ${Math.round(timeoutMs / 1000)} s. Låt fliken ligga synlig och försök igen.`), { code: 'web_export_frame_timeout' });
      }
      await refresh(index);
    }
  }
}

/**
 * Rutslingan: för varje ruta i planen sätts scenens klocka (setTime väntar ut barriären och två rAF),
 * märket visas, exakt den rutans bild hämtas ur kön och läggs till med tidsstämpeln ruta/fps
 * (sekunder från exportens början) och längden 1/fps. addFrame äger bilden och stänger den.
 */
export async function runFrameLoop({ plan, setTime, showStamp, takeFrame, addFrame, onProgress = () => {}, signal = null }) {
  for (let i = 0; i < plan.frames; i++) {
    signal?.throwIfAborted();
    const frame = plan.fromFrame + i;
    await setTime(frameTimeMs(frame, plan.fps));
    await showStamp(i);
    const captured = await takeFrame(i);
    try { signal?.throwIfAborted(); } catch (error) { captured?.close?.(); throw error; }
    await addFrame(captured, { index: i, frame, timestamp: i / plan.fps, duration: 1 / plan.fps });
    onProgress({ frame: i + 1, frames: plan.frames });
  }
  return { frames: plan.frames };
}

// --- Objektadresser ---------------------------------------------------------------------------------
/**
 * Sidans objektadresser (blob:) per namn, t.ex. 'video' och 'json'. set() återkallar bara den adress
 * som just det namnet hade, så att ett nytt manifest efter sparningen aldrig tar videons källa;
 * clear() återkallar alla (ny export eller lämnad sida).
 */
export function createObjectUrls({ create = blob => URL.createObjectURL(blob), revoke = url => URL.revokeObjectURL(url) } = {}) {
  const urls = new Map();
  return {
    set(name, blob) {
      const previous = urls.get(name), url = create(blob);
      urls.set(name, url);
      if (previous && previous !== url) revoke(previous);
      return url;
    },
    get: name => urls.get(name) ?? null,
    clear() { for (const url of urls.values()) revoke(url); urls.clear(); },
  };
}

// --- Ljudet ----------------------------------------------------------------------------------------
/** Ljudets längd i samplingar: exakt videons längd i 48 kHz (som apad/atrim lokalt). */
export const audioLength = plan => Math.round(plan.frames / plan.fps * AUDIO_RATE);

/**
 * Var varje tal-klipp startar i ljudspåret (Web Audio: start(when, offset, duration)), samma läge som
 * adelay/atrim lokalt. Ett loopat steg börjar på offset modulo klippets ljudlängd (-stream_loop lokalt).
 */
export function audioSchedule(segments, durationOf) {
  return segments.map(segment => {
    const length = durationOf(segment.path);
    const offset = segment.loop && length > 0 ? segment.offsetSec % length : segment.offsetSec;
    return { path: segment.path, when: segment.delayMs / 1000, offset, duration: segment.durationSec, loop: Boolean(segment.loop) };
  });
}

// --- Manifestet ------------------------------------------------------------------------------------
const ETAG_SHA = /^"?sha256-([0-9a-f]{64})"?$/;
/** Koordinatfilerna som scenen använde: källa (repo eller lager), etag och textens sha256 när etagen bär den. */
export function webCoordinateRows(lists, scene) {
  const refs = [['scene', scene.id], ['background', scene.background], ['table', scene.table], ['chair', scene.chair], ['dealer', scene.dealer]];
  return refs.filter(([, id]) => id).map(([kind, id]) => {
    const item = lists?.[kind]?.find(row => row.id === id) ?? null;
    const source = item?.source ?? null;
    return {
      kind, id, source,
      file: source === 'store' ? `croupier/skapa/coordinates/${KINDS[kind]}/${id}.json` : `coordinates/${KINDS[kind]}/${id}.json`,
      etag: item?.etag ?? null, sha256: ETAG_SHA.exec(item?.etag ?? '')?.[1] ?? null,
    };
  });
}

/**
 * Mediefilerna: de som sidan hämtade, tidslinjens klipp i intervallet och talets klipp, med
 * koordinatfilens sha256 mot lagrets index (servern kontrollerar sha256 när filen serveras).
 */
export function webMediaRows({ docs, timeline, plan, index = null, requested = new Set(), audio = [] }) {
  const declared = new Map();
  for (const kind of ['background', 'table', 'chair']) for (const { entry } of mediaEntries(docs[kind] ?? {})) declared.set(entry.path, entry.sha256);
  const used = new Set();
  for (const item of timeline.items) {
    if (item.endFrame <= plan.fromFrame || item.startFrame >= plan.toFrame) continue;
    used.add(item.path); declared.set(item.path, item.sha256);
  }
  for (const clip of docs.dealer?.clips ?? []) if (!declared.has(clip.path)) declared.set(clip.path, clip.sha256);
  if (docs.dealer?.reference?.path) declared.set(docs.dealer.reference.path, docs.dealer.reference.sha256);
  const all = new Set([...requested, ...used, ...audio.map(segment => segment.path)]);
  return [...all].sort().map(path => {
    const entry = index?.files?.[path] ?? null, want = declared.get(path) ?? null;
    const status = !entry || entry.status !== 'ok' ? 'missing' : want ? (want === entry.sha256 ? 'ok' : 'sha-mismatch') : 'undeclared';
    return {
      path, declaredSha256: want, sha256: entry?.sha256 ?? null, size: entry?.bytes ?? null, measuredBy: entry?.measuredBy ?? null,
      requested: requested.has(path), status, usedBy: used.has(path) ? 'timeline' : requested.has(path) ? 'page' : 'audio',
    };
  });
}

/**
 * Manifestet bredvid MP4-filen, samma schema som lokalt (buildManifest) med webbläsarens fakta:
 * `capture` (fliken, layouten, fångstens mått och kön), `encoder` (WebCodecs och muxern) i stället
 * för ffmpeg. git saknas på webben; koordinatfilernas etag och sha256 bär versionen.
 */
export function webManifest({ scene, view, plan, timeline, coordinates, media, indexGeneratedAt = null, output, probe = null, audio = [], warnings = [], capture, encoder, timing = null, browser = null, storage = null, createdAt }) {
  return {
    ...buildManifest({
      scene, view, plan, git: null, coordinates, timeline, audio, warnings, probe, timing, browser, createdAt, ffmpeg: null,
      media: { files: media, index: { path: 'croupier/skapa/media/index.json', generatedAt: indexGeneratedAt } },
      output,
    }),
    exporter: 'browser',
    capture,
    encoder,
    storage,
  };
}
