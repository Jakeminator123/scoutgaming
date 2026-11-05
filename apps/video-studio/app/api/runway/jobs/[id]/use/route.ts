import { handleUse } from '../../../../../../lib/runway/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Loopens källbild mäts innan utkastet skrivs.
export const maxDuration = 60;

/** "Använd": a new coordinate draft for a finished background, table graphic, chair or loop. Never overwrites. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return handleUse(request, id);
}
