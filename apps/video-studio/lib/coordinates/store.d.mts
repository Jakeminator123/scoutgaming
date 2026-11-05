import type { Kind, CoordinateDoc, ListedCoordinate, CoordinateLists } from './types.mjs';
export function studioRoot(): string;
export function coordinatePath(kind: Kind, id: string, options?: { root?: string }): string;
export function listCoordinates(kind: Kind, options?: { root?: string }): Promise<ListedCoordinate[]>;
export function loadCoordinate(kind: Kind, id: string, options?: { root?: string }): Promise<CoordinateDoc>;
export function coordinateExists(kind: Kind, id: string, options?: { root?: string }): boolean;
export function saveCoordinate(kind: Kind, id: string, doc: unknown, options?: { root?: string }): Promise<CoordinateDoc>;
export function listAll(options?: { root?: string }): Promise<CoordinateLists>;
