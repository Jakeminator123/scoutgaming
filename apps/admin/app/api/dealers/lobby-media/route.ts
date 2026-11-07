import {handleDealerLobbyMediaRequest} from '@/lib/dealers/dealer-lobby-media-api.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function POST(request: Request) { return handleDealerLobbyMediaRequest(request); }
