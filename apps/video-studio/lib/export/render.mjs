// Videoexporten: headless Chromium (playwright-core) spelar /scen?export=1 ruta för ruta och strömmar
// skärmbilderna till ffmpeg (image2pipe → H.264). Tal-klippens ljud läggs i sitt läge med adelay/amix.
// Bara skriptet (scripts/export-video.mjs) importerar den här modulen; Next-routerna gör det aldrig,
// så att playwright-core aldrig hamnar i ett bygge. Inga nätanrop utom till den lokala studion.
import { spawn, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildTimeline } from '../clipmap/timeline.mjs';
import { skapaUrl } from '../base-path.mjs';
import { coordinatePath, loadCoordinate } from '../coordinates/store.mjs';
import { mediaBase, readMediaIndex, resolveExistingMediaPath } from '../coordinates/media.mjs';
import { mediaEntries } from '../coordinates/validate.mjs';
import { readTools } from '../runway/tools.mjs';
import { sha256File } from '../v3/measure.mjs';
import { VIEW_SIZE, audioPlan, buildManifest, exportPaths, ffmpegArgs, framePlan, frameTimeMs, insideRelative } from './plan.mjs';

const sha256Text = text => createHash('sha256').update(text).digest('hex');
const run = (bin, args, { cwd, timeoutMs = 60_000, maxBuffer = 16 * 1024 * 1024 } = {}) => new Promise((done, failed) => {
  execFile(bin, args, { cwd, timeout: timeoutMs, maxBuffer, windowsHide: true, encoding: 'utf8' }, (error, stdout, stderr) => {
    if (error) failed(Object.assign(new Error(String(stderr || error.message).slice(-800)), { code: 'tool_failed' })); else done(stdout);
  });
});

/** ffmpeg och ffprobe ur studio.local.json (tools), som resten av studion. */
export function exportTools(root) {
  const tools = readTools(join(root, 'studio.local.json'));
  let chrome = null;
  try { const value = JSON.parse(readFileSync(join(root, 'studio.local.json'), 'utf8'))?.tools?.chrome; chrome = typeof value === 'string' && existsSync(value) ? value : null; } catch {}
  return { ffmpeg: tools.ffmpeg, ffprobe: tools.ffprobe, chrome };
}

/** git HEAD, gren och om coordinates/ har ändringar som inte är incheckade. */
export async function gitState(root) {
  const git = args => run('git', args, { cwd: root, timeoutMs: 10_000 }).then(text => text.trim()).catch(() => null);
  const [head, branch, dirty] = await Promise.all([git(['rev-parse', 'HEAD']), git(['rev-parse', '--abbrev-ref', 'HEAD']), git(['status', '--porcelain', '--', 'coordinates'])]);
  return { head, branch, coordinatesDirty: dirty === null ? null : dirty.length > 0 };
}

/** Scenen och dess delar, med sha256 för varje koordinatfils exakta JSON-text. */
export async function readSceneBundle(root, sceneId) {
  const scene = await loadCoordinate('scene', sceneId, { root });
  const refs = [['scene', scene.id], ['background', scene.background], ['table', scene.table], ['chair', scene.chair], ['dealer', scene.dealer]];
  const docs = {}, coordinates = [];
  for (const [kind, id] of refs) {
    if (!id) { docs[kind] = null; continue; }
    const file = coordinatePath(kind, id, { root });
    const text = await readFile(file, 'utf8');
    docs[kind] = kind === 'scene' ? scene : await loadCoordinate(kind, id, { root });
    coordinates.push({ kind, id, file: insideRelative(root, file), sha256: sha256Text(text), bytes: Buffer.byteLength(text) });
  }
  return { scene, docs, coordinates };
}

/** Samma tidslinje som sidan (scene/model.ts sceneTimeline): rutor ur media/index.json när dealerfilen saknar dem. */
export async function sceneTimeline(root, scene, dealer) {
  const index = await readMediaIndex({ root });
  return buildTimeline(scene, dealer, { framesFor: path => index?.files?.[path]?.frames ?? null });
}

