import { handleSceneLog } from '@/lib/scene-log-api.mjs';

// Scenloggen: scenkontrollens körningar på scenens sida (lib/scene-log-api.mjs).
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(request: Request) { return handleSceneLog(request); }
export async function POST(request: Request) { return handleSceneLog(request); }
