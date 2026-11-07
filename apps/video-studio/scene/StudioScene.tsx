'use client';
// Scenens komposition (README), bakifrån och fram: 1 bakgrund (foto i 2,5D, med loop om filen har en, eller 3D-rum),
// 2 stol, 3 bord, 4 kortplatser (bara markeringar; ritas inte här), 5 dealer (grönnycklad, med sourceFit),
// 6 bordsremsa över midjan, 7 förgrund (ingen än). Med tableFront: true ritas dealern före bordet och remsan behövs inte.
// Entré och utgång är helscen och döljer lager 1–4. Allt läses ur koordinatfilerna. Ritas av exportläget
// (ExportView) i fast tid. Live-läget (klockan går, bakgrunden kan panoreras, klickytor) har ingen sida som använder
// det sedan den manuella studion togs bort; det lämnas kvar eftersom test/scene-pan.test.mjs prövar panoreringen
// mot spelets (packages/presentation) genom det, och att riva det skulle ändra exportens komponenter utan vinst i drift.
// Panorering som i spelet: bakgrunden dras, och bordsplanet (lager 2–6) följer med panoreringens djup (scene/pan.mjs).
import { lazy, Suspense, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BackgroundDoc, ChairDoc, DealerDoc, InteractiveState, Layout, TableDoc } from '../lib/coordinates/types.mjs';
import type { ScheduledEvent } from './clock.mjs';
import { clockAngle, eventAt } from './clock.mjs';
import { backgroundLayout, chairRect, dealerPlacement, getTableGeometry, sceneDims, tableStripRect, type DealerComposition, type DealerPlacement, type TableGeometry } from './geometry.mjs';
import { PhotoBackground, type InteractAction } from './PhotoBackground';
import { activePan, scenePanShift, type Look } from './pan.mjs';
import { BackgroundLoop } from './BackgroundLoop';
import { DealerLayer, type DealerFixed, type DealerPlayback } from './DealerLayer';
import { mediaUrl, preloadImage, useBarrier } from './barrier';
import type { RoomFrame } from './Room3D';
import { roomUrls } from './Room3D';

const Room3D = lazy(() => import('./Room3D').then(module => ({ default: module.Room3D })));

export type StudioSceneProps = {
  background: BackgroundDoc | null; table: TableDoc | null; chair: ChairDoc | null; dealer: DealerDoc | null;
  layout: Layout; tableFront?: boolean; mode: 'live' | 'fixed'; timeMs: number;
  schedule: ScheduledEvent[]; interactive: InteractiveState; onInteract?: (action: InteractAction) => void;
  dealerFixed?: DealerFixed | null;
  /** Spela sekvensen live: dealerklippen spelas mot klockan i stället för att spolas per ruta. */
  dealerPlayback?: DealerPlayback | null;
  /** Scenens dealerFit för vyn (Admins dealer {scale, x, y}), när den gäller just bordet och dealern. */
  dealerFit?: DealerComposition | null;
  paused?: boolean; exportMode?: boolean;
};
export type SceneGeometry = { dims: [number, number]; table: TableGeometry | null; dealer: DealerPlacement | null; chair: [number, number, number, number] | null };

