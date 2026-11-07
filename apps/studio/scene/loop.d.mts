import type { BackgroundLoop } from '../lib/coordinates/types.mjs';
type LoopTiming = Pick<BackgroundLoop, 'fps' | 'durationMs'> & { frames?: number | null };
export function loopFrameCount(loop: LoopTiming): number;
export function loopPeriodMs(loop: LoopTiming): number;
export function loopFrameAt(loop: LoopTiming, timeMs: number): number;
export function loopSeekSeconds(frame: number, fps: number, durationSeconds?: number): number;
export function coverRect(sourceWidth: number, sourceHeight: number, width: number, height: number): [number, number, number, number];
