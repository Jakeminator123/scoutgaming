#!/usr/bin/env node
// Kopierar varje mediapost i coordinates/**/*.json från sin källa ("<rot>:<sökväg>", rötterna i den
// gitignorerade studio.local.json) till workspace/media/<path>, kontrollerar sha256 och skriver
// workspace/media/index.json (README §2). En post utan källa ska redan ligga i workspace/media.
// Läser källmapparna, skriver aldrig dit. Inga nätverksanrop.
//
//   node scripts/import-media.mjs            importera och skriv index
//   node scripts/import-media.mjs --check    bara kontrollera det som redan ligger i workspace/media
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { copyFile, mkdir, open, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isSafeMediaPath, mediaEntries, parseSource } from '../lib/coordinates/validate.mjs';

export const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function sha256File(file) {
  const hash = createHash('sha256');
  await new Promise((done, reject) => createReadStream(file).on('data', chunk => hash.update(chunk)).on('end', done).on('error', reject));
  return hash.digest('hex');
}

/** Bredd och höjd ur filhuvudet för PNG, WebP (VP8, VP8L, VP8X) och JPEG. Annars null. */
export function imageSize(buffer) {
  if (buffer.length >= 24 && buffer.readUInt32BE(0) === 0x89504e47) return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  if (buffer.length >= 30 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buffer.toString('ascii', 12, 16);
    if (chunk === 'VP8 ') return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L') { const bits = buffer.readUInt32LE(21); return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }; }
    if (chunk === 'VP8X') return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
  }
  if (buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) { offset++; continue; }
      const marker = buffer[offset + 1], length = buffer.readUInt16BE(offset + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
      offset += 2 + length;
    }
  }
  return null;
}

async function headerSize(file) {
  const handle = await open(file, 'r');
  try { const buffer = Buffer.alloc(65536); const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0); return imageSize(buffer.subarray(0, bytesRead)); }
  finally { await handle.close(); }
}

/** Mått för video via ffprobe (tools.ffprobe i studio.local.json), om den finns. */
function videoInfo(file, ffprobe) {
  if (!ffprobe || !existsSync(ffprobe)) return null;
  const run = spawnSync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', 'stream=width,height,r_frame_rate,nb_read_packets:format=duration', '-of', 'json', file], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  if (run.status !== 0) return null;
  try {
    const data = JSON.parse(run.stdout), stream = data.streams?.[0] ?? {};
    const [num, den] = String(stream.r_frame_rate ?? '0/1').split('/').map(Number);
    return { width: stream.width ?? null, height: stream.height ?? null, fps: den ? num / den : null,
      frames: stream.nb_read_packets ? Number(stream.nb_read_packets) : null, durationSec: data.format?.duration ? Number(data.format.duration) : null };
  } catch { return null; }
}

export function readLocalConfig(root = APP_ROOT) {
  const file = join(root, 'studio.local.json');
  if (!existsSync(file)) throw new Error('studio.local.json saknas. Kopiera studio.example.json och fyll i rötterna.');
  const config = JSON.parse(readFileSync(file, 'utf8'));
  if (!config?.roots || typeof config.roots !== 'object') throw new Error('studio.local.json saknar roots');
  return config;
}

/** "<rot>:<relativ sökväg>" → absolut sökväg i roten, aldrig utanför den. */
export function resolveSource(source, roots) {
  const parsed = parseSource(source);
  if (!parsed) throw new Error(`Ogiltig källa: ${source}`);
  const base = roots[parsed.root];
  if (!base) throw new Error(`Roten ${parsed.root} saknas i studio.local.json`);
  const absoluteBase = resolve(base), file = resolve(absoluteBase, ...parsed.relative.split('/'));
  if (!file.startsWith(absoluteBase + sep)) throw new Error(`Källan pekar utanför roten: ${source}`);
  return file;
}

export async function coordinateFiles(root = APP_ROOT) {
  const base = join(root, 'coordinates'), out = [];
  const walk = async directory => {
    let entries = [];
    try { entries = await readdir(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith('.json')) out.push(full);
    }
  };
  await walk(base);
  return out;
}

