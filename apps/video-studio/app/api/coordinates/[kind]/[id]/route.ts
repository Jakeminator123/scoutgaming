// GET /api/coordinates/<typ>/<id>: en fil med etag. PUT: validera och spara (lib/coordinates/routes.mjs);
// lokalt repots fil, på webben lagret med If-Match och 409 vid krock.
import { handleCoordinateGet, handleCoordinatePut } from '../../../../../lib/coordinates/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ kind: string; id: string }> };

export async function GET(request: Request, { params }: Params) {
  const { kind, id } = await params;
  return handleCoordinateGet(request, kind, id);
}

export async function PUT(request: Request, { params }: Params) {
  const { kind, id } = await params;
  return handleCoordinatePut(request, kind, id);
}
