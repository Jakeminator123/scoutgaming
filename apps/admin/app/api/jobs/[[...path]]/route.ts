import {handleStudioJobsRequest} from '@/lib/studio-jobs-api.mjs';

// Studio-jobben: köa, läsa status och filer, begära avbrytning. Workern kör jobben (services/studio-worker).
export const runtime='nodejs';
export const dynamic='force-dynamic';
// Snabbjobbets import (POST /admin-app/api/jobs/<id>/import) arbetar högst 45 s per anrop; marginal för en sista mätning.
export const maxDuration=120;

export async function GET(request: Request) { return handleStudioJobsRequest(request); }
export async function HEAD(request: Request) { return handleStudioJobsRequest(request); }
export async function POST(request: Request) { return handleStudioJobsRequest(request); }
