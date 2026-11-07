import type { AdminComposition, AdminDealer, AdminOperator, AdminRoom, CompanyChoicesView } from '../../lib/admin-pages';

export type SelectionStart = { lanes: string[]; revision: number | null; assignment: CompanyChoicesView | null };
export type SceneChoice = { id: string; name: string; dealers: string[]; tables: string[] };

export function sceneName(label: unknown, id: string): string;
export function companyCrumbs(company: { id: string; name: string }, label: string): { label: string; href?: string }[];
export function selectionStart(operator: Pick<AdminOperator, 'packageLanes' | 'packageRevision' | 'assignment'>): SelectionStart;
export function sceneChoices(catalog: { compositions: AdminComposition[]; dealers: AdminDealer[]; rooms: AdminRoom[] }, operator: AdminOperator): SceneChoice[];
export function standardTables(catalog: { rooms: AdminRoom[] }, operator: AdminOperator): { id: string; name: string }[];
