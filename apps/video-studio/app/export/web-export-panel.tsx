'use client';
// Exporten i webbläsaren (README §7): samma ExportView som den lokala exporten skärmdumpar visas över
// sidan, fliken delas en gång (Chrome frågar; användaren väljer Dela) och beskärs till scenen med
// Region Capture. Klockan stegas ruta för ruta (barriären och två rAF), varje ruta märks i remsan
// under scenen och bara bilden med rätt märke kodas (WebCodecs H.264, MP4 med mediabunny, talet som
// AAC). Resultatet laddas ner och kan, på webben, sparas i lagret med samma uppladdning som
// inspektörens (klienttoken, sha256, measuredBy: client). Lokalt finns ingen uppladdning (R3).
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { CoordinateLists, MediaIndex, SceneDoc } from '../../lib/coordinates/types.mjs';
import { skapaUrl } from '../../lib/base-path.mjs';
import { maxMediaBytes } from '../../lib/storage/keys.mjs';
import { uploadMedia } from '../../lib/media/upload-client.mjs';
import { measureInBrowser, sha256Hex } from '../../lib/media/measure-client';
import {
  FRAME_TIMEOUT_MS, STAMP_BLOCKS, WEB_EXPORT_PREFIX, captureLayout, createFrameQueue, exportMediaPaths, frameRegions, runFrameLoop,
  createObjectUrls, stampPattern, takeStamped, webCoordinateRows, webExportPlan, webManifest, webMediaRows, type CaptureLayout, type WebExportPlan,
} from '../../lib/export/web.mjs';
import {
  checkWebExportSupport, createMp4Writer, createStampReader, cropTrackTo, probeMp4, pumpFrames, renderSpeech, requestTabCapture,
  type Mp4Writer, type WebExportSupport,
} from '../../lib/export/web-capture';
import { ExportView } from '../../scene/ExportView';
import { mediaUrl } from '../../scene/barrier';
import { docsOf, find, type Parts } from '../../scene/model';
import styles from './export.module.css';

type View = 'desktop' | 'mobile';
type Props = { lists: CoordinateLists; index: MediaIndex | null; initialScene: string | null; canSave: boolean; serverExportHref: string | null };
type Phase = 'idle' | 'share' | 'prepare' | 'render' | 'encode' | 'done' | 'failed';
type Stage = { scene: SceneDoc; parts: Parts; view: View; layout: CaptureLayout };
type Probe = Awaited<ReturnType<typeof probeMp4>>;
type Result = {
  url: string; jsonUrl: string; blob: Blob; manifest: Record<string, unknown>; paths: ReturnType<typeof exportMediaPaths>;
  probe: Probe; frames: number; width: number; height: number; durationMs: number; warnings: string[]; sha256: string; label: string;
};
type Saving = { busy: boolean; text: string; error: boolean } | null;

const BAR = 56; // stegraden överst under exporten (CSS-px), utanför det som fångas
const PHASES: Record<Phase, string> = { idle: '', share: 'Väntar på att fliken delas', prepare: 'Laddar scenen', render: 'Renderar rutor', encode: 'Skriver MP4', done: 'Klar', failed: 'Misslyckades' };
const seconds = (ms: number) => `${(ms / 1000).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} s`;
const megabytes = (bytes: number) => `${(bytes / 1048576).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} MB`;
const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const twoFrames = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

function viewport() {
  return { viewportWidth: document.documentElement.clientWidth, viewportHeight: document.documentElement.clientHeight, dpr: window.devicePixelRatio || 1 };
}
const layoutFor = (width: number, height: number) => captureLayout({ width, height, ...viewport(), top: BAR });

/** Scenen i exportläget; memo så att stegradens förlopp inte ritar om scenen. */
const StageScene = memo(function StageScene({ stage, index }: { stage: Stage; index: MediaIndex | null }) {
  const { css } = stage.layout;
  return <ExportView scene={stage.scene} parts={stage.parts} index={index} view={stage.view}
    frameStyle={{ position: 'absolute', left: 0, top: 0, width: css.width, height: css.height }} displayScale={stage.layout.displayScale} />;
});

