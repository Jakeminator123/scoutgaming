import { handleStatus } from '../../../../lib/runway/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Whether RUNWAY_API_KEY is configured (never the value), the local tools, and on the web the day's usage. */
export async function GET(request: Request) {
  return handleStatus(request);
}
