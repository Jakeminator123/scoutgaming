// POST /api/media/uploads {path, sha256, size, contentType}: klienttoken för en uppladdning direkt till
// privat Blob (exakt nyckel, typ och storlek, 15 minuter). Bara på webben (lib/media/uploads.mjs).
import { handleUploadPrepare } from '../../../../lib/media/uploads.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) { return handleUploadPrepare(request); }
