// Delad logik för exportvyn: tidslinje, händelseschema och bildruta vid en tid.
import type { BackgroundDoc, ChairDoc, CoordinateLists, DealerDoc, MediaIndex, SceneDoc, TableDoc } from '../lib/coordinates/types.mjs';
import { buildEventSchedule, hashSeed, type ScheduledEvent } from './clock.mjs';
import { buildTimeline, frameAtMs, type Timeline, type TimelineItem } from './timeline.mjs';
import type { DealerFit } from './geometry.mjs';

/** Scenfilen med studions egna tillägg (dealerFit), som validate.mjs släpper igenom som extrafält. */
export type StudioSceneDoc = SceneDoc & { dealerFit?: DealerFit | null };
/** Dealerns bild vid en tid i fast klocka: klippet och rutan, och under övertoningen även föregående klipps sista ruta. */
export type DealerFrame = { clip: TimelineItem; frame: number; fullScene: boolean; blend: { clip: TimelineItem; frame: number; weight: number } | null };

export type Parts = { background: BackgroundDoc | null; table: TableDoc | null; chair: ChairDoc | null; dealer: DealerDoc | null };

export function docsOf<K extends keyof CoordinateLists>(lists: CoordinateLists, kind: K) {
  return lists[kind].flatMap(item => (item.doc ? [item.doc] : [])) as NonNullable<CoordinateLists[K][number]['doc']>[];
}
export function find<T extends { id: string }>(docs: T[], id: string | null | undefined): T | null {
  return id ? docs.find(doc => doc.id === id) ?? null : null;
}

/** Antal bildrutor ur workspace/media/index.json när dealerfilen saknar frames. */
export function framesFromIndex(index: MediaIndex | null) {
  return (path: string) => index?.files?.[path]?.frames ?? null;
}

/** Tidslinjen för scenen med `dealer` (samma som lib/export/render.mjs sceneTimeline). */
export function sceneTimeline(scene: Partial<SceneDoc> | null, dealer: DealerDoc | null, index: MediaIndex | null): Timeline {
  return buildTimeline(scene, dealer, { framesFor: framesFromIndex(index) });
}

/** Automatiken i fast tid: frö ur scenens id, så att samma scen alltid får samma händelser. */
export function sceneSchedule(scene: Partial<SceneDoc> | null, durationMs: number, override?: { auto: boolean; pace: 'calm' | 'normal' | 'demo'; ids: string[] }): ScheduledEvent[] {
  const events = override ?? scene?.events;
  if (!events?.auto || !events.ids?.length) return [];
  return buildEventSchedule({ ids: events.ids, pace: events.pace, seed: hashSeed(scene?.id ?? 'studio'), durationMs });
}

export function dealerFrameAt(timeline: Timeline, ms: number): DealerFrame | null {
  const hit = frameAtMs(timeline, ms);
  if (!hit) return null;
  return { clip: hit.item, frame: hit.frame, fullScene: hit.item.fullScene, blend: hit.blend ? { clip: hit.blend.from, frame: hit.blend.fromFrame, weight: hit.blend.weight } : null };
}
