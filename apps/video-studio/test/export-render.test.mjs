// Integrationsprov: renderar cirka 1 s av palma-man-boden i halv upplösning (rutorna 590–613, där talet
// "win" börjar på ruta 599) genom headless Chrome och ffmpeg, och kontrollerar filen med ffprobe.
// Hoppas över med en orsak när playwright-core, Chrome, ffmpeg eller importerade media saknas.
// Appen har inga koordinatfiler i Git: saknas appens coordinates/ kopieras fixturen
// test/fixtures/studio-root/coordinates/ dit för provet och tas bort efteråt (servern och exporten läser
// appmappens coordinates/). Finns mappen redan (snabblägets steg 7 i en worktree) används den som den är.
// VIDEO_STUDIO_EXPORT_URL pekar på en studio som redan kör; annars startas en egen på en ledig port.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportTools, exportVideo, launchBrowser } from '../lib/export/render.mjs';
import { portFree, startStudioServer } from '../lib/export/server.mjs';
import { skapaUrl } from '../lib/base-path.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const coordinates = join(root, 'coordinates');
const fixture = fileURLToPath(new URL('./fixtures/studio-root/coordinates/', import.meta.url));
// Bara en mapp som provet själv skapar tas bort efteråt.
const borrowFixture = !existsSync(coordinates);

async function reason() {
  if (borrowFixture) { if (!existsSync(join(fixture, 'scenes', 'palma-man-boden.json'))) return 'fixturen saknar scenen palma-man-boden'; }
  else if (!existsSync(join(coordinates, 'scenes', 'palma-man-boden.json'))) return 'appens coordinates/ finns men saknar scenen palma-man-boden';
  const tools = exportTools(root);
  if (!tools.ffmpeg || !tools.ffprobe) return 'ffmpeg/ffprobe saknas i studio.local.json (tools)';
  if (!existsSync(join(root, 'workspace', 'media', 'index.json'))) return 'workspace/media saknas (kör npm run media:import)';
  if (!existsSync(join(root, 'workspace', 'media', 'dealers', 'palma-man', 'speech', 'palma-man_win-sv-1.mp4'))) return 'palma-man saknas i workspace/media';
  try { const { browser } = await launchBrowser({ root }); await browser.close(); } catch (error) { return `ingen webbläsare: ${String(error.message).split('\n')[0].slice(0, 160)}`; }
  return false;
}
const skip = await reason();

test('1 s i halv upplösning blir H.264 yuv420p 960×540, 24 fps, 24 rutor, med talets ljudspår', { skip, timeout: 420_000 }, async () => {
  const out = await mkdtemp(join(tmpdir(), 'video-studio-export-'));
  let server = null, borrowed = false;
  try {
    if (borrowFixture) { cpSync(fixture, coordinates, { recursive: true, errorOnExist: true, force: false }); borrowed = true; }
    let baseUrl = process.env.VIDEO_STUDIO_EXPORT_URL;
    if (!baseUrl) {
      let port = 64693;
      while (!(await portFree(port)) && port < 64720) port++;
      server = await startStudioServer({ root, port, logDir: out, waitPath: skapaUrl('/scen?export=1&scene=palma-man-boden') });
      baseUrl = server.url;
    }
    const phases = new Set();
    const { paths, manifest } = await exportVideo({ root, sceneId: 'palma-man-boden', from: '590f', to: '614f', half: true, baseUrl, exportsDir: out, onProgress: event => phases.add(event.phase) });
    assert.ok(paths.mp4.startsWith(out));
    assert.deepEqual([...phases].filter(phase => ['browser', 'render', 'encode', 'done'].includes(phase)), ['browser', 'render', 'encode', 'done']);
    const { video, audio } = manifest.probe;
    assert.deepEqual([video.codec, video.pixFmt, video.width, video.height, video.fps, video.frames], ['h264', 'yuv420p', 960, 540, 24, 24]);
    assert.ok(audio, 'talet ger ett ljudspår');
    assert.deepEqual([audio.codec, audio.sampleRate, audio.channels], ['aac', 48000, 2]);
    assert.equal(manifest.audio.length, 1);
    assert.equal(manifest.audio[0].delayMs, 9 * 1000 / 24, 'talet börjar 9 rutor in');
    assert.deepEqual([manifest.frames.from, manifest.frames.to, manifest.frames.count, manifest.frames.half], [590, 614, 24, true]);
    const written = JSON.parse(await readFile(paths.json, 'utf8'));
    assert.equal(written.output.sha256, manifest.output.sha256);
    assert.ok(written.coordinates.length >= 4 && written.coordinates.every(row => /^[a-f0-9]{64}$/.test(row.sha256)));
    assert.ok(written.media.files.some(row => row.path === 'dealers/palma-man/speech/palma-man_win-sv-1.mp4' && row.status === 'ok'));
    assert.ok(written.media.files.every(row => row.status !== 'sha-mismatch' && row.status !== 'missing'), JSON.stringify(written.media.files.filter(row => row.status !== 'ok')));
    assert.ok(written.ffmpeg.args.includes('libx264') && written.ffmpeg.args.includes('+faststart'));
    assert.match(written.git.head ?? '', /^[a-f0-9]{40}$/);
  } finally {
    if (server) await server.stop();
    if (borrowed) await rm(coordinates, { recursive: true, force: true });
    await rm(out, { recursive: true, force: true }).catch(() => {});
  }
});
