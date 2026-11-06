// Lägger entré- och utgångsklippen (scen\robot_scen_enter_01.mp4, robot_scen_exit_01.mp4) i klippkartan under
// transition.scene/enter och /exit, role "standard". Läser repots clip-naming.mjs (facket ur filnamnet) och mp4-media-timing.mjs.
// Kan köras om: tidigare rader för samma filer tas bort först. (agent-z 2026-11-05)
// node add_scene.mjs <repo> <klippkarta.json> <scen-mapp>
import { readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [repoArg, mapArg, dirArg] = process.argv.slice(2);
if (!repoArg || !mapArg || !dirArg) { console.error('node add_scene.mjs <repo> <klippkarta.json> <scen-mapp>'); process.exit(2); }
const repo = resolve(repoArg), dir = resolve(dirArg);
const load = rel => import(pathToFileURL(join(repo, rel)).href);
const { parseClipFilename } = await load('packages/presentation/contracts/clip-naming.mjs');
const { inspectMp4Timing } = await load('apps/studio/lib/mp4-media-timing.mjs');
const NOTE = 'Dealerplansversion (1080x1920, grön #00FF00-skärm, stum, 24 fps). Produktens v46 kräver ett OPAKT helscensklipp 1920x1080 '
  + 'med inbakad miljö i transition.scene/enter|exit; helscensversionen komponeras i studion när bakgrunden är vald. Det här klippet är källan till den, '
  + 'inte filen som binds i rummet.';
const SPECS = [
  { file: 'robot_scen_enter_01.mp4', situation: 'enter', startPose: 'TOM', endPose: 'VILA',
    measure: 'första rutan tom scen (robotpixlar 0,002 % av rutan); sista rutan siluett-IoU 0,975 mot VILA-bilden' },
  { file: 'robot_scen_exit_01.mp4', situation: 'exit', startPose: 'VILA', endPose: 'TOM',
    measure: 'första rutan siluett-IoU 0,977 mot VILA-bilden; sista rutan tom scen (robotpixlar 0,004 % av rutan)' },
];
const k = JSON.parse(readFileSync(mapArg, 'utf8'));
const files = new Set(SPECS.map(s => s.file));
k.clips = (k.clips ?? []).filter(c => !files.has(c.file));
for (const [slot, rows] of Object.entries(k.bySlot ?? {})) {
  k.bySlot[slot] = rows.filter(r => !files.has(r.file));
  if (!k.bySlot[slot].length) delete k.bySlot[slot];
}
for (const s of SPECS) {
  const path = join(dir, s.file), bytes = readFileSync(path), size = statSync(path).size;
  const t = inspectMp4Timing((a, b) => bytes.subarray(a, b), size);
  const hasAudio = (t.audio?.length ?? 0) > 0;
  if (hasAudio) throw Error(`${s.file}: har ljudspår`);
  const parsed = parseClipFilename(s.file, { path: `scen/${s.file}` });
  const slotId = `transition.scene/${s.situation}`;
  if (parsed.slotId !== slotId) throw Error(`${s.file}: tolkas som ${parsed.slotId ?? parsed.slotIds}, väntade ${slotId}`);
  if (!existsSync(`${path}.v3.json`)) throw Error(`${s.file}: saknar .v3.json`);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const clip = { file: s.file, folder: 'scen', slotId, eventId: 'transition.scene', situation: s.situation, kind: 'transition',
    startPose: s.startPose, endPose: s.endPose, role: 'standard', plane: 'dealer', width: 1080, height: 1920, fullScene: false,
    v3Manifest: `scen/${s.file}.v3.json`, poseCheck: s.measure, note: NOTE,
    sha256, size, frames: t.video.frameCount, fps: t.video.fps, hasAudio, seconds: +(t.video.frameCount / t.video.fps).toFixed(4) };
  k.clips.push(clip);
  (k.bySlot[slotId] ??= []).push({ file: s.file, folder: 'scen', variant: null, startPose: s.startPose, endPose: s.endPose, sha256, role: 'standard' });
  console.log(`${slotId}: scen/${s.file} ${clip.frames} rutor ${clip.fps} fps ${clip.seconds} s sha ${sha256.slice(0, 12)}…`);
}
k.sceneTransitions = { enter: 'scen/robot_scen_enter_01.mp4', exit: 'scen/robot_scen_exit_01.mp4', note: NOTE };
k.counts = { ...(k.counts ?? {}), clips: k.clips.length,
  byKind: k.clips.reduce((a, c) => (a[c.kind] = (a[c.kind] ?? 0) + 1, a), {}), slots: Object.keys(k.bySlot).length, sceneTransitions: 2 };
if (k.roles) {
  k.roles.standard = k.clips.filter(c => c.role === 'standard').length + (k.gesture ? 1 : 0);
  k.roles.variant = k.clips.filter(c => c.role === 'variant').map(c => (c.folder ? `${c.folder}/${c.file}` : c.file));
}
writeFileSync(mapArg, JSON.stringify(k, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(k.counts), `roller: standard ${k.roles?.standard}, variant ${k.roles?.variant?.length}`);
