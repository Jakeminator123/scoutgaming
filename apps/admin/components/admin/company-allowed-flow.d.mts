import type { CompanyChoicesView } from '../../lib/admin-pages';
import type { AllowedBackground, AllowedDealer, AllowedLevel, AllowedModel, AllowedTable } from './company-allowed.mjs';

export type AllowedList = 'dealers' | 'backgrounds' | 'tables' | 'limitPresets' | 'languages';
export type AllowedSlice = { revision: number | null; lanes: string[]; view: CompanyChoicesView | null;
  rooms: { id: string; name: string; laneId: string; dealerId: string | null }[]; laneDealers: Record<string, string[]> };
export type AllowedDraft = { dealers: string[]; backgrounds: string[]; tables: string[]; limitPresets: string[]; languages: string[]; allow: Record<string, boolean> };
export type NotOffered = { role: 'background' | 'table'; id: string; laneId: string; dealerId: string | null; reason: string };
export type RoomRow = { id: string; name: string };
/** Spelborden som får ändrade val med bockarna i `key` (previewKey). */
export type AllowedPreview = { key: string; rooms: RoomRow[]; paused: RoomRow[] };
export type AllowedState = { slice: AllowedSlice; baseline: AllowedDraft; draft: AllowedDraft; saving: boolean; reading: boolean; needsRefresh: boolean;
  error: string; notice: string; step: string; notOffered: NotOffered[]; preview: AllowedPreview | null };
type Card = { on: boolean; line: string | null; warn: boolean };
export type AllowedView = {
  dealers: (AllowedDealer & Card & { locked: boolean })[]; backgrounds: (AllowedBackground & Card)[]; tables: (AllowedTable & Card)[];
  counts: Record<'dealers' | 'backgrounds' | 'tables', string>;
  levels: (AllowedLevel & { on: boolean })[]; languages: { id: string; label: string; on: boolean }[];
  allow: { key: string; label: string; hint: string; on: boolean }[];
  dirty: boolean; explicit: boolean; problem: string; canSave: boolean; footer: string; impact: string; notOffered: string[];
};
export type AllowedFlow = {
  getState(): AllowedState;
  subscribe(listener: () => void): () => void;
  toggle(list: AllowedList, id: string, on: boolean): void;
  toggleAllow(key: string, on: boolean): void;
  undo(): void;
  reload(): Promise<void>;
  preview(): Promise<void>;
  save(): Promise<void>;
};

export const CARD_LISTS: readonly ('dealers' | 'backgrounds' | 'tables')[];
export const FIRST_SAVE: string;
export function listsChanged(state: Pick<AllowedState, 'draft' | 'baseline'>): boolean;
export function onlyAssignment(state: AllowedState, plan: { lanes: string[]; create: string[] }): boolean;
export function previewKey(state: AllowedState, model: AllowedModel): string;
export function impactText(preview: Pick<AllowedPreview, 'rooms' | 'paused'> | null): string;
export const LANGUAGES: readonly (readonly [string, string])[];
export const MAX_LISTED: number;
export const ALLOW_ROWS: readonly (readonly [string, string, string])[];
export function genitive(name: string): string;
export function sliceOf(administration: unknown, operatorId: string): AllowedSlice | null;
export function usedBy(slice: AllowedSlice): Map<string, string[]>;
export function baselineOf(slice: AllowedSlice | null, model: AllowedModel): AllowedDraft;
export function startDraft(baseline: AllowedDraft, slice: AllowedSlice, model: AllowedModel): AllowedDraft;
export function explicitLists(slice: AllowedSlice | null): boolean;
export function planLanes(input: { slice: AllowedSlice; model: AllowedModel; draft: AllowedDraft }): { lanes: string[]; create: string[] };
export function changesText(state: Pick<AllowedState, 'draft' | 'baseline'>, model: AllowedModel): string;
export function allowedProblem(draft: AllowedDraft): string;
export function allowedView(state: AllowedState, model: AllowedModel): AllowedView;
export function notOfferedLines(rows: NotOffered[], model: AllowedModel): string[];
export function refusalText(result: { status?: number; error?: string; code?: string | null; roomId?: string; refusal?: { field: string | null; id: string | null; reason: string | null; roomId?: string } | null }, context: { model: AllowedModel; slice: AllowedSlice }): string;
export function standardHinder(standard: unknown): string | null;
export function createCompanyAllowed(input: { operatorId: string; model: AllowedModel; slice: AllowedSlice; fetchImpl?: typeof fetch; studio?: unknown; newKey?: () => string }): AllowedFlow;
