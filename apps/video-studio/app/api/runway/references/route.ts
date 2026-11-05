import { handleReferences } from '../../../../lib/runway/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Reference candidates: locally workspace/media/index.json and generated/, on the web the store's media index. */
export async function GET(request: Request) {
  return handleReferences(request);
}
