export const SYSTEM_HREF: string;
export const INTEGRATION_HREF: string;
export const KEY_NAME_MAX: number;
export const KEY_RIGHTS: readonly { id: string; label: string }[];
export const DEFAULT_RIGHTS: readonly string[];
export const LAUNCH_LANGUAGES: readonly { id: string; label: string }[];
export const LAUNCH_CURRENCIES: readonly string[];

export type IntegrationPermissions = { canCreate: boolean; canRevoke: boolean; canLaunch: boolean; canCredit: boolean; gameOrigin: string | null; launchHinder: string };
export type IntegrationKey = { id: string; name: string; company: string; rights: string; created: string; revoked: boolean; revokedOn: string; lastUsed: string; launch: boolean; credit: boolean };
export type IntegrationCompany = { id: string; name: string };
export type IntegrationList = { keys: IntegrationKey[]; companies: IntegrationCompany[]; binding: 'ready' | 'pending' | 'unknown' };

export function integrationPermissions(session: unknown): IntegrationPermissions;
export function integrationKeys(payload: unknown): IntegrationList | null;
export function createHinder(list: IntegrationList | null, permissions: IntegrationPermissions | null): string;

export type CreatedKey = { ok: true; id: string; name: string; key: string; secret: string };
export type CreateKeyFailure = { ok: false; message: string; unsure: boolean; keyId: string | null };
export function createKey(fetchImpl: typeof fetch, body: { operatorId: string; name: string; scopes: string[] }): Promise<CreatedKey | CreateKeyFailure>;
export function revokeKey(fetchImpl: typeof fetch, id: string): Promise<void>;

export type NewKeyChoice = { operatorId: string; name: string; named: boolean; rights: string[] };
export type NewKeyState = { open: boolean; companies: IntegrationCompany[]; permissions: IntegrationPermissions; hinder: string; checkList: boolean; choice: NewKeyChoice; busy: boolean;
  result: { id: string; name: string; key: string; secret: string } | null; error: { message: string; unsure: boolean; keyId: string | null } | null; revoking: 'idle' | 'busy' | 'done'; revokeError: string };
export type NewKeyView = { company: IntegrationCompany | null; orphan: boolean; missing: string; canStart: boolean };
export type NewKeyFlow = {
  getState(): NewKeyState;
  subscribe(listener: () => void): () => void;
  open(): void;
  close(): false | { refresh: boolean };
  forget(): void;
  change(patch: { operatorId?: string; name?: string; right?: string; on?: boolean }): void;
  start(): Promise<void>;
  revokeOrphan(): Promise<void>;
};
export function newKeyView(state: NewKeyState): NewKeyView;
export function createNewKey(options: { companies: IntegrationCompany[]; permissions: IntegrationPermissions; hinder?: string; fetchImpl?: typeof fetch }): NewKeyFlow;

export type LaunchForm = { displayName: string; language: string; currency: string };
export type LaunchReceipt = { link: string; playerId: string | null; balance: string };
export type KeyLaunchState = { open: boolean; form: LaunchForm; busy: boolean; result: LaunchReceipt | null; error: string; amount: string; crediting: boolean; credited: string; creditError: string; creditUnsure: boolean };
export type KeyLaunchFlow = {
  getState(): KeyLaunchState;
  subscribe(listener: () => void): () => void;
  canCredit(): boolean;
  open(): void;
  close(): boolean;
  forget(): void;
  change(patch: Partial<LaunchForm>): void;
  start(): Promise<void>;
  setAmount(value: string): void;
  credit(): Promise<void>;
};
export function launchReceipt(payload: unknown, gameOrigin: string | null): LaunchReceipt | null;
export function launchProblem(form: LaunchForm): string;
export function createKeyLaunch(options: { key: Pick<IntegrationKey, 'id' | 'launch' | 'credit'>; permissions: IntegrationPermissions; fetchImpl?: typeof fetch }): KeyLaunchFlow;
