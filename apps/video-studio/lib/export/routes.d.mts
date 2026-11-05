// Typer för lib/export/routes.mjs. Bara typer; ingen körbar kod.
type Options = { root?: string };
export const EXPORT_WEB_MESSAGE: string;
export function studioPort(request: Request): number | null;
export function handleExportList(request: Request, options?: Options): Promise<Response>;
export function handleStartExport(request: Request, options?: Options & { start?: unknown }): Promise<Response>;
export function handleExportJob(request: Request, id: string, options?: Options): Promise<Response>;
export function handleExportFile(request: Request, segments: string[], options?: Options & { head?: boolean }): Promise<Response>;
