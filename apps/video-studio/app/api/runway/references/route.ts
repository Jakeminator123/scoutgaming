import { handleReferences } from '../../../../lib/runway/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Reference candidates from workspace/media/index.json and workspace/media/generated/. */
export async function GET(request: Request) {
  return handleReferences(request);
}
