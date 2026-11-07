import type { CompanyChoicesView } from '../../lib/admin-pages';
import type { SelectionStart } from './company-pages.mjs';

export type SelectionDraft = { allow: Record<string, boolean>; limitPresets: string[]; languages: string[] };
export type SelectionState = { editor: { chosen: string[]; baseline: string[]; revision: number | null; needsRefresh: boolean }; view: CompanyChoicesView | null; draft: SelectionDraft; saving: boolean; reading: boolean; error: string; notice: string };
export type SelectionStatus = { dirty: boolean; problem: string; retired: string[]; canSave: boolean };
export type AllowChoice = { key: string; label: string; hint: string; on: boolean; disabled: boolean };
export type ListChoice = { list: 'limitPresets' | 'languages'; title: string; options: { id: string; label: string; on: boolean }[] };
export type SelectionFlow = {
  getState(): SelectionState;
  subscribe(listener: () => void): () => void;
  toggleScene(id: string, on: boolean): void;
  toggleAllow(key: string, on: boolean): void;
  toggleList(list: ListChoice['list'], id: string, on: boolean): void;
  undo(): void;
  reload(): Promise<void>;
  save(sceneIds: string[]): Promise<void>;
};

export function selectionWords(text: unknown): string;
export function selectionStatus(state: SelectionState, sceneIds: string[]): SelectionStatus;
export function allowChoices(state: Pick<SelectionState, 'view' | 'draft'>): AllowChoice[];
export function listChoices(state: Pick<SelectionState, 'view' | 'draft'> & { view: CompanyChoicesView }): ListChoice[];
export function createCompanySelection(input: { operatorId: string; start: SelectionStart; fetchImpl?: typeof fetch }): SelectionFlow;
