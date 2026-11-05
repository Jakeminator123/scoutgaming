import { handleSubmit } from '../../../../../../lib/runway/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The one paid call: needs {confirm: true, requestSha256} for exactly this request.json. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return handleSubmit(request, id);
}
