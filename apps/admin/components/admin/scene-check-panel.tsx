'use client';

// Scenkontrollen på scenens sida: körs när scenen sparas och med Kontrollera. Svarar "Inga fynd" eller en checklista
// (högst 15 punkter, högst tre anmärkningar), med Rätta (bara säkra rättningar, loggade) och Nytt utkast (Skapa med AI
// med scenen som mall; inget skapas utan klick i dialogen). Varje körning blir en rad i scenloggen nedanför.
// Kontrollerna är rena funktioner i scene-check.mjs; här läses standarden, ljuset och loggen.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StudioLane, StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { AiBackgroundDialog } from './tools/ai-background-dialog';
import type { VideoInventory } from './lib/admin-client.mjs';
import { labUrl } from '../../lib/lab-url.mjs';
import { Badge, Btn, Card, Note } from '../portal/ui';
import { layerAssetImage } from './admin-list-view.mjs';
import { dealerClipFlow } from './dealer-clips.mjs';
import { applySceneFixes, checkScene, draftPrompt, meanLight, notDealer, sceneFixes, sceneLogEntry, SCENE_CHECK_VIEWS,
  type SceneCheck, type SceneLogAction, type SceneLogRow, type SceneLogTrigger, type SceneTone } from './scene-check.mjs';

const chosen = (layer?: { default: string | null; allowed: string[] }) => layer?.default ?? layer?.allowed?.[0] ?? '';
const TRIGGER: Record<SceneLogTrigger, string> = { sparad: 'Sparad', kontroll: 'Kontroll', 'rättning': 'Rättad', 'nytt-utkast': 'Nytt utkast' };
const VIEW_SHORT: Record<string, string> = { dator: 'dator', hogt: 'högt fönster', mobil: 'mobil' };
const FIX_TEXT = { standard: 'bord A på sin uppmätta plats', plats: 'bordets uppmätta plats', sko: 'skon bakom dealern' } as const;
/** Det scenens sida läser för kontrollen: bordsstandarden och det valda bordets egen plats (scene-editor.tsx readSceneStandards). */
type Standards = { standard: unknown; table: unknown } | null;

/** Bildens pixlar i liten storlek (högst 160 px bred), eller null. */
async function pixels(source: CanvasImageSource & { width?: number; height?: number; videoWidth?: number; videoHeight?: number }) {
  const width = source.videoWidth || source.width || 0, height = source.videoHeight || source.height || 0;
  if (!width || !height) return null;
  const scale = Math.min(1, 160 / width), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { data: context.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height };
}
/**
 * Ett läsarbete som får högst ms: vid tidsgränsen, eller när outer avbryts (kontrollen lämnas), avbryts det genom sin
 * signal (bilden eller filmen släpps och slutar ladda) och svaret blir null.
 */
async function withTimeout<T>(work: (signal: AbortSignal) => Promise<T>, outer?: AbortSignal, ms = 8000): Promise<T | null> {
  const controller = new AbortController(), stop = () => controller.abort();
  const timer = setTimeout(stop, ms); outer?.addEventListener('abort', stop, { once: true });
  if (outer?.aborted) stop();
  const cut = new Promise<null>(resolve => { if (controller.signal.aborted) resolve(null); else controller.signal.addEventListener('abort', () => resolve(null), { once: true }); });
  try { return await Promise.race([work(controller.signal), cut]); }
  finally { clearTimeout(timer); outer?.removeEventListener('abort', stop); controller.abort(); }
}
/** Väntar på en mediehändelse (setup kallar done eller fail) eller avbryts med signalen. */
function until(signal: AbortSignal, setup: (done: () => void, fail: (error: unknown) => void) => void) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    setup(() => { signal.removeEventListener('abort', abort); resolve(); }, error => { signal.removeEventListener('abort', abort); reject(error); });
  });
}
async function image(url: string, signal: AbortSignal) {
  const element = new Image(), release = () => { element.src = ''; };
  signal.addEventListener('abort', release, { once: true });
  try { element.src = url; await element.decode(); return signal.aborted ? null : pixels(element); }
  finally { signal.removeEventListener('abort', release); }
}
async function videoFrame(url: string, signal: AbortSignal) {
  const element = document.createElement('video');
  try {
    element.muted = true; element.preload = 'auto'; element.playsInline = true; element.src = url;
    await until(signal, (done, fail) => { element.onloadeddata = () => done(); element.onerror = fail; });
    const target = Math.min(1, (element.duration || 2) / 2);
    // Står filmen redan på rutan kommer inget seeked; annars seeked, med nästa visade ruta som reserv.
    if (Math.abs(element.currentTime - target) > 1e-3) await until(signal, done => {
      element.onseeked = () => done();
      if ('requestVideoFrameCallback' in element) element.requestVideoFrameCallback(() => { if (!element.seeking) done(); });
      element.currentTime = target;
    });
    return pixels(element);
  } finally {
    // Släpp filmen också vid tidsgräns och avbrott: den slutar ladda, och inget väntande löfte hålls kvar.
    element.onloadeddata = element.onerror = element.onseeked = null; element.removeAttribute('src'); element.load();
  }
}

