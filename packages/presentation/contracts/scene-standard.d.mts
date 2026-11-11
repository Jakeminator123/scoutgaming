export type ContactShadow = { enabled: boolean; opacity: number; from: number; to: number; offset: number; thickness: number; blur: number };
export type SceneBackdrop = { zoom: number; anchorX: number; anchorY: number; blur: number; dim: number; sweep: number };
export const SCENE_STANDARD: Readonly<{
  frame: Readonly<{ width: number; height: number; band: Readonly<{ width: number; height: number; anchor: 'bottom' }> }>;
  wall: readonly [number, number, number, number];
  booth: Readonly<{ layer: 'background'; depth: number }>;
  depth: Readonly<{ background: number; booth: number; table: number; dealer: number; details: number; cards: number }>;
  pan: Readonly<{ enabled: boolean; rangeDesktop: number; rangeMobile: number; recenterMs: number; zoom: number; depth: number }>;
  contactShadow: Readonly<ContactShadow>;
  backdrop: Readonly<SceneBackdrop>;
  table: string;
}>;
export const SCENE_HEADROOM: number;
export function wallInFrame(): [number, number, number, number];
export function backgroundFitsBand(asset: { width?: unknown; height?: unknown } | null | undefined): boolean;
export function contactShadowStandard(): Readonly<ContactShadow> | null;
