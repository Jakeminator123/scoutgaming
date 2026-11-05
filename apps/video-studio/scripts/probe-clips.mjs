#!/usr/bin/env node
// Mäter dealerklipp med ffprobe och kontrollerar dealerfilerna i coordinates/dealers/.
//
//   node scripts/probe-clips.mjs <fil> [<fil> …]      mät filer och skriv JSON till stdout
//   node scripts/probe-clips.mjs --check [<dealer>]   jämför sha256, rutor, fps, längd och ljud mot källan
//   node scripts/probe-clips.mjs --fill [<dealer>]    fyll i uppmätta fält i dealerfilerna
//
// Källan är `source` (`<rot>:<relativ sökväg>`, rötterna i studio.local.json) eller, när
// den saknas, workspace/media/<path>. Skriptet läser bara källfilerna; det skriver endast
// till coordinates/dealers/*.json och bara med --fill. Inga nätanrop.
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEALERS = join(APP, 'coordinates', 'dealers');
const MEDIA = join(APP, 'workspace', 'media');

export function loadLocalConfig(file = join(APP, 'studio.local.json')) {
  if (!existsSync(file)) return { roots: {}, tools: {} };
  const config = JSON.parse(readFileSync(file, 'utf8'));
  return { roots: config.roots ?? {}, tools: config.tools ?? {} };
}

// "<rot>:<relativ sökväg>" → absolut sökväg. En okänd rot eller ".." ger ett fel.
export function resolveSource(source, roots) {
  const match = /^([a-z][a-z0-9-]*):(.+)$/.exec(String(source ?? ''));
  if (!match) throw new Error(`ogiltig source: ${source}`);
  const [, root, relative] = match;
  if (!Object.hasOwn(roots, root)) throw new Error(`okänd rot "${root}" i ${source} (studio.local.json)`);
  if (isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) throw new Error(`ogiltig relativ sökväg i ${source}`);
  return join(roots[root], relative);
}

export function sha256File(file) {
  return new Promise((done, fail) => {
    const hash = createHash('sha256');
    createReadStream(file).on('error', fail).on('data', chunk => hash.update(chunk)).on('end', () => done(hash.digest('hex')));
  });
}

const rate = text => {
  const [n, d] = String(text ?? '').split('/').map(Number);
  return Number.isFinite(n) && Number.isFinite(d) && d > 0 ? n / d : null;
};

// Rutor räknas genom avkodning (-count_frames), så att längden är exakt.
export async function probeFile(file, { ffprobe = loadLocalConfig().tools.ffprobe ?? 'ffprobe' } = {}) {
  const { stdout } = await run(ffprobe, ['-v', 'error', '-count_frames', '-show_entries',
    'stream=index,codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,nb_read_frames,nb_frames,duration:format=duration,size',
    '-of', 'json', file], { maxBuffer: 1 << 24, windowsHide: true });
  const info = JSON.parse(stdout);
  const video = info.streams.find(stream => stream.codec_type === 'video');
  if (!video) throw new Error(`ingen videoström i ${file}`);
  const fpsRaw = rate(video.avg_frame_rate) ?? rate(video.r_frame_rate);
  const fps = fpsRaw && Math.abs(fpsRaw - Math.round(fpsRaw)) < 0.01 ? Math.round(fpsRaw) : fpsRaw;
  const frames = Number(video.nb_read_frames ?? video.nb_frames);
  return {
    sha256: await sha256File(file),
    size: Number(info.format?.size),
    width: video.width, height: video.height, codec: video.codec_name,
    fps, frames,
    durationMs: fps ? Math.round(frames * 1000 / fps) : Math.round(Number(info.format?.duration) * 1000),
    containerDurationMs: Math.round(Number(info.format?.duration) * 1000),
    hasAudio: info.streams.some(stream => stream.codec_type === 'audio'),
  };
}

export function clipFile(clip, roots) {
  return clip.source ? resolveSource(clip.source, roots) : join(MEDIA, ...String(clip.path).split('/'));
}

const MEASURED = ['sha256', 'frames', 'fps', 'durationMs', 'hasAudio', 'width', 'height'];

function dealerFiles(only) {
  if (!existsSync(DEALERS)) return [];
  return readdirSync(DEALERS).filter(name => name.endsWith('.json'))
    .filter(name => !only || name === `${only}.json`).map(name => join(DEALERS, name));
}

// Mäter varje unik källfil en gång, även när flera fack delar samma fil.
async function measureDealer(dealer, roots, tools, cache) {
  const entries = [...(dealer.reference ? [dealer.reference] : []), ...(dealer.clips ?? [])];
  const results = [];
  for (const entry of entries) {
    const file = clipFile(entry, roots);
    if (!cache.has(file)) {
      cache.set(file, existsSync(file)
        ? (entry === dealer.reference ? sha256File(file).then(sha256 => ({ sha256 })) : probeFile(file, { ffprobe: tools.ffprobe }))
        : Promise.resolve(null));
    }
    results.push({ entry, file, probe: await cache.get(file) });
  }
  return results;
}

async function main(argv) {
  const { roots, tools } = loadLocalConfig();
  const mode = argv[0] === '--check' ? 'check' : argv[0] === '--fill' ? 'fill' : 'probe';
  if (mode === 'probe') {
    if (!argv.length) { console.error('ange filer, --check eller --fill'); return 2; }
    const out = [];
    for (const file of argv) out.push({ file, ...(await probeFile(resolve(file), { ffprobe: tools.ffprobe })) });
    console.log(JSON.stringify(out, null, 2));
    return 0;
  }
  let problems = 0, checked = 0;
  const cache = new Map();
  for (const path of dealerFiles(argv[1])) {
    const dealer = JSON.parse(readFileSync(path, 'utf8'));
    const rows = await measureDealer(dealer, roots, tools, cache);
    for (const { entry, file, probe } of rows) {
      checked++;
      if (!probe) { problems++; console.log(`SAKNAS ${dealer.id} ${entry.path} (${file})`); continue; }
      if (mode === 'fill') {
        for (const key of MEASURED) if (probe[key] !== undefined) entry[key] = probe[key];
        continue;
      }
      const diff = MEASURED.filter(key => probe[key] !== undefined && entry[key] !== undefined && entry[key] !== probe[key]);
      if (entry.sha256 !== probe.sha256 && !diff.includes('sha256')) diff.push('sha256');
      if (diff.length) {
        problems++;
        console.log(`AVVIKER ${dealer.id} ${entry.slot ?? 'reference'} ${entry.path}: ${diff.map(key => `${key} ${entry[key]} ≠ ${probe[key]}`).join(', ')}`);
      }
    }
    if (mode === 'fill') writeFileSync(path, JSON.stringify(dealer, null, 2) + '\n');
    console.log(`${mode === 'fill' ? 'ifylld' : 'kontrollerad'}: ${dealer.id} (${rows.length} poster)`);
  }
  console.log(`${checked} poster, ${problems} avvikelser`);
  return problems ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => { console.error(error.message); process.exitCode = 1; });
}
