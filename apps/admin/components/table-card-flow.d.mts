import type { TableCardChange, TableCardKey, TableCardModel, TableCardPicks, TableCardRoom } from '../lib/rooms/table-card.mjs';
import type { PartnerAppearanceInitial } from './partner-appearance-state.mjs';

export const PARTNER_API: string;
export type CompanyData = { state: PartnerAppearanceInitial & { roomDealerChoices?: Record<string, string[]> }; detail: Record<string, unknown> };
export type CompanySource = { load(options?: { fresh?: boolean }): Promise<CompanyData>; refresh(): Promise<CompanyData>; subscribe(listener: (data: CompanyData) => void): () => void };
export function materialWords(material: Record<string, unknown> | null | undefined): string;
export function settingsNotReadyText(publication: { materialReason?: string } | null | undefined, options?: { dealer?: string; language?: string }): string;
export function createCompanySource(options: { operatorSlug: string; operatorId: string; apiBase?: string; fetchImpl?: typeof fetch }): CompanySource;
export function companySource(options: { operatorSlug: string; operatorId: string; apiBase?: string; fetchImpl?: typeof fetch }): CompanySource;
export type TableCardState = { status: 'loading' | 'ready' | 'error'; data: CompanyData | null; model: TableCardModel | null; picks: TableCardPicks;
  saving: boolean; step: string; error: string; notice: string };
export type TableCardView = { changes: TableCardChange[]; dirty: boolean; problem: string; text: string; canSave: boolean };
export type TableCardFlow = {
  getState(): TableCardState; subscribe(listener: () => void): () => void; load(): Promise<void>; reload(): Promise<void>; close(): void;
  pick(key: TableCardKey, id: string): void; release(key: TableCardKey): void; removeLook(remove?: boolean): void; dropSettingsDraft(): Promise<void>; undo(): void; view(): TableCardView; save(): Promise<void>; setOpen(open: boolean): Promise<void>;
};
export function createTableCardFlow(options: { admin?: boolean; operatorId: string; operatorSlug: string; room: TableCardRoom; apiBase?: string; fetchImpl?: typeof fetch;
  source?: CompanySource; settingsClient?: unknown; onPublished?: (receipt: PartnerAppearanceInitial | null, room: TableCardFreshRoom | null) => void }): TableCardFlow;
export type TableCardFreshRoom = { id: string; state: string; settings?: { published: { language: string; limitPreset: string } | null } };
