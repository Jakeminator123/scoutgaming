// Exportplanens webbläsarsäkra del: rutplan, ljudplan, mått, tidsstämplar och manifest. Ingen DOM,
// ingen klocka utom den som skickas in och inga Node-importer, så att den lokala exporten (plan.mjs,
// render.mjs) och exporten i webbläsaren (web.mjs) räknar med exakt samma kod. plan.mjs exporterar
// allt härifrån vidare; ffmpeg-argument och filsökvägar ligger kvar där.
//
//   framePlan({ totalFrames, fps, from, to, half, width, height }) → vilka rutor som renderas
//   audioPlan(timeline, { fromFrame, toFrame, fps })               → tal-klipp i rätt läge
//   viewSize(scene, view)                                          → exportens mått för vyn
//   buildManifest({ ... })                                         → JSON bredvid MP4-filen

export const EXPORT_FPS = 24;
export const AUDIO_RATE = 48000;
export const VIEWS = Object.freeze(['desktop', 'mobile']);
export const VIEW_SIZE = Object.freeze({ desktop: Object.freeze([1920, 1080]), mobile: Object.freeze([1080, 1920]) });
export const MANIFEST_SCHEMA = 'scoutgaming-video-studio-export/1';

const fail = (message, code = 'export_invalid') => { throw Object.assign(new Error(message), { code, statusCode: 400 }); };
const even = value => Math.max(2, 2 * Math.round(value / 2));

/** "12.5" eller 12.5 → sekunder, "300f" → ruta 300. Tomt → null. */
export function parseTimeArg(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) fail('Tiden ska vara ett tal ≥ 0 (sekunder).');
    return { seconds: value };
  }
  const text = String(value).trim();
  const frame = /^(\d+)f$/i.exec(text);
  if (frame) return { frame: Number(frame[1]) };
  if (!/^\d+(?:\.\d+)?s?$/.test(text)) fail(`Ogiltig tid ${JSON.stringify(text)}: ange sekunder (12.5) eller rutor (300f).`);
  return { seconds: Number(text.replace(/s$/, '')) };
}
const toFrame = (time, fps) => (time === null ? null : time.frame ?? Math.round(time.seconds * fps));

/**
 * Rutorna som renderas: [fromFrame, toFrame) på scenens tidslinje. Ruta f visas vid f · 1000 / fps ms.
 * `half` halverar utdata (jämna sidor, för H.264 och 4:2:0).
 */
export function framePlan({ totalFrames, fps = EXPORT_FPS, from = null, to = null, half = false, width, height }) {
  if (!Number.isSafeInteger(totalFrames) || totalFrames < 1) fail('Scenen har inga rutor att exportera.', 'export_empty');
  if (fps !== EXPORT_FPS) fail(`Exporten räknar ${EXPORT_FPS} fps.`);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 16 || height < 16) fail('Ogiltiga mått.');
  const fromFrame = toFrame(parseTimeArg(from), fps) ?? 0;
  const endFrame = toFrame(parseTimeArg(to), fps) ?? totalFrames;
  const toFrameClamped = Math.min(totalFrames, endFrame);
  if (fromFrame >= toFrameClamped) fail(`Intervallet är tomt (ruta ${fromFrame}–${toFrameClamped} av ${totalFrames}).`, 'export_range');
  const outWidth = half ? even(width / 2) : width, outHeight = half ? even(height / 2) : height;
  return Object.freeze({
    fps, totalFrames, fromFrame, toFrame: toFrameClamped, frames: toFrameClamped - fromFrame,
    width, height, outWidth, outHeight, half: Boolean(half),
    fromMs: fromFrame * 1000 / fps, toMs: toFrameClamped * 1000 / fps, durationMs: (toFrameClamped - fromFrame) * 1000 / fps,
    partial: fromFrame > 0 || toFrameClamped < totalFrames,
  });
}
/** Tiden i ms för en ruta på tidslinjen (ingen avrundning, samma rutnät som clipAt). */
export const frameTimeMs = (frame, fps = EXPORT_FPS) => frame * 1000 / fps;

/** Exportlägets mått för en vy: scenens export-mått när vyn är scenens egen, annars vyns standard. */
export function viewSize(scene, view) {
  const own = scene.view ?? 'desktop';
  if (view === own && scene.export?.width && scene.export?.height) return [scene.export.width, scene.export.height];
  return [...VIEW_SIZE[view]];
}

/**
 * Tal-klippen som hörs i intervallet: varje tidslinjesteg med ljud läggs i sitt läge (delay från
 * intervallets början) och kapas till steget. `hasAudio(item)` avgör (förval: klippets hasAudio === true).
 */
export function audioPlan(timeline, { fromFrame = 0, toFrame, fps = EXPORT_FPS, hasAudio = item => item.hasAudio === true } = {}) {
  const items = Array.isArray(timeline?.items) ? timeline.items : [];
  const end = toFrame ?? timeline?.durationFrames ?? 0;
  const segments = [];
  for (const item of items) {
    if (!hasAudio(item)) continue;
    const start = Math.max(item.startFrame, fromFrame), stop = Math.min(item.endFrame, end);
    if (stop <= start) continue;
    segments.push({
      path: item.path, sha256: item.sha256 ?? null, slot: item.slot, itemIndex: item.index,
      startFrame: start, endFrame: stop,
      delayMs: (start - fromFrame) * 1000 / fps,
      offsetSec: (start - item.startFrame) / fps,
      durationSec: (stop - start) / fps,
      loop: item.itemFrames > item.frames,
    });
  }
  return segments;
}

const pad = (n, width = 2) => String(n).padStart(width, '0');
export const dateFolder = now => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
export const clockStamp = now => `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

/** Manifestet bredvid MP4-filen: exakt vilka koordinater, media och argument som gav filen. */
export function buildManifest({ scene, view, plan, git, coordinates, media, ffmpeg, output, probe = null, timing = null, timeline = null, audio = [], browser = null, warnings = [], createdAt }) {
  return {
    schema: MANIFEST_SCHEMA,
    createdAt,
    scene: { id: scene.id, label: scene.label ?? null },
    view,
    git,
    output: { mp4: output.mp4, size: output.size ?? null, sha256: output.sha256 ?? null },
    frames: {
      fps: plan.fps, count: plan.frames, from: plan.fromFrame, to: plan.toFrame, total: plan.totalFrames, partial: plan.partial,
      durationMs: plan.durationMs, width: plan.outWidth, height: plan.outHeight, renderWidth: plan.width, renderHeight: plan.height, half: plan.half,
    },
    timeline: timeline && { durationFrames: timeline.durationFrames, durationMs: timeline.durationMs, items: timeline.items.map(item => ({ index: item.index, slot: item.slot, path: item.path, startFrame: item.startFrame, endFrame: item.endFrame, hasAudio: item.hasAudio })), warnings: timeline.warnings },
    audio: audio.map(({ path, sha256, slot, startFrame, endFrame, delayMs, offsetSec, durationSec, channels = null }) => ({ path, sha256, slot, startFrame, endFrame, delayMs, offsetSec, durationSec, channels })),
    coordinates,
    media,
    ffmpeg,
    browser,
    timing,
    probe,
    warnings,
  };
}
