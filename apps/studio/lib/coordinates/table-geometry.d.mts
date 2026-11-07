import type { Layout, Rect, TableDoc, TablePlacement, TablePoint, FilmTemplate, MediaRef } from './types.mjs';
export const SCENE_DIMENSIONS: Readonly<Record<Layout, readonly [number, number]>>;
export const SEAT_COUNT: Readonly<Record<Layout, number>>;
export type TableGeometry = {
  dims: [number, number]; rect: Rect; placement: TablePlacement; alphaRect: Rect | null; visibleRect: Rect | null;
  contactY: number; dealer: TablePoint; cardWidth: number; seats: { card: TablePoint; bet: TablePoint }[];
};
export function assertPlacement(placement: unknown): TablePlacement;
export function validateFilmTemplate(template: unknown, media: MediaRef): FilmTemplate | null;
export function validateTableDefinition(definition: unknown): TableDoc;
export function projectTablePoint(rect: Rect, point: TablePoint): TablePoint;
export function getTableGeometry(definition: TableDoc, layout?: Layout, placement?: TablePlacement): TableGeometry;
