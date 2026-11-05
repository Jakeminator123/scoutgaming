// Typer för lib/clipmap/timeline.mjs. Bara typer; ingen körbar kod.
import type { DealerSourceFit } from '../../../../packages/presentation/contracts/dealer-source-fit.mjs';
import type { ClipMode, Pose, Poses, Variant } from './slots.mjs';

export type SequenceStep = { slot: string; clip?: number | string; holdMs?: number; loops?: number; [key: string]: unknown };
export type TimelineWarning = { code: string; index: number | null; slot: string | null; message: string };
export type TimelineItem = {
  index: number; step: number; slot: string; label: string; path: string; sha256: string; clipIndex: number;
  startMs: number; endMs: number; startFrame: number; endFrame: number;
  /** Klippets egna rutor (mediefilen); itemFrames är stegets längd (loopar eller kapad vila). */
  frames: number; itemFrames: number; loops: number; hold: boolean;
  sourceFit: DealerSourceFit | null; fullScene: boolean; hasAudio: boolean | null; mode: ClipMode | null;
  poses: Poses | null; variant: Variant | null; chainBreak: { from: Pose; to: Pose } | null; confirmed: boolean | null;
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
export function frameToMs(frame: number, fps?: number): number;
export function msToFrame(ms: number, fps?: number): number;
export function buildTimeline(
  scene: { sequence?: SequenceStep[]; export?: { fps?: number } } | null | undefined,
  dealer: { plane?: { fps?: number }; clips: Array<{ slot: string; path: string; sha256: string; frames?: number | null; fps?: number; [key: string]: unknown }> } | null | undefined,
  options?: { framesFor?: (path: string) => number | null | undefined },
): Timeline;
export function clipAtFrame(timeline: Timeline, frame: number): ClipAtResult | null;
export function clipAt(timeline: Timeline, ms: number): ClipAtResult | null;
export function blendWeight(itemFrame: number, blendFrames: number): number;
export function frameAt(timeline: Timeline, frame: number): FrameAtResult | null;
export function frameAtMs(timeline: Timeline, ms: number): FrameAtResult | null;
