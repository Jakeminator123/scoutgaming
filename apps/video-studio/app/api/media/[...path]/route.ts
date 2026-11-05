// GET/HEAD /api/media/<sökväg>: ur lagret med sökvägsskydd, Range och rätt Content-Type. Lokalt
// workspace/media; på webben slås sökvägen upp i medieindexet och intervallet strömmas direkt ur
// privat Blob med storleken kontrollerad mot indexet, utan hash eller /tmp-cache (lib/storage/blob.mjs).
// En loggrad per svar (status, ms, sha-prefix, Range) i Vercels funktionsloggar (lib/coordinates/routes.mjs).
import { handleMedia } from '../../../../lib/coordinates/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Funktionen lever så länge strömmen till webbläsaren pågår. Ett litet klipp är klart på en sekund;
// en fil på 200 MB hinner med 300 s redan vid cirka 0,7 MB/s (60 s krävde 3,4 MB/s). Avbryts en
// ström ändå begär webbläsaren resten med ett nytt Range-intervall.
export const maxDuration = 300;
type Params = { params: Promise<{ path: string[] }> };

export async function GET(request: Request, { params }: Params) { return handleMedia(request, (await params).path ?? []); }
export async function HEAD(request: Request, { params }: Params) { return handleMedia(request, (await params).path ?? [], { head: true }); }
