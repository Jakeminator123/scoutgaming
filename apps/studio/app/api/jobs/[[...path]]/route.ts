import {handleStudioJobsRequest} from '@/lib/studio-jobs-api.mjs';

// Studio-jobben: köa, läsa status och filer, begära avbrytning. Workern kör jobben (services/studio-worker).
export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(request: Request) { return handleStudioJobsRequest(request); }
export async function HEAD(request: Request) { return handleStudioJobsRequest(request); }
export async function POST(request: Request) { return handleStudioJobsRequest(request); }
