// GET /api/coordinates/<typ>: alla filer av en typ (backgrounds, tables, chairs, dealers, scenes).
import { listCoordinates } from '../../../../lib/coordinates/store.mjs';
import { KINDS, kindFromSegment } from '../../../../lib/coordinates/validate.mjs';
import { isLocalRequest } from '../../../../lib/coordinates/local-request.mjs';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ kind: string }> }) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Bara lokalt' }, { status: 403 });
  const kind = kindFromSegment((await params).kind);
  if (!kind) return Response.json({ error: 'Okänd typ', kinds: Object.values(KINDS) }, { status: 404 });
  const items = await listCoordinates(kind);
  return Response.json({ kind: KINDS[kind], items }, { headers: { 'cache-control': 'no-store' } });
}
