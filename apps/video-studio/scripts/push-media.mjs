#!/usr/bin/env node
// Lägger upp datorns workspace/media i studions lager på webben (README §9). Körs på Jakobs dator.
//
//   node scripts/push-media.mjs [--dry-run] [--only <prefix>]
//
// 1. Läser workspace/media/index.json och tar varje post med status ok och en filtyp som lagret tar
//    emot (lib/storage/keys.mjs MEDIA_TYPES; SVG och okända typer räknas upp och hoppas över).
// 2. Kontrollerar filens storlek och sha256 mot indexet och mäter video och bilder med ffprobe ur
//    studio.local.json (mått, bildtakt, antal rutor, längd, ljud).
// 3. Utan BLOB_READ_WRITE_TOKEN i miljön, eller med --dry-run: skriver bara planen. Annars laddas varje
//    fil upp som croupier/skapa/media/<sha256>.<ext> (oföränderlig, finns den redan räknas den som klar)
//    och indexet croupier/skapa/media/index.json får posterna med measuredBy: 'ffprobe' (etag, andra
//    poster lämnas orörda). Nyckeln läses bara ur miljön och skrivs aldrig ut; lagrets id visas.
import { readFile, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readLocalMediaIndexFile, resolveExistingMediaPath, writeMediaIndexEntries } from '../lib/coordinates/media.mjs';
import { blobTokenStore, createBlobStorage } from '../lib/storage/blob.mjs';
import { MEDIA_TYPES, maxMediaBytes, mediaExtension, mediaKey } from '../lib/storage/keys.mjs';
import { readTools } from '../lib/runway/tools.mjs';
import { factsFromProbe, ffprobeJson, sha256File } from '../lib/v3/measure.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const megabytes = bytes => `${(bytes / 1048576).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} MB`;

export function parseArgs(argv) {
  const out = { dryRun: false, only: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dry-run') out.dryRun = true;
    else if (argv[i] === '--only' && argv[i + 1] && !argv[i + 1].startsWith('--')) out.only = argv[++i];
    else throw new Error(`Okänt argument ${argv[i]}. Användning: node scripts/push-media.mjs [--dry-run] [--only <prefix>]`);
  }
  return out;
}

/** Planen: en rad per fil som lagret tar emot, och vad som hoppas över (med orsak). */
export async function planPush({ root: appRoot = root, only = null, tools = readTools(resolve(appRoot, 'studio.local.json')), probe = ffprobeJson } = {}) {
  const index = await readLocalMediaIndexFile({ root: appRoot });
  if (!index?.files) throw new Error('workspace/media/index.json saknas. Kör npm run media:import först.');
  const rows = [], skipped = [];
  for (const [path, entry] of Object.entries(index.files).sort(([a], [b]) => a.localeCompare(b))) {
    if (only && !path.startsWith(only)) continue;
    const ext = mediaExtension(path);
    if (!ext) { skipped.push({ path, reason: 'filtypen tas inte emot av lagret' }); continue; }
    if (entry?.status !== 'ok' || !/^[0-9a-f]{64}$/.test(entry.sha256 ?? '')) { skipped.push({ path, reason: `status ${entry?.status ?? 'okänd'}` }); continue; }
    const file = await resolveExistingMediaPath(path, { root: appRoot });
    if (!file) { skipped.push({ path, reason: 'filen saknas i workspace/media' }); continue; }
    const size = (await stat(file)).size, contentType = MEDIA_TYPES[ext];
    if (size > maxMediaBytes(contentType)) { skipped.push({ path, reason: `större än ${megabytes(maxMediaBytes(contentType))}` }); continue; }
    if ((await sha256File(file)) !== entry.sha256) { skipped.push({ path, reason: 'sha256 stämmer inte med indexet' }); continue; }
    // Video och bilder mäts med ffprobe; utan ffprobe läggs de inte upp (måtten ska vara uppmätta).
    let facts = null;
    if (contentType.startsWith('video/') || contentType.startsWith('image/')) {
      if (!tools.ffprobe) { skipped.push({ path, reason: 'ffprobe saknas i studio.local.json (tools.ffprobe)' }); continue; }
      try { facts = factsFromProbe(await probe(file, tools), contentType); } catch { skipped.push({ path, reason: 'ffprobe kunde inte mäta filen' }); continue; }
      if (contentType.startsWith('video/') && !facts.video) { skipped.push({ path, reason: 'ffprobe gav ingen bildtakt eller inget antal rutor' }); continue; }
    }
    const video = facts?.video ?? null;
    rows.push({
      path, file, key: mediaKey(entry.sha256, ext), sha256: entry.sha256, size, contentType,
      entry: {
        sha256: entry.sha256, expectedSha256: entry.expectedSha256 ?? entry.sha256, bytes: size,
        width: facts?.width ?? null, height: facts?.height ?? null, fps: video?.fps ?? null, frames: video?.frames ?? null,
        durationSec: video ? video.durationMs / 1000 : facts?.seconds ?? null, hasAudio: video ? video.hasAudio : null,
        source: entry.source ?? null, status: 'ok', coordinates: Array.isArray(entry.coordinates) ? entry.coordinates : [],
        contentType, key: mediaKey(entry.sha256, ext), ...(facts ? { measuredBy: 'ffprobe' } : {}),
      },
    });
  }
  return { rows, skipped };
}

/** Laddar upp planens filer och skriver indexet. `storage` kan bytas i prov. */
export async function pushMedia(plan, { storage, now = () => new Date(), log = () => {} } = {}) {
  let created = 0, existing = 0;
  for (const row of plan.rows) {
    const result = await storage.putImmutable(row.key, await readFile(row.file), { sha256: row.sha256, size: row.size, contentType: row.contentType });
    if (result.created) created += 1; else existing += 1;
    log(`${result.created ? 'uppladdad' : 'fanns redan'}  ${row.path}`);
  }
  const entries = Object.fromEntries(plan.rows.map(row => [row.path, { ...row.entry, uploadedAt: now().toISOString() }]));
  const written = await writeMediaIndexEntries(entries, { storage, now });
  return { created, existing, indexed: plan.rows.length, files: Object.keys(written?.index?.files ?? {}).length };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const plan = await planPush({ only: args.only });
  const bytes = plan.rows.reduce((sum, row) => sum + row.size, 0);
  console.log(`${plan.rows.length} filer (${megabytes(bytes)}) att lägga upp under croupier/skapa/media/; ${plan.skipped.length} hoppas över.`);
  for (const row of plan.skipped) console.log(`hoppar över  ${row.path}: ${row.reason}`);
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (args.dryRun || !token) {
    for (const row of plan.rows) console.log(`plan  ${row.path} → ${row.key} (${megabytes(row.size)}${row.entry.measuredBy ? `, ${row.entry.measuredBy}` : ''})`);
    console.log(token ? 'Torrkörning (--dry-run): inget laddades upp.' : 'Torrkörning: BLOB_READ_WRITE_TOKEN saknas i miljön, inget laddades upp.');
    return;
  }
  const store = blobTokenStore(token);
  console.log(`Lager: store_${store ?? '(okänt id)'}. Laddar upp…`);
  const result = await pushMedia(plan, { storage: createBlobStorage({ env: process.env }), log: line => console.log(line) });
  console.log(`Klart: ${result.created} uppladdade, ${result.existing} fanns redan, ${result.indexed} poster i indexet (${result.files} totalt).`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error?.message ?? String(error)); process.exitCode = 1; });
}
