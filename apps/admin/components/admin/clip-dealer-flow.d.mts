import type { Workspace } from '../../client/admin/lib/connected-studio.mjs';

export type ClipDealerIdentity = { id: string; label: string };
export type ClipDealerPlan = { label: string; id: string | null; stop: string | null };
export type ClipDealerState = { open: boolean; loading: boolean; loadError: string; workspace: Workspace | null; name: string; busy: boolean; error: string;
  pending: ClipDealerIdentity | null; created: ClipDealerIdentity | null };
export type ClipDealerFlow = {
  getState(): ClipDealerState;
  subscribe(listener: () => void): () => void;
  open(): Promise<void>;
  reload(): Promise<void>;
  change(name: string): void;
  create(): Promise<void>;
  check(): Promise<void>;
  close(): void;
};
export type ClipDealerView = { plan: ClipDealerPlan; href: string; locked: boolean; canCreate: boolean };

export function clipIntakeHref(id: string): string;
export function clipDealerPlan(project: { dealers?: { id: string; label: string }[] } | null, name: string): ClipDealerPlan;
export function clipDealerError(cause: unknown): string;
export function clipDealerView(state: ClipDealerState): ClipDealerView;
export function createClipDealer(options?: { fetchImpl?: typeof fetch; studio?: unknown }): ClipDealerFlow;
