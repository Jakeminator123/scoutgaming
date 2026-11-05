import type { AdminSession, AdminSessionInfo } from './auth/admin-session.mjs';
import { StudioRunwayError } from './runway/errors.mjs';
export class StudioRequestError extends StudioRunwayError {
  constructor(message: string, status: number, code: string, extra?: Record<string, unknown>);
  extra: Record<string, unknown>;
  toResponse(): Response;
}
export function fromAccessError(cause: unknown): StudioRequestError;
export function guardErrorResponse(error: unknown): Response | null;
export function assertLocalRequest(request: Request, options?: { write?: boolean }): void;
export function assertSameOrigin(request: Request, publicOrigin: string, options?: { write?: boolean }): void;
export function assertStudioRequest(request: Request, options?: {
  write?: boolean; paid?: boolean; local?: 'basic' | 'runway'; env?: Record<string, string | undefined>; session?: AdminSession;
}): Promise<{ mode: 'local' | 'web'; session: AdminSessionInfo | null }>;
export function assertLocalFeature(code: string, message: string, options?: { env?: Record<string, string | undefined> }): void;
export function proxyDecision(request: Request, options?: { env?: Record<string, string | undefined>; session?: AdminSession }): Promise<Response | null>;
