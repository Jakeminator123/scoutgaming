// POST /generera/anvand {jobId}: "Använd" för ett hämtat dealerklipp. Lägger klippet i
// coordinates/dealers/<id>.json under jobbets fack, med variant och poser (lib/clipmap/use-clip.mjs).
// Bakgrund, bord, stol och loop går som förut via POST /api/runway/jobs/<id>/use.
// Samma skydd som Runway-routerna: lokalt bara 127.0.0.1, bara från studion, bara JSON; på webben
// studions ursprung och Admin-sessionen igen. På webben läggs klippet via lagret (dealerfilen med etag).
import { errorResponse, guardRunway, json } from '../../../lib/runway/routes.mjs';
import { StudioRunwayError } from '../../../lib/runway/errors.mjs';
import { useDealerClip } from '../../../lib/clipmap/use-clip.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Läser journalen, medieindexet och dealerfilen i lagret och skriver två villkorade filer.
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    await guardRunway(request, { write: true });
    const text = await request.text();
    if (text.length > 4096) throw new StudioRunwayError('Begäran är för stor.', 413, 'body_too_large');
    let body: { jobId?: unknown };
    try { body = text ? JSON.parse(text) : {}; } catch { throw new StudioRunwayError('Ogiltig JSON.', 400, 'json_invalid'); }
    if (typeof body?.jobId !== 'string') throw new StudioRunwayError('jobId saknas.', 400, 'use_clip_job');
    return json(await useDealerClip(body.jobId), 201);
  } catch (error) {
    return errorResponse(error);
  }
}
