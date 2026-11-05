// GET/HEAD /api/export/files/<sökväg>: filer ur workspace/exports (MP4, JSON, JPEG, PNG) med
// skydd mot path traversal och stöd för Range. Bara lokalt.
import { handleExportFile } from '../../../../../lib/export/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ path: string[] }> };

export async function GET(request: Request, { params }: Params) { return handleExportFile(request, (await params).path ?? []); }
export async function HEAD(request: Request, { params }: Params) { return handleExportFile(request, (await params).path ?? [], { head: true }); }
