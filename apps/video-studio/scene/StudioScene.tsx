'use client';
// Scenens komposition (README §5), bakifrån och fram: 1 bakgrund (foto i 2,5D, med loop om filen har en, eller 3D-rum),
// 2 stol, 3 bord, 4 kortplatser, 5 dealer (grönnycklad, med sourceFit), 6 bordsremsa över midjan,
// 7 förgrund (ingen än). Med tableFront: true ritas dealern före bordet och remsan behövs inte.
// Entré och utgång är helscen och döljer lager 1–4. Allt läses ur koordinatfilerna.
// Panorering som i spelet: bakgrunden dras, och bordsplanet (lager 2–6) följer med panoreringens djup (scene/pan.mjs).
import { lazy, Suspense, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BackgroundDoc, ChairDoc, DealerDoc, InteractiveState, Layout, TableDoc } from '../lib/coordinates/types.mjs';
import type { ScheduledEvent } from './clock.mjs';
import { clockAngle, eventAt } from './clock.mjs';
import { backgroundLayout, calibrationPairs, chairRect, dealerPlacement, getTableGeometry, planeToScene, sceneDims, tableStripRect, type DealerComposition, type DealerPlacement, type TableGeometry } from './geometry.mjs';
import { PhotoBackground, type InteractAction } from './PhotoBackground';
import { activePan, scenePanShift, type Look } from './pan.mjs';
import { BackgroundLoop } from './BackgroundLoop';
import { DealerLayer, type DealerFixed, type DealerPlayback } from './DealerLayer';
import { EditHandles, type Selection, type SceneEdits } from './EditHandles';
import { mediaUrl, preloadImage, useBarrier } from './barrier';
import type { RoomFrame } from './Room3D';
import { roomUrls } from './Room3D';

const Room3D = lazy(() => import('./Room3D').then(module => ({ default: module.Room3D })));
export type LayerName = 'background' | 'chair' | 'table' | 'cards' | 'dealer' | 'strip';
/** Lagren framifrån och bakåt, som lagerraden visar dem. Kortplatserna visas med Visa mått eller valt bord. */
export const LAYERS: { id: LayerName; label: string }[] = [
  { id: 'strip', label: 'Bordsremsa' }, { id: 'dealer', label: 'Dealer' }, { id: 'table', label: 'Bord' },
  { id: 'chair', label: 'Stol' }, { id: 'background', label: 'Bakgrund' },
];

export type StudioSceneProps = {
  background: BackgroundDoc | null; table: TableDoc | null; chair: ChairDoc | null; dealer: DealerDoc | null;
  layout: Layout; tableFront?: boolean; mode: 'live' | 'fixed'; timeMs: number;
  schedule: ScheduledEvent[]; interactive: InteractiveState; onInteract?: (action: InteractAction) => void;
  dealerFixed?: DealerFixed | null;
  /** Spela sekvensen i studion: dealerklippen spelas mot klockan i stället för att spolas per ruta. */
  dealerPlayback?: DealerPlayback | null;
  /** Scenens dealerFit för vyn (Admins dealer {scale, x, y}), när den gäller just bordet och dealern. */
  dealerFit?: DealerComposition | null;
  measure?: boolean; hidden?: ReadonlySet<LayerName>; paused?: boolean; exportMode?: boolean;
  selection?: Selection | null; edits?: SceneEdits; selectedSeat?: number | null;
};
export type SceneGeometry = { dims: [number, number]; table: TableGeometry | null; dealer: DealerPlacement | null; chair: [number, number, number, number] | null };

export function computeGeometry(table: TableDoc | null, chair: ChairDoc | null, dealer: DealerDoc | null, layout: Layout, fit: DealerComposition | null = null): SceneGeometry {
  const dims = sceneDims(layout);
  const tableGeometry = table ? getTableGeometry(table, layout) : null;
  return { dims, table: tableGeometry, dealer: dealer && table && tableGeometry ? dealerPlacement(dealer, table, tableGeometry, layout, fit) : null, chair: chair ? chairRect(chair, layout) : null };
}
const RULE_LABEL = { filmTemplate: 'bordsmall', palma: 'Palma-kalibrering', card: 'kortbredd', fit: 'passning mot bordet' } as const;

