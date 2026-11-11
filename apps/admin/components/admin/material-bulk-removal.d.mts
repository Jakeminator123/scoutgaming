import type { DeletionCheck, DeletionKind, DeletionReceipt, DeletionTarget } from './lib/deletion.mjs';

export type BulkTarget = DeletionTarget & { expectedRevision?: string };
/** `kind`: the entry's own check (Ta bort allt: 'dealer-material' and 'dealer-profile' next to the library's 'material'). */
export type BulkEntry = { key: string; name: string; target: BulkTarget; kind?: DeletionKind };
export type BulkRow = BulkEntry & { check: DeletionCheck | null; error: string };
export type BulkClient = {
  check(kind: DeletionKind, target: BulkTarget): Promise<DeletionCheck>;
  remove(kind: DeletionKind, target: BulkTarget, check: DeletionCheck): Promise<DeletionReceipt>;
};
export type BulkKind = { kind?: 'material' | 'dealer'; noun?: readonly [string, string] };
export type BulkView = {
  ready: BulkRow[]; summary: string; sections: { label: string; items: string[]; note: string }[]; stopped: { name: string; text: string }[];
  remaining: string[]; keepsText: string; cleanupText: string; coverage: string;
};
export type BulkOutcome = { removed: { name: string; cleanupPending: boolean }[]; stopped: { name: string; text: string } | null; rest: string[] };

export function checkMaterials(client: BulkClient, entries: readonly BulkEntry[], options?: Pick<BulkKind, 'kind'>): Promise<BulkRow[]>;
export function consequenceKey(check: DeletionCheck | null | undefined, options?: { gone?: ReadonlySet<string> }): string;
export function bulkRemovalView(rows: readonly BulkRow[], options?: BulkKind & { blocked?: readonly { name: string; reason: string }[]; remaining?: readonly (string | { name: string })[] }): BulkView;
export function removeMaterials(client: BulkClient, rows: readonly BulkRow[], options: Pick<BulkKind, 'kind'> & { readRevision: () => Promise<string>; onProgress?: (state: { done: number; total: number; name: string }) => void }): Promise<BulkOutcome>;
export function bulkRemovalNotice(outcome: BulkOutcome, options?: Pick<BulkKind, 'noun'>): string;
