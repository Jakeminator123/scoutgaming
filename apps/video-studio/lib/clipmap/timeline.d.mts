// Typer för lib/clipmap/timeline.mjs. Bara typer; ingen körbar kod.
import type { DealerSourceFit } from '../../../../packages/presentation/contracts/dealer-source-fit.mjs';
import type { ClipMode, Pose, Poses, Variant } from './slots.mjs';
import type { ClipRole } from '../coordinates/types.mjs';

/** Klippets roll i facket (klippkartans role). Förval standard. */
export type { ClipRole };
/**
 * Ett steg i scenens sekvens. `clip` (index i facket eller sökväg) går före allt; `variant` (index bland
 * fackets varianter eller sökväg) och `behaviour: true` väljer en variant; utan dem väljs standard.
 */
export type SequenceStep = { slot: string; clip?: number | string; variant?: number | string; behaviour?: boolean; holdMs?: number; loops?: number; [key: string]: unknown };
export type TimelineWarning = { code: string; index: number | null; slot: string | null; message: string };
export type TimelineItem = {
  index: number; step: number; slot: string; label: string; path: string; sha256: string; clipIndex: number;
  startMs: number; endMs: number; startFrame: number; endFrame: number;
  /** Klippets egna rutor (mediefilen); itemFrames är stegets längd (loopar eller kapad vila). */
  frames: number; itemFrames: number; loops: number; hold: boolean;
  sourceFit: DealerSourceFit | null; fullScene: boolean; hasAudio: boolean | null; mode: ClipMode | null;
  poses: Poses | null; variant: Variant | null; role: ClipRole; chainBreak: { from: Pose; to: Pose } | null; confirmed: boolean | null;
  blendIn: { frames: number; fromIndex: number; mode: 'crossfade' } | null;
};
export type FrameBlend = { from: TimelineItem; fromFrame: number; weight: number };
export type FrameAtResult = ClipAtResult & { blend: FrameBlend | null };
export type Timeline = {
  durationMs: number; durationFrames: number; fps: number; blendFrames: number;
  items: TimelineItem[]; warnings: TimelineWarning[];
};
export type ClipAtResult = { item: TimelineItem; frame: number; mediaTimeSec: number; timelineFrame: number; itemFrame: number; loop: number };

export const TIMELINE_FPS: 24;
export const IDLE_SLOT: 'idle.ready/';
export const TRANSITION_BLEND_FRAMES: 3;
export const CLIP_ROLES: readonly ClipRole[];
export const VARIANT_LEAD_LOOPS: 1;
export function clipRole(clip: { role?: unknown } | null | undefined): ClipRole;
/** Varningar när standardvilan bär behaviour eller heter som ett beteende (koderna idle-standard-behaviour, idle-behaviour-standard). */
export function idleRoleWarnings(dealer: { id?: string; clips?: Array<{ slot: string; path?: string; role?: unknown; behaviour?: unknown; [key: string]: unknown }> } | null | undefined): TimelineWarning[];
export function seededUnit(seed: number, salt?: number): number;
export function seededIndex(seed: number, salt: number, count: number): number;
export function idleRotation<T extends { slot: string; role?: unknown }>(clips: T[] | null | undefined, options?: { standardLoops?: number }): T[];
export function frameToMs(frame: number, fps?: number): number;
export function msToFrame(ms: number, fps?: number): number;
export function buildTimeline(
  scene: { dealer?: string | null; sequence?: SequenceStep[]; idle?: { variants?: boolean } | null; export?: { fps?: number } } | null | undefined,
  dealer: { id?: string; plane?: { fps?: number }; clips: Array<{ slot: string; path: string; sha256: string; frames?: number | null; fps?: number; [key: string]: unknown }> } | null | undefined,
  options?: { framesFor?: (path: string) => number | null | undefined },
): Timeline;
export function clipAtFrame(timeline: Timeline, frame: number): ClipAtResult | null;
export function clipAt(timeline: Timeline, ms: number): ClipAtResult | null;
export function blendWeight(itemFrame: number, blendFrames: number): number;
export function frameAt(timeline: Timeline, frame: number): FrameAtResult | null;
export function frameAtMs(timeline: Timeline, ms: number): FrameAtResult | null;
