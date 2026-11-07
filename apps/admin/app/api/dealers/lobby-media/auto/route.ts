import {handleDealerLobbyMediaRequest} from '@/lib/dealers/dealer-lobby-media-api.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
// The engine derives for up to 110 s before the files are stored and bound.
export const maxDuration=300;

export async function POST(request: Request) { return handleDealerLobbyMediaRequest(request); }
