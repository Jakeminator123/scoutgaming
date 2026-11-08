export interface PublicRoomChoice { id: string; label: string }
export interface PublicRoomLayer { enabled: boolean; default: string | null; allowed: PublicRoomChoice[] }
export interface PublicRoomDealer {
  id: string; label: string; presentation: 'local' | 'original' | 'layered'; independentLayers: boolean;
  table: PublicRoomLayer; background: PublicRoomLayer & { mode: 'baked' | 'image' | 'video' };
}
export interface PublicOperatorRoom {
  game?: 'blackjack' | 'roulette';
  /** The published bet profile's key (casual, prive, high); absent when the room has no published game settings. */
  limitPreset?: string;
  /** The published environment's miljöbild (an illustration material id), for the lobby's picture; absent without one. */
  illustration?: string;
  /** 'preparing': an open blackjack room without published game settings; no seat can be taken yet.
   * Any other (newer) status also means no game start. */
  status?: 'preparing' | (string & {});
  /** Lobbymedia per dealer (material ids in the room's package): the lobby still and the silent lobby loop, or null. */
  portraits?: { id: string; still: string; loop: string | null }[];
  /** The room card's small picture: the card picture's material id and its version (16 hex, room-environment.mjs cardImageVersion). */
  cardImage?: { id: string; version: string };
  id: string; name: string; laneId: string; presentation: { id: string; label: string };
  dealerDefault: string; dealers: PublicRoomDealer[]; playUrl: string;
}
export interface PublicOperatorRooms {
  schemaVersion: 1; operator: { slug: string; name: string }; packageRevision: number | null; rooms: PublicOperatorRoom[];
}
export function validatePublicOperatorRooms(value: unknown, options?: { operatorSlug?: string }): PublicOperatorRooms;