export function computeGeometry(table: TableDoc | null, chair: ChairDoc | null, dealer: DealerDoc | null, layout: Layout, fit: DealerComposition | null = null): SceneGeometry {
  const dims = sceneDims(layout);
  const tableGeometry = table ? getTableGeometry(table, layout) : null;
  return { dims, table: tableGeometry, dealer: dealer && table && tableGeometry ? dealerPlacement(dealer, table, tableGeometry, layout, fit) : null, chair: chair ? chairRect(chair, layout) : null };
}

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
  const { background, table, chair, dealer, layout, tableFront = false, mode, timeMs, schedule, interactive, onInteract, dealerFixed, dealerPlayback = null, dealerFit = null, paused, exportMode = false } = props;
  const id = useId().replaceAll(':', '');
  const geometry = computeGeometry(table, chair, dealer, layout, dealerFit);
  const [look, setLook] = useState<Look>({ lookX: 0, lookY: 0 });
  const [shiftX, shiftY] = background && mode === 'live' ? scenePanShift(background.frame, layout, activePan(background), look) : [0, 0];
  const plane = shiftX || shiftY ? `translate(${shiftX} ${shiftY})` : undefined;
  const [W, H] = geometry.dims;
  const event = eventAt(schedule, timeMs);
  const fullScene = mode === 'fixed' && Boolean(dealerFixed?.fullScene);
  const bgRect = background ? backgroundLayout(background.frame, layout) : null;
  const tableUrl = table ? mediaUrl(table.media.path, table.media.sha256) : '';
  const placement = geometry.dealer;
  const dealerVisible = Boolean(dealer && placement && (mode === 'live' || dealerFixed));
  const tableLayer = table && geometry.table && !fullScene && <g data-layer="table"><ImageLayer url={tableUrl} rect={geometry.table.rect} label="bord" /></g>;
  const dealerLayer = dealerVisible && dealer && placement && <DealerLayer dealer={dealer} placement={placement} mode={mode} fixed={dealerFixed} playback={dealerPlayback} sceneDims={geometry.dims} paused={paused} preserveDrawingBuffer={exportMode} />;

  return <svg className="vs-scene-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" data-layout={layout} data-time-ms={timeMs} data-active-event={event?.id ?? ''} role="img" aria-label="Scenen">
    <rect width={W} height={H} fill="var(--vs-scene-empty, #101010)" />
    {background && bgRect && !fullScene && <svg x={bgRect[0]} y={bgRect[1]} width={bgRect[2]} height={bgRect[3]} viewBox={`0 0 ${background.frame.width} ${background.frame.height}`} preserveAspectRatio="none" overflow="hidden">
      {background.renderer === 'three'
        ? <Room3DLayer background={background} frame={{ timeMs, event, interactive }} onInteract={onInteract} withDealer={dealerVisible} exportMode={exportMode} />
        : background.media && <BackgroundImage background={background} layout={layout} mode={mode} paused={paused} timeMs={timeMs} schedule={schedule} interactive={interactive} onInteract={onInteract} onLook={setLook} />}
    </svg>}
    <g data-layer="table-plane" transform={plane}>
    {chair && geometry.chair && !fullScene && <g data-layer="chair"><ImageLayer url={mediaUrl(chair.media.path, chair.media.sha256)} rect={geometry.chair} label="stol" /></g>}
    {tableFront && dealerLayer}
    {tableLayer}
    {!tableFront && table && geometry.table && dealer && placement && dealerVisible && !fullScene && <g pointerEvents="none" transform={`translate(${placement.x} ${placement.y}) scale(${placement.s * dealer.plane.width / 1080})`}>
      <defs><filter id={`${id}-contact`} x="-35%" y="-150%" width="170%" height="400%"><feGaussianBlur stdDeviation="9" /></filter></defs>
      <g fill="#16130e" opacity=".24" filter={`url(#${id}-contact)`}><ellipse cx="435" cy={dealer.body.handY * 1080 / dealer.plane.width - 12} rx="88" ry="14" /><ellipse cx="620" cy={dealer.body.handY * 1080 / dealer.plane.width - 12} rx="88" ry="14" /></g>
    </g>}
    {!tableFront && dealerLayer}
    {!tableFront && table && geometry.table && dealer && placement && dealerVisible && !fullScene && <g data-layer="strip" pointerEvents="none" aria-hidden="true">
      <defs><clipPath id={`${id}-waist`}><rect x={tableStripRect(placement, dealer)[0]} y={tableStripRect(placement, dealer)[1]} width={tableStripRect(placement, dealer)[2]} height={tableStripRect(placement, dealer)[3]} /></clipPath></defs>
      <ImageLayer url={tableUrl} rect={geometry.table.rect} label="bordsremsa" clipPath={`url(#${id}-waist)`} />
    </g>}
    </g>
  </svg>;
}

/** Fotobakgrunden; med `loop` i filen ritas loopen över stillbilden (BackgroundLoop, README). */
function BackgroundImage({ background, layout, mode, paused, timeMs, schedule, interactive, onInteract, onLook }: { background: BackgroundDoc; layout: Layout; mode: 'live' | 'fixed'; paused?: boolean; timeMs: number; schedule: ScheduledEvent[]; interactive: InteractiveState; onInteract?: (action: InteractAction) => void; onLook?: (look: Look) => void }) {
  const barrier = useBarrier(), url = mediaUrl(background.media!.path, background.media!.sha256);
  useLayoutEffect(() => { barrier?.track('bakgrund', preloadImage(url)); }, [url, barrier]);
  const base = background.loop ? <BackgroundLoop loop={background.loop} frame={background.frame} mode={mode} timeMs={timeMs} paused={paused} /> : null;
  return <PhotoBackground background={background} src={url} event={eventAt(schedule, timeMs)} interactive={interactive} timeMs={timeMs} clockDegrees={clockAngle(schedule, timeMs)} onInteract={onInteract} base={base} layout={layout} mode={mode} onLook={onLook} />;
}
