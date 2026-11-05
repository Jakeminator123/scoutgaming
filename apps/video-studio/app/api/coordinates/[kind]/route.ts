// GET /api/coordinates/<typ>: alla filer av en typ (backgrounds, tables, chairs, dealers, scenes), med etag.
import { handleCoordinateList } from '../../../../lib/coordinates/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ kind: string }> }) {
  return handleCoordinateList(request, (await params).kind);
}
