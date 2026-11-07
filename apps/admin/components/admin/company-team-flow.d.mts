import type { OperatorDirectoryEntry, OperatorDirectoryMember } from '../../lib/studio-native-runtime.mjs';
import type { Tone } from '../portal/ui';
import type { StandardOperatorRole } from './company-rules.mjs';

export type MemberNext = { roleId: string; status: string };
export type MemberAction = { id: string; label: string; tone: '' | 'danger'; next: MemberNext; notice: string; title: string; confirmLabel: string; consequences: string[] };
export type TeamState = { operator: OperatorDirectoryEntry; busy: boolean; error: string; notice: string; stale: boolean };
export type TeamFlow = {
  getState(): TeamState;
  subscribe(listener: () => void): () => void;
  invite(contact: string, roleId: string): Promise<OperatorDirectoryEntry | null>;
  change(member: OperatorDirectoryMember, next: MemberNext, notice: string): Promise<OperatorDirectoryEntry | null>;
  restoreRoles(): Promise<void>;
};

export function roleWord(role: { id: string; label: string }): string;
export function memberName(member: Pick<OperatorDirectoryMember, 'username' | 'userId'>): string;
export function memberStatus(status: string): { label: string; tone: Tone };
export function rolePermissions(role: { permissions: string[] }): string;
export function defaultInviteRole(operator: OperatorDirectoryEntry): string;
export function inviteProblem(operator: OperatorDirectoryEntry, contact: string): string;
export function memberActions(operator: OperatorDirectoryEntry, member: OperatorDirectoryMember): MemberAction[];
export function createCompanyTeam(input: { operator: OperatorDirectoryEntry; standardRoles?: StandardOperatorRole[]; fetchImpl?: typeof fetch }): TeamFlow;
