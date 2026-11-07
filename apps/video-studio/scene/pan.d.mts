import type { BackgroundDoc, Layout } from '../lib/coordinates/types.mjs';
import type { BackgroundPan } from '../../../packages/presentation/contracts/background-pan.mjs';
export type Look = { lookX: number; lookY: number };
export function activePan(background: BackgroundDoc | null | undefined): BackgroundPan | null;
export function panTravel(frame: { width: number; height: number }, layout: Layout, pan: BackgroundPan): { x: number; y: number };
export function scenePanShift(frame: { width: number; height: number }, layout: Layout, pan: BackgroundPan | null, look?: Look): [number, number];
export function panTransform(frame: { width: number; height: number }, layout: Layout, pan: BackgroundPan | null, look?: Look): { x: number; y: number; scale: number; transform: string } | null;