/** Väntar tills exportläget för scenen finns (window.__videoStudio) och har laddat allt. */
async function studioApi(sceneId: string, signal: AbortSignal) {
  const started = performance.now();
  for (;;) {
    signal.throwIfAborted();
    const api = window.__videoStudio;
    if (api?.sceneId === sceneId) { await api.ready; return api; }
    if (performance.now() - started > 120_000) throw new Error('Scenen laddades inte inom två minuter.');
    await sleep(50);
  }
}

/** Chrome visar en delningsrad när fliken delas; vänta tills fönstrets storlek ligger still. */
async function settleViewport(signal: AbortSignal) {
  const key = () => JSON.stringify(viewport());
  let last = key(), stableSince = performance.now();
  const started = performance.now();
  while (performance.now() - started < 3000) {
    await sleep(100); signal.throwIfAborted();
    const now = key();
    if (now !== last) { last = now; stableSince = performance.now(); } else if (performance.now() - stableSince >= 600) return;
  }
}

/** Exporter som sparats i lagret: medieindexets poster under exports/ (nyast först). */
function storedExports(index: MediaIndex | null) {
  const files = index?.files ?? {};
  return Object.keys(files).filter(path => path.startsWith(WEB_EXPORT_PREFIX) && path.endsWith('.mp4') && files[path].status === 'ok')
    .map(path => ({ path, json: Object.hasOwn(files, path.replace(/\.mp4$/, '.json')) ? path.replace(/\.mp4$/, '.json') : null, entry: files[path] }))
    .sort((a, b) => String(b.entry.uploadedAt ?? '').localeCompare(String(a.entry.uploadedAt ?? '')) || b.path.localeCompare(a.path));
}

