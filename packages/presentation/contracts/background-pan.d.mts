import type { BackgroundExperience } from './background-experience.mjs';
/** Panorering of one background: on/off, share of the stage width a full look moves (computer, phone), recentring, the background's zoom and (v56) the share of its move the table plane follows. */
export type BackgroundPan = { enabled: boolean; rangeDesktop: number; rangeMobile: number; recenterMs: number; zoom: number; depth?: number };
export type BackgroundPanFields = { enabled: boolean; desktopPercent: number; mobilePercent: number; recenterSeconds: number; zoom: number };
export const BACKGROUND_PAN_DEFAULTS: Readonly<BackgroundPan>;
export const BACKGROUND_PAN_LIMITS: Readonly<{ rangeDesktop: readonly [number, number]; rangeMobile: readonly [number, number]; recenterMs: readonly [number, number]; zoom: readonly [number, number]; depth: readonly [number, number] }>;
export function normalizeBackgroundPan(value: unknown): BackgroundPan;
export function activeBackgroundPan(experience: BackgroundExperience | null | undefined, backgroundId?: string | null): BackgroundPan | null;
export function backgroundPanFields(pan: BackgroundPan | null | undefined): BackgroundPanFields;
export function backgroundPanFromFields(previous: BackgroundPan | null | undefined, fields: Partial<Omit<BackgroundPanFields, 'zoom'>>): BackgroundPan;
