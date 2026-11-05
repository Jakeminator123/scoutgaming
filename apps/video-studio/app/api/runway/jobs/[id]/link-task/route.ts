import { handleLinkTask } from '../../../../../../lib/runway/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Ties a job with an unknown outcome to the task id found in the Runway portal. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return handleLinkTask(request, id);
}
