export type StoredJson = { value: unknown; etag: string; invalid: boolean; text?: string };
export type MediaRecord = { key: string; sha256: string; size: number; contentType: string };
export type SkapaStorage = {
  readonly mode: 'local' | 'blob';
  readonly sharesDefaults: boolean;
  readJson(key: string): Promise<StoredJson | null>;
  writeJson(key: string, value: unknown, options?: { ifMatch?: string | null; create?: boolean }): Promise<{ etag: string }>;
  list(prefix: string): Promise<{ key: string; size: number | null; etag: string | null }[]>;
  putImmutable(key: string, body: Uint8Array, record: { sha256: string; size: number; contentType: string }): Promise<{ created: boolean }>;
  serveMedia(request: Request, path: string, options?: { head?: boolean }): Promise<Response>;
  uploadGrant(grant: MediaRecord & { validUntil: number }): Promise<{ clientToken: string }>;
  inspectMedia(record: MediaRecord): Promise<{ head: Buffer; text: string | null }>;
  /** Hela filen, med storlek och sha256 kontrollerade (bara på webben). */
  readMedia(record: MediaRecord): Promise<Buffer>;
  headMedia(key: string): Promise<{ size: number; contentType: string; etag?: string } | null>;
  invalidateIndex(): void;
};
export function getStorage(options?: { root?: string; env?: Record<string, string | undefined> }): SkapaStorage;
export { createBlobStorage } from './blob.mjs';
export { createLocalStorage } from './local.mjs';
