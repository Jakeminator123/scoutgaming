import type { DeletionCheck, createDeletionClient } from '../../client/admin/lib/deletion.mjs';

type Subscribe = (listener: () => void) => () => void;
export type StandardPreview = { reference: unknown; expectedRevision: string; previewToken: string; summary: { company: string; game: string; dealer: string }; writeReady: boolean };
export type StandardState = { roomId: string; status: 'idle' | 'checking' | 'ready' | 'error'; preview: StandardPreview | null; saving: boolean; error: string; notice: string };
export type JournalEntry = { id: string; atMs: number; actor: string; accessClass: string; action: string };
export type JournalState = { status: 'loading' | 'ready' | 'error' | 'page-error'; entries: JournalEntry[]; nextCursor: string | null };
export type JournalRow = { id: string; iso: string; time: string; actor: string; who: string; change: string };
export type RemovalState = { open: boolean; checking: boolean; check: DeletionCheck | null; error: string; busy: boolean; removed: string };
export type RemovalView = { summary: string; ready: boolean; consequences: string[]; keeps: string; coverage: string; cleanup: string; requires: { code: string; text: string; items: string[] }[] };

export function createStandardChoice(input: { operatorId: string; fetchImpl?: typeof fetch }): { getState(): StandardState; subscribe: Subscribe; check(roomId: string): Promise<void>; save(): Promise<void>; stop(): void };
export function journalRows(entries: JournalEntry[]): JournalRow[];
export function createCompanyJournal(input: { operatorId: string; operatorSlug: string; fetcher?: typeof fetch }): { getState(): JournalState; subscribe: Subscribe; load(): Promise<void>; more(): Promise<void>; stop(): void };
export function removalView(check: DeletionCheck | null, id: string): RemovalView;
export function createCompanyRemoval(input: { company: { id: string; name: string }; fetchImpl?: typeof fetch; client?: ReturnType<typeof createDeletionClient> }): { getState(): RemovalState; subscribe: Subscribe; check(): Promise<void>; open(): Promise<void>; close(): void; confirm(): Promise<void> };