/**
 * Ljuset i scenen (bakgrundens mitt två gånger, bordets bortre tredjedel en gång) och dealerns (vilans grundloop, utan
 * greenscreen). Tillfällig mätning tills scentonen (jakob/claude-dealerton-1107) finns; null när något inte går att läsa.
 */
async function readTone(project: StudioProject, lane: StudioLane, inventory: VideoInventory | null, leave?: AbortSignal): Promise<SceneTone | null> {
  try {
    const background = chosen(lane.layers.background), table = chosen(lane.layers.table);
    const room = background ? await withTimeout(signal => image(layerAssetImage(background), signal), leave) : null;
    const rail = table ? await withTimeout(signal => image(layerAssetImage(table), signal), leave) : null;
    const parts = [[room && meanLight(room.data, room.width, room.height, { x: [.2, .8], y: [.15, .85] }), 2], [rail && meanLight(rail.data, rail.width, rail.height, { x: [.2, .8], y: [0, 1 / 3] }), 1]]
      .filter((row): row is [number, number] => typeof row[0] === 'number');
    if (!parts.length || !inventory) return null;
    const scene = parts.reduce((sum, [light, weight]) => sum + light * weight, 0) / parts.reduce((sum, [, weight]) => sum + weight, 0);
    const base = dealerClipFlow(project, inventory, chosen(lane.layers.dealer)).find(step => step.id === 'wait')?.clips.find(row => row.clip)?.clip;
    if (!base) return null;
    const frame = await withTimeout(signal => base.image ? image(base.url, signal) : videoFrame(base.url, signal), leave);
    const dealer = frame ? meanLight(frame.data, frame.width, frame.height, { skip: notDealer }) : null;
    return dealer ? { scene: { light: scene }, dealer: { light: dealer } } : null;
  } catch { return null; }
}

async function logRequest(sceneId: string, init?: RequestInit): Promise<SceneLogRow[]> {
  const response = await fetch(labUrl(`/api/scene-log/${encodeURIComponent(sceneId)}`), { credentials: 'same-origin', cache: 'no-store', ...init,
    headers: { accept: 'application/json', ...(init?.body ? { 'content-type': 'application/json' } : {}) } });
  const value = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(value?.entries)) throw Error('Scenloggen kunde inte läsas.');
  return value.entries;
}

function views(row: SceneLogRow) {
  const measured = row.views.filter(view => view.railPx !== null);
  return measured.length ? `Relingen: ${measured.map(view => `${VIEW_SHORT[view.id]} ${Math.abs(view.railPx ?? 0)} px`).join(' · ')}` : '';
}
function action(value: SceneLogAction) {
  if (!value) return '';
  if (value.kind === 'nytt-utkast') return 'Nytt utkast skapat.';
  return value.applied.length ? `Rättat: ${value.applied.map(fix => FIX_TEXT[fix]).join(' och ')}.` : 'Inget behövde rättas.';
}

export type SceneCheckRequest = { trigger: 'sparad' | 'kontroll'; at: number };

