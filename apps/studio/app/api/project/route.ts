import { after } from 'next/server';
import { handleNativeStudioDocument } from '@/lib/studio-document-api.mjs';
import { lobbyMediaAutoScheduler } from '@/lib/dealers/dealer-lobby-media-api.mjs';

export const runtime = 'nodejs';
// A save that gives a dealer its base loop makes the dealer's lobbymedia after the response (after()): the engine
// derives for up to 110 s before the files are stored and bound.
export const maxDuration = 300;

export async function GET(request: Request) { return handleNativeStudioDocument(request); }
export async function PUT(request: Request) { return handleNativeStudioDocument(request, { lobbyMediaAuto: lobbyMediaAutoScheduler(after) }); }
