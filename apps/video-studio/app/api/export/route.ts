// GET /api/export: pågående jobb, tidigare exporter och lobbymedia.
// POST /api/export {scene, view, from?, to?, half?, lobbyMedia?, environmentStill?}: startar ett jobb (ett åt gången).
import { handleExportList, handleStartExport } from '../../../lib/export/routes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request) { return handleExportList(request); }
export function POST(request: Request) { return handleStartExport(request); }