/** Samlar mediaposterna per sökväg. Två filer som pekar på samma sökväg måste ha samma sha256 och källa. */
export async function collectMedia(root = APP_ROOT) {
  const media = new Map(), problems = [];
  for (const file of await coordinateFiles(root)) {
    const name = relative(join(root, 'coordinates'), file).split(sep).join('/').replace(/\.json$/, '');
    let doc;
    try { doc = JSON.parse(await readFile(file, 'utf8')); } catch (error) { problems.push(`${name}: ogiltig JSON (${error.message})`); continue; }
    for (const { at, entry } of mediaEntries(doc)) {
      if (!isSafeMediaPath(entry.path)) { problems.push(`${name} ${at}: ogiltig sökväg ${entry.path}`); continue; }
      const current = media.get(entry.path);
      if (current) {
        if (current.sha256 !== entry.sha256 || (current.source ?? null) !== (entry.source ?? null)) problems.push(`${name} ${at}: ${entry.path} har annan sha256 eller källa än ${current.coordinates[0]}`);
        current.coordinates.push(`${name}#${at}`);
      } else media.set(entry.path, { path: entry.path, sha256: entry.sha256, source: entry.source ?? null, coordinates: [`${name}#${at}`] });
    }
  }
  return { media: [...media.values()].sort((a, b) => a.path.localeCompare(b.path)), problems };
}

export async function importMedia({ root = APP_ROOT, check = false, log = console.log } = {}) {
  const config = readLocalConfig(root), roots = config.roots ?? {}, ffprobe = config.tools?.ffprobe;
  const mediaRoot = join(root, 'workspace', 'media');
  const { media, problems } = await collectMedia(root);
  const files = {};
  let copied = 0;
  for (const item of media) {
    const target = resolve(mediaRoot, ...item.path.split('/'));
    if (!target.startsWith(mediaRoot + sep)) { problems.push(`${item.path}: utanför workspace/media`); continue; }
    const entry = { sha256: null, expectedSha256: item.sha256, bytes: null, width: null, height: null, source: item.source, status: 'missing', coordinates: item.coordinates };
    try {
      let present = existsSync(target) && (await sha256File(target)) === item.sha256;
      if (!present && item.source && !check) {
        const from = resolveSource(item.source, roots);
        if (!existsSync(from)) { entry.status = 'source-missing'; entry.error = 'Källfilen finns inte'; files[item.path] = entry; continue; }
        await mkdir(dirname(target), { recursive: true });
        const temporary = `${target}.import-${process.pid}.tmp`;
        await copyFile(from, temporary);
        await rename(temporary, target);
        copied++;
      }
      if (existsSync(target)) {
        entry.sha256 = await sha256File(target);
        entry.bytes = (await stat(target)).size;
        entry.status = entry.sha256 === item.sha256 ? 'ok' : 'sha-mismatch';
        if (/\.(png|webp|jpe?g)$/i.test(item.path)) Object.assign(entry, await headerSize(target) ?? {});
        if (/\.(mp4|webm|mov)$/i.test(item.path)) Object.assign(entry, videoInfo(target, ffprobe) ?? {});
      }
    } catch (error) { entry.status = entry.status === 'missing' ? 'source-missing' : entry.status; entry.error = error.message; }
    files[item.path] = entry;
  }
  const index = { schemaVersion: 1, generatedAt: new Date().toISOString(), files };
  await mkdir(mediaRoot, { recursive: true });
  await writeFile(join(mediaRoot, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  const counts = Object.values(files).reduce((sum, entry) => ({ ...sum, [entry.status]: (sum[entry.status] ?? 0) + 1 }), {});
  log(`Media: ${media.length} filer, ${copied} kopierade · ${Object.entries(counts).map(([status, count]) => `${status} ${count}`).join(' · ') || 'inga'}`);
  for (const [path, entry] of Object.entries(files)) if (entry.status !== 'ok') log(`  ${entry.status}: ${path}${entry.error ? ` (${entry.error})` : ''}`);
  for (const problem of problems) log(`  problem: ${problem}`);
  return { index, problems, copied };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  importMedia({ check: process.argv.includes('--check') }).then(({ index, problems }) => {
    const bad = Object.values(index.files).filter(entry => entry.status !== 'ok').length;
    process.exitCode = bad || problems.length ? 1 : 0;
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}