/** playwright-core: CROUPIER_BROWSER_FIXTURE_MODULE (repots prov) eller appens eget beroende. */
export async function loadPlaywright() {
  const module = process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
  const loaded = module ? await import(pathToFileURL(module).href) : await import('playwright-core');
  const chromium = loaded.chromium ?? loaded.default?.chromium;
  if (!chromium) throw new Error('playwright-core saknar chromium.');
  return chromium;
}

/** Headless Chrome med WebGL via SwiftShader (fungerar utan GPU), samma flaggor som studions prov. */
export async function launchBrowser({ root } = {}) {
  const chromium = await loadPlaywright();
  const chrome = root ? exportTools(root).chrome : null;
  const channel = process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL || 'chrome';
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', '--mute-audio'];
  const browser = await chromium.launch({ headless: true, args, ...(chrome ? { executablePath: chrome } : { channel }) });
  return { browser, info: { engine: 'chromium', channel: chrome ? null : channel, executablePath: chrome ? 'studio.local.json tools.chrome' : null, version: browser.version() } };
}

/** PNG-bildens mått ur IHDR. */
export function pngSize(bytes) {
  if (bytes?.length < 24 || bytes.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** Öppnar exportläget och väntar på ready. Returnerar sidan, sidans uppgifter och insamlade fel. */
export async function openExportPage(browser, { baseUrl, sceneId, view, width, height, deviceScaleFactor = 1, timeoutMs = 240_000 }) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor, colorScheme: 'dark', reducedMotion: 'no-preference' });
  const page = await context.newPage();
  const consoleErrors = [], requested = new Set();
  page.on('pageerror', error => consoleErrors.push(`pageerror: ${error.message}`.slice(0, 400)));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const text = message.text(), where = message.location()?.url;
    // Webbläsarens rad för ett misslyckat svar saknar adressen; svaret självt loggas nedan.
    if (/^Failed to load resource/.test(text)) return;
    consoleErrors.push(`${text}${where ? ` (${where.replace(/^https?:\/\/[^/]+/, '')})` : ''}`.slice(0, 400));
  });
  page.on('response', response => {
    if (response.status() < 400) return;
    try { consoleErrors.push(`HTTP ${response.status()} ${new URL(response.url()).pathname}`.slice(0, 400)); } catch {}
  });
  page.on('request', request => {
    try {
      const url = new URL(request.url());
      const media = skapaUrl('/api/media/');
      if (url.pathname.startsWith(media)) requested.add(url.pathname.slice(media.length).split('/').map(decodeURIComponent).join('/'));
    } catch {}
  });
  const url = `${baseUrl}${skapaUrl(`/scen?export=1&scene=${encodeURIComponent(sceneId)}${view ? `&view=${view}` : ''}`)}`;
  await page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
  const handle = await page.waitForFunction(() => window.__videoStudio ? true : document.querySelector('[data-export-error]')?.textContent || false, null, { timeout: timeoutMs, polling: 100 });
  const value = await handle.jsonValue();
  if (value !== true) throw new Error(`Exportläget svarade: ${value}`);
  await page.evaluate(() => window.__videoStudio.ready);
  const info = await page.evaluate(() => { const s = window.__videoStudio; return { durationMs: s.durationMs, fps: s.fps, width: s.width, height: s.height, sceneId: s.sceneId, errors: s.errors.slice() }; });
  // En omladdning mitt i exporten (t.ex. next dev när en fil ändras) skulle blanda två dokument. Ett
  // märke i fönstret försvinner med dokumentet; check() efter varje skärmbild avbryter då.
  const token = `${Date.now()}-${Math.random()}`;
  await page.evaluate(value => { window.__videoStudioExportToken = value; }, token);
  const check = async () => {
    const state = await page.evaluate(() => ({ token: window.__videoStudioExportToken ?? null, errors: window.__videoStudio?.errors.slice(-3) ?? null, count: window.__videoStudio?.errors.length ?? -1 }));
    if (state.token !== token) throw new Error('Sidan laddades om under exporten (ändrades en fil medan next dev kör?). Exportera mot next start eller försök igen.');
    return state;
  };
  // Skärmbilden tas direkt med CDP (PNG med optimizeForSpeed: förlustfri, cirka fyra gånger snabbare
  // än page.screenshot i 1920×1080). Bilden har enhetens pixlar, så deviceScaleFactor 0,5 ger halv storlek.
  const cdp = await context.newCDPSession(page);
  const capture = async (format = 'png') => {
    const params = format === 'jpeg' ? { format: 'jpeg', quality: 95, optimizeForSpeed: true } : { format: 'png', optimizeForSpeed: true };
    return Buffer.from((await cdp.send('Page.captureScreenshot', { ...params, captureBeyondViewport: false })).data, 'base64');
  };
  return { context, page, url, info, consoleErrors, requested, capture, check };
}

