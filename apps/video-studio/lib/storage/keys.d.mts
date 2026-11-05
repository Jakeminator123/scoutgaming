export const SKAPA_PREFIX: 'croupier/skapa/';
export const MEDIA_PREFIX: string;
export const MEDIA_INDEX_KEY: string;
export const COORDINATES_PREFIX: string;
export const RUNWAY_PREFIX: string;
export const MEDIA_TYPES: Readonly<Record<string, string>>;
export const MAX_MEDIA_BYTES: Readonly<Record<string, number>>;
export type ParsedKey =
  | { type: 'media-index' }
  | { type: 'media'; sha256: string; ext: string; contentType: string }
  | { type: 'coordinate'; folder: string; kind: string; id: string }
  | { type: 'runway'; date: string; jobId: string; file: string }
  | { type: 'runway-usage'; date: string };
export function mediaExtension(path: unknown): string | null;
export function mediaContentType(ext: string): string | null;
export function mediaFamily(contentType: unknown): string | null;
export function maxMediaBytes(contentType: unknown): number;
export function mediaKey(sha256: string, ext: string): string;
export function coordinateKey(kind: string, id: string): string;
export function runwayKey(jobId: string, file: string): string;
export function parseKey(key: unknown): ParsedKey | null;
export function isSkapaKey(key: unknown): boolean;
export function isJsonKey(key: unknown): boolean;
