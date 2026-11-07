export const ADMIN_LOGIN_PATH: '/admin/login';
export const ADMIN_LOGIN_URL: string;
export function adminLoginUrl(pathname?: string): string;
export class SkapaAccessError extends Error {
  constructor(message: string, statusCode: number, code: string);
  statusCode: number;
  code: string;
}
export function unavailable(): SkapaAccessError;
export function loginRequired(): SkapaAccessError;
export function adminRequired(): SkapaAccessError;
export type SkapaConfiguration = { publicOrigin: string; scope: { environment: string; workspaceId: string }; connectionString: string };
export type AdminSessionInfo = { accountId: string; user: string; role: string; scope: { environment: string; workspaceId: string } };
export type AdminSession = {
  configuration(): SkapaConfiguration | null;
  authorize(request: Request): Promise<AdminSessionInfo>;
};
export function skapaAdminConfiguration(env?: Record<string, string | undefined>): SkapaConfiguration | null;
export function createAdminSession(options?: {
  env?: Record<string, string | undefined>;
  configuration?: (env: Record<string, string | undefined>) => SkapaConfiguration | null;
  authFactory?: (options: { boDb: unknown; scope: unknown }) => (request: Request) => Promise<AdminSessionInfo>;
  storeFactory?: (options: { pool: unknown }) => { boDb: unknown };
  poolFactory?: (connectionString: string) => Promise<unknown>;
}): AdminSession;
export function adminSession(): AdminSession;
