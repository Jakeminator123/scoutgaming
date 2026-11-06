'use client';
// Studion: en arbetsyta. Vänster bibliotek (Bakgrund, Bord, Stol, Dealer), mitten scenen med lager,
// höger inspektör (egenskaper och koordinater för valt lager), nederst tidslinjen.
// Generera dockas in till höger (scene/panels/GenerateDock), förifylld ur valt lager, valt block i
// tidslinjen och vald plats. Efter Använd laddas biblioteket om och det nya materialet väljs.
// Kalibreringen dealer ↔ bord sparas som dealerFit i scenfilen och används av scenen och exporten.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { BackgroundDoc, ChairDoc, CoordinateDoc, CoordinateLists, DealerDoc, InteractiveState, Kind, Layout, MediaIndex, TableDoc } from '../lib/coordinates/types.mjs';
import { KINDS } from '../lib/coordinates/validate.mjs';
import { buildEventSchedule, chairMoving, eventAt, hashSeed, interactiveState, withManualEvent, type ScheduledEvent } from './clock.mjs';
import { StudioScene, LAYERS, computeGeometry, type LayerName } from './StudioScene';
import type { DealerPlayback } from './DealerLayer';
import { msToFrame } from './timeline.mjs';
import type { Selection } from './EditHandles';
import type { InteractAction } from './PhotoBackground';
import { Library, type LibraryTab } from './panels/Library';
import { Inspector, type CalibrationView, type SaveState } from './panels/Inspector';
import { TimelinePanel, formatTime } from './panels/Timeline';
import { EventsPanel, type EventSettings } from './panels/EventsPanel';
import { GenerateDock } from './panels/GenerateDock';
import { eventById } from './events.mjs';
import { activeDealerFit, calibrationPairs, fitDealerToTable, placementDeviations, round, type DealerFit } from './geometry.mjs';
import { dockContext } from './dock-context.mjs';
import { dealerFrameAt, docsOf, find, sceneSchedule, sceneTimeline, type PartIds, type StudioSceneDoc } from './model';
import type { UsedDraft } from '../app/generera/generation-panel';
import { skapaUrl } from '../lib/base-path.mjs';

type EditableKind = 'table' | 'chair' | 'dealer';
const LIVE_HORIZON_MS = 6 * 60 * 60 * 1000;
const keyOf = (kind: Kind, id: string) => `${kind}:${id}`;
const idle: SaveState = { dirty: false, saving: false, message: null, error: false };
const VIEW = { desktop: 'dator', mobile: 'mobil' } as const;

function pickDefault<T extends { id: string }>(docs: T[], preferred: string): string | null {
  return (docs.find(doc => doc.id === preferred) ?? docs[0])?.id ?? null;
}
function etagsFrom(lists: CoordinateLists) {
  const map: Record<string, string> = {};
  for (const kind of Object.keys(KINDS) as Kind[]) for (const item of lists[kind]) if (item.etag) map[keyOf(kind, item.id)] = item.etag;
  return map;
}
function baseFrom(lists: CoordinateLists) {
  const map: Record<string, CoordinateDoc> = {};
  for (const kind of Object.keys(KINDS) as Kind[]) for (const item of lists[kind]) if (item.doc) map[keyOf(kind, item.id)] = item.doc;
  return map;
}

