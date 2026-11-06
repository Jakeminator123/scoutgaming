// Spela sekvensen (fast tid med Spela): dealerklippen spelas med video.play() mot sekvensens klocka,
// som live. Exakt spolning per bildruta gäller bara när klockan står still: paus, spelhuvudet,
// stegning ruta för ruta och exporten (DealerLayer: seekFrame). Klippen har en enda nyckelbildruta,
// så en spolning avkodar om från början; en spolning per ruta ger 6–8 rutor/s i stället för 24.
// Rena delar: klocka → steg och mediatid, när ett klippbyte sker, hur glidning korrigeras och vad som
// förladdas. Ingen DOM; används av DealerLayer.tsx och proven.
import { clipAt } from './timeline.mjs';

/** Glidning som tolereras utan korrigering (bildrutor). */
export const SYNC_TOLERANCE_FRAMES = 1;
/** Glidning (s) som hastigheten tar bort på ungefär så lång tid. */
export const CATCHUP_SECONDS = 1;
/** Hastigheten ändras högst så mycket åt varje håll (0,85–1,15). */
export const MAX_RATE_DELTA = .15;
/** Större glidning (s) rättas med en enstaka spolning i stället för hastigheten. */
export const SEEK_DRIFT_SECONDS = .25;
/** Minsta tid (ms) mellan två rättande spolningar; däremellan rättar hastigheten. */
export const SEEK_COOLDOWN_MS = 1000;
/** Hur ofta (ms) videons läge jämförs med klockan. */
export const SYNC_CHECK_MS = 200;
/** Klockan har hoppat (spelhuvudet flyttat) när den gått så mycket (ms) längre än verklig tid. */
export const JUMP_MS = 250;

/**
 * Dealerns klocka: 'live' (vilan i tur och ordning), 'play' (Spela: klippen spelas mot sekvensens
 * klocka) eller 'exact' (klockan står still: spolning till exakt bildruta, som exporten).
 */
export function dealerClockMode(mode, playing) {
  if (mode === 'live') return 'live';
  return playing ? 'play' : 'exact';
}

/**
 * Var klockan `ms` står i sekvensen: steget (`item`, `index`), rutan i klippets fil (`frame`, som
 * clipAt), steget ruta (`itemFrame`) och klippets kontinuerliga mediatid `mediaSec` (inte avrundad
 * till ruta; loopar räknade). `clipSec` är klippfilens längd, `looping` om steget spelar klippet mer
 * än ett varv. Utanför [0, durationMs) ger null.
 */
export function playbackAt(timeline, ms) {
  const hit = clipAt(timeline, ms);
  if (!hit) return null;
  const fps = timeline.fps, item = hit.item, clipSec = item.frames / fps;
  const into = Math.max(0, (ms - item.startMs) / 1000);
  // Rutan avgör varvet (samma rutnät som clipAt); mediatiden är tiden in i det varvet.
  const mediaSec = Math.min(clipSec, Math.max(0, into - hit.loop * clipSec));
  return { item, index: item.index, frame: hit.frame, itemFrame: hit.itemFrame, mediaSec, clipSec, looping: item.itemFrames > item.frames };
}

/**
 * Klippbyte: `switch` när klockan nått ett annat steg än det som spelas, gått bakåt (sekvensen varvade
 * eller spelhuvudet flyttades bakåt) eller hoppat framåt (gått mer än JUMP_MS längre än den verkliga
 * tiden `elapsedMs` sedan förra läsningen); ett hopp startar klippet på rätt ställe med en spolning.
 * `blend` när det nya steget följer direkt på det spelade (blendIn.fromIndex) och klockan ligger i
 * övertoningens rutor; då hålls föregående klipps sista ruta kvar i det andra videoelementet.
 * `previous` är { index, ms } för det som spelas, eller null.
 */
export function stepChange(previous, target, ms, elapsedMs = null) {
  if (!target) return { switch: false, blend: false };
  if (!previous) return { switch: true, blend: false };
  const jumped = ms < previous.ms || (Number.isFinite(elapsedMs) && ms - previous.ms > elapsedMs + JUMP_MS);
  if (target.index === previous.index && !jumped) return { switch: false, blend: false };
  const blendIn = target.item.blendIn;
  const blend = !jumped && Boolean(blendIn) && blendIn.fromIndex === previous.index && target.itemFrame < blendIn.frames;
  return { switch: true, blend };
}

/** Steget efter `index` (efter sista kommer första, eftersom Spela varvar): det som förladdas. */
export function preloadItem(timeline, index) {
  const items = timeline?.items ?? [];
  if (!items.length || !Number.isSafeInteger(index) || index < 0) return null;
  return items[(index + 1) % items.length];
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * Glidningen mellan videon och klockan och vad som görs åt den. `drift` = videons tid − klockans
 * (s; positiv när videon ligger före), i ett loopande steg räknad runt klippets sömm.
 * - Inom SYNC_TOLERANCE_FRAMES: hastighet 1, ingen spolning (en pågående rättning fortsätter tills
 *   glidningen är under en kvarts ruta, så att den inte slår av och på vid gränsen).
 * - Upp till SEEK_DRIFT_SECONDS: hastigheten 1 − drift / CATCHUP_SECONDS, högst ± MAX_RATE_DELTA.
 * - Större: en enstaka spolning till klockans tid (`seekTo`), högst en per SEEK_COOLDOWN_MS;
 *   däremellan största hastighetsrättningen. Aldrig en spolning per ruta.
 */
export function syncCorrection({ expectedSec, actualSec, clipSec, looping = false, fps, rate = 1, sinceSeekMs = Infinity }) {
  const frame = 1 / fps;
  let drift = actualSec - expectedSec;
  if (looping && clipSec > 0) drift = ((drift + clipSec / 2) % clipSec + clipSec) % clipSec - clipSec / 2;
  const size = Math.abs(drift);
  if (size > SEEK_DRIFT_SECONDS) {
    if (sinceSeekMs >= SEEK_COOLDOWN_MS) {
      const end = clipSec > 0 ? Math.max(0, clipSec - .5 * frame) : Infinity;
      return { drift, rate: 1, seekTo: clamp(expectedSec, 0, end) };
    }
    return { drift, rate: drift > 0 ? 1 - MAX_RATE_DELTA : 1 + MAX_RATE_DELTA, seekTo: null };
  }
  const correcting = rate !== 1;
  if (size > SYNC_TOLERANCE_FRAMES * frame || (correcting && size > frame / 4)) {
    return { drift, rate: Math.round(clamp(1 - drift / CATCHUP_SECONDS, 1 - MAX_RATE_DELTA, 1 + MAX_RATE_DELTA) * 1000) / 1000, seekTo: null };
  }
  return { drift, rate: 1, seekTo: null };
}
