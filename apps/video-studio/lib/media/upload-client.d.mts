import type { MediaIndexEntry } from '../coordinates/types.mjs';
export type Measured = { sha256: string; size: number; contentType: string; width: number | null; height: number | null; fps: number | null; frames: number | null; durationMs: number | null; hasAudio: boolean | null };
export function uploadMedia(
  upload: { file: File; path: string; contentType: string; expectedSha256?: string | null },
  options: {
    measure: (file: File, contentType: string) => Promise<Measured>;
    fetchImpl?: typeof fetch;
    putImpl?: (pathname: string, body: File, options: Record<string, unknown>) => Promise<{ pathname: string }>;
    signal?: AbortSignal;
    onStep?: (text: string) => void;
    onProgress?: (event: { loaded: number; total: number; percentage: number }) => void;
  },
): Promise<{ path: string; entry: MediaIndexEntry }>;
