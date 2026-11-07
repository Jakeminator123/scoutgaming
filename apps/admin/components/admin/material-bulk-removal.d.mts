import type { DeletionCheck, DeletionReceipt } from '../../client/admin/lib/deletion.mjs';

export type BulkTarget = { id: string; pathname: string; sha256: string; size: number; expectedRevision: string };
export type BulkEntry = { key: string; name: string; target: BulkTarget };
export type BulkRow = BulkEntry & { check: DeletionCheck | null; error: string };
export type BulkClient = {
  check(kind: 'material', target: BulkTarget): Promise<DeletionCheck>;
  remove(kind: 'material', target: BulkTarget, check: DeletionCheck): Promise<DeletionReceipt>;
};
export type BulkView = {
  ready: BulkRow[]; summary: string; sections: { label: string; items: string[]; note: string }[]; stopped: { name: string; text: string }[];
  remaining: string[]; keepsText: string; cleanupText: string; coverage: string;
};
export type BulkOutcome = { removed: { name: string; cleanupPending: boolean }[]; stopped: { name: string; text: string } | null; rest: string[] };

export function checkMaterials(client: BulkClient, entries: readonly BulkEntry[]): Promise<BulkRow[]>;
export function consequenceKey(check: DeletionCheck | null | undefined): string;
export function bulkRemovalView(rows: readonly BulkRow[], options?: { blocked?: readonly { name: string; reason: string }[]; remaining?: readonly (string | { name: string })[] }): BulkView;
export function removeMaterials(client: BulkClient, rows: readonly BulkRow[], options: { readRevision: () => Promise<string>; onProgress?: (state: { done: number; total: number; name: string }) => void }): Promise<BulkOutcome>;
export function bulkRemovalNotice(outcome: BulkOutcome): string;