export function WebExportPanel({ lists, index, initialScene, canSave, serverExportHref }: Props) {
  const scenes = useMemo(() => docsOf(lists, 'scene'), [lists]);
  const [sceneId, setSceneId] = useState(initialScene ?? scenes[0]?.id ?? '');
  const scene = find(scenes, sceneId);
  const parts = useMemo<Parts | null>(() => scene ? {
    background: find(docsOf(lists, 'background'), scene.background), table: find(docsOf(lists, 'table'), scene.table),
    chair: find(docsOf(lists, 'chair'), scene.chair), dealer: find(docsOf(lists, 'dealer'), scene.dealer),
  } : null, [lists, scene]);
  const [view, setView] = useState<View>(scene?.view ?? 'desktop');
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [half, setHalf] = useState(false);
  const planned = useMemo(() => {
    if (!scene || !parts) return { plan: null, error: 'Ingen scen vald.' };
    try { return { plan: webExportPlan({ scene, dealer: parts.dealer, index, view, from: from.trim() || null, to: to.trim() || null, half }), error: null }; }
    catch (cause) { return { plan: null, error: message(cause) }; }
  }, [scene, parts, index, view, from, to, half]);
  const web: WebExportPlan | null = planned.plan;
  const [support, setSupport] = useState<WebExportSupport | null>(null);
  const [fit, setFit] = useState<CaptureLayout | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState({ frame: 0, frames: 0 });
  const [stage, setStage] = useState<Stage | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<Saving>(null);
  const [stored, setStored] = useState(() => storedExports(index));
  const stampRef = useRef<HTMLDivElement>(null), cropRef = useRef<HTMLDivElement>(null), cancelRef = useRef<HTMLButtonElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const running = phase === 'share' || phase === 'prepare' || phase === 'render' || phase === 'encode';
  const outWidth = web?.plan.outWidth ?? 0, outHeight = web?.plan.outHeight ?? 0;

  useEffect(() => {
    if (!outWidth || !outHeight) return;
    let alive = true;
    void checkWebExportSupport({ width: outWidth, height: outHeight, fps: 24 }).then(value => { if (alive) setSupport(value); });
    return () => { alive = false; };
  }, [outWidth, outHeight]);

  // Hur stor scenen blir i det här fönstret (räknas om när fönstret eller zoomen ändras).
  const width = web?.width ?? 0, height = web?.height ?? 0;
  useEffect(() => {
    if (!width || !height) return;
    let query: MediaQueryList | null = null;
    // Flyttas fönstret till en skärm med annan skalning ändras dpr utan att storleken gör det.
    const update = () => {
      try { setFit(layoutFor(width, height)); } catch { setFit(null); }
      query?.removeEventListener('change', update);
      query = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      query.addEventListener('change', update);
    };
    update();
    window.addEventListener('resize', update);
    return () => { window.removeEventListener('resize', update); query?.removeEventListener('change', update); };
  }, [width, height]);

  // Objektadresserna ägs här, inte av result: ett nytt manifest efter sparningen byter bara 'json'.
  const objectUrls = useMemo(() => createObjectUrls(), []);
  useEffect(() => () => objectUrls.clear(), [objectUrls]);
  useEffect(() => { if (stage) cancelRef.current?.focus(); }, [stage]);

  const pickScene = (id: string) => {
    setSceneId(id);
    const next = find(scenes, id);
    if (next) setView(next.view ?? 'desktop');
    const url = new URL(window.location.href); url.searchParams.set('scene', id); window.history.replaceState(null, '', url);
  };

  const paintStamp = (value: number | null) => {
    const pattern = value === null ? null : stampPattern(value);
    stampRef.current?.querySelectorAll('span').forEach((block, i) => { block.dataset.on = pattern?.[i] ? '1' : '0'; });
  };

  const cancel = useCallback(() => { abortRef.current?.abort(new DOMException('Exporten avbröts.', 'AbortError')); }, []);

  const start = async () => {
    if (!scene || !parts || !web || !support?.ok) return;
    const abort = new AbortController();
    abortRef.current = abort;
    const startedAt = new Date(), t0 = performance.now(), title = document.title;
    const { plan } = web;
    const requested = new Set<string>();
    const mediaPrefix = skapaUrl('/api/media/');
    const observer = typeof PerformanceObserver === 'function' ? new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        try { const path = new URL(entry.name).pathname; if (path.startsWith(mediaPrefix)) requested.add(path.slice(mediaPrefix.length).split('/').map(decodeURIComponent).join('/')); } catch { /* inte en adress */ }
      }
    }) : null;
    let stream: MediaStream | null = null, writer: Mp4Writer | null = null;
    const pump: { current: { stop(): void } | null } = { current: null };
    let onResize: (() => void) | null = null;
    const timing: Record<string, number | string | null> = { startedAt: startedAt.toISOString(), loadMs: null, renderMs: null, encodeTailMs: null, totalMs: null, perFrameMs: null };
    setError(null); setSaving(null); setProgress({ frame: 0, frames: plan.frames });
    if (result) { setResult(null); objectUrls.clear(); }
    try {
      // 1. Dela fliken direkt på klicket (webbläsaren kräver ett klick för frågan).
      setPhase('share');
      const capture = await requestTabCapture();
      stream = capture.stream;
      const { track } = capture;
      abort.signal.throwIfAborted();

      // 2. Scenen i exportläget över sidan, samma vy som den lokala exporten.
      setPhase('prepare'); document.title = `Export · ${scene.id}`;
      observer?.observe({ type: 'resource', buffered: false });
      let layout = layoutFor(web.width, web.height);
      flushSync(() => setStage({ scene, parts, view: web.view, layout }));
      paintStamp(null);
      const api = await studioApi(scene.id, abort.signal);
      if (api.width !== web.width || api.height !== web.height) throw new Error(`Exportläget ritar ${api.width}×${api.height} men vyn kräver ${web.width}×${web.height}.`);
      if (Math.round(api.durationMs * plan.fps / 1000) !== web.timeline.durationFrames) throw new Error('Sidans tidslinje har ett annat antal rutor än exportens; ljudet skulle hamna fel.');
      if (api.errors.length) throw new Error(`Scenen rapporterar fel: ${api.errors.join(' | ')}`);
      await settleViewport(abort.signal);
      const settled = layoutFor(web.width, web.height);
      if (JSON.stringify(settled) !== JSON.stringify(layout)) { layout = settled; flushSync(() => setStage({ scene, parts, view: web.view, layout })); await api.setTime(plan.fromMs); }
      await twoFrames();
      await cropTrackTo(track, cropRef.current!);
      timing.loadMs = Math.round(performance.now() - t0);

      // 3. Talet (före rutorna, så att slingan inte väntar på nätet) och MP4-skrivaren.
      const speech = support.audio ? await renderSpeech(web.audio, { plan, url: mediaUrl }) : { buffer: null, segments: [], warnings: [] as string[] };
      writer = await createMp4Writer({ width: plan.outWidth, height: plan.outHeight, fps: plan.fps, audio: speech.buffer });

      // 4. Rutorna: märket väljer exakt rätt bild; en gammal eller omärkt bild stängs.
      const locked = JSON.stringify(layout);
      const stampReader = createStampReader(() => layout);
      const queue = createFrameQueue<VideoFrame>({ stampOf: frame => stampReader.read(frame) });
      // En ny läsare ger en färsk bild av fliken; efter beskärningen kan den gamla läsaren stå tyst.
      const startPump = () => { pump.current?.stop(); pump.current = pumpFrames(track, frame => queue.push(frame), cause => queue.fail(cause ?? new Error('Fångsten slutade.'))); };
      startPump();
      track.addEventListener('ended', () => queue.fail(new Error('Delningen av fliken stoppades.')), { once: true });
      abort.signal.addEventListener('abort', () => queue.fail(abort.signal.reason), { once: true });
      onResize = () => {
        let now: string | null = null;
        try { now = JSON.stringify(layoutFor(web.width, web.height)); } catch { /* för litet fönster räknas som ändrat */ }
        if (now !== locked) queue.fail(new Error('Fönstret ändrade storlek under exporten. Låt fönstret vara och försök igen.'));
      };
      window.addEventListener('resize', onResize);
      const sizes = new Set<string>(), formats = new Set<string>();
      let exact = 0, refreshes = 0, errorsBefore = api.errors.length;
      setPhase('render');
      const tRender = performance.now();
      await runFrameLoop<VideoFrame>({
        plan, signal: abort.signal,
        setTime: async ms => {
          await api.setTime(ms);
          if (api.errors.length > errorsBefore) throw new Error(`Scenen rapporterar fel: ${api.errors.slice(errorsBefore).join(' | ')}`);
          errorsBefore = api.errors.length;
        },
        showStamp: value => paintStamp(value),
        takeFrame: async value => {
          // Tomt märke, en paus längre än fångstens minsta intervall och rutans märke igen (en ändring för
          // tätt inpå förra bilden tappas av fångsten), och en ny läsare, som får en färsk bild av fliken.
          const refresh = async (at: number) => { refreshes += 1; paintStamp(null); await twoFrames(); await sleep(120); paintStamp(at); startPump(); };
          try { return await takeStamped(queue, value, { refresh, stepMs: 400, timeoutMs: value === 0 ? 2 * FRAME_TIMEOUT_MS : FRAME_TIMEOUT_MS }); }
          catch (cause) {
            if ((cause as { code?: string })?.code !== 'web_export_frame_timeout') throw cause;
            console.warn('Exporten: ruta uteblev', JSON.stringify({ index: value, refreshes, queue: queue.stats, last: stampReader.last, shape: stampReader.lastShape }));
            throw stampReader.lastShape ? new Error(stampReader.lastShape) : cause;
          }
        },
        addFrame: async (frame, at) => {
          const regions = frameRegions({ frameWidth: frame.displayWidth, frameHeight: frame.displayHeight, layout });
          sizes.add(`${frame.displayWidth}×${frame.displayHeight}`); formats.add(frame.format ?? 'okänt');
          if (regions.exact) exact += 1;
          await writer!.addFrame(frame, regions.scene, at);
        },
        onProgress: value => { setProgress(value); document.title = `${value.frame}/${value.frames} · Export`; },
      });
      timing.renderMs = Math.round(performance.now() - tRender);
      const settings = track.getSettings();
      pump.current?.stop(); pump.current = null;
      for (const each of stream.getTracks()) each.stop();
      stream = null;
      window.removeEventListener('resize', onResize); onResize = null;
      observer?.disconnect();
      setStage(null);

      // 5. MP4-filen, mätt med mediabunny, och manifestet bredvid.
      setPhase('encode');
      const tTail = performance.now();
      const finished = await writer.finish();
      writer = null;
      timing.encodeTailMs = Math.round(performance.now() - tTail);
      const blob = new Blob([finished.bytes], { type: 'video/mp4' });
      const [probe, sha256] = await Promise.all([probeMp4(blob), sha256Hex(blob)]);
      timing.totalMs = Math.round(performance.now() - t0);
      timing.perFrameMs = Math.round((timing.renderMs as number) / plan.frames);
      timing.finishedAt = new Date().toISOString();
      const paths = exportMediaPaths(scene.id, { view: web.view, ownView: web.ownView, now: startedAt });
      const docs = { background: parts.background, table: parts.table, chair: parts.chair, dealer: parts.dealer };
      const media = webMediaRows({ docs, timeline: web.timeline, plan, index, requested, audio: speech.segments });
      const warnings = [
        ...web.timeline.warnings.map(w => `${w.code}: ${w.message}`),
        ...(!support.audio && web.audio.length ? ['audio-unsupported: webbläsaren kan inte koda AAC; videon har inget ljud.'] : []),
        ...speech.warnings,
        ...(layout.upscaled ? [`capture-upscaled: scenen fångades i ${layout.physical.width}×${layout.physical.height} bildpunkter och skalades till ${plan.outWidth}×${plan.outHeight}.`] : []),
        ...(sizes.size > 1 ? [`capture-sizes: fångsten bytte storlek (${[...sizes].join(', ')}).`] : []),
        ...media.filter(row => row.status === 'missing' || row.status === 'sha-mismatch').map(row => `media-${row.status}: ${row.path}`),
        ...(probe.video?.frames !== plan.frames ? [`frames-mismatch: filen har ${probe.video?.frames ?? 0} rutor, planen ${plan.frames}.`] : []),
      ];
      const manifest = webManifest({
        scene, view: web.view, plan, timeline: web.timeline, coordinates: webCoordinateRows(lists, scene), media, indexGeneratedAt: index?.generatedAt ?? null,
        output: { mp4: paths.mp4, size: blob.size, sha256 }, probe, audio: speech.segments, warnings, timing, createdAt: new Date().toISOString(),
        capture: {
          method: 'getDisplayMedia (preferCurrentTab) + Region Capture (cropTo)', frames: 'MediaStreamTrackProcessor', stamp: { blocks: STAMP_BLOCKS, heightPx: layout.physical.stamp },
          displaySurface: (settings as MediaTrackSettings & { displaySurface?: string }).displaySurface ?? null, trackSettings: { width: settings.width ?? null, height: settings.height ?? null, frameRate: settings.frameRate ?? null },
          layout: { dpr: layout.dpr, scale: layout.scale, upscaled: layout.upscaled, physical: layout.physical }, frameSizes: [...sizes], pixelFormats: [...formats], exactFrames: exact, refreshes, queue: { ...queue.stats },
        },
        encoder: finished.encoder,
        browser: { userAgent: navigator.userAgent, url: `${window.location.pathname}${window.location.search}` },
        storage: null,
      });
      const json = `${JSON.stringify(manifest, null, 2)}\n`;
      setResult({
        url: objectUrls.set('video', blob), jsonUrl: objectUrls.set('json', new Blob([json], { type: 'application/json' })), blob, manifest, paths, probe, sha256, warnings,
        frames: plan.frames, width: plan.outWidth, height: plan.outHeight, durationMs: plan.durationMs, label: scene.label ?? scene.id,
      });
      setPhase('done');
    } catch (cause) {
      const aborted = abort.signal.aborted;
      setError(aborted ? 'Exporten avbröts. Inget sparades.' : message(cause));
      setPhase('failed');
      await writer?.cancel();
    } finally {
      pump.current?.stop();
      for (const each of stream?.getTracks() ?? []) each.stop();
      if (onResize) window.removeEventListener('resize', onResize);
      observer?.disconnect();
      setStage(null);
      document.title = title;
      abortRef.current = null;
    }
  };

  const save = async () => {
    if (!result || !canSave) return;
    setSaving({ busy: true, text: 'Mäter filen…', error: false });
    try {
      const step = (text: string) => setSaving({ busy: true, text, error: false });
      await uploadMedia({ file: new File([result.blob], result.paths.download.mp4, { type: 'video/mp4' }), path: result.paths.mp4, contentType: 'video/mp4' }, {
        measure: measureInBrowser, onStep: text => step(`Videon: ${text.toLowerCase()}`),
        onProgress: event => step(`Videon: laddar upp ${Math.round(event.percentage)} %`),
      });
      const manifest = { ...result.manifest, storage: { mp4: result.paths.mp4, json: result.paths.json, savedAt: new Date().toISOString() } };
      const json = `${JSON.stringify(manifest, null, 2)}\n`;
      await uploadMedia({ file: new File([json], result.paths.download.json, { type: 'application/json' }), path: result.paths.json, contentType: 'application/json' }, {
        measure: measureInBrowser, onStep: text => step(`Manifestet: ${text.toLowerCase()}`),
      });
      setResult({ ...result, manifest, jsonUrl: objectUrls.set('json', new Blob([json], { type: 'application/json' })) });
      setStored(rows => [{ path: result.paths.mp4, json: result.paths.json, entry: { sha256: result.sha256, expectedSha256: result.sha256, bytes: result.blob.size, status: 'ok', uploadedAt: new Date().toISOString() } as MediaIndex['files'][string] }, ...rows.filter(row => row.path !== result.paths.mp4)]);
      setSaving({ busy: false, text: `Sparad i lagret som ${result.paths.mp4}, med manifestet bredvid.`, error: false });
    } catch (cause) { setSaving({ busy: false, text: message(cause), error: true }); }
  };

  const plan = web?.plan ?? null;
  const tooBig = result ? result.blob.size > maxMediaBytes('video/mp4') : false;
  const speech = web?.audio.filter(segment => segment.slot.startsWith('speak.')).length ?? 0;
  const pct = progress.frames ? Math.round(progress.frame / progress.frames * 100) : 0;

  return <div className="vs-studio">
    <header className="vs-topbar">
      <a className="vs-logo" href={skapaUrl('/')}><svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="12.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="14" cy="14" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2.5" /><circle cx="14" cy="14" r="2.5" fill="currentColor" /></svg><span>Dealer Studio</span></a>
      <span className={styles.title}>Exportera video i webbläsaren</span>
      <span className="vs-grow" />
      <span className="vs-status-local"><span className="vs-dot" aria-hidden="true" />{canSave ? 'Webben · sparas i lagret' : 'Lokal · bara nedladdning'}</span>
      {serverExportHref && <a className="vs-btn" href={serverExportHref}>Med Chromium och ffmpeg</a>}
      <a className="vs-btn" href={skapaUrl(scene ? `/scen?scene=${encodeURIComponent(scene.id)}` : '/scen')}>Till studion</a>
    </header>
    <main className={styles.main}>
      <section className={`vs-box ${styles.form}`} aria-labelledby="web-export-new">
        <h2 id="web-export-new" className={styles.heading}>Ny export</h2>
        {scenes.length ? <label className="vs-field">Scen
          <select value={sceneId} onChange={event => pickScene(event.target.value)} disabled={running}>
            {scenes.map(row => <option key={row.id} value={row.id}>{row.label ?? row.id} ({row.id})</option>)}
          </select>
        </label> : <p className="vs-empty">Det finns inga scener. Skapa en scen i studion först.</p>}
        {plan && web && <p className="vs-note">{plan.frames} rutor · {seconds(plan.durationMs)} · 24 fps{plan.partial ? ` · ruta ${plan.fromFrame}–${plan.toFrame} av ${plan.totalFrames}` : ''}{speech ? ` · ${speech} tal-klipp` : ' · inget tal'}</p>}
        <div className={styles.row}>
          <span className="vs-field">Vy
            <span className="vs-segmented" role="group" aria-label="Vy">
              {(['desktop', 'mobile'] as const).map(value => <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)} disabled={running}>{value === 'desktop' ? 'Dator' : 'Mobil'}</button>)}
            </span>
          </span>
          {plan && <span className="vs-note">Utdata {plan.outWidth} × {plan.outHeight} px</span>}
        </div>
        <div className="vs-grid2">
          <label className="vs-field">Från (s eller rutor, t.ex. 300f)<input value={from} onChange={event => setFrom(event.target.value)} placeholder="0" inputMode="decimal" disabled={running} /></label>
          <label className="vs-field">Till<input value={to} onChange={event => setTo(event.target.value)} placeholder={plan ? `${plan.totalFrames}f` : ''} inputMode="decimal" disabled={running} /></label>
        </div>
        <label className="vs-check"><input type="checkbox" checked={half} onChange={event => setHalf(event.target.checked)} disabled={running} />Halv upplösning (snabbt prov)</label>
        {planned.error && <p className="vs-note" data-error="" role="alert">{planned.error}</p>}
        {support && !support.ok && <p className="vs-note" data-error="" role="alert">Exporten i webbläsaren kräver Chrome eller Edge på en dator. Den här webbläsaren saknar {support.missing.join(', ')}.</p>}
        {support?.ok && !support.audio && speech > 0 && <p className="vs-note" data-error="">Webbläsaren kan inte koda AAC-ljud. Videon exporteras utan tal.</p>}
        {fit && plan && <p className="vs-note">{fit.upscaled
          ? `Fönstret rymmer just nu scenen i ${fit.physical.width} × ${fit.physical.height} bildpunkter (${Math.round(fit.scale * 100)} %), så videon skalas upp till ${plan.width} × ${plan.height} och blir mjukare. Full skärpa kräver ett större fönster eller helskärm (F11).`
          : `Fönstret rymmer just nu scenen i full storlek (${fit.physical.width} × ${fit.physical.height} bildpunkter).`}</p>}
        <button type="button" className="vs-btn vs-btn-brass vs-btn-wide" onClick={() => void start()} disabled={!plan || !support?.ok || running}>
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
          {running ? 'Exporten kör …' : 'Exportera i webbläsaren'}
        </button>
        <p className="vs-note">Chrome frågar om du vill dela den här fliken: välj <strong>Dela</strong>. Scenen visas sedan över sidan och spelas ruta för ruta. Låt fliken ligga kvar i förgrunden och låt fönstret vara tills exporten är klar. Remsan under scenen räknar rutorna och kommer inte med i videon.</p>
        <p className="vs-note">H.264 · 24 fps · tal som AAC på rätt tid · MP4 med moov först. Lobbymedia och miljöns lobbybild görs än så länge bara i den lokala studion.</p>
        {error && <p className="vs-note" data-error="" role="alert">{error}</p>}
      </section>

      <section className={`vs-box ${styles.progress}`} aria-labelledby="web-export-progress">
        <h2 id="web-export-progress" className={styles.heading}>Förlopp</h2>
        {phase === 'idle' ? <p className="vs-empty">Ingen export har körts på den här sidan än.</p> : <>
          <div className={styles.jobHead}><span className="vs-chip" data-tone={phase === 'done' ? 'ok' : undefined} role="status">{PHASES[phase]}</span></div>
          <progress className={styles.bar} max={progress.frames || 1} value={progress.frame} aria-label="Renderade rutor" />
          <p className="vs-note">Ruta {progress.frame} av {progress.frames || '–'}</p>
        </>}
      </section>

      <section className={`vs-box ${styles.player}`} aria-labelledby="web-export-result">
        <h2 id="web-export-result" className={styles.heading}>Senaste export</h2>
        {result ? <>
          <video key={result.url} className={styles.video} style={{ aspectRatio: `${result.width} / ${result.height}` }} src={result.url} controls preload="metadata" playsInline />
          <p className="vs-note">{result.label} · {result.probe.video?.width}×{result.probe.video?.height} · {result.frames} rutor planerade, {result.probe.video?.frames ?? 0} i filen · {result.probe.video?.fps} fps · {seconds(result.durationMs)} · {result.probe.audio ? `med ljud (${result.probe.audio.codecString ?? result.probe.audio.codec})` : 'utan ljud'} · {megabytes(result.blob.size)}</p>
          {result.warnings.length > 0 && <details className="vs-note"><summary>{result.warnings.length} varningar</summary><ul className={styles.warnings}>{result.warnings.map(text => <li key={text}>{text}</li>)}</ul></details>}
          <div className={styles.row}>
            <a className="vs-btn" href={result.url} download={result.paths.download.mp4}>Ladda ner MP4</a>
            <a className="vs-btn" href={result.jsonUrl} download={result.paths.download.json}>Ladda ner manifest (JSON)</a>
            {canSave && <button type="button" className="vs-btn" onClick={() => void save()} disabled={saving?.busy || tooBig || Boolean(saving && !saving.error)}>{saving?.busy ? 'Sparar …' : 'Spara i lagret'}</button>}
          </div>
          {canSave && tooBig && <p className="vs-note" data-error="">Filen är större än {Math.round(maxMediaBytes('video/mp4') / 1048576)} MB och kan inte sparas i lagret; ladda ner den eller exportera ett kortare intervall.</p>}
          {saving && <p className="vs-note" role="status" data-error={saving.error || undefined}>{saving.text}</p>}
        </> : <p className="vs-empty">Ingen export än. Videon visas här när den är klar.</p>}
      </section>

      {canSave && <section className={`vs-box ${styles.list}`} aria-labelledby="web-export-stored">
        <h2 id="web-export-stored" className={styles.heading}>Sparade i lagret ({stored.length})</h2>
        {stored.length ? <ul className={styles.rows}>
          {stored.map(row => <li key={row.path} className={styles.storedRow}>
            <span className={styles.rowTitle}>{row.path.slice(WEB_EXPORT_PREFIX.length)}</span>
            <span className={styles.rowMeta}>{row.entry.bytes ? megabytes(row.entry.bytes) : '–'}{row.entry.frames ? ` · ${row.entry.frames} rutor` : ''}{row.entry.width ? ` · ${row.entry.width}×${row.entry.height}` : ''}{row.entry.hasAudio ? ' · ljud' : row.entry.hasAudio === false ? ' · tyst' : ''}</span>
            <span className={styles.rowMeta}><a href={mediaUrl(row.path)} target="_blank" rel="noreferrer">Spela</a>{row.json && <> · <a href={mediaUrl(row.json)} target="_blank" rel="noreferrer">Manifest</a></>}</span>
          </li>)}
        </ul> : <p className="vs-empty">Inga exporter i lagret än. Exportera och välj Spara i lagret.</p>}
      </section>}
    </main>

    {stage && <div className={styles.stage} role="dialog" aria-modal="true" aria-labelledby="web-export-stage" onKeyDown={event => { if (event.key === 'Escape') cancel(); }}>
      <div className={styles.stageBar} style={{ height: BAR }}>
        <strong id="web-export-stage">Exporterar {stage.scene.label ?? stage.scene.id}</strong>
        <span className="vs-note" aria-live="off">{PHASES[phase]} · ruta {progress.frame} av {progress.frames} ({pct} %)</span>
        <progress className={styles.stageProgress} max={progress.frames || 1} value={progress.frame} aria-label="Renderade rutor" />
        <span className="vs-grow" />
        <button ref={cancelRef} type="button" className="vs-btn" onClick={cancel}>Avbryt</button>
      </div>
      <div ref={cropRef} className={styles.capture} style={{ left: stage.layout.css.left, top: stage.layout.css.top, width: stage.layout.css.width, height: stage.layout.css.height + stage.layout.css.stamp }}>
        <StageScene stage={stage} index={index} />
        <div ref={stampRef} className={styles.stamp} style={{ top: stage.layout.css.height, height: stage.layout.css.stamp }} aria-hidden="true">
          {Array.from({ length: STAMP_BLOCKS }, (_, i) => <span key={i} data-on="0" />)}
        </div>
      </div>
    </div>}
  </div>;
}
