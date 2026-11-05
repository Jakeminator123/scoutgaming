// Typer för lib/export/web.mjs. Bara typer; ingen körbar kod.
import type { CoordinateLists, DealerDoc, MediaIndex, SceneDoc } from '../coordinates/types.mjs';
import type { Timeline } from '../clipmap/timeline.mjs';
import type { ExportView } from './jobs.mjs';

export type FramePlan = {
  fps: number; totalFrames: number; fromFrame: number; toFrame: number; frames: number;
  width: number; height: number; outWidth: number; outHeight: number; half: boolean;
  fromMs: number; toMs: number; durationMs: number; partial: boolean;
};
export type AudioSegment = {
  path: string; sha256: string | null; slot: string; itemIndex: number; startFrame: number; endFrame: number;
  delayMs: number; offsetSec: number; durationSec: number; loop: boolean; channels?: number | null;
};
export type WebExportPlan = { view: ExportView; ownView: boolean; width: number; height: number; timeline: Timeline; plan: FramePlan; audio: AudioSegment[] };
export type CaptureLayout = {
  dpr: number; scale: number; upscaled: boolean; displayScale: number;
  physical: { left: number; top: number; width: number; height: number; stamp: number };
  css: { left: number; top: number; width: number; height: number; stamp: number };
};
export type Rect = { x: number; y: number; width: number; height: number };
export type FrameQueue<F> = {
  stats: { received: number; unstamped: number; stale: number };
  push(frame: F): void; take(index: number, timeoutMs?: number): Promise<F>; fail(error: unknown): void;
};
export type MediaRow = {
  path: string; declaredSha256: string | null; sha256: string | null; size: number | null; measuredBy: string | null;
  requested: boolean; status: 'ok' | 'missing' | 'sha-mismatch' | 'undeclared'; usedBy: 'timeline' | 'page' | 'audio';
};
export type CoordinateRow = { kind: string; id: string; source: 'repo' | 'store' | null; file: string; etag: string | null; sha256: string | null };

export const AUDIO_RATE: number;
export const STAMP_BITS: number;
export const STAMP_BLOCKS: number;
export const STAMP_HEIGHT: number;
export const MAX_WEB_FRAMES: number;
export const VIDEO_BITS_PER_PIXEL: number;
export const AUDIO_BITRATE: number;
export const KEYFRAME_SECONDS: number;
export const FRAME_TIMEOUT_MS: number;
export const WEB_EXPORT_PREFIX: string;
export function webExportPlan(options: { scene: SceneDoc; dealer: DealerDoc | null; index?: MediaIndex | null; view?: ExportView | null; from?: string | number | null; to?: string | number | null; half?: boolean }): WebExportPlan;
export function videoBitrate(width: number, height: number, fps: number): number;
export function exportMediaPaths(sceneId: string, options?: { view?: ExportView; ownView?: boolean; now?: Date }): { stem: string; mp4: string; json: string; download: { mp4: string; json: string } };
export function stampPattern(index: number): Uint8Array;
export function readStamp(levels: ArrayLike<number>, thresholds?: { low?: number; high?: number }): number | null;
export function captureLayout(options: { width: number; height: number; viewportWidth: number; viewportHeight: number; dpr?: number; top?: number; margin?: number; stamp?: number }): CaptureLayout;
export function frameRegions(options: { frameWidth: number; frameHeight: number; layout: CaptureLayout }): { exact: boolean; scene: Rect; stamp: Rect };
export function createFrameQueue<F>(options: { stampOf: (frame: F) => number | null; release?: (frame: F) => void; setTimer?: typeof setTimeout; clearTimer?: typeof clearTimeout }): FrameQueue<F>;
export function takeStamped<F>(queue: FrameQueue<F>, index: number, options: { refresh: (index: number) => Promise<void> | void; stepMs?: number; timeoutMs?: number; now?: () => number }): Promise<F>;
export function runFrameLoop<F>(options: {
  plan: FramePlan; setTime: (ms: number) => Promise<void>; showStamp: (index: number) => Promise<void> | void; takeFrame: (index: number) => Promise<F>;
  addFrame: (frame: F, at: { index: number; frame: number; timestamp: number; duration: number }) => Promise<void>;
  onProgress?: (progress: { frame: number; frames: number }) => void; signal?: AbortSignal | null;
}): Promise<{ frames: number }>;
export type ObjectUrls = { set(name: string, blob: Blob): string; get(name: string): string | null; clear(): void };
export function createObjectUrls(options?: { create?: (blob: Blob) => string; revoke?: (url: string) => void }): ObjectUrls;
export function audioLength(plan: FramePlan): number;
export function audioSchedule(segments: AudioSegment[], durationOf: (path: string) => number): Array<{ path: string; when: number; offset: number; duration: number; loop: boolean }>;
export function webCoordinateRows(lists: CoordinateLists, scene: SceneDoc): CoordinateRow[];
export function webMediaRows(options: { docs: Record<string, unknown> & { dealer?: DealerDoc | null }; timeline: Timeline; plan: FramePlan; index?: MediaIndex | null; requested?: Set<string>; audio?: AudioSegment[] }): MediaRow[];
export function webManifest(options: Record<string, unknown>): Record<string, unknown>;