export type StudioLinks = { catalog: string | null; generate: string | null; export: string | null };
/** web: studion på www.scoutgaming.tech/skapa (lagret är privat Blob, saknade filer kan laddas upp). */
export function StudioWorkspace({ lists, index, initialScene, dock, links, runway, web = false }: { lists: CoordinateLists; index: MediaIndex | null; initialScene: string | null; dock?: ReactNode; links: StudioLinks; runway: { configured: boolean } | null; web?: boolean }) {
  const router = useRouter();
  // Grunddokument (senast sparade) och utkast med osparade ändringar.
  const [base, setBase] = useState(() => baseFrom(lists));
  // Efter router.refresh() (Använd) kommer nya listor från servern: de blir grunden, utkasten står kvar.
  const seenLists = useRef(lists);
  useEffect(() => { if (seenLists.current !== lists) { seenLists.current = lists; setBase(value => ({ ...value, ...baseFrom(lists) })); } }, [lists]);
  const [drafts, setDrafts] = useState<Record<string, CoordinateDoc>>({});
  // Filernas versioner (etag) för If-Match: ur listorna, och efter varje sparning eller läsning.
  const [etags, setEtags] = useState(() => etagsFrom(lists));
  useEffect(() => { setEtags(value => ({ ...value, ...etagsFrom(lists) })); }, [lists]);
  const [saves, setSaves] = useState<Record<string, SaveState>>({});
  const docs = useMemo(() => ({
    background: docsOf(lists, 'background'), table: docsOf(lists, 'table'), chair: docsOf(lists, 'chair'), dealer: docsOf(lists, 'dealer'), scene: docsOf(lists, 'scene'),
  }), [lists]);
  const current = <T extends CoordinateDoc>(kind: Kind, id: string | null) => (id ? (drafts[keyOf(kind, id)] ?? base[keyOf(kind, id)] ?? null) as T | null : null);

  const firstScene = find(docs.scene, initialScene) ?? find(docs.scene, 'palma-man-boden') ?? docs.scene[0] ?? null;
  const [sceneId, setSceneId] = useState<string | null>(() => firstScene?.id ?? null);
  const scene = current<StudioSceneDoc>('scene', sceneId);
  const [ids, setIds] = useState<PartIds>(() => {
    const s = firstScene;
    return s ? { background: s.background, table: s.table, chair: s.chair ?? null, dealer: s.dealer ?? null }
      : { background: pickDefault(docs.background, 'palma-photo-front-v1'), table: pickDefault(docs.table, 'olive-blackjack-v1'), chair: null, dealer: pickDefault(docs.dealer, '') };
  });
  const [layout, setLayout] = useState<Layout>(scene?.view ?? 'desktop');
  const [tableFront, setTableFront] = useState(scene?.tableFront ?? false);
  const [measure, setMeasure] = useState(false);
  const [hidden, setHidden] = useState<Set<LayerName>>(new Set());
  const [selection, setSelection] = useState<Selection>('table');
  const [tab, setTab] = useState<LibraryTab>('table');
  const [seat, setSeat] = useState<number | null>(null);
  const [events, setEvents] = useState<EventSettings>(() => scene?.events ? { ...scene.events, ids: scene.events.ids ?? [] } : { auto: false, pace: 'calm', ids: [] });
  const [interactive, setInteractive] = useState<InteractiveState>(() => interactiveState(scene?.interactive));
  // Genereringen: dockad panel, valt block i tidslinjen och recept för bakgrund och dealer.
  const [dockOpen, setDockOpen] = useState(false);
  const [block, setBlock] = useState<number | null>(null);
  const [bgMode, setBgMode] = useState<'image' | 'loop'>('image');
  const [dealerMethod, setDealerMethod] = useState<'v2v' | 'i2v'>('v2v');
  const [focusClip, setFocusClip] = useState<{ slot: string; path: string } | null>(null);
  const generateButton = useRef<HTMLButtonElement>(null);

  const background = current<BackgroundDoc>('background', ids.background);
  const table = current<TableDoc>('table', ids.table), chair = current<ChairDoc>('chair', ids.chair), dealer = current<DealerDoc>('dealer', ids.dealer);

  // Klockan. Live: tid sedan sidan öppnades, ritas om bara när något rör sig. Fast tid: spelhuvudet.
  const [mode, setMode] = useState<'live' | 'fixed'>('live');
  const [fixedMs, setFixedMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [liveMs, setLiveMs] = useState(0);
  const liveStart = useRef(0);
  const [reduced, setReduced] = useState(false);
  const [manual, setManual] = useState<ScheduledEvent[]>([]);
  useEffect(() => { liveStart.current = performance.now(); const q = window.matchMedia('(prefers-reduced-motion: reduce)'); const sync = () => setReduced(q.matches); sync(); q.addEventListener('change', sync); return () => q.removeEventListener('change', sync); }, []);
  const liveNow = useCallback(() => performance.now() - liveStart.current, []);

  const timelineScene = useMemo(() => ({ ...(scene ?? {}), id: scene?.id ?? 'studio', sequence: scene?.sequence }), [scene]);
  // Bytt dealer mot scenens: sekvensen mappas om per fack mot scenens egen dealer.
  const sceneDealer = current<DealerDoc>('dealer', scene?.dealer ?? null);
  const timeline = useMemo(() => sceneTimeline(timelineScene, dealer, index, sceneDealer), [timelineScene, dealer, index, sceneDealer]);
  const fixedSchedule = useMemo(() => sceneSchedule(timelineScene, timeline.durationMs, events), [timelineScene, timeline.durationMs, events]);
  const liveSchedule = useMemo(() => events.auto && !reduced ? buildEventSchedule({ ids: events.ids, pace: events.pace, seed: hashSeed(sceneId ?? 'studio'), durationMs: LIVE_HORIZON_MS }) : [], [events, reduced, sceneId]);
  const schedule = useMemo(() => manual.reduce((list, item) => withManualEvent(list, item.id, item.startMs, item.seed), mode === 'live' ? liveSchedule : fixedSchedule), [manual, mode, liveSchedule, fixedSchedule]);
  const timeMs = mode === 'live' ? liveMs : fixedMs;

  // Live: rita om i 24 bilder/s medan en händelse, projektor, skivspelare eller stol rör sig.
  const moving = mode === 'live' && Boolean(eventAt(schedule, liveMs) || interactive.projectorOn || interactive.musicOn || chairMoving(interactive.chairSwings, liveMs) || schedule.some(item => item.startMs > liveMs && item.startMs - liveMs < 1000));
  useEffect(() => {
    if (mode !== 'live') return;
    let frame = 0, last = 0;
    const tick = (now: number) => { if (now - last > 1000 / 24) { last = now; setLiveMs(liveNow()); } frame = requestAnimationFrame(tick); };
    if (moving) frame = requestAnimationFrame(tick);
    // Utan rörelse: titta en gång per sekund om automatiken har nästa händelse på väg.
    const timer = moving ? 0 : window.setInterval(() => setLiveMs(liveNow()), 1000);
    return () => { cancelAnimationFrame(frame); clearInterval(timer); };
  }, [mode, moving, liveNow]);
  // Fast tid med Spela: spelhuvudet följer verklig tid, varvar vid slutet. Klockan är läget `ms` vid
  // performance-tiden `at`; dealern läser den direkt (dealerPlayback) och spelar klippen mot den,
  // scenen ritas om när rutan byts (24 gånger/s). Ett flyttat spelhuvud sätter om klockan.
  const playClock = useRef({ at: 0, ms: 0 });
  const fixedNow = useRef(fixedMs);
  fixedNow.current = fixedMs;
  // Längden läses vid varje avläsning, så att en ändrad sekvens inte startar om klockan.
  const durationRef = useRef(1);
  durationRef.current = Math.max(1, timeline.durationMs);
  const clockMs = useCallback(() => { const c = playClock.current, d = durationRef.current; return ((c.ms + performance.now() - c.at) % d + d) % d; }, []);
  const setTime = (ms: number) => { setFixedMs(ms); playClock.current = { at: performance.now(), ms }; };
  useEffect(() => {
    if (mode !== 'fixed' || !playing) return;
    playClock.current = { at: performance.now(), ms: fixedNow.current };
    let frame = 0, shown = -1;
    const tick = () => { const ms = clockMs(), f = msToFrame(ms, timeline.fps); if (f !== shown) { shown = f; setFixedMs(ms); } frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [mode, playing, clockMs, timeline.fps]);
  const dealerPlayback = useMemo<DealerPlayback | null>(() => mode === 'fixed' && playing ? { timeline, clock: clockMs } : null, [mode, playing, timeline, clockMs]);
  // Ett valt block som inte längre finns (annan dealer eller scen) släpps.
  useEffect(() => { if (block !== null && block >= timeline.items.length) setBlock(null); }, [block, timeline.items.length]);
  // Efter Använd för ett dealerklipp: välj blocket med klippet, annars ett block i samma fack.
  useEffect(() => {
    if (!focusClip) return;
    const hit = timeline.items.findIndex(item => item.path === focusClip.path);
    const slot = hit >= 0 ? hit : timeline.items.findIndex(item => item.slot === focusClip.slot);
    if (slot >= 0) setBlock(slot);
    if (dealer?.clips.some(clip => clip.path === focusClip.path)) setFocusClip(null);
  }, [focusClip, timeline.items, dealer]);

  const onInteract = useCallback((action: InteractAction) => {
    const at = mode === 'live' ? liveNow() : fixedMs;
    setInteractive(state => action === 'lamp' ? { ...state, lampOn: !state.lampOn } : action === 'music' ? { ...state, musicOn: !state.musicOn }
      : action === 'projector' ? { ...state, projectorOn: !state.projectorOn } : action === 'curtains' ? { ...state, curtainsOpen: !state.curtainsOpen }
      : { ...state, chairSwings: [...state.chairSwings.filter(t => t > at - 60000), at] });
    if (mode === 'live') setLiveMs(at);
  }, [mode, fixedMs, liveNow]);
  const playEvent = (id: string) => {
    const at = mode === 'live' ? liveNow() : fixedMs;
    setManual(list => [...list.filter(item => item.startMs > at - 120000), { id, kind: '', startMs: at, durationMs: 0, seed: list.length + 1 }]);
    if (mode === 'live') setLiveMs(at);
  };

  const pickScene = (id: string | null) => {
    setSceneId(id); setBlock(null);
    const s = find(docs.scene, id);
    if (!s) return;
    setIds({ background: s.background, table: s.table, chair: s.chair ?? null, dealer: s.dealer ?? null });
    setLayout(s.view ?? 'desktop'); setTableFront(s.tableFront ?? false);
    setEvents(s.events ? { ...s.events, ids: s.events.ids ?? [] } : { auto: false, pace: 'calm', ids: [] });
    setInteractive(interactiveState(s.interactive)); setTime(0); setManual([]);
  };
  const pick = (kind: Exclude<LibraryTab, 'scene'>, id: string | null) => { setIds(value => ({ ...value, [kind]: id })); setSelection(kind); if (kind === 'dealer') setBlock(null); };

  const edit = <T extends CoordinateDoc>(kind: EditableKind) => (doc: T) => {
    setDrafts(value => ({ ...value, [keyOf(kind, doc.id)]: doc }));
    setSaves(value => ({ ...value, [keyOf(kind, doc.id)]: { ...idle, dirty: true } }));
  };
  const idFor = (kind: EditableKind) => ids[kind];
  const saveState = (kind: EditableKind): SaveState => { const id = idFor(kind); return id ? saves[keyOf(kind, id)] ?? { ...idle, dirty: Boolean(drafts[keyOf(kind, id)]) } : idle; };
  const putDoc = async (kind: Kind, id: string, doc: CoordinateDoc) => {
    const etag = etags[keyOf(kind, id)];
    const response = await fetch(skapaUrl(`/api/coordinates/${KINDS[kind]}/${encodeURIComponent(id)}`), { method: 'PUT', headers: { 'content-type': 'application/json', ...(etag ? { 'if-match': etag } : {}) }, body: JSON.stringify(doc) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
    setBase(value => ({ ...value, [keyOf(kind, id)]: body.doc }));
    if (typeof body.etag === 'string') setEtags(value => ({ ...value, [keyOf(kind, id)]: body.etag }));
    return body.doc as CoordinateDoc;
  };
  const save = async (kind: EditableKind) => {
    const id = idFor(kind); if (!id) return;
    const key = keyOf(kind, id), doc = drafts[key]; if (!doc) return;
    setSaves(value => ({ ...value, [key]: { dirty: true, saving: true, message: null, error: false } }));
    try {
      await putDoc(kind, id, doc);
      setDrafts(value => { const next = { ...value }; delete next[key]; return next; });
      setSaves(value => ({ ...value, [key]: { dirty: false, saving: false, message: `Sparat ${new Date().toLocaleTimeString('sv-SE')} · coordinates/${KINDS[kind]}/${id}.json`, error: false } }));
    } catch (error) {
      setSaves(value => ({ ...value, [key]: { dirty: true, saving: false, message: `Kunde inte spara: ${error instanceof Error ? error.message : String(error)}`, error: true } }));
    }
  };
  const revert = (kind: EditableKind) => {
    const id = idFor(kind); if (!id) return;
    const key = keyOf(kind, id);
    setDrafts(value => { const next = { ...value }; delete next[key]; return next; });
    setSaves(value => ({ ...value, [key]: idle }));
  };

  // Kalibrering dealer ↔ bord: scenens dealerFit gäller bara scenens bord och dealer.
  const activeFit = activeDealerFit(scene?.dealerFit, layout, ids.table, ids.dealer);
  const fitKey = activeFit ? `${activeFit.scale}|${activeFit.x}|${activeFit.y}` : '';
  const geometry = useMemo(() => { try { return computeGeometry(table, chair, dealer, layout, activeFit); } catch { return computeGeometry(null, null, null, layout); } },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [table, chair, dealer, layout, fitKey]);
  const pairs = useMemo(() => calibrationPairs(dealer, geometry.table), [dealer, geometry.table]);
  const deviation = useMemo(() => placementDeviations(geometry.dealer, pairs), [geometry.dealer, pairs]);
  const [fitState, setFitState] = useState<{ busy: boolean; message: string | null; error: boolean }>({ busy: false, message: null, error: false });
  const fitReason = !scene ? 'Välj en scen: passningen sparas i scenfilen.'
    : scene.table !== ids.table || (scene.dealer ?? null) !== ids.dealer ? `Passningen gäller scenens bord och dealer (${scene.table} · ${scene.dealer ?? 'ingen'}). Välj dem för att passa.`
      : (ids.dealer && drafts[keyOf('dealer', ids.dealer)]) || (ids.table && drafts[keyOf('table', ids.table)]) ? 'Spara eller ångra ändringarna i dealern och bordet först, så att passningen bygger på de sparade filerna.'
        : pairs.length < 2 ? 'Minst två kortplatser med dealerposition krävs.' : null;
  const fitDealer = async (clear: boolean) => {
    if (!scene || !dealer || !geometry.table || !ids.table || !ids.dealer) return;
    setFitState({ busy: true, message: null, error: false });
    const before = deviation.rms;
    try {
      const sceneBase = base[keyOf('scene', scene.id)] as StudioSceneDoc;
      const previous = sceneBase.dealerFit?.table === ids.table && sceneBase.dealerFit?.dealer === ids.dealer ? sceneBase.dealerFit : null;
      let next: StudioSceneDoc, message: string;
      if (clear) {
        const fit: Partial<DealerFit> = { ...(previous ?? {}) };
        delete fit[layout];
        if (fit.residualPx) { const residual = { ...fit.residualPx }; delete residual[layout]; fit.residualPx = residual; }
        const rest = { ...sceneBase }; delete rest.dealerFit;
        next = fit.desktop || fit.mobile ? { ...sceneBase, dealerFit: fit as DealerFit } : rest;
        message = `Passningen för ${VIEW[layout]} är borttagen ur coordinates/scenes/${scene.id}.json.`;
      } else {
        const result = fitDealerToTable(dealer, geometry.table, layout);
        const fit: DealerFit = {
          ...(previous ?? {}), table: ids.table, dealer: ids.dealer, [layout]: result.composition,
          residualPx: { ...(previous?.residualPx ?? {}), [layout]: { rms: round(result.deviation.rms ?? 0, 2), max: round(result.deviation.max ?? 0, 2), points: result.pairs.length } },
          method: 'Minsta kvadrat, skala och förskjutning: dealerns positions mot bordets kortplatser (dator 1–7, mobil 3–5) och dealerns kort.',
          fittedAt: new Date().toISOString(),
        };
        next = { ...sceneBase, dealerFit: fit };
        message = `Sparat i coordinates/scenes/${scene.id}.json · RMS ${before?.toFixed(1)} → ${result.deviation.rms?.toFixed(1)} px, störst ${result.deviation.max?.toFixed(1)} px.`;
      }
      await putDoc('scene', scene.id, next);
      setFitState({ busy: false, message, error: false });
    } catch (error) {
      setFitState({ busy: false, message: `Kunde inte passa: ${error instanceof Error ? error.message : String(error)}`, error: true });
    }
  };
  const calibration: CalibrationView = {
    deviation, active: activeFit, canFit: !fitReason, reason: fitReason, busy: fitState.busy, message: fitState.message, error: fitState.error,
    sceneFile: scene ? `coordinates/scenes/${scene.id}.json` : null, onFit: () => void fitDealer(false), onClear: () => void fitDealer(true),
  };

  // Genereringens förval ur sammanhanget.
  const blockItem = block !== null ? timeline.items[block] ?? null : null;
  const context = useMemo(() => dockContext({ selection, layout, background, table, chair, dealer, block: blockItem, seat, bgMode, dealerMethod }),
    [selection, layout, background, table, chair, dealer, blockItem, seat, bgMode, dealerMethod]);
  const closeDock = () => { setDockOpen(false); requestAnimationFrame(() => generateButton.current?.focus()); };
  const openDockFor = (kind: Selection) => { setSelection(kind); setDockOpen(true); };
  const onUsed = async (draft: UsedDraft) => {
    const folder = draft.file.split('/')[1];
    const kind = (Object.keys(KINDS) as Kind[]).find(name => KINDS[name] === folder);
    if (!kind || kind === 'scene') { router.refresh(); return; }
    try {
      const response = await fetch(skapaUrl(`/api/coordinates/${folder}/${encodeURIComponent(draft.id)}`), { cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (response.ok && body.doc) {
        setBase(value => ({ ...value, [keyOf(kind, draft.id)]: body.doc }));
        if (typeof body.etag === 'string') setEtags(value => ({ ...value, [keyOf(kind, draft.id)]: body.etag }));
        // Ett osparat dealerutkast får de nya klippen, så att Spara inte tar bort klippet igen.
        if (kind === 'dealer') setDrafts(value => { const key = keyOf(kind, draft.id); return value[key] ? { ...value, [key]: { ...(value[key] as DealerDoc), clips: (body.doc as DealerDoc).clips } } : value; });
      }
    } catch { /* biblioteket laddas om nedan ändå */ }
    router.refresh();
    setIds(value => ({ ...value, [kind]: draft.id })); setTab(kind as LibraryTab); setSelection(kind as Selection);
    if (kind === 'dealer' && draft.slot && draft.path) setFocusClip({ slot: draft.slot, path: draft.path });
  };

  const dealerFixed = mode === 'fixed' && dealer ? dealerFrameAt(timeline, fixedMs) : null;
  const currentEvent = eventAt(schedule, timeMs);
  const toggleLayer = (layer: LayerName) => setHidden(value => { const next = new Set(value); if (next.has(layer)) next.delete(layer); else next.add(layer); return next; });
  const layerSelection: Record<LayerName, Selection> = { background: 'background', chair: 'chair', table: 'table', cards: 'table', dealer: 'dealer', strip: 'table' };
  const layerMeta: Record<LayerName, string> = {
    strip: dealer ? `midja ${dealer.body.waistY} px` : 'ingen dealer', dealer: dealer ? `${dealer.id} · ${mode === 'live' ? 'vila' : dealerFixed?.clip.slot ?? '–'}${activeFit ? ' · passad' : ''}` : 'ingen',
    table: table?.id ?? 'inget', cards: '', chair: chair?.id ?? 'ingen', background: background?.id ?? 'ingen',
  };
  const [W, H] = geometry.dims;
  const frame = Math.round(timeMs / (1000 / timeline.fps));
  const exportHref = links.export && sceneId ? `${links.export}?scene=${encodeURIComponent(sceneId)}` : null;

  return <div className="vs-studio">
    <header className="vs-topbar">
      <a className="vs-logo" href={skapaUrl('/')}><svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="12.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="14" cy="14" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2.5" /><circle cx="14" cy="14" r="2.5" fill="currentColor" /></svg><span>Dealer Studio</span></a>
      <label className="vs-scene-picker"><span className="vs-muted">Scen</span>
        <select value={sceneId ?? ''} onChange={event => pickScene(event.target.value || null)} aria-label="Scen">
          <option value="">Fria delar</option>
          {docs.scene.map(s => <option key={s.id} value={s.id}>{s.id}</option>)}
        </select>
      </label>
      <div className="vs-segmented vs-view" role="group" aria-label="Vy">
        {(['desktop', 'mobile'] as const).map(value => <button key={value} type="button" aria-pressed={layout === value} onClick={() => setLayout(value)}>{value === 'desktop' ? 'Dator' : 'Mobil'}</button>)}
      </div>
      <button type="button" className="vs-btn" aria-pressed={measure} onClick={() => setMeasure(value => !value)}>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 7h18M3 7v10M21 7v10M7 7v4M11 7v6M15 7v4M19 7v6" /></svg>Visa mått
      </button>
      <span className="vs-grow" />
      <span className="vs-status-local"><span className="vs-dot" aria-hidden="true" />{web ? 'Webben · sparas i lagret' : 'Lokal · 127.0.0.1:64690'}</span>
      {runway && <span className="vs-pill">Runway: {runway.configured ? 'nyckel finns' : 'nyckel saknas'}</span>}
      {links.catalog && <a className="vs-btn" href={links.catalog}>Katalog</a>}
      {links.generate && <button ref={generateButton} type="button" className="vs-btn vs-btn-outline" aria-expanded={dockOpen} aria-controls="vs-generate-dock" onClick={() => (dockOpen ? closeDock() : setDockOpen(true))}><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6" /></svg>Generera</button>}
      {exportHref && <a className="vs-btn vs-btn-brass" href={exportHref}><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>Exportera video</a>}
    </header>
    <div className="vs-body" data-dock={dockOpen || undefined}>
      <Library lists={lists} index={index} ids={ids} sceneId={sceneId} onPick={pick} onScene={id => pickScene(id)} tab={tab} onTab={setTab} newHref={links.generate}
        onNew={links.generate ? kind => openDockFor(kind) : undefined} />
      <main className="vs-main">
        <div className="vs-stage-head">
          <span className="vs-muted">Scen {W} × {H} · {timeline.fps} fps · {layout === 'mobile' ? `mobil · ${table?.layouts.mobile.anchors.seats.length ?? 3} platser` : tableFront ? 'bordet framför dealern' : 'dealern framför bordet'}</span>
          <span className="vs-muted vs-mono">{mode === 'live' ? 'live' : `ruta ${frame} · ${formatTime(timeMs)}`}{dealerFixed?.blend ? ` · övertoning ${Math.round(dealerFixed.blend.weight * 100)} %` : ''}</span>
        </div>
        <div className="vs-stage" data-layout={layout}>
          {background || table ? <StudioScene background={background} table={table} chair={chair} dealer={dealer} layout={layout} tableFront={tableFront} mode={mode}
            timeMs={timeMs} schedule={schedule} interactive={interactive} onInteract={onInteract} dealerFixed={dealerFixed} dealerPlayback={dealerPlayback} dealerFit={activeFit} measure={measure}
            hidden={hidden} paused={reduced} selection={selection} selectedSeat={selection === 'table' ? seat : null}
            edits={{ onTable: edit<TableDoc>('table'), onChair: edit<ChairDoc>('chair'), onDealer: edit<DealerDoc>('dealer'), onSeat: setSeat }} />
            : <p className="vs-empty">Ingen bakgrund eller bordsgrafik finns i coordinates/.</p>}
          {currentEvent && <div className="vs-event-playing" role="status">{background?.eventLabels?.[currentEvent.id] ?? eventById(currentEvent.id)?.label}</div>}
        </div>
        <div className="vs-layers" role="group" aria-label="Lager">
          <div className="vs-layer" data-empty=""><span className="vs-layer-eye" aria-hidden="true" /><span className="vs-layer-text"><span>Förgrund</span><span className="vs-mono vs-muted">tom</span></span></div>
          {LAYERS.map(layer => { const visible = !hidden.has(layer.id); return <div key={layer.id} className="vs-layer" data-hidden={!visible || undefined} data-selected={layerSelection[layer.id] === selection && layer.id !== 'strip' || undefined}>
            <button type="button" className="vs-layer-eye" aria-pressed={visible} aria-label={`${visible ? 'Dölj' : 'Visa'} ${layer.label}`} onClick={() => toggleLayer(layer.id)}>
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{visible ? <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></> : <path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6" />}</svg>
            </button>
            <button type="button" className="vs-layer-text" onClick={() => setSelection(layerSelection[layer.id])}><span>{layer.label}</span><span className="vs-mono vs-muted">{layerMeta[layer.id]}</span></button>
          </div>; })}
          <label className="vs-check"><input type="checkbox" checked={tableFront} onChange={event => setTableFront(event.target.checked)} /> Bordet framför dealern</label>
        </div>
        <TimelinePanel timeline={timeline} schedule={schedule} labels={background?.eventLabels} mode={mode} onMode={value => { setMode(value); if (value === 'live') { setPlaying(false); setLiveMs(liveNow()); } }}
          timeMs={timeMs} onTime={setTime} playing={playing} onPlaying={setPlaying} hasDealer={Boolean(dealer)}
          selected={block} onSelect={index => { setBlock(index); if (index !== null) setSelection('dealer'); }} />
        <EventsPanel background={background} settings={events} onSettings={setEvents} onPlay={playEvent} current={currentEvent?.id ?? null} />
        {dock}
      </main>
      <Inspector selection={selection} layout={layout} geometry={geometry} index={index} background={background} table={table} chair={chair} dealer={dealer}
        onTable={edit<TableDoc>('table')} onChair={edit<ChairDoc>('chair')} onDealer={edit<DealerDoc>('dealer')}
        save={{ table: saveState('table'), chair: saveState('chair'), dealer: saveState('dealer') }} onSave={kind => void save(kind)} onRevert={revert}
        interactive={interactive} onInteract={onInteract} onNeon={() => setInteractive(state => ({ ...state, neon: (state.neon + 1) % 3 }))} seat={seat} onSeat={setSeat}
        calibration={dealer && table ? calibration : null} web={web} onUploaded={() => router.refresh()} />
      {dockOpen && <GenerateDock context={context} bgMode={bgMode} onBgMode={setBgMode} dealerMethod={dealerMethod} onDealerMethod={setDealerMethod}
        onClose={closeDock} onUse={draft => void onUsed(draft)} standalone={links.generate} web={web} />}
    </div>
  </div>;
}
