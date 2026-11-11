import type { AdminDealer, AdminOperator, AdminRoom } from '../../lib/admin-pages';

export type AllowedComposition = { id: string; name: string; dealerIds?: string[]; defaultDealerId?: string | null };
export type AllowedDealer = { id: string; name: string; initials: string; image: string | null; scene: string | null };
export type AllowedBackground = { id: string; name: string; image: string; small: boolean };
export type AllowedTable = { id: string; name: string; image: string; fits: string[] };
export type AllowedLevel = { id: string; label: string; stakes: string };
export type AllowedModel = { dealers: AllowedDealer[]; backgrounds: AllowedBackground[]; tables: AllowedTable[]; levels: AllowedLevel[] };

export function laneDealersOf(compositions: AllowedComposition[]): Record<string, string[]>;
export function materialName(asset: { id: string; label?: string }): string;
export function dealerScene(project: unknown, dealerId: string): string | null;
export function tableFits(input: { project: unknown; scenesOf: (dealerId: string) => string[]; dealerIds: string[]; tableIds: string[] }): Record<string, string[]>;
export function allowedModel(input: { administration: { dealers: AdminDealer[]; compositions?: AllowedComposition[]; rooms?: AdminRoom[] }; project: unknown; company: AdminOperator }): AllowedModel;
