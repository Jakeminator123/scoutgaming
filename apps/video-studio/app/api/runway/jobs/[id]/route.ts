import { handleJob } from '../../../../../lib/runway/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** One job; polls Runway when due and downloads a finished result (`?poll=0` reads only). */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return handleJob(request, id);
}
