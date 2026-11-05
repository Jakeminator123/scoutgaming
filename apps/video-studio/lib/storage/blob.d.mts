import type { SkapaStorage } from './index.mjs';
export function blobTokenStore(token: unknown): string | null;
export function createBlobStorage(options?: {
  env?: Record<string, string | undefined>;
  client?: () => Promise<unknown>;
  uploadClient?: () => Promise<unknown>;
  cacheDir?: string;
  now?: () => number;
  indexMaxAgeMs?: number;
}): SkapaStorage;
