// Bakgrundsloopens rena delar (README §7): vilken bildruta som syns vid en scentid, var den seekas
// och hur den passas in i bakgrundsramen. Ingen DOM; används av BackgroundLoop.tsx och proven.

/** Antal rutor: `frames` när det är ett positivt heltal, annars durationMs · fps / 1000 avrundat (minst 1). */
export function loopFrameCount(loop) {
  if (Number.isSafeInteger(loop?.frames) && loop.frames > 0) return loop.frames;
  const estimate = Math.round((loop?.durationMs ?? 0) * (loop?.fps ?? 0) / 1000);
  return Math.max(1, Number.isFinite(estimate) ? estimate : 1);
}

/**
 * Loopens period i ms. `durationMs` är avrundat i filen (121 rutor i 24 fps = 5041,666… ms, sparat som
 * 5041.667); när frames · 1000 / fps ligger inom 1 ms används det exakta värdet, så att sömmen inte
 * visar sista rutan två gånger per varv. Annars `durationMs`.
 */
export function loopPeriodMs(loop) {
  const fps = loop?.fps, duration = loop?.durationMs;
  if (Number.isSafeInteger(loop?.frames) && loop.frames > 0 && fps > 0) {
    const exact = loop.frames * 1000 / fps;
    if (!(duration > 0) || Math.abs(exact - duration) <= 1) return exact;
  }
  return duration > 0 ? duration : 0;
}

/**
 * Bildrutan vid scenens tid: floor((timeMs mod durationMs) · fps / 1000), begränsad till 0 … frames − 1.
 * Negativ eller ogiltig tid ger 0. En liten marginal (1e-6 ruta) tar hand om flyttalsfel, så att
 * exportens rutor n · 1000 / fps alltid hamnar på ruta n.
 */
export function loopFrameAt(loop, timeMs) {
  const fps = loop?.fps, period = loopPeriodMs(loop);
  if (!(fps > 0) || !(period > 0) || !Number.isFinite(timeMs) || timeMs <= 0) return 0;
  const frame = Math.floor((timeMs % period) * fps / 1000 + 1e-6);
  return Math.min(loopFrameCount(loop) - 1, Math.max(0, frame));
}

/** Seektid i sekunder: mitten av rutan (robust mot avrundning), aldrig förbi videons sista halva ruta. */
export function loopSeekSeconds(frame, fps, durationSeconds = Infinity) {
  const end = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds - .5 / fps : Infinity;
  return Math.max(0, Math.min((Math.max(0, frame) + .5) / fps, end));
}

/** Cover: källan skalad så att den täcker [width, height] och centrerad, som backgroundRect. → [x, y, b, h]. */
export function coverRect(sourceWidth, sourceHeight, width, height) {
  if (!(sourceWidth > 0) || !(sourceHeight > 0)) return [0, 0, width, height];
  const s = Math.max(width / sourceWidth, height / sourceHeight);
  const w = sourceWidth * s, h = sourceHeight * s;
  return [(width - w) / 2, (height - h) / 2, w, h];
}
