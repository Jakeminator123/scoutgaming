// POST /api/media/uploads/commit {path, sha256, size, contentType, measured}: läser tillbaka den
// uppladdade filen, kontrollerar storlek, sha256 och första byten och skriver medieindexet.
import { handleUploadCommit } from '../../../../../lib/media/uploads.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Hela filen hämtas och hashas innan indexet skrivs.
export const maxDuration = 60;

export async function POST(request: Request) { return handleUploadCommit(request); }
