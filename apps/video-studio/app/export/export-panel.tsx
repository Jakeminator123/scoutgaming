'use client';
// Exportsidan: välj scen och vy, starta, följ förloppet i rutor och spela tidigare exporter.
// Allt går via /api/export (ett jobb åt gången) och /api/export/files/<sökväg>.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ExportJob, ExportSummary, ExportView, LobbyMediaSummary } from '../../lib/export/jobs.mjs';
import { skapaUrl } from '../../lib/base-path.mjs';
import styles from './export.module.css';

export type SceneOption = {
  id: string; label: string; view: ExportView; dealer: string | null; dealerLabel: string | null;
  frames: number; durationMs: number; width: number; height: number; speech: number;
};
type Props = { scenes: SceneOption[]; initialScene: string | null; initialExports: ExportSummary[]; initialLobbyMedia: LobbyMediaSummary[]; initialJob: ExportJob | null; browserExportHref?: string | null };

const PHASES: Record<string, string> = { start: 'Startar', browser: 'Öppnar exportläget', render: 'Renderar rutor', encode: 'Kodar MP4', 'lobby-media': 'Härleder lobbymedia', done: 'Klar' };
const fileUrl = (path: string) => skapaUrl(`/api/export/files/${path.split('/').map(encodeURIComponent).join('/')}`);
const seconds = (ms: number | null | undefined) => (ms === null || ms === undefined ? '–' : `${(ms / 1000).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} s`);
const megabytes = (bytes: number) => `${(bytes / 1048576).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} MB`;
const minutes = (ms: number | null) => (ms === null ? '' : ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} s kvar` : `${Math.round(ms / 60000)} min kvar`);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'medium' }) : '–');

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error ?? `HTTP ${response.status}`);
  return body as T;
}

export function ExportPanel({ scenes, initialScene, initialExports, initialLobbyMedia, initialJob, browserExportHref = null }: Props) {
  const [sceneId, setSceneId] = useState(initialScene ?? '');
  const scene = scenes.find(row => row.id === sceneId) ?? null;
  const [view, setView] = useState<ExportView>(scene?.view ?? 'desktop');
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [half, setHalf] = useState(false), [lobbyMedia, setLobbyMedia] = useState(true);
  const [envStill, setEnvStill] = useState(false), [envAt, setEnvAt] = useState('2');
  const [job, setJob] = useState<ExportJob | null>(initialJob);
  const [exports, setExports] = useState(initialExports), [lobby, setLobby] = useState(initialLobbyMedia);
  const [selected, setSelected] = useState<string | null>(initialExports[0]?.id ?? null);
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const running = job?.status === 'running';

  const refresh = useCallback(async () => {
    const data = await readJson<{ exports: ExportSummary[]; lobbyMedia: LobbyMediaSummary[] }>(await fetch(skapaUrl('/api/export'), { cache: 'no-store' }));
    setExports(data.exports); setLobby(data.lobbyMedia);
    return data.exports;
  }, []);

  // Förloppet: fråga varje sekund medan jobbet kör, hämta listan när det är klart.
  useEffect(() => {
    if (!job || job.status !== 'running') return;
    let alive = true;
    const timer = setInterval(async () => {
      try {
        const data = await readJson<{ job: ExportJob }>(await fetch(skapaUrl(`/api/export/${job.id}`), { cache: 'no-store' }));
        if (!alive) return;
        setJob(data.job);
        if (data.job.status !== 'running') {
          const list = await refresh();
          const mp4 = data.job.result?.video?.mp4;
          const made = mp4 ? list.find(row => row.mp4 === mp4) : null;
          if (made) setSelected(made.id);
        }
      } catch (cause) { if (alive) setError(cause instanceof Error ? cause.message : String(cause)); }
    }, 1000);
    return () => { alive = false; clearInterval(timer); };
  }, [job, refresh]);

  const pickScene = (id: string) => {
    setSceneId(id);
    const next = scenes.find(row => row.id === id);
    if (next) setView(next.view);
    const url = new URL(window.location.href); url.searchParams.set('scene', id); window.history.replaceState(null, '', url);
  };

  const start = async () => {
    if (!scene) return;
    setBusy(true); setError(null);
    try {
      const body: Record<string, unknown> = { scene: scene.id, view, half, lobbyMedia };
      if (from.trim()) body.from = from.trim();
      if (to.trim()) body.to = to.trim();
      if (envStill) body.environmentStill = Number(envAt.replace(',', '.'));
      const data = await readJson<{ job: ExportJob }>(await fetch(skapaUrl('/api/export'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
      setJob(data.job);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };

  const current = exports.find(row => row.id === selected) ?? null;
  const dealerLobby = useMemo(() => (scene?.dealer ? lobby.find(row => row.dealerId === scene.dealer) ?? null : null), [lobby, scene]);
  const size = view === scene?.view ? `${scene.width} × ${scene.height}` : view === 'mobile' ? '1080 × 1920' : '1920 × 1080';
  const outSize = half ? size.split(' × ').map(n => Math.round(Number(n) / 2)).join(' × ') : size;

  return <div className="vs-studio">
    <header className="vs-topbar">
      <a className="vs-logo" href={skapaUrl('/')}><svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="12.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="14" cy="14" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2.5" /><circle cx="14" cy="14" r="2.5" fill="currentColor" /></svg><span>Dealer Studio</span></a>
      <span className={styles.title}>Exportera video</span>
      <span className="vs-grow" />
      <span className="vs-status-local"><span className="vs-dot" aria-hidden="true" />Lokal</span>
      {browserExportHref && <a className="vs-btn" href={scene ? `${browserExportHref}&scene=${encodeURIComponent(scene.id)}` : browserExportHref}>I webbläsaren</a>}
      <a className="vs-btn" href={skapaUrl(scene ? `/scen?scene=${encodeURIComponent(scene.id)}` : '/scen')}>Till studion</a>
    </header>
    <main className={styles.main}>
      <section className={`vs-box ${styles.form}`} aria-labelledby="export-new">
        <h2 id="export-new" className={styles.heading}>Ny export</h2>
        <label className="vs-field">Scen
          <select value={sceneId} onChange={event => pickScene(event.target.value)} disabled={running}>
            {scenes.map(row => <option key={row.id} value={row.id}>{row.label} ({row.id})</option>)}
          </select>
        </label>
        {scene && <p className="vs-note">{scene.frames} rutor · {seconds(scene.durationMs)} · 24 fps · dealer {scene.dealerLabel ?? scene.dealer ?? 'ingen'}{scene.speech ? ` · ${scene.speech} tal-klipp med ljud` : ' · inget tal'}</p>}
        <div className={styles.row}>
          <span className="vs-field">Vy
            <span className="vs-segmented" role="group" aria-label="Vy">
              {(['desktop', 'mobile'] as const).map(value => <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)} disabled={running}>{value === 'desktop' ? 'Dator' : 'Mobil'}</button>)}
            </span>
          </span>
          <span className="vs-note">Utdata {outSize} px</span>
        </div>
        <div className="vs-grid2">
          <label className="vs-field">Från (s eller rutor, t.ex. 300f)<input value={from} onChange={event => setFrom(event.target.value)} placeholder="0" inputMode="decimal" disabled={running} /></label>
          <label className="vs-field">Till<input value={to} onChange={event => setTo(event.target.value)} placeholder={scene ? `${scene.frames}f` : ''} inputMode="decimal" disabled={running} /></label>
        </div>
        <label className="vs-check"><input type="checkbox" checked={half} onChange={event => setHalf(event.target.checked)} disabled={running} />Halv upplösning (snabbt prov)</label>
        <label className="vs-check"><input type="checkbox" checked={lobbyMedia} onChange={event => setLobbyMedia(event.target.checked)} disabled={running} />Lobbymedia för dealern (v47: bild 720², loop 540²)</label>
        <div className={styles.row}>
          <label className="vs-check"><input type="checkbox" checked={envStill} onChange={event => setEnvStill(event.target.checked)} disabled={running} />Miljöns lobbybild vid</label>
          <label className={`vs-field ${styles.narrow}`}><span className="vs-sr">Tid i sekunder</span><input value={envAt} onChange={event => setEnvAt(event.target.value)} inputMode="decimal" disabled={running || !envStill} /></label>
          <span className="vs-note">s · inget kontrakt än</span>
        </div>
        <button type="button" className="vs-btn vs-btn-brass vs-btn-wide" onClick={start} disabled={!scene || running || busy}>
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
          {running ? 'Exporten kör …' : 'Starta export'}
        </button>
        <p className="vs-note">H.264 · yuv420p · 24 fps · CRF 18 · +faststart. Tal-klippens ljud läggs i rätt läge. En export åt gången; filerna hamnar i <code>workspace/exports/</code>.</p>
        {error && <p className="vs-note" data-error="" role="alert">{error}</p>}
      </section>

      <section className={`vs-box ${styles.progress}`} aria-labelledby="export-progress" aria-live="polite">
        <h2 id="export-progress" className={styles.heading}>Förlopp</h2>
        {!job && <p className="vs-empty">Ingen export har startats sedan servern startade.</p>}
        {job && <>
          <div className={styles.jobHead}>
            <span className="vs-chip" data-tone={job.status === 'done' ? 'ok' : undefined}>{job.status === 'running' ? PHASES[job.phase] ?? job.phase : job.status === 'done' ? 'Klar' : 'Misslyckades'}</span>
            <span className="vs-mono vs-small-text">{job.id}</span>
          </div>
          <progress className={styles.bar} max={job.frames ?? 1} value={job.frames ? job.frame : 0} aria-label="Renderade rutor" />
          <p className="vs-note">Ruta {job.frame} av {job.frames ?? '–'} · {job.request.scene} · {job.request.view ?? 'scenens vy'}{job.request.half ? ' · halv' : ''} · {seconds(job.elapsedMs)}{job.status === 'running' && job.etaMs ? ` · ${minutes(job.etaMs)}` : ''}</p>
          {job.error && <p className="vs-note" data-error="">{job.error}</p>}
          {job.result?.video && <p className="vs-note">ffprobe: {job.result.video.probe.video?.codec} {job.result.video.probe.video?.pixFmt} {job.result.video.probe.video?.width}×{job.result.video.probe.video?.height} {job.result.video.probe.video?.fps} fps, {job.result.video.probe.video?.frames} rutor{job.result.video.probe.audio ? `, ljud ${job.result.video.probe.audio.codec}` : ', inget ljud'}</p>}
          {job.result?.environment && <p className="vs-note">Miljöns lobbybild (inget kontrakt än):{job.result.environment.files.map(file => <span key={file.file}> <a href={fileUrl(file.file)} target="_blank" rel="noreferrer">{file.width}×{file.height}</a></span>)}</p>}
        </>}
      </section>

      <section className={`vs-box ${styles.player}`} aria-labelledby="export-player">
        <h2 id="export-player" className={styles.heading}>Spelare</h2>
        {current ? <>
          <video key={current.mp4} className={styles.video} style={{ aspectRatio: current.width && current.height ? `${current.width} / ${current.height}` : undefined }} src={fileUrl(current.mp4)} controls preload="metadata" playsInline />
          <p className="vs-note">{current.label ?? current.scene} · {current.width}×{current.height} · {current.frames} rutor ({seconds(current.durationMs)}) · {current.hasAudio ? 'med ljud' : 'utan ljud'} · {megabytes(current.size)}</p>
          <p className="vs-note"><a href={fileUrl(current.mp4)} download>Ladda ner MP4</a> · <a href={fileUrl(current.json)} target="_blank" rel="noreferrer">Manifest (JSON)</a></p>
        </> : <p className="vs-empty">Inga exporter än.</p>}
      </section>

      <section className={`vs-box ${styles.list}`} aria-labelledby="export-list">
        <h2 id="export-list" className={styles.heading}>Tidigare exporter ({exports.length})</h2>
        {exports.length ? <ul className={styles.rows}>
          {exports.map(row => <li key={row.id}>
            <button type="button" className={styles.rowButton} aria-pressed={row.id === selected} onClick={() => setSelected(row.id)}>
              <span className={styles.rowTitle}>{row.scene}{row.view === 'mobile' ? ' · mobil' : ''}{row.partial ? ` · ruta ${row.from}–${row.to}` : ''}</span>
              <span className={styles.rowMeta}>{when(row.createdAt)} · {row.width}×{row.height} · {row.frames} rutor · {row.hasAudio ? 'ljud' : 'tyst'} · {megabytes(row.size)}{row.totalMs ? ` · tog ${seconds(row.totalMs)}` : ''}{row.warnings ? ` · ${row.warnings} varningar` : ''}</span>
            </button>
          </li>)}
        </ul> : <p className="vs-empty">Inga exporter i workspace/exports än.</p>}
      </section>

      <section className={`vs-box ${styles.lobby}`} aria-labelledby="export-lobby">
        <h2 id="export-lobby" className={styles.heading}>Lobbymedia</h2>
        <p className="vs-note">Härledd ur dealerns grundloop (idle.ready/) med motorns kod: JPEG 720×720 och tyst MP4 540×540, högst 4 s. Ingen visuell acceptans och inte uppladdad i Admin.</p>
        {scene?.dealer && !dealerLobby && <p className="vs-empty">Ingen lobbymedia för {scene.dealer} än. Kryssa i Lobbymedia och starta en export.</p>}
        <div className={styles.lobbyGrid}>
          {lobby.map(row => <figure key={row.dealerId} className={styles.lobbyItem} data-current={row.dealerId === scene?.dealer || undefined}>
            <div className={styles.lobbyMedia}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${fileUrl(row.still)}?t=${encodeURIComponent(row.createdAt ?? '')}`} alt={`Lobbybild för ${row.dealerId}`} width={160} height={160} />
              <video src={`${fileUrl(row.loop)}?t=${encodeURIComponent(row.createdAt ?? '')}`} width={160} height={160} autoPlay muted loop playsInline aria-label={`Lobbyloop för ${row.dealerId}`} />
            </div>
            <figcaption className="vs-note"><strong>{row.dealerId}</strong> · {when(row.createdAt)}<br />
              utsnitt {row.crop ? `${row.crop.size}² vid ${row.crop.x},${row.crop.y}` : '–'} · hjässa {row.measure?.crown ?? '–'} · hals x {row.measure?.neckX ?? '–'}{row.loopVideo ? ` · loop ${row.loopVideo.frames} rutor` : ''}<br />
              källa <span className="vs-mono">{row.source?.path ?? '–'}</span> <span className="vs-mono">{row.source?.sha256?.slice(0, 12) ?? ''}</span>{row.warnings.length ? ` · ${row.warnings.join(', ')}` : ''} · <a href={fileUrl(row.record)} target="_blank" rel="noreferrer">JSON</a>
            </figcaption>
          </figure>)}
        </div>
      </section>
    </main>
  </div>;
}
