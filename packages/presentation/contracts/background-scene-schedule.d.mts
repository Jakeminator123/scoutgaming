import type { EffectPlayback } from './background-scene-experience.mjs';
export type SceneSchedule = { intervalSeconds: number; jitterPercent: number; chancePercent: number };
export const DEFAULT_SCENE_SCHEDULE: Readonly<SceneSchedule>;
export function normalizeSceneSchedule(value: unknown): SceneSchedule;
export function scheduleDelayMs(schedule: SceneSchedule, random?: () => number): number;
export function advanceSceneSchedule(state: EffectPlayback | undefined, schedule: SceneSchedule, nowMs: number, durationMs: number, random?: () => number): EffectPlayback;