function ImageLayer({ url, rect, label, clipPath }: { url: string; rect: number[]; label: string; clipPath?: string }) {
  const barrier = useBarrier();
  useLayoutEffect(() => { barrier?.track(label, preloadImage(url)); }, [url, barrier, label]);
  return <image href={url} x={rect[0]} y={rect[1]} width={rect[2]} height={rect[3]} preserveAspectRatio="none" clipPath={clipPath} />;
}

function deferred() { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; }
function Room3DLayer({ background, frame, onInteract, withDealer, exportMode }: { background: BackgroundDoc; frame: RoomFrame; onInteract?: (action: InteractAction) => void; withDealer: boolean; exportMode: boolean }) {
  const barrier = useBarrier();
  const frameRef = useRef<RoomFrame>(frame); frameRef.current = frame;
  const advance = useRef<(() => void) | null>(null);
  const ready = useMemo(deferred, [background.id]);
  const urls = useMemo(() => roomUrls(background, mediaUrl), [background]);
  const onReady = useCallback((draw: () => void) => { advance.current = draw; ready.resolve(); draw(); }, [ready]);
  const key = `${frame.timeMs}|${frame.event?.id}|${frame.event?.progress}|${JSON.stringify(frame.interactive)}`;
  useLayoutEffect(() => {
    const job = Promise.race([ready.promise, new Promise((_, reject) => setTimeout(() => reject(new Error('3D-rummet laddades inte inom 30 s')), 30000))])
      .then(() => { advance.current?.(); });
    barrier?.track('3d-rum', job);
  }, [key, ready, barrier]);
  if (!urls || !background.roomModel) return <foreignObject width={background.frame.width} height={background.frame.height}><div className="vs-layer-status">3D-rummet saknar tillgångar i bakgrundsfilen.</div></foreignObject>;
  return <foreignObject width={background.frame.width} height={background.frame.height} data-layer="background" data-renderer="three">
    <Suspense fallback={<div className="vs-layer-status">Bygger 3D-rummet…</div>}>
      <Room3D model={background.roomModel} urls={urls} frameRef={frameRef} onReady={onReady} onInteract={onInteract} withDealer={withDealer} preserveDrawingBuffer={exportMode} />
    </Suspense>
  </foreignObject>;
}

