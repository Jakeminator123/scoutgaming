// Talbasen för ett bakat talklipp: ruteplanen över dealerns bank som munnen bakas på. Portad från Dealer Factory
// (dealer-factory/dealer_factory/runpod_bake.py: pcm_frames, talbas_rows med läget pingpong och compress_rows) och bunden
// till endpointens ramkontrakt (services/moving-gpu-worker/frame_contract.py och contracts.py). test/repliker-talbas.test.mjs
// jämför porten mot Python-förlagan och mot kontraktets tal.
//
// pingpong: från bankens viloruta framåt i viloklippet och samma väg tillbaka (bakåt och fram när vilorutan ligger sent),
// så planens första och sista ruta är exakt vilorutan (endpointen kräver det, bake_edges_not_rest) och varje befintlig
// talbank räcker utan ombyggnad. Ingen loop och ingen fryst ruta: en replik som är längre än viloklippet räcker åt något
// håll nekas (talbas_too_short).
export const PCM_RATE = 24000, FPS = 24, LEAD_SAMPLES = 5280, TRAIL_SAMPLES = 12720;
export const SAMPLES_PER_FRAME = PCM_RATE / FPS;
export const MAX_FRAMES = 600, MAX_PCM_BYTES = PCM_RATE * 2 * 25;

const refuse = code => { throw Object.assign(new Error(code), { code }); };

/** Klippets rutor för så många byte PCM (24 kHz mono s16le): talet plus endpointens tystnad före och efter. */
export function pcmFrames(byteCount) {
  if (!Number.isSafeInteger(byteCount) || byteCount <= 0 || byteCount % 2) refuse('invalid_pcm');
  return Math.floor((byteCount / 2 + LEAD_SAMPLES + TRAIL_SAMPLES) / SAMPLES_PER_FRAME);
}

/** Stigande följder blir en rad [tagning, första, antal]; allt annat en rad per ruta. */
export function compressRows(take, frames) {
  const rows = [];
  for (const frame of frames) {
    const last = rows.at(-1);
    if (last && last[1] + last[2] === frame) last[2] += 1;
    else rows.push([take, frame, 1]);
  }
  return rows;
}

/** Ruteplanen (pingpong) över bankens källmängd {clips: [{videoId, frameCount}], rest: {videoId, frame}}: exakt total rutor. */
export function talbasRows(sources, total) {
  if (!Number.isSafeInteger(total) || total < 1 || total > MAX_FRAMES) refuse('talbas_too_long');
  const rest = sources?.rest, clip = (sources?.clips ?? []).find(row => row.videoId === rest?.videoId);
  if (!clip) refuse('talbas_rest_clip_missing');
  const start = rest.frame, count = clip.frameCount, reach = Math.floor((total - 1) / 2);
  let direction;
  if (start + reach < count) direction = 1;
  else if (start - reach >= 0) direction = -1;
  else refuse('talbas_too_short');
  return compressRows(`clip-${rest.videoId}`, Array.from({ length: total }, (_, k) => start + direction * Math.min(k, total - 1 - k)));
}

/** Planen som (tagning, ruta) per bildruta; 'vila' blir vilorutans tagning och ruta. */
export function expandRows(sources, rows) {
  const out = [];
  for (const [take, first, count] of rows) {
    for (let i = 0; i < count; i += 1) out.push(take === 'vila' ? [`clip-${sources.rest.videoId}`, sources.rest.frame] : [take, first + i]);
  }
  return out;
}
