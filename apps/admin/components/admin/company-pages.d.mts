import type { AdminOperator, AdminRoom } from '../../lib/admin-pages';

export function sceneName(label: unknown, id: string): string;
export function companyCrumbs(company: { id: string; name: string }, label: string): { label: string; href?: string }[];
export function standardTables(catalog: { rooms: AdminRoom[] }, operator: AdminOperator): { id: string; name: string }[];
