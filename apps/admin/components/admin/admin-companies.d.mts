import type { AdminOperator, AdminRoom } from '../../lib/admin-pages';
import type { Tone } from '../portal/ui';

export type CompanyStatus = { label: string; tone: Tone };
export type CompanyRow = { id: string; name: string; href: string; tables: string; status: CompanyStatus };
export type TableCard = { id: string; name: string; dealer: string; game: string; open: boolean; published: boolean; pausable: boolean; publishable: boolean; hint: string; warnings: string[]; laneId: string; portalHref: string };
export type CompanyLink = { label: string; text: string; href: string };

export const COMPANIES_HREF: string;
export const NEW_COMPANY_HREF: string;
export function companyHref(id: string): string;
export function companyPageHref(id: string, page: 'urval' | 'team' | 'settings'): string;
export function portalTableHref(slug: string, tableId: string): string;
export function companyLinks(id: string): CompanyLink[];
export function companyStatus(): CompanyStatus;
export function companyList(catalog: { operators: AdminOperator[]; rooms: AdminRoom[] }): CompanyRow[];
export function archivedCompanies(catalog: { operators: AdminOperator[] }): { id: string; name: string; archived: string }[];
export function archivedTables(operator: Pick<AdminOperator, 'archivedRooms'> | null | undefined): { id: string; name: string; archived: string }[];
export function companyFor(catalog: { operators: AdminOperator[] }, segment: string): AdminOperator | null;
export function tablePublishable(room: AdminRoom): boolean;
export function tablePublishHint(room: AdminRoom): string;
export function tableCards(catalog: { rooms: AdminRoom[] }, operator: AdminOperator): TableCard[];
export { movedPage } from './old-links.mjs';
