import type { MediaIndex } from './types.mjs';
export const CONTENT_TYPES: Readonly<Record<string, string>>;
export function contentTypeFor(path: string): string;
export function mediaBase(root?: string): string;
export function resolveMediaPath(relative: unknown, options?: { root?: string }): string | null;
export function resolveExistingMediaPath(relative: unknown, options?: { root?: string }): Promise<string | null>;
export function parseRange(header: string | null | undefined, size: number): { start: number; end: number } | null | 'invalid';
export function readMediaIndex(options?: { root?: string }): Promise<MediaIndex | null>;
