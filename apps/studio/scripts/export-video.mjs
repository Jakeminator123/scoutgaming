#!/usr/bin/env node
// Exporterar en scen till MP4 (H.264, yuv420p, 24 fps, CRF 18) med ett manifest, och härleder
// lobbymedia för scenens dealer. README §2.
//
//   node scripts/export-video.mjs --scene palma-man-boden [--view mobile] [--port 64690 | --start]
//        [--from 2] [--to 3.5 | --to 84f] [--half] [--jpeg]
//        [--lobby-media | --lobby-only] [--env-still <sekunder>] [--json-progress]
//
// --start startar en egen `next start` (eller `next dev` utan bygge, --start-mode dev|start) på
// --port (förval 64692) och stoppar den efteråt med sitt eget PID. Utan --start används en studio
// som redan kör på --port (förval 64690). Allt skrivs under workspace/exports/.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSceneBundle, environmentStill, exportTools, exportVideo, gitState } from '../lib/export/render.mjs';
import { studioUrl } from '../lib/base-path.mjs';
import { writeLobbyMedia } from '../lib/export/lobby.mjs';
import { startStudioServer } from '../lib/export/server.mjs';
import { VIEWS } from '../lib/export/plan.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FLAGS = new Set(['start', 'half', 'jpeg', 'lobby-media', 'lobby-only', 'json-progress', 'help']);

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) throw new Error(`Okänt argument ${arg}`);
    const [name, inline] = arg.slice(2).split(/=(.*)/s, 2);
    if (FLAGS.has(name)) { out[name] = inline === undefined ? true : inline !== 'false'; continue; }
    const value = inline ?? argv[++i];
    if (value === undefined || value.startsWith('--')) throw new Error(`--${name} behöver ett värde`);
    out[name] = value;
  }
  return out;
}

const usage = `node scripts/export-video.mjs --scene <id> [--view desktop|mobile] [--port N | --start [--start-mode dev|start]]
  [--from <s|Nf>] [--to <s|Nf>] [--half] [--jpeg] [--lobby-media | --lobby-only] [--env-still <s>] [--json-progress]`;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.scene) { console.log(usage); process.exitCode = args.help ? 0 : 2; return; }
  if (args.view && !VIEWS.includes(args.view)) throw new Error(`--view ska vara ${VIEWS.join(' eller ')}`);
  const json = Boolean(args['json-progress']);
  const emit = event => { if (json) process.stdout.write(`${JSON.stringify(event)}\n`); };
  const say = text => { if (json) emit({ type: 'log', text }); else console.log(text); };
  let lastLine = 0;
  const progress = event => {
    if (json) { emit({ type: 'progress', ...event }); return; }
    const now = Date.now();
    if (event.phase === 'render' && now - lastLine < 5000 && event.frame !== event.frames) return;
    lastLine = now;
    const eta = event.etaMs ? `, cirka ${Math.round(event.etaMs / 1000)} s kvar` : '';
    const frames = event.frames ? ` ${event.frame}/${event.frames}` : '';
    console.log(`[${((event.elapsedMs ?? 0) / 1000).toFixed(1)} s] ${event.phase}${frames}${eta}`);
  };

  const result = { type: 'result', scene: args.scene, video: null, lobbyMedia: null, environment: null };
  let server = null;
  try {
    const port = Number(args.port ?? (args.start ? 64692 : 64690));
    if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error('--port ska vara ett portnummer');
    const needsBrowser = !args['lobby-only'] || args['env-still'] !== undefined;
    let baseUrl = `http://127.0.0.1:${port}`;
    if (needsBrowser && args.start) {
      say(`Startar en egen studio på ${baseUrl} …`);
      server = await startStudioServer({ root, port, mode: args['start-mode'] ?? 'auto', logDir: join(root, 'workspace', 'exports', 'logs'), waitPath: studioUrl(`/scen?export=1&scene=${encodeURIComponent(args.scene)}`) });
      baseUrl = server.url;
      say(`Studion kör (${server.mode}, PID ${server.pid}).`);
      emit({ type: 'server', pid: server.pid, mode: server.mode, url: server.url });
    }
    if (!args['lobby-only']) {
      const { paths, manifest } = await exportVideo({ root, sceneId: args.scene, view: args.view ?? null, from: args.from ?? null, to: args.to ?? null, half: Boolean(args.half), baseUrl, onProgress: progress, format: args.jpeg ? 'jpeg' : 'png' });
      result.video = { mp4: paths.mp4, json: paths.json, relative: `${paths.relative}.mp4`, frames: manifest.frames.count, probe: manifest.probe, timing: manifest.timing, warnings: manifest.warnings };
      say(`MP4: ${paths.mp4}`);
      say(`Manifest: ${paths.json}`);
      say(`ffprobe: ${JSON.stringify(manifest.probe)}`);
      say(`Tid: ${(manifest.timing.totalMs / 1000).toFixed(1)} s (${manifest.timing.perFrameMs} ms per ruta)`);
    }
    if (args['lobby-media'] || args['lobby-only']) {
      progress({ phase: 'lobby-media' });
      const { docs } = await readSceneBundle(root, args.scene);
      if (!docs.dealer) throw new Error(`Scenen ${args.scene} har ingen dealer.`);
      const lobby = await writeLobbyMedia({ root, dealer: docs.dealer, tools: exportTools(root), git: await gitState(root) });
      result.lobbyMedia = { dir: lobby.dir, files: lobby.files, crop: lobby.record.crop, measure: lobby.record.measure, warnings: lobby.record.warnings, still: lobby.record.still, loop: lobby.record.loop };
      say(`Lobbymedia: ${lobby.dir} (utsnitt ${JSON.stringify(lobby.record.crop)}, mätning ${JSON.stringify(lobby.record.measure)})`);
    }
    if (args['env-still'] !== undefined) {
      const seconds = Number(args['env-still']);
      if (!Number.isFinite(seconds) || seconds < 0) throw new Error('--env-still ska vara sekunder ≥ 0');
      const record = await environmentStill({ root, sceneId: args.scene, atMs: seconds * 1000, baseUrl });
      result.environment = record;
      say(`Miljöns lobbybild (inget kontrakt än): ${record.files.map(file => file.file).join(', ')}`);
    }
    emit(result);
  } finally {
    if (server) { await server.stop(); say(`Studion på port ${server.url.split(':').pop()} stoppad (PID ${server.pid}).`); }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    if (process.argv.includes('--json-progress')) process.stdout.write(`${JSON.stringify({ type: 'error', message: error.message })}\n`);
    console.error(`Exporten misslyckades: ${error.message}`);
    process.exitCode = 1;
  });
}
