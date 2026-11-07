import type { Workspace } from '../../client/admin/lib/connected-studio.mjs';
import type { QuickChoice, QuickStepId, QuickStepStatus, runQuickCreate } from '../../client/admin/lib/room-quick-create.mjs';

type QuickResult = Awaited<ReturnType<typeof runQuickCreate>>;
export type NewTableCompany = { id: string; slug: string; name: string };
export type TableStop = { text: string; link: { href: string; label: string } | null; action: 'retry' | 'reload' | null; actionLabel: string };
export type NewTableState = { open: boolean; loading: boolean; loadError: string; workspace: Workspace | null; dealers: { id: string; label: string; complete: boolean }[]; choice: QuickChoice | null;
  steps: Partial<Record<QuickStepId, { status: QuickStepStatus; text: string }>>; result: QuickResult | null; busy: boolean; changed: boolean; started: boolean; uncertain: boolean };
export type NewTableFlow = {
  getState(): NewTableState;
  subscribe(listener: () => void): () => void;
  open(): Promise<void>;
  close(): void;
  reload(): Promise<void>;
  stop(): void;
  change(patch: Partial<QuickChoice>): void;
  start(): Promise<void>;
};
export type NewTableView = { ready: boolean; finished: boolean; lanes: { id: string; label: string }[]; sceneLabel: string; dealerLabel(id: string): string; stop: TableStop | null; summary: string; newScene: string; canStart: boolean; tableHref: string };

export const TABLE_STEPS: readonly (readonly [QuickStepId, string])[];
export const NO_DEALER_TEXT: string;
export const LIMIT_OPTIONS: readonly (readonly [string, string])[];
export function tableWords(text: unknown): string;
export function tableStop(result: { text: string; href?: string; label?: string; action?: string }, company: NewTableCompany): TableStop;
export function createNewTable(input: { company: NewTableCompany; fetchImpl?: typeof fetch; studio?: unknown; rooms?: unknown; newKey?: () => string }): NewTableFlow;
export function tableView(state: NewTableState, company: NewTableCompany): NewTableView;
