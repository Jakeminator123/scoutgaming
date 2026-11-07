import type { Workspace } from '../../client/admin/lib/connected-studio.mjs';
import type { QuickStop, runQuickCreate } from '../../client/admin/lib/room-quick-create.mjs';
import type { TableStop } from './new-table-flow.mjs';

type QuickResult = Awaited<ReturnType<typeof runQuickCreate>>;
export type DealerTableChoice = { operatorId: string; backgroundId: string; language: 'en' | 'sv'; limitPreset: 'casual' | 'prive' | 'high'; name: string };
export type DealerTableCompany = { id: string; slug: string; name: string };
export type DealerTableBackground = { id: string; name: string; image: string };
/** En bakgrundsbild som är för liten för spelbilden: visas med sin etikett, går inte att välja. */
export type SmallBackground = DealerTableBackground & { gap: string };
export type DealerTableStep = { status: 'running' | 'done' | 'skipped' | 'stopped'; text: string };
export type DealerTableState = { open: boolean; loading: boolean; loadError: string; workspace: Workspace | null; standard: unknown; companies: DealerTableCompany[]; backgrounds: DealerTableBackground[];
  small: SmallBackground[]; hinder: string | null; choice: DealerTableChoice | null; steps: Partial<Record<'scen' | 'spelbord', DealerTableStep>>; result: QuickResult | ({ ok: false; step: string } & QuickStop) | null; busy: boolean; changed: boolean; uncertain: boolean };
export type DealerTableFlow = {
  getState(): DealerTableState;
  subscribe(listener: () => void): () => void;
  open(): Promise<void>;
  reload(): Promise<void>;
  close(): void;
  stop(): void;
  change(patch: Partial<DealerTableChoice>): void;
  start(): Promise<void>;
};
export type DealerTableView = { finished: boolean; company: DealerTableCompany | null; stop: TableStop | null; tableHref: string; background: DealerTableBackground | null; canStart: boolean };

export const DEALER_TABLE_STEPS: readonly (readonly ['scen' | 'spelbord', string])[];
export function standardBackgrounds(project: { layerAssets?: unknown[] }): DealerTableBackground[];
export function smallBackgrounds(project: { layerAssets?: unknown[] }): SmallBackground[];
export function dealerTableHinder(options: Record<string, unknown>): string | null;
export function standardScene(options: Record<string, unknown>): { laneId: string; project: unknown } | { stop: string };
export function dealerTableView(state: DealerTableState): DealerTableView;
export function createDealerTable(options: { dealerId: string; dealerLabel: string; fetchImpl?: typeof fetch; studio?: unknown; rooms?: unknown; newKey?: () => string; coverageOf?: (project: unknown, inventory: unknown) => { complete: boolean } }): DealerTableFlow;