export function StudioScene(props: StudioSceneProps) {
  const { background, table, chair, dealer, layout, tableFront = false, mode, timeMs, schedule, interactive, onInteract, dealerFixed, dealerPlayback = null, dealerFit = null, measure = false, hidden, paused, exportMode = false, selection, edits, selectedSeat = null } = props;
  const id = useId().replaceAll(':', '');
  const geometry = computeGeometry(table, chair, dealer, layout, dealerFit);
  const [look, setLook] = useState<Look>({ lookX: 0, lookY: 0 });
  const [shiftX, shiftY] = background && mode === 'live' ? scenePanShift(background.frame, layout, activePan(background), look) : [0, 0];
  const plane = shiftX || shiftY ? `translate(${shiftX} ${shiftY})` : undefined;
  const [W, H] = geometry.dims;
  const event = eventAt(schedule, timeMs);
  const show = (layer: LayerName) => !hidden?.has(layer);
  const fullScene = mode === 'fixed' && Boolean(dealerFixed?.fullScene);
  const bgRect = background ? backgroundLayout(background.frame, layout) : null;
  const tableUrl = table ? mediaUrl(table.media.path, table.media.sha256) : '';
  const placement = geometry.dealer;
  const dealerVisible = Boolean(dealer && placement && show('dealer') && (mode === 'live' || dealerFixed));
  const tableLayer = table && geometry.table && show('table') && !fullScene && <g data-layer="table"><ImageLayer url={tableUrl} rect={geometry.table.rect} label="bord" /></g>;
  const dealerLayer = dealerVisible && dealer && placement && <DealerLayer dealer={dealer} placement={placement} mode={mode} fixed={dealerFixed} playback={dealerPlayback} sceneDims={geometry.dims} paused={paused} preserveDrawingBuffer={exportMode} />;

  return <svg className="vs-scene-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" data-layout={layout} data-time-ms={timeMs} data-active-event={event?.id ?? ''} role="img" aria-label="Scenen">
    <rect width={W} height={H} fill="var(--vs-scene-empty, #101010)" />
    {background && bgRect && show('background') && !fullScene && <svg x={bgRect[0]} y={bgRect[1]} width={bgRect[2]} height={bgRect[3]} viewBox={`0 0 ${background.frame.width} ${background.frame.height}`} preserveAspectRatio="none" overflow="hidden">
      {background.renderer === 'three'
        ? <Room3DLayer background={background} frame={{ timeMs, event, interactive }} onInteract={onInteract} withDealer={dealerVisible} exportMode={exportMode} />
        : background.media && <BackgroundImage background={background} layout={layout} mode={mode} paused={paused} timeMs={timeMs} schedule={schedule} interactive={interactive} onInteract={onInteract} measure={measure} onLook={setLook} />}
    </svg>}
    <g data-layer="table-plane" transform={plane}>
    {chair && geometry.chair && show('chair') && !fullScene && <g data-layer="chair"><ImageLayer url={mediaUrl(chair.media.path, chair.media.sha256)} rect={geometry.chair} label="stol" /></g>}
    {tableFront && dealerLayer}
    {tableLayer}
    {table && geometry.table && show('cards') && !fullScene && !exportMode && (measure || selection === 'table') && <CardMarkers geometry={geometry.table} selected={selectedSeat} />}
    {!tableFront && table && geometry.table && dealer && placement && dealerVisible && !fullScene && <g pointerEvents="none" transform={`translate(${placement.x} ${placement.y}) scale(${placement.s * dealer.plane.width / 1080})`}>
      <defs><filter id={`${id}-contact`} x="-35%" y="-150%" width="170%" height="400%"><feGaussianBlur stdDeviation="9" /></filter></defs>
      <g fill="#16130e" opacity=".24" filter={`url(#${id}-contact)`}><ellipse cx="435" cy={dealer.body.handY * 1080 / dealer.plane.width - 12} rx="88" ry="14" /><ellipse cx="620" cy={dealer.body.handY * 1080 / dealer.plane.width - 12} rx="88" ry="14" /></g>
    </g>}
    {!tableFront && dealerLayer}
    {!tableFront && table && geometry.table && dealer && placement && dealerVisible && show('strip') && show('table') && !fullScene && <g data-layer="strip" pointerEvents="none" aria-hidden="true">
      <defs><clipPath id={`${id}-waist`}><rect x={tableStripRect(placement, dealer)[0]} y={tableStripRect(placement, dealer)[1]} width={tableStripRect(placement, dealer)[2]} height={tableStripRect(placement, dealer)[3]} /></clipPath></defs>
      <ImageLayer url={tableUrl} rect={geometry.table.rect} label="bordsremsa" clipPath={`url(#${id}-waist)`} />
    </g>}
    </g>
    {measure && !exportMode && <SceneGuides geometry={geometry} dealer={dealer} chair={chair} />}
    {!exportMode && selection && edits && <EditHandles selection={selection} geometry={geometry} table={table} chair={chair} dealer={dealer} layout={layout} edits={edits} />}
  </svg>;
}

/** Fotobakgrunden; med `loop` i filen ritas loopen över stillbilden (BackgroundLoop, README §5). */
function BackgroundImage({ background, layout, mode, paused, timeMs, schedule, interactive, onInteract, measure, onLook }: { background: BackgroundDoc; layout: Layout; mode: 'live' | 'fixed'; paused?: boolean; timeMs: number; schedule: ScheduledEvent[]; interactive: InteractiveState; onInteract?: (action: InteractAction) => void; measure: boolean; onLook?: (look: Look) => void }) {
  const barrier = useBarrier(), url = mediaUrl(background.media!.path, background.media!.sha256);
  useLayoutEffect(() => { barrier?.track('bakgrund', preloadImage(url)); }, [url, barrier]);
  const base = background.loop ? <BackgroundLoop loop={background.loop} frame={background.frame} mode={mode} timeMs={timeMs} paused={paused} /> : null;
  return <PhotoBackground background={background} src={url} event={eventAt(schedule, timeMs)} interactive={interactive} timeMs={timeMs} clockDegrees={clockAngle(schedule, timeMs)} onInteract={onInteract} showGuides={measure} base={base} layout={layout} mode={mode} onLook={onLook} />;
}

