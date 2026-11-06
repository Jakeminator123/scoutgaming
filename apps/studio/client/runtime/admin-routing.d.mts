export const adminContextKeys: readonly string[];
export function adminHref(href: string): string;
export function adminPathname(pathname: string): string;
export function isInternalAdminPathname(pathname: string): boolean;
export function leavesAdminNextPage(fromPathname: string, toPathname: string): boolean;
/** Slår på att Admins sidor är egna dokument. Bara nya Admins verktygsyta anropar den. */
export function enableAdminDocuments(on?: boolean): void;
export type AdminPage = 'home'|'dealers'|'dealer'|'scenes'|'material'|'companies'|'company'|'room'|'accounts'|'system'|'guide'|'lobby'|'demo'|'unknown';
export function parseAdminPath(pathname: string): { page: AdminPage; id: string };
export function hasAdminContext(search: string): boolean;
export function isStudioAdminRoute(path: string, search?: string): boolean;
export function withAdminContext(href: string, currentSearch: string, currentPath?: string): string;
