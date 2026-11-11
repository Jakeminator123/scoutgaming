import type { SceneCoverData } from './admin-cards';

type Operator = { id: string; name: string; status: string; archivedAt?: number | null };
type Room = { id: string; name: string; operatorId: string; state: string; game?: string; compositionId?: string; playUrl?: string | null; dealers?: { id: string; name: string }[] };
export type OverviewAction = { id: string; title: string; text: string; href: string; icon: 'dealer' | 'table' | 'background'; companies?: { id: string; name: string; href: string }[] };
export type BoardTable = { id: string; name: string; dealer: string; open: boolean; playUrl: string | null; cover: SceneCoverData | null };
export type BoardCompany = { id: string; name: string; href: string; tables: BoardTable[]; open: number };

export function companyHref(id: string): string;
export function overviewActions(operators?: Operator[]): OverviewAction[];
export function tableBoard(administration: { operators?: Operator[]; rooms?: Room[] }, project?: unknown, inventory?: unknown): BoardCompany[];
