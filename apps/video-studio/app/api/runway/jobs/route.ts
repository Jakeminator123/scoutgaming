import { handleJobs } from '../../../../lib/runway/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The journal's jobs, newest first, without polling Runway. */
export async function GET(request: Request) {
  return handleJobs(request);
}
