// Delad logik för studion och exportvyn: tidslinje, händelseschema och bildruta vid en tid.
import type { BackgroundDoc, ChairDoc, CoordinateLists, DealerDoc, MediaIndex, SceneDoc, TableDoc } from '../lib/coordinates/types.mjs';
import { buildEventSchedule, hashSeed, type ScheduledEvent } from './clock.mjs';
import { buildTimeline, frameAtMs, type Timeline, type TimelineItem } from './timeline.mjs';
import { switchDealerSequence } from '../lib/clipmap/switch-dealer.mjs';
import type { DealerFit } from './geometry.mjs';

/** Scenfilen med studions egna tillägg (dealerFit), som validate.mjs släpper igenom som extrafält. */
export type StudioSceneDoc = SceneDoc & { dealerFit?: DealerFit | null };
/** Dealerns bild vid en tid i fast klocka: klippet och rutan, och under övertoningen även föregående klipps sista ruta. */
export type DealerFrame = { clip: TimelineItem; frame: number; fullScene: boolean; blend: { clip: TimelineItem; frame: number; weight: number } | null };

export type Parts = { background: BackgroundDoc | null; table: TableDoc | null; chair: ChairDoc | null; dealer: DealerDoc | null };
export type PartIds = { background: string | null; table: string | null; chair: string | null; dealer: string | null };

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

/**
 * Tidslinjen för scenen med `dealer`. Är dealern bytt mot scenens (`sceneDealer`) mappas sekvensen om
 * per fack (switchDealerSequence); fack som saknas hos nya dealern ger en samlad varning i stället för
 * en per steg.
 */
export function sceneTimeline(scene: Partial<SceneDoc> | null, dealer: DealerDoc | null, index: MediaIndex | null, sceneDealer?: DealerDoc | null): Timeline {
  const options = { framesFor: framesFromIndex(index) };
  if (!scene || !dealer || !sceneDealer || sceneDealer.id === dealer.id || !scene.sequence?.length) return buildTimeline(scene, dealer, options);
  const switched = switchDealerSequence(scene.sequence, sceneDealer, dealer);
  const timeline = buildTimeline({ ...scene, sequence: switched.sequence }, dealer, options);
  if (!switched.warning) return timeline;
  const missing = new Set(switched.missingSlots);
  return { ...timeline, warnings: [switched.warning, ...timeline.warnings.filter(w => !(w.code === 'slot-empty' && w.slot && missing.has(w.slot)))] };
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

export type MediaStatus = 'ok' | 'missing' | 'sha-mismatch' | 'source-missing' | 'unknown';
export function mediaStatus(index: MediaIndex | null, path: string | undefined, sha256?: string): MediaStatus {
  if (!path) return 'unknown';
  const entry = index?.files?.[path];
  if (!entry) return index ? 'missing' : 'unknown';
  if (sha256 && entry.sha256 && entry.sha256 !== sha256) return 'sha-mismatch';
  return entry.status;
}
export const STATUS_LABEL: Record<MediaStatus, string> = { ok: 'Importerad', missing: 'Saknas', 'sha-mismatch': 'Fel sha256', 'source-missing': 'Källa saknas', unknown: 'Ej importerad' };

/** Dealerns stillbild: VILA-bilden om den finns, annars grundloopens första ruta. Båda är gröna tills de nycklas. */
export type DealerStill = { path: string; sha256?: string; video: boolean };
export function dealerStill(dealer: Pick<DealerDoc, 'reference' | 'clips'>, index: MediaIndex | null): DealerStill | null {
  const ref = dealer.reference;
  if (ref?.path && mediaStatus(index, ref.path, ref.sha256) === 'ok') return { path: ref.path, sha256: ref.sha256, video: false };
  const clip = dealer.clips.find(item => item.slot.startsWith('idle.') && mediaStatus(index, item.path, item.sha256) === 'ok');
  return clip ? { path: clip.path, sha256: clip.sha256, video: true } : null;
}