export function SceneCheckPanel({ sceneId, project, lane, inventory, request, disabled, loadStandard, saveProject, onSaved }: {
  sceneId: string; project: StudioProject; lane: StudioLane; inventory: VideoInventory | null;
  /** En ny begäran (efter Spara) kör kontrollen; Kontrollera på kortet gör samma sak. */
  request: SceneCheckRequest | null; disabled: boolean;
  loadStandard: (dealerId: string, laneId: string, tableId: string) => Promise<Standards>;
  saveProject: (project: StudioProject) => Promise<StudioProject>;
  onSaved: (project: StudioProject) => void;
}) {
  const [result, setResult] = useState<SceneCheck | null>(null), [standard, setStandard] = useState<Standards>(null);
  const [log, setLog] = useState<SceneLogRow[] | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const handled = useRef(0), leaving = useRef<AbortController | null>(null);
  // Lämnas kontrollen avbryts en pågående ljusmätning (bilderna och filmen släpps).
  useEffect(() => { const controller = new AbortController(); leaving.current = controller; return () => controller.abort(); }, []);

  useEffect(() => { let live = true; logRequest(sceneId).then(rows => { if (live) setLog(rows); }).catch(() => { if (live) setLog([]); }); return () => { live = false; }; }, [sceneId]);

  const run = useCallback(async (trigger: SceneLogTrigger, current: StudioProject, actionTaken: SceneLogAction = null) => {
    const scene = current.lanes?.find(row => row.id === sceneId);
    if (!scene) return;
    setBusy(true); setError('');
    try {
      const read = await loadStandard(chosen(scene.layers.dealer), sceneId, chosen(scene.layers.table)).catch(() => null);
      const tone = await readTone(current, scene, inventory, leaving.current?.signal);
      // Kontrollen lämnades under mätningen (sidan läste in en annan version): inget resultat och ingen loggrad för den gamla.
      if (leaving.current?.signal.aborted) return;
      const next = checkScene({ project: current, lane: scene, standard: read?.standard ?? null, table: read?.table ?? null, inventory, tone });
      setStandard(read); setResult(next);
      try { setLog(await logRequest(sceneId, { method: 'POST', body: JSON.stringify({ entry: sceneLogEntry(next, { trigger, action: actionTaken }) }) })); }
      catch { setError('Kontrollen gjordes men kunde inte sparas i scenloggen.'); }
    } finally { setBusy(false); }
  }, [sceneId, inventory, loadStandard]);

  useEffect(() => {
    if (!request || request.at === handled.current) return;
    handled.current = request.at; void run(request.trigger, project);
  }, [request, project, run]);

  async function fix() {
    if (!result) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { lane: fixed, applied } = applySceneFixes(project, lane, sceneFixes(result), { standard: standard?.standard ?? null, table: standard?.table ?? null });
      const saved = applied.length ? await saveProject({ ...project, lanes: (project.lanes ?? []).map(row => row.id === fixed.id ? fixed : row) }) : project;
      onSaved(saved);
      setNotice(applied.length ? `Rättat: ${applied.map(id => FIX_TEXT[id]).join(' och ')}.` : 'Inget gick att rätta säkert.');
      await run('rättning', saved, { kind: 'rätta', applied });
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Scenen kunde inte rättas.'); setBusy(false); }
  }

  const findings = result?.items.filter(row => row.state === 'fynd') ?? [], fixes = result ? sceneFixes(result) : [];
  const viewNames = SCENE_CHECK_VIEWS.map(view => view.label.toLowerCase()).join(', ');
  return <Card title="Scenkontroll" aside={<Btn small disabled={disabled || busy} onClick={() => void run('kontroll', project)}>{busy ? 'Kontrollerar…' : 'Kontrollera'}</Btn>}>
    <div className="stack">
      {error ? <Note tone="danger" role="alert">{error}</Note> : null}
      {notice ? <Note tone="accent" role="status">{notice}</Note> : null}
      {!result ? <p className="small muted">Scenen kontrolleras när du sparar, i {viewNames}.</p>
        : result.clean ? <Note tone="accent" role="status"><strong>Inga fynd.</strong> Kontrollerat i {viewNames}.</Note>
          : <>
            <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }} aria-label="Checklista">
              {result.items.map(row => <li key={row.id} className="small" style={{ display: 'flex', gap: '.5em', alignItems: 'baseline' }}>
                <span aria-hidden="true" style={{ width: '1.2em' }}>{row.state === 'ok' ? '✓' : row.state === 'fynd' ? '!' : '–'}</span>
                <span className={row.state === 'okänt' ? 'muted' : undefined}><strong>{row.label}</strong> {row.text}</span>
                {result.remarks.includes(row.id) ? <Badge tone="warn">Anmärkning</Badge> : null}
              </li>)}
            </ul>
            <p className="small muted">{findings.length} fynd. {fixes.length ? `Rätta ändrar bara ${fixes.map(id => FIX_TEXT[id]).join(' och ')}.` : 'Inget av fynden går att rätta automatiskt.'}</p>
            <div className="actions">
              {fixes.length ? <Btn tone="primary" disabled={disabled || busy} onClick={() => void fix()}>Rätta</Btn> : null}
              <AiBackgroundDialog role="background" dealers={project.dealers} templates={[lane]} project={project} inventory={inventory} room={null}
                saveProject={(next) => saveProject(next)} disabled={disabled || busy} triggerLabel="Nytt utkast" initialPrompt={draftPrompt(result)}
                onRegistered={saved => { onSaved(saved); void run('nytt-utkast', saved, { kind: 'nytt-utkast' }); }} />
            </div>
          </>}
      <div>
        <h3 className="small" style={{ margin: '.5em 0 .25em' }}>Scenlogg</h3>
        {log === null ? <p className="small muted">Läser…</p> : !log.length ? <p className="small muted">Inga körningar än.</p>
          : <ul className="small" style={{ paddingLeft: '1.1em', margin: 0 }}>{log.slice(0, 10).map(row => <li key={row.at}>
            {new Date(row.at).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' })} · {TRIGGER[row.trigger]} · {row.findings.length ? `${row.findings.length} fynd` : 'Inga fynd'}
            {views(row) ? <span className="muted"> · {views(row)}</span> : null}{action(row.action) ? ` · ${action(row.action)}` : ''}
          </li>)}</ul>}
      </div>
    </div>
  </Card>;
}
