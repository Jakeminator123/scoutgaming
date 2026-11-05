// GET/HEAD /api/media/<sökväg>: ur lagret med sökvägsskydd, Range och rätt Content-Type. Lokalt
// workspace/media; på webben slås sökvägen upp i medieindexet och bytes hämtas ur privat Blob,
// kontrolleras mot sha256 och cachas i /tmp innan de serveras (lib/storage/blob.mjs).
import { handleMedia } from '../../../../lib/coordinates/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// En stor video hämtas och hashas helt innan första intervallet serveras.
export const maxDuration = 60;
type Params = { params: Promise<{ path: string[] }> };

export async function GET(request: Request, { params }: Params) { return handleMedia(request, (await params).path ?? []); }
export async function HEAD(request: Request, { params }: Params) { return handleMedia(request, (await params).path ?? [], { head: true }); }