/** Exportlägets mått för en vy: scenens export-mått när vyn är scenens egen, annars vyns standard. */
export function viewSize(scene, view) {
  const own = scene.view ?? 'desktop';
  if (view === own && scene.export?.width && scene.export?.height) return [scene.export.width, scene.export.height];
  return [...VIEW_SIZE[view]];
}

/** Första ljudströmmen: { channels, sampleRate } eller null. */
async function probeAudio(ffprobe, file) {
  const text = await run(ffprobe, ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index,codec_name,sample_rate,channels', '-of', 'json', file]);
  const stream = (JSON.parse(text).streams ?? [])[0];
  return stream ? { channels: Number(stream.channels) || null, sampleRate: Number(stream.sample_rate) || null } : null;
}

/** ffprobe-fakta om den färdiga filen: ström för ström, med räknade rutor. */
export async function probeOutput(ffprobe, file) {
  const text = await run(ffprobe, ['-v', 'error', '-count_frames', '-show_entries', 'stream=index,codec_type,codec_name,profile,pix_fmt,width,height,r_frame_rate,avg_frame_rate,nb_read_frames,duration,sample_rate,channels,color_space,color_primaries,color_transfer,color_range:format=duration,size,format_name', '-of', 'json', file], { timeoutMs: 300_000 });
  const json = JSON.parse(text);
  const streams = json.streams ?? [];
  const video = streams.find(row => row.codec_type === 'video'), audio = streams.find(row => row.codec_type === 'audio');
  const rate = value => { const m = /^(\d+)\/(\d+)$/.exec(value ?? ''); return m && Number(m[2]) ? Number(m[1]) / Number(m[2]) : null; };
  return {
    format: { name: json.format?.format_name ?? null, durationSec: Number(json.format?.duration) || null, size: Number(json.format?.size) || null },
    video: video ? { codec: video.codec_name, profile: video.profile ?? null, pixFmt: video.pix_fmt, width: video.width, height: video.height, fps: rate(video.avg_frame_rate) ?? rate(video.r_frame_rate), frames: Number(video.nb_read_frames) || null, colorSpace: video.color_space ?? null, colorRange: video.color_range ?? null } : null,
    audio: audio ? { codec: audio.codec_name, sampleRate: Number(audio.sample_rate) || null, channels: audio.channels ?? null, durationSec: Number(audio.duration) || null } : null,
  };
}

/** En mediefil med uppmätt sha256 mot den som koordinatfilen anger. */
async function mediaRecord(root, path, declared, requested) {
  const file = await resolveExistingMediaPath(path, { root });
  if (!file) return { path, declaredSha256: declared ?? null, sha256: null, size: null, requested, status: 'missing' };
  const [sha256, info] = await Promise.all([sha256File(file), stat(file)]);
  return { path, declaredSha256: declared ?? null, sha256, size: info.size, requested, status: declared ? (declared === sha256 ? 'ok' : 'sha-mismatch') : 'undeclared' };
}

function declaredMedia(docs, timeline, plan) {
  const declared = new Map();
  for (const kind of ['background', 'table', 'chair']) for (const { entry } of mediaEntries(docs[kind] ?? {})) declared.set(entry.path, entry.sha256);
  const used = new Set();
  for (const item of timeline.items) {
    if (item.endFrame <= plan.fromFrame || item.startFrame >= plan.toFrame) continue;
    used.add(item.path); declared.set(item.path, item.sha256);
  }
  for (const clip of docs.dealer?.clips ?? []) if (!declared.has(clip.path)) declared.set(clip.path, clip.sha256);
  if (docs.dealer?.reference?.path) declared.set(docs.dealer.reference.path, docs.dealer.reference.sha256);
  return { declared, used };
}

/** Skriver JSON atomiskt (tillfällig fil, sedan namnbyte). */
export async function writeJson(file, value) {
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await rename(temp, file);
}

/**
 * Exporterar en scen till MP4 och manifest. `baseUrl` är en studio som redan kör.
 * onProgress({ phase, frame, frames, elapsedMs, etaMs }) anropas under arbetet.
 */
export async function exportVideo({ root, sceneId, view = null, from = null, to = null, half = false, baseUrl, onProgress = () => {}, now = new Date(), format = 'png', exportsDir = null }) {
  root = resolve(root);
  const tools = exportTools(root);
  if (!tools.ffmpeg || !tools.ffprobe) throw new Error('ffmpeg eller ffprobe saknas i studio.local.json (tools.ffmpeg, tools.ffprobe).');
  const t0 = Date.now();
  const { scene, docs, coordinates } = await readSceneBundle(root, sceneId);
  const chosenView = view ?? scene.view ?? 'desktop';
  const [width, height] = viewSize(scene, chosenView);
  const timeline = await sceneTimeline(root, scene, docs.dealer);
  if (!timeline.durationFrames) throw new Error(`Scenen ${sceneId} har ingen tidslinje (${timeline.warnings.map(w => w.message).join(' ') || 'inga klipp'}).`);
  const plan = framePlan({ totalFrames: timeline.durationFrames, fps: timeline.fps, from, to, half, width, height });
  const git = await gitState(root);
  const paths = exportPaths(root, scene.id, now, { view: chosenView === (scene.view ?? 'desktop') ? null : chosenView, exists: existsSync, exportsDir });
  await mkdir(paths.dir, { recursive: true });
  const partial = `${paths.mp4}.part.mp4`;
  onProgress({ phase: 'browser', frame: 0, frames: plan.frames, elapsedMs: Date.now() - t0 });

  // Ljudet: varje steg vars klipp har en ljudström (dealerfilens hasAudio, kontrollerat med ffprobe).
  const candidates = audioPlan(timeline, { fromFrame: plan.fromFrame, toFrame: plan.toFrame, fps: plan.fps, hasAudio: item => item.hasAudio !== false });
  const audio = [], warnings = timeline.warnings.map(w => `${w.code}: ${w.message}`);
  for (const segment of candidates) {
    const file = await resolveExistingMediaPath(segment.path, { root });
    if (!file) { warnings.push(`audio-missing: ${segment.path} finns inte i workspace/media; steget blir tyst.`); continue; }
    const stream = await probeAudio(tools.ffprobe, file);
    if (stream) audio.push({ ...segment, file, channels: stream.channels });
    else if (segment.slot.startsWith('speak.')) warnings.push(`audio-none: ${segment.path} har ingen ljudström.`);
  }

  const { browser, info: browserInfo } = await launchBrowser({ root });
  let ffmpeg = null, stderr = '';
  const timing = { startedAt: new Date(t0).toISOString(), loadMs: null, renderMs: null, encodeTailMs: null, totalMs: null, perFrameMs: null, setTimeMs: 0, screenshotMs: 0 };
  try {
    const tLoad = Date.now();
    const opened = await openExportPage(browser, { baseUrl, sceneId: scene.id, view: chosenView, width, height, deviceScaleFactor: half ? 0.5 : 1 });
    const { page, info } = opened;
    timing.loadMs = Date.now() - tLoad;
    if (info.width !== width || info.height !== height) {
      throw new Error(`Exportläget ritar ${info.width}×${info.height} men vyn ${chosenView} kräver ${width}×${height}. `
        + `Sidan tar ännu inte emot view=${chosenView} (ExportView läser scene.view).`);
    }
    const pageFrames = Math.round(info.durationMs * plan.fps / 1000);
    if (pageFrames !== timeline.durationFrames) throw new Error(`Sidans tidslinje har ${pageFrames} rutor men exportens ${timeline.durationFrames}; ljudet skulle hamna fel.`);
    if (info.errors.length) throw new Error(`Exportläget rapporterar fel: ${info.errors.join(' | ')}`);

    const args = ffmpegArgs({ plan, output: partial, inputCodec: format, audio });
    ffmpeg = spawn(tools.ffmpeg, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    ffmpeg.stderr.on('data', chunk => { stderr = (stderr + chunk.toString('utf8')).slice(-4000); });
    const exited = once(ffmpeg, 'close');
    ffmpeg.stdin.on('error', () => {});
    const tRender = Date.now();
    let firstSize = null;
    for (let i = 0; i < plan.frames; i++) {
      const frame = plan.fromFrame + i;
      const a = Date.now();
      await page.evaluate(ms => window.__videoStudio.setTime(ms), frameTimeMs(frame, plan.fps));
      const b = Date.now();
      const shot = await opened.capture(format);
      timing.setTimeMs += b - a; timing.screenshotMs += Date.now() - b;
      if (!firstSize) firstSize = format === 'png' ? pngSize(shot) : null;
      const state = await opened.check();
      if (state.count) throw new Error(`Ruta ${frame}: ${state.errors.join(' | ')}`);
      if (ffmpeg.exitCode !== null) throw new Error(`ffmpeg avslutades i förtid: ${stderr.slice(-600)}`);
      if (!ffmpeg.stdin.write(shot)) await Promise.race([once(ffmpeg.stdin, 'drain'), exited]);
      const elapsed = Date.now() - tRender;
      if (i % 4 === 0 || i === plan.frames - 1) onProgress({ phase: 'render', frame: i + 1, frames: plan.frames, elapsedMs: Date.now() - t0, etaMs: Math.round(elapsed / (i + 1) * (plan.frames - i - 1)) });
    }
    timing.renderMs = Date.now() - tRender;
    const tTail = Date.now();
    onProgress({ phase: 'encode', frame: plan.frames, frames: plan.frames, elapsedMs: Date.now() - t0 });
    ffmpeg.stdin.end();
    const [code] = await exited;
    timing.encodeTailMs = Date.now() - tTail;
    if (code !== 0) throw new Error(`ffmpeg misslyckades (kod ${code}): ${stderr.slice(-800)}`);
    await rename(partial, paths.mp4);

    // Manifestet: koordinater (sha256 för texten, kontrollerat igen efter exporten), media och fakta.
    const after = await readSceneBundle(root, sceneId).catch(() => null);
    for (const row of coordinates) {
      const now2 = after?.coordinates.find(other => other.kind === row.kind && other.id === row.id);
      if (now2 && now2.sha256 !== row.sha256) warnings.push(`coordinates-changed: ${row.file} ändrades under exporten.`);
    }
    const { declared, used } = declaredMedia(docs, timeline, plan);
    const media = [];
    const all = new Set([...opened.requested, ...used, ...audio.map(segment => segment.path)]);
    for (const path of [...all].sort()) media.push({ ...(await mediaRecord(root, path, declared.get(path), opened.requested.has(path))), usedBy: used.has(path) ? 'timeline' : opened.requested.has(path) ? 'page' : 'audio' });
    for (const row of media) if (row.status === 'sha-mismatch' || row.status === 'missing') warnings.push(`media-${row.status}: ${row.path}`);
    const indexFile = join(mediaBase(root), 'index.json');
    const probe = await probeOutput(tools.ffprobe, paths.mp4);
    const size = (await stat(paths.mp4)).size;
    timing.totalMs = Date.now() - t0;
    timing.perFrameMs = Math.round(timing.renderMs / plan.frames);
    timing.setTimeMs = Math.round(timing.setTimeMs / plan.frames); timing.screenshotMs = Math.round(timing.screenshotMs / plan.frames);
    timing.finishedAt = new Date().toISOString();
    const mediaRoot = mediaBase(root);
    const readableArgs = args.map(arg => arg === partial ? (insideRelative(root, paths.mp4) ?? `${paths.relative}.mp4`) : (arg.startsWith(mediaRoot) ? `workspace/media/${insideRelative(mediaRoot, arg)}` : arg));
    const manifest = buildManifest({
      scene, view: chosenView, plan, git, coordinates, timeline,
      media: { files: media, index: existsSync(indexFile) ? { path: 'workspace/media/index.json', sha256: await sha256File(indexFile) } : null },
      ffmpeg: { bin: 'studio.local.json tools.ffmpeg', version: (await run(tools.ffmpeg, ['-version']).catch(() => '')).split(/\r?\n/)[0] || null, args: readableArgs, input: { format, firstFrame: firstSize } },
      output: { mp4: insideRelative(paths.exportsDir, paths.mp4), size, sha256: await sha256File(paths.mp4) },
      probe, timing, audio, warnings: [...warnings, ...opened.consoleErrors.map(text => `console: ${text}`)].slice(0, 200),
      browser: { ...browserInfo, url: opened.url.replace(baseUrl, ''), deviceScaleFactor: half ? 0.5 : 1, playwright: playwrightVersion(root) },
      createdAt: new Date().toISOString(),
    });
    await writeJson(paths.json, manifest);
    onProgress({ phase: 'done', frame: plan.frames, frames: plan.frames, elapsedMs: timing.totalMs });
    await opened.context.close();
    return { paths, manifest };
  } catch (error) {
    if (ffmpeg && ffmpeg.exitCode === null) { try { ffmpeg.stdin.destroy(); } catch {} ffmpeg.kill(); }
    await rm(partial, { force: true }).catch(() => {});
    throw error;
  } finally {
    await browser.close().catch(() => {});
  }
}

function playwrightVersion(root) {
  try { return JSON.parse(readFileSync(join(root, 'node_modules', 'playwright-core', 'package.json'), 'utf8')).version; } catch { return null; }
}

/**
 * Tillval, inget kontrakt än: miljöns lobbybild, en stillbild av scenen vid `atMs`, som JPEG i
 * 1920×1080 och 960×540 under workspace/exports/environment/<scen>/.
 */
export async function environmentStill({ root, sceneId, atMs = 0, baseUrl }) {
  root = resolve(root);
  const tools = exportTools(root);
  if (!tools.ffmpeg) throw new Error('ffmpeg saknas i studio.local.json (tools.ffmpeg).');
  const { scene, coordinates } = await readSceneBundle(root, sceneId);
  const [width, height] = viewSize(scene, 'desktop');
  const { browser, info: browserInfo } = await launchBrowser({ root });
  try {
    const opened = await openExportPage(browser, { baseUrl, sceneId: scene.id, view: 'desktop', width, height });
    if (opened.info.width !== 1920 || opened.info.height !== 1080) throw new Error(`Miljöns lobbybild kräver datorvyn 1920×1080; exportläget ritar ${opened.info.width}×${opened.info.height}.`);
    const ms = Math.max(0, Math.min(Number(atMs) || 0, opened.info.durationMs - 1));
    await opened.page.evaluate(t => window.__videoStudio.setTime(t), ms);
    const shot = await opened.capture('png');
    const state = await opened.check();
    if (state.count) throw new Error(`Exportläget rapporterar fel: ${state.errors.join(' | ')}`);
    const dir = join(root, 'workspace', 'exports', 'environment', scene.id);
    await mkdir(dir, { recursive: true });
    const png = join(dir, 'lobbybild-1920x1080.png');
    await writeFile(png, shot);
    const outputs = [];
    for (const [w, h] of [[1920, 1080], [960, 540]]) {
      const file = join(dir, `lobbybild-${w}x${h}.jpg`);
      await run(tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', png, '-vf', `scale=${w}:${h}:flags=lanczos`, '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', '2', file]);
      outputs.push({ file: insideRelative(join(root, 'workspace', 'exports'), file), width: w, height: h, contentType: 'image/jpeg', size: (await stat(file)).size, sha256: await sha256File(file) });
    }
    await rm(png, { force: true });
    const record = {
      schema: 'scoutgaming-video-studio-environment-still/1', contract: 'inget kontrakt än',
      note: 'Miljöns lobbybild: en stillbild av scenen vid en vald tid. Produkten har inget kontrakt för den här filen än; den är inte lobbymedia v47.',
      scene: scene.id, atMs: ms, createdAt: new Date().toISOString(), git: await gitState(root), coordinates, browser: browserInfo, files: outputs,
    };
    await writeJson(join(dir, 'lobbybild.json'), record);
    await opened.context.close();
    return record;
  } finally { await browser.close().catch(() => {}); }
}
