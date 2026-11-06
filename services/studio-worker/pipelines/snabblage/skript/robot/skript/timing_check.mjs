// Repots MP4-läsare (apps/studio/lib/mp4-media-timing.mjs) på alla .mp4 i en eller flera mappar. Läser bara.
// node timing_check.mjs <repo> <mapp> [<mapp> ...]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const [repo, ...dirs] = process.argv.slice(2);
const { inspectMp4Timing } = await import(pathToFileURL(join(repo, 'apps/studio/lib/mp4-media-timing.mjs')).href);
let ok = 0; const bad = [];
for (const dir of dirs) for (const f of readdirSync(dir).filter(f => f.endsWith('.mp4')).sort()) {
  const p = join(dir, f), b = readFileSync(p);
  try { const t = inspectMp4Timing((s, e) => b.subarray(s, e), statSync(p).size); ok++; console.log(`OK  ${f}: ${t.video.frameCount} rutor ${t.video.fps} fps ljud ${(t.audio?.length ?? 0) > 0}`); }
  catch (e) { bad.push(`${f}: ${e.code ?? ''} ${e.message}`); }
}
console.log(`ok ${ok}, fel ${bad.length}`); for (const x of bad) console.log('FEL ' + x);
process.exitCode = bad.length ? 1 : 0;
