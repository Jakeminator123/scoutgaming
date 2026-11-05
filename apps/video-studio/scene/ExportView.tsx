'use client';
// /scen?export=1&scene=<id>: bara scenen, i exportens mått, utan UI-krom. Fast klocka.
// window.__videoStudio = { setTime(ms): Promise<void>, durationMs, ready: Promise<void> }.
// setTime löser först när alla lager (bilder, 3D-rummet, bakgrundsloopens och dealerns seekade,
// ritade bildrutor) visar exakt den tiden. Den lokala exporten skärmdumpar vyn i exportens mått;
// webbläsarens export (app/export/web-export-panel.tsx) visar samma vy förminskad på sidan
// (frameStyle, displayScale) och fångar fliken.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import type { MediaIndex, SceneDoc } from '../lib/coordinates/types.mjs';
import { interactiveState } from './clock.mjs';
import { StudioScene } from './StudioScene';
import { BarrierContext, ExportResolutionContext, createBarrier, nextPaint } from './barrier';
import { dealerFrameAt, sceneSchedule, sceneTimeline, type Parts, type StudioSceneDoc } from './model';
import { activeDealerFit } from './geometry.mjs';

declare global {
  interface Window { __videoStudio?: { setTime: (ms: number) => Promise<void>; durationMs: number; fps: number; width: number; height: number; ready: Promise<void>; errors: string[]; sceneId: string } }
}

type Props = {
  scene: SceneDoc; parts: Parts; index: MediaIndex | null; view?: 'desktop' | 'mobile';
  /** Läge och storlek på sidan (webbläsarens export); scenen skalas med sin viewBox. */
  frameStyle?: CSSProperties;
  /** CSS-px per scenpixel när vyn visas förminskad (förval 1, som i den lokala exporten). */
  displayScale?: number;
};

export function ExportView({ scene, parts, index, view, frameStyle, displayScale = 1 }: Props) {
  const timeline = useMemo(() => sceneTimeline(scene, parts.dealer, index), [scene, parts.dealer, index]);
  const durationMs = timeline.durationMs;
  const schedule = useMemo(() => sceneSchedule(scene, durationMs), [scene, durationMs]);
  const interactive = useMemo(() => interactiveState(scene.interactive), [scene]);
  const barrier = useMemo(createBarrier, []);
  const [timeMs, setTimeMs] = useState(0);
  const queue = useRef(Promise.resolve());
  // `view` i adressen vinner över scenens vy; då gäller vyns egna mått, inte scenens `export`.
  const layout = view ?? scene.view ?? 'desktop';
  const overridden = view !== undefined && view !== (scene.view ?? 'desktop');
  const width = (!overridden && scene.export?.width) || (layout === 'mobile' ? 1080 : 1920);
  const height = (!overridden && scene.export?.height) || (layout === 'mobile' ? 1920 : 1080);

  useEffect(() => {
    const settle = async () => { await barrier.settle(); await nextPaint(); await barrier.settle(); };
    const setTime = (ms: number) => {
      // Anropen köas, så att två setTime aldrig blandar sina bildrutor.
      const run = queue.current.then(async () => {
        const t = Math.max(0, Math.min(Number(ms) || 0, durationMs));
        flushSync(() => setTimeMs(t));
        await settle();
      });
      queue.current = run.catch(() => {});
      return run;
    };
    window.__videoStudio = { setTime, durationMs, fps: scene.export?.fps ?? timeline.fps, width, height, ready: settle(), errors: barrier.errors, sceneId: scene.id };
    document.documentElement.dataset.exportReady = 'pending';
    void window.__videoStudio.ready.then(() => { document.documentElement.dataset.exportReady = 'true'; });
    return () => { delete window.__videoStudio; };
  }, [barrier, durationMs, scene, timeline.fps, width, height]);

  const dealerFixed = parts.dealer ? dealerFrameAt(timeline, timeMs) : null;
  // Scenens passning dealer ↔ bord (dealerFit), bara när den gäller scenens bord och dealer.
  const dealerFit = activeDealerFit((scene as StudioSceneDoc).dealerFit, layout, scene.table, scene.dealer ?? null);
  return <div className="vs-export" style={{ width, height, ...frameStyle }} data-export-mode="" data-scene={scene.id} data-dealer-fit={dealerFit ? '' : undefined}>
    <BarrierContext.Provider value={barrier}>
      <ExportResolutionContext.Provider value={displayScale > 0 ? 1 / displayScale : 1}>
        <StudioScene {...parts} layout={layout} tableFront={scene.tableFront ?? false} mode="fixed" timeMs={timeMs} schedule={schedule}
          interactive={interactive} dealerFixed={dealerFixed} dealerFit={dealerFit} exportMode />
      </ExportResolutionContext.Provider>
    </BarrierContext.Provider>
  </div>;
}
