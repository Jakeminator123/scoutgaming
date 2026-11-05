import { handlePlan } from '../../../../lib/runway/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Referenser hämtas ur lagret, mäts och kortmålsbilder ritas på webben.
export const maxDuration = 120;

/** Builds the exact payload and writes request.json. Sends nothing to Runway. */
export async function POST(request: Request) {
  return handlePlan(request);
}
