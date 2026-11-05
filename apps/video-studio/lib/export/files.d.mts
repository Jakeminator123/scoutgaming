// Typer för lib/export/files.mjs. Bara typer; ingen körbar kod.
export const EXPORT_FILE_TYPES: Readonly<Record<string, string>>;
export function exportsBase(root: string): string;
export function exportFilePath(root: string, segments: unknown): string | null;
export function resolveExportFile(root: string, segments: unknown): Promise<{ file: string; size: number; mtimeMs: number; contentType: string } | null>;
export function serveExportFile(root: string, segments: string[], request: Request, options?: { head?: boolean }): Promise<Response>;
