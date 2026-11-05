import { after } from 'next/server';
import { handleNativeStudioMedia } from '@/lib/studio-media-api.mjs';
import { lobbyMediaAutoScheduler } from '@/lib/dealers/dealer-lobby-media-api.mjs';

export const runtime = 'nodejs';
// A classification that makes a dealer's saved base loop valid makes the dealer's lobbymedia after the response.
export const maxDuration = 300;

export async function POST(request: Request) { return handleNativeStudioMedia(request, { lobbyMediaAuto: lobbyMediaAutoScheduler(after) }); }
