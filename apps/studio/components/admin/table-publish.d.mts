import type { RoomReleasePreview } from '../../client/admin/lib/room-release.mjs';

export type TablePublishState = { status: 'loading' | 'ready' | 'error'; preview: RoomReleasePreview | null; readError: string; open: boolean; publishing: boolean; error: string; notice: string };
export type TablePublishView = { kind: 'loading' | 'changed' | 'published' | 'blocked' | 'error'; text: string; canPublish: boolean };
export type TablePublishBlocker = { code: string; text: string; href: string | null };
export type TablePublishCard = { operatorId: string; readAgain(): Promise<void> };
export type TablePublishNames = { dealerNames?: Record<string, string>; rooms?: { id: string; name: string }[] };
export type TablePublishFlow = {
  getState(): TablePublishState;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  read(): Promise<void>;
  open(): Promise<void>;
  close(): void;
  stop(): void;
  publish(): Promise<void>;
};

export const READ_TIMEOUT_MS: number;
export function publishWords(text: unknown): string;
export function createReadTurns(limit?: number): <T>(work: () => Promise<T> | T) => Promise<T>;
export function publishBlockers(preview: RoomReleasePreview | null, context?: TablePublishNames & { operatorId?: string; roomId?: string }): TablePublishBlocker[];
export function publishChanges(preview: RoomReleasePreview | null, names?: TablePublishNames): string[];
export function publishView(state: Pick<TablePublishState, 'status' | 'preview' | 'readError'>): TablePublishView;
export function createTablePublish(input: { operatorId: string; roomId: string; fetchImpl?: typeof fetch; turns?: <T>(work: () => Promise<T> | T) => Promise<T>; cards?: Set<TablePublishCard>; readTimeoutMs?: number }): TablePublishFlow;
