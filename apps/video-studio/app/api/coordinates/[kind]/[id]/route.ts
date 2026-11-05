// GET /api/coordinates/<typ>/<id>: en fil. PUT: validera och skriv formaterad JSON (bara från 127.0.0.1).
import { loadCoordinate, saveCoordinate } from '../../../../../lib/coordinates/store.mjs';
import { isValidId, kindFromSegment } from '../../../../../lib/coordinates/validate.mjs';
import { isLocalRequest } from '../../../../../lib/coordinates/local-request.mjs';

export const dynamic = 'force-dynamic';
const MAX_BYTES = 2_000_000;
type Params = { params: Promise<{ kind: string; id: string }> };
const failure = (error: unknown) => {
  const status = (error as { statusCode?: number })?.statusCode ?? 500;
  return Response.json({ error: status === 500 ? 'Internt fel' : (error as Error).message }, { status });
};

async function target(params: Params['params']) {
  const { kind: segment, id } = await params;
  const kind = kindFromSegment(segment);
  if (!kind) return { error: Response.json({ error: 'Okänd typ' }, { status: 404 }) };
  if (!isValidId(id)) return { error: Response.json({ error: 'Ogiltigt id' }, { status: 400 }) };
  return { kind, id };
}

export async function GET(request: Request, { params }: Params) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Bara lokalt' }, { status: 403 });
  const t = await target(params);
  if ('error' in t) return t.error;
  try { return Response.json({ doc: await loadCoordinate(t.kind, t.id) }, { headers: { 'cache-control': 'no-store' } }); }
  catch (error) { return failure(error); }
}

export async function PUT(request: Request, { params }: Params) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Bara från 127.0.0.1' }, { status: 403 });
  const t = await target(params);
  if ('error' in t) return t.error;
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) return Response.json({ error: 'Skicka application/json' }, { status: 415 });
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BYTES) return Response.json({ error: 'För stor fil' }, { status: 413 });
  let doc: unknown;
  try { doc = JSON.parse(text); } catch { return Response.json({ error: 'Ogiltig JSON' }, { status: 400 }); }
  try { return Response.json({ doc: await saveCoordinate(t.kind, t.id, doc) }); }
  catch (error) { return failure(error); }
}