/** Kortplatser: kryss för spelarkort, ring för insats, gul punkt för dealerns kort, kortbredd som ram. */
function CardMarkers({ geometry, selected }: { geometry: TableGeometry; selected: number | null }) {
  const w = geometry.cardWidth, h = w * 106 / 79, chosen = selected !== null ? geometry.seats[selected] : null;
  return <g data-layer="cards" pointerEvents="none" className="vs-guide-cards">
    <circle cx={geometry.dealer.x} cy={geometry.dealer.y} r={9} className="vs-mark-dealer" />
    <rect x={geometry.dealer.x - w / 2} y={geometry.dealer.y - h / 2} width={w} height={h} className="vs-mark-card" />
    {geometry.seats.map((seat, index) => <g key={index}>
      <rect x={seat.card.x - w / 2} y={seat.card.y - h / 2} width={w} height={h} className="vs-mark-card" data-selected={selected === index || undefined} />
      <path d={`M${seat.card.x - 7},${seat.card.y}h14 M${seat.card.x},${seat.card.y - 7}v14`} className="vs-mark-seat" />
      <circle cx={seat.bet.x} cy={seat.bet.y} r={7} className="vs-mark-bet" />
      <text x={seat.card.x + w / 2 + 4} y={seat.card.y - h / 2 + 12} className="vs-mark-label">{index + 1}</text>
    </g>)}
    {chosen && <g className="vs-mark-callout"><rect x={chosen.card.x - 120} y={chosen.card.y + h / 2 + 8} width={240} height={30} rx={6} /><text x={chosen.card.x} y={chosen.card.y + h / 2 + 28} textAnchor="middle">Plats {selected! + 1} · kortet landar här</text></g>}
  </g>;
}

/** Visa mått: kontaktlinje, dealerplan (huvud, händer, midja), dealerns kortpositioner och stolens punkt.
 *  En streckad linje går från varje rosa position till bordets kortplats den ska landa på (avvikelsen). */
function SceneGuides({ geometry, dealer, chair }: { geometry: SceneGeometry; dealer: DealerDoc | null; chair: ChairDoc | null }) {
  const p = geometry.dealer, t = geometry.table;
  const pairs = p && dealer ? calibrationPairs(dealer, t) : [];
  return <g pointerEvents="none" data-guides="scene" className="vs-guides">
    {p && pairs.map(pair => { const q = planeToScene(p, pair.plane.cx, pair.plane.cy); return <path key={`d-${pair.name}`} d={`M${q.x} ${q.y}L${pair.target.x} ${pair.target.y}`} className="vs-guide-deviation" />; })}
    {t && <rect x={t.rect[0]} y={t.rect[1]} width={t.rect[2]} height={t.rect[3]} className="vs-guide-outline" />}
    {t && <g><path d={`M${t.rect[0]} ${t.contactY}H${t.rect[0] + t.rect[2]}`} className="vs-guide-contact" /><text x={t.rect[0] + 8} y={t.contactY - 6} className="vs-guide-text">Kontaktlinje · {Math.round(t.contactY)} px</text></g>}
    {p && dealer && <g>
      <rect x={p.x} y={p.y} width={p.width} height={dealer.body.cropHeight * p.s} className="vs-guide-plane" />
      {(['crownY', 'handY', 'waistY'] as const).map(key => <g key={key}><path d={`M${p.x} ${p.y + dealer.body[key] * p.s}H${p.x + p.width}`} className="vs-guide-line" /><text x={p.x + 6} y={p.y + dealer.body[key] * p.s - 5} className="vs-guide-text">{({ crownY: 'Huvud', handY: 'Händer', waistY: 'Midja' } as const)[key]} · {dealer.body[key]} px i källan</text></g>)}
      <path d={`M${p.x + p.width / 2} ${p.y}V${p.y + dealer.body.cropHeight * p.s}`} className="vs-guide-line" />
      {Object.entries(dealer.positions ?? {}).map(([name, pos]) => { const q = planeToScene(p, pos.cx, pos.cy); return <g key={name}><circle cx={q.x} cy={q.y} r={5} className="vs-mark-position" /><text x={q.x + 7} y={q.y + 4} className="vs-guide-text">{name}</text></g>; })}
      <text x={p.x + 6} y={p.y + 18} className="vs-guide-text">Skala {p.s.toFixed(4)} ({RULE_LABEL[p.rule]})</text>
    </g>}
    {chair && geometry.chair && <g>
      <rect x={geometry.chair[0]} y={geometry.chair[1]} width={geometry.chair[2]} height={geometry.chair[3]} className="vs-guide-outline" />
      <circle cx={geometry.chair[0] + geometry.chair[2] / 2} cy={geometry.chair[1] + geometry.chair[3]} r={7} className="vs-mark-chair" />
      <text x={geometry.chair[0] + geometry.chair[2] / 2 + 10} y={geometry.chair[1] + geometry.chair[3] - 6} className="vs-guide-text">Stolens punkt</text>
    </g>}
  </g>;
}
