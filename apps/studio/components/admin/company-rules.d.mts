import type { OperatorDirectoryEntry } from '../../lib/studio-native-runtime.mjs';

export type CompanyIdentity = Pick<OperatorDirectoryEntry, 'id' | 'slug' | 'name' | 'status'>;
export type StandardOperatorRole = { id: string; label: string; permissions: string[] };

export function isCompanyIdentity(value: unknown): value is CompanyIdentity;
export function isStandardRole(value: unknown): value is StandardOperatorRole;
export function isCompanyTeam(value: unknown): value is OperatorDirectoryEntry;
export function suggestOperatorSlug(name: string): string;
export function operatorMemberInput(contact: string): { email?: string; username?: string; status: 'invited' | 'active' };
export function companyFailure(kind: 'create' | 'member' | 'role', status: number): string;
export function plainText(text: unknown, fallback: string): string;
