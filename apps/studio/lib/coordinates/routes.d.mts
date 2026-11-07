import type { SkapaStorage } from '../storage/index.mjs';
import type { AdminSession } from '../auth/admin-session.mjs';
type Options = { root?: string; storage?: SkapaStorage; env?: Record<string, string | undefined>; session?: AdminSession };
export function handleMedia(request: Request, segments: string[], options?: Options & { head?: boolean; log?: (line: string) => void; now?: () => number }): Promise<Response>;
export function mediaLogLine(request: Request, response: Response, ms: number, options?: { head?: boolean }): string;
