import type {LayerAsset} from './studio-model.mjs';
export const LOBBY_MEDIA_ROLE: 'portrait';
export const LOBBY_STILL_TYPES: readonly ['image/jpeg','image/png','image/webp'];
export const LOBBY_LOOP_TYPES: readonly ['video/mp4','video/webm'];
export const LOBBY_MEDIA_PLANE: Readonly<{still:number;loop:number;loopMaxMs:number}>;
export interface DealerLobbyMedia { still: string; loop: string | null; source: { id: string; sha256: string } }
export type LobbyMediaStatus = 'unavailable' | 'missing' | 'current' | 'stale';
export function validateDealerLobbyMedia(value: unknown): DealerLobbyMedia;
export function lobbyMediaAssetIds(lobby: DealerLobbyMedia | null | undefined): string[];
export function dealerLobbyAssets(lobby: DealerLobbyMedia, assets: readonly LayerAsset[]): { still: LayerAsset; loop: LayerAsset | null };
export function lobbyMediaStatus(lobby: DealerLobbyMedia | null | undefined, baseIdle: { sha256?: string } | null | undefined): LobbyMediaStatus;
