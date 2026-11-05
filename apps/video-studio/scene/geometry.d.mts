import type { ChairDoc, ChairLayout, DealerClip, DealerDoc, Layout, Rect, TableDoc, TablePoint } from '../lib/coordinates/types.mjs';
import type { TableGeometry } from '../lib/coordinates/table-geometry.mjs';
export { getTableGeometry, SCENE_DIMENSIONS } from '../lib/coordinates/table-geometry.mjs';
export type { TableGeometry };
export type DealerPlacement = { x: number; y: number; width: number; height: number; s: number; contactY: number; rule: 'filmTemplate' | 'palma' | 'card' | 'fit' };
/** Admins kompositionsfält dealer {scale, x, y} (composition-settings.mjs). */
export type DealerComposition = { scale: number; x: number; y: number };
/** Scenfilens dealerFit: passningen per vy för just det bordet och den dealern. */
export type DealerFit = {
  table: string; dealer: string; desktop?: DealerComposition; mobile?: DealerComposition;
  residualPx?: Partial<Record<Layout, { rms: number; max: number; points: number }>>; method?: string; fittedAt?: string;
};
export type CalibrationPair = { name: string; label: string; seat: number | null; plane: { cx: number; cy: number }; target: { x: number; y: number } };
export type DeviationRow = CalibrationPair & { at: { x: number; y: number }; dx: number; dy: number; distance: number };
export type Deviation = { rows: DeviationRow[]; rms: number | null; max: number | null; worst: DeviationRow | null };
export const PALMA_REFERENCE_TABLE_WIDTH: number;
export const CONTACT_OVERLAP_PX: number;
export const COMPOSITION_LIMITS: { scale: [number, number]; offset: [number, number] };
export function sceneDims(layout: Layout): [number, number];
export function backgroundLayout(frame: { width: number; height: number }, layout: Layout): Rect;
export function dealerScale(dealer: DealerDoc, table: TableDoc, geometry: TableGeometry, layout: Layout): { s: number; rule: DealerPlacement['rule'] };
export function dealerPlacement(dealer: DealerDoc, table: TableDoc, geometry: TableGeometry, layout: Layout, fit?: DealerComposition | null): DealerPlacement;
export function placementFromComposition(dealer: DealerDoc, composition: DealerComposition, layout: Layout, contactY?: number | null): DealerPlacement;
export function compositionFromPlacement(dealer: DealerDoc, placement: { s: number; x: number; y: number }, layout: Layout): DealerComposition;
export function seatPositionName(index: number, count: number): string;
export function calibrationPairs(dealer: DealerDoc | null, tableGeometry: TableGeometry | null): CalibrationPair[];
export function placementDeviations(placement: DealerPlacement | null, pairs: CalibrationPair[]): Deviation;
export function fitScaleOffset(pairs: CalibrationPair[]): { s: number; x: number; y: number };
export function fitDealerToTable(dealer: DealerDoc, tableGeometry: TableGeometry, layout: Layout, contactY?: number | null): { composition: DealerComposition; placement: DealerPlacement; pairs: CalibrationPair[]; deviation: Deviation };
export function activeDealerFit(fit: unknown, layout: Layout, tableId: string | null, dealerId: string | null): DealerComposition | null;
export function planeToScene(placement: DealerPlacement, cx: number, cy: number): { x: number; y: number };
export function sceneToPlane(placement: DealerPlacement, x: number, y: number): { cx: number; cy: number };
export function dealerDrawRect(placement: DealerPlacement, clip: DealerClip | null | undefined, frame: number, sourceWidth?: number, sourceHeight?: number): Rect;
export function sourceFitFrame(fit: NonNullable<DealerClip['sourceFit']>, mediaTime: number): number;
export function tableStripRect(placement: DealerPlacement, dealer: DealerDoc): Rect;
export function chairRect(chair: ChairDoc, layout: Layout, override?: ChairLayout): Rect;
export function sceneToTablePoint(rect: Rect, x: number, y: number): TablePoint;
export function clampUnit(value: number): number;
export function round(value: number, digits?: number): number;
