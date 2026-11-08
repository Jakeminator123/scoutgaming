import type { AdminOperator, AdminRoom } from '../../lib/admin-pages';

export type GalleryFilter = Readonly<{ id: string; label: string; upload?: 'background' | 'table' | 'detail'; none?: string; first?: string }>;
export type GalleryBadge = { label: string; tone: '' | 'ok' | 'warn' | 'info' };
export type GalleryFile = { id: string; pathname: string; sha256: string; size: number };
export type GalleryItem = {
  key: string; source: 'library' | 'dealer'; role: string; section: string; kind: string; name: string; sha256: string; image: string | null; size: string;
  made: string; where: string; placement?: string | null; scenes: string[]; tables: string[]; dealers: string[]; archive: number; uses: string; used: boolean;
  sceneCount: number; motion: number; badges: GalleryBadge[]; line: string | null; deviation: string | null; blocked: string | null; dealer: string | null;
  copies: number; remove: GalleryFile | null; replace: { id: string; name: string; role: 'background' | 'table' } | null;
  archived: boolean; dealerRemove: { dealerId: string; materialId: string } | null;
};
export type GalleryGroup = { key: string; name: string; section: string; items: GalleryItem[]; unused: GalleryItem[]; keep: GalleryItem[]; sameFile: boolean };
export type GallerySection = { id: string; label: string; groups: GalleryGroup[]; singles: GalleryItem[] };
export type GalleryStandard = { table: string; tableImage: string | null; tableInLibrary: boolean; tableSize: string; frame: string; band: string; bank: string; seats: number };
export type GalleryDeviation = { label: string; items: string[] };
export type GalleryBank = { id: string; name: string; film: string | null; role: string; standard: boolean; dealers: string[] };
export type GalleryModel = { items: GalleryItem[]; groups: GalleryGroup[]; standard: GalleryStandard; deviations: GalleryDeviation[]; banks: { banks: GalleryBank[]; own: string[] } };
type Asset = { id: string; role: string; label: string; sha256: string; width: number; height: number; contentType: string; pathname: string; size: number };
type Project = { layerAssets?: Asset[]; layerAssetTrash?: { asset: Asset; archivedAt?: string }[]; lanes?: unknown[]; dealers?: { id: string; label?: string; lobby?: unknown }[] };

export const GALLERY_FILTERS: readonly GalleryFilter[];
export const CHAIR_NOTE: string;
export function galleryFilter(value: string | string[] | undefined): GalleryFilter;
export function galleryFilterHref(filter: GalleryFilter): string;
export function galleryName(label: unknown): string;
export function madeText(recipeId: string | undefined, fallback: string): string;
export function size(width: number, height: number): string;
export function kindLabel(row: { role: string; contentType?: string; width?: number; height?: number }): string;
export function sceneMaterialIds(lane: unknown): Set<string>;
export function standardState(row: { role: string; sha256?: string; contentType?: string; width?: number; height?: number }): { badges: GalleryBadge[]; line: string | null; deviation: string | null };
export function galleryModel(input: { project: Project; states?: readonly unknown[]; rooms?: readonly Pick<AdminRoom, 'name' | 'compositionId' | 'state'>[]; operators?: readonly Pick<AdminOperator, 'archivedAt' | 'packageLanes'>[]; administration?: unknown }): GalleryModel;
export function versionGroups(items: GalleryItem[]): GalleryGroup[];
export function filmBanks(project: Project): GalleryModel['banks'];
export function galleryView(model: GalleryModel, filter: GalleryFilter): GallerySection[];
export function filterCounts(model: GalleryModel): Record<string, number>;
export function isUnused(item: GalleryItem): boolean;
export function unusedLibrary(model: GalleryModel): GalleryItem[];
