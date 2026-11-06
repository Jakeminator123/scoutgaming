// Lobbymedia (capability v47) i exakt produktens format: dealerns lobbybild (PNG 720×720 med alfa) och tysta
// lobbyloop (MP4 540×540, högst 4 s) härleds ur grundloopen med motorns egen kod
// (packages/presentation/server/lobby-media-derivation.mjs: measureFrame på första rutan, lobbyCropFor,
// produktens nyckel som lut2, stillbilden friställd med alfa och loopen över vit duk). Studion kopierar ingen matematik; den anropar samma funktion
// och skriver filerna till workspace/exports/lobbymedia/<dealerId>/. Härledningen är ingen visuell acceptans.
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { deriveLobbyMediaFiles, lobbyCropFor, lobbyKeyParameters } from '../../../../packages/presentation/server/lobby-media-derivation.mjs';
import { LOBBY_MEDIA_PLANE, LOBBY_MEDIA_ROLE } from '../../../../packages/presentation/contracts/lobby-media.mjs';
import { resolveExistingMediaPath } from '../coordinates/media.mjs';
import { clipRole } from '../clipmap/timeline.mjs';
import { sha256Bytes, sha256File } from '../v3/measure.mjs';

export const LOBBY_MEDIA_CAPABILITY = 47;
export const LOBBY_MEDIA_FILES = Object.freeze({ still: 'lobbybild.png', loop: 'lobbyloop.mp4', record: 'lobbymedia.json' });
export const LOBBY_MEDIA_SCHEMA = 'scoutgaming-video-studio-lobby-media/1';
export { LOBBY_MEDIA_PLANE, lobbyCropFor };
const ID = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
const fail = (message, code) => { throw Object.assign(new Error(message), { code, statusCode: 422 }); };

/**
 * Grundloopen: dealerns klipp i facket idle.ready/ (produktens `idle.ready`, baslinjen utan utlösare).
 * Ett standardklipp går före en fackvariant (role: variant, t.ex. ett vilobeteende), och ett bekräftat
 * klipp före ett obekräftat; annars det första i filen, som studions vila.
 */
export function baseLoopOf(dealer) {
  const all = (dealer?.clips ?? []).filter(clip => clip?.slot === 'idle.ready/' && typeof clip.path === 'string');
  if (!all.length) fail(`Dealern ${dealer?.id ?? '?'} har inget klipp i idle.ready/ att härleda lobbymedia ur.`, 'lobby_media_no_base');
  const standard = all.filter(clip => clipRole(clip) === 'standard'), idle = standard.length ? standard : all;
  return idle.find(clip => clip.confirmed !== false) ?? idle[0];
}

/** Dealerfilens nyckel som produktens compositing (dealer-compositing.mjs): green-screen med tröskel, mjukhet och despill. */
export function lobbyCompositing(dealer) {
  const chroma = dealer?.chroma ?? {};
  const compositing = { mode: 'green-screen', threshold: chroma.threshold ?? 0.23, softness: chroma.softness ?? 0.15, despill: chroma.despill ?? 0 };
  lobbyKeyParameters(compositing); // samma kontroll som motorn gör (kastar för annat än green-screen)
  return compositing;
}

const writeAtomic = async (file, bytes) => { const temp = `${file}.${process.pid}.tmp`; await writeFile(temp, bytes); await rename(temp, file); };

/**
 * Härleder och skriver lobbymedia för en dealer. Returnerar posten som också står i lobbymedia.json.
 * `tools` är { ffmpeg, ffprobe } ur studio.local.json.
 */
export async function writeLobbyMedia({ root, dealer, tools, git = null, now = new Date() }) {
  root = resolve(root);
  if (!ID.test(dealer?.id ?? '')) fail('Ogiltigt dealer-id.', 'lobby_media_dealer');
  if (!tools?.ffmpeg || !tools?.ffprobe) fail('ffmpeg eller ffprobe saknas i studio.local.json.', 'lobby_media_tools');
  const base = baseLoopOf(dealer);
  const basePath = await resolveExistingMediaPath(base.path, { root });
  if (!basePath) fail(`Grundloopen ${base.path} finns inte i workspace/media; kör npm run media:import.`, 'lobby_media_base_missing');
  const sourceSha256 = await sha256File(basePath);
  const compositing = lobbyCompositing(dealer);
  const started = Date.now();
  // Motorns härledning, med metadata som grundloopens klassning (kind idle, eventId idle.ready).
  const derived = await deriveLobbyMediaFiles({
    basePath, ffmpeg: tools.ffmpeg, ffprobe: tools.ffprobe,
    metadata: { dealerId: dealer.id, eventId: 'idle.ready', kind: 'idle', compositing },
  });
  const dir = join(root, 'workspace', 'exports', 'lobbymedia', dealer.id);
  await mkdir(dir, { recursive: true });
  const stillFile = join(dir, LOBBY_MEDIA_FILES.still), loopFile = join(dir, LOBBY_MEDIA_FILES.loop);
  await writeAtomic(stillFile, derived.still.bytes);
  await writeAtomic(loopFile, derived.loop.bytes);
  const fileFacts = (part, name) => ({ file: name, contentType: part.contentType, width: part.width, height: part.height, size: part.bytes.length, sha256: sha256Bytes(part.bytes), ...(part.video ? { video: part.video } : {}) });
  const record = {
    schema: LOBBY_MEDIA_SCHEMA,
    capability: LOBBY_MEDIA_CAPABILITY,
    role: LOBBY_MEDIA_ROLE,
    contract: 'packages/presentation/contracts/lobby-media.mjs',
    derivation: 'packages/presentation/server/lobby-media-derivation.mjs (deriveLobbyMediaFiles)',
    note: 'Härledd med motorns kod ur grundloopen. Inte uppladdad, inte bunden i Admin och ingen visuell acceptans.',
    dealerId: dealer.id,
    createdAt: now.toISOString(),
    git,
    plane: LOBBY_MEDIA_PLANE,
    source: { slot: base.slot, path: base.path, sha256: sourceSha256, declaredSha256: base.sha256 ?? null, matches: base.sha256 ? base.sha256 === sourceSha256 : null },
    compositing,
    still: fileFacts(derived.still, LOBBY_MEDIA_FILES.still),
    loop: fileFacts(derived.loop, LOBBY_MEDIA_FILES.loop),
    crop: derived.crop,
    measure: derived.measure,
    warnings: derived.warnings ?? [],
    durationMs: Date.now() - started,
  };
  const recordFile = join(dir, LOBBY_MEDIA_FILES.record);
  await writeAtomic(recordFile, `${JSON.stringify(record, null, 2)}\n`);
  return { dir, files: { still: stillFile, loop: loopFile, record: recordFile }, record };
}

/** Läser en dealers lobbymedia.json, eller null. */
export async function readLobbyMedia(root, dealerId) {
  if (!ID.test(dealerId ?? '')) return null;
  const file = join(resolve(root), 'workspace', 'exports', 'lobbymedia', dealerId, LOBBY_MEDIA_FILES.record);
  try { await stat(file); return JSON.parse(await readFile(file, 'utf8')); } catch { return null; }
}
