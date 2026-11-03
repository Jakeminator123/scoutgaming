import type { SceneMask, SceneTrigger, SceneExperience } from './background-scene-experience.mjs';
export type BackgroundAnimationSource = { assetVersion: string; sha256: string; width: number; height: number };
export type BackgroundAnimationRect = [number, number, number, number];
export type BackgroundAnimationKind = 'light-glow' | 'light-variation' | 'dust' | 'motion-clip' | 'daylight';
export type BackgroundAnimationClip = {
  name: string; sha256: string; backgroundSha256: string; width: number; height: number;
  fps: number; durationMs: number; zoneRect: BackgroundAnimationRect;
};
export type BackgroundAnimationZone = { id: string; label: string; rect: BackgroundAnimationRect; anchor: [number, number]; mask?: SceneMask | null; description?: string };
export type BackgroundAnimationEffect = {
  id: string; zoneId: string; kind: BackgroundAnimationKind; enabled: boolean; intensity: number;
  cycleSeconds: number; color: string; clip: BackgroundAnimationClip | null;
  trigger?: SceneTrigger;
};
export type BackgroundAnimationProfile = {
  schemaVersion: 1 | 2 | 3; source: BackgroundAnimationSource; quality: { target: 'balanced' | 'high' };
  experience?: SceneExperience;
  playback: { enabled: boolean }; zones: BackgroundAnimationZone[]; effects: BackgroundAnimationEffect[];
};
export type BackgroundAnimationEffectState = {
  effect: BackgroundAnimationEffect; zone: BackgroundAnimationZone;
  status: 'ready' | 'missing-mask' | 'missing-clip' | 'clip-source-mismatch' | 'clip-zone-mismatch' | 'clip-aspect-mismatch'; visible: boolean;
};
export type BackgroundAnimationState = {
  status: 'legacy' | 'invalid' | 'source-mismatch' | 'ready'; profile: BackgroundAnimationProfile | null;
  effects: BackgroundAnimationEffectState[]; motionAllowed: boolean; warnings: string[];
};
export const BACKGROUND_ANIMATION_PROFILE_VERSION: 3;
export const BACKGROUND_ANIMATION_EFFECTS: readonly Readonly<{
  kind: BackgroundAnimationKind; label: string; maxIntensity: number; intensity: number;
  cycleSeconds: number; minCycle: number; maxCycle: number; needsClip: boolean;
}>[];
export function normalizeBackgroundAnimationProfile(value: unknown): BackgroundAnimationProfile;
export function createBackgroundAnimationProfile(source: BackgroundAnimationSource, options?: { qualityTarget?: 'balanced' | 'high' }): BackgroundAnimationProfile;
export function createBackgroundAnimationEffect(kind: BackgroundAnimationKind, zoneId: string, id?: string): BackgroundAnimationEffect;
export function resolveBackgroundAnimationProfile(value: unknown, currentSource: BackgroundAnimationSource, options?: { active?: boolean; paused?: boolean; reducedMotion?: boolean }): BackgroundAnimationState;
export function backgroundAnimationReviewKey(value: unknown): string;
export function exportBackgroundAnimationMetadata(value: unknown, currentSource: BackgroundAnimationSource): { backgroundAnimationProfile: BackgroundAnimationProfile };
