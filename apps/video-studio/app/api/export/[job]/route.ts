// GET /api/export/<jobb>: förloppet i rutor (fas, ruta, antal, uppskattad tid kvar) och resultatet.
import { handleExportJob } from '../../../../lib/export/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ job: string }> };

export async function GET(request: Request, { params }: Params) { return handleExportJob(request, (await params).job); }
