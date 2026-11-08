import type { PublicRoomDealer } from '../../../../../packages/presentation/contracts/operator-rooms-contract.mjs';
export type RoomDealer = Dealer & PublicRoomDealer;
export type RoomIllustration = { image: string; alt: string };
/** CSS-bakgrund räknad ur bolagets id: samma bolag, samma färger. */
export function operatorTint(id: string): string;
/** Published lobbymedia (v47) for exactly this dealer id: the lobby still and, when published, the silent loop. */
export type DealerLobbyPortrait = { image: string; clip?: string };
/** A published dealer: id and name, plus its lobbymedia when the catalogue carries a row for it (see dealer-portraits.mjs). */
export type Dealer = { id: string; name: string; portrait?: DealerLobbyPortrait };
export type Room = {
  id: string; key: string; operatorId: string; name: string;
  game: 'blackjack' | 'roulette'; presentation: string; dealerDefault: string; dealers: RoomDealer[]; playUrl: string;
  environmentLabel: string; environmentFixed: boolean; environmentKind: 'image' | 'video' | 'baked' | 'variable';
  /** The card's published picture: the engine's small copy when the catalogue names one, otherwise the full file. */
  image?: string;
  /** The full published file, present only when `image` is its small copy: the card falls back to it. */
  fullImage?: string;
  limitPreset?: string; illustration: RoomIllustration;
  /** An open room without published game settings: shown as "Förbereds", no game start. */
  preparing?: boolean;
};
export type Operator = {
  id: string; name: string; monogram: string; status: 'open' | 'empty';
  roomIds: string[]; dealerIds: string[];
  /** Bilden på bolagets första spelbord som har en; utan den visas bokstaven. */
  image?: string;
  /** Den fullstora bilden när `image` är dess lilla kopia. */
  fullImage?: string;
};
export type LobbyCatalog = { operators: Operator[]; rooms: Room[]; dealers: Dealer[] };
export const staffLobby: boolean;
export function roomIllustration(): RoomIllustration;
export function roomDealerLine(dealers?: readonly { name: string }[]): string;
export function parseLobbyCatalog(payload: unknown): LobbyCatalog;
export function loadLobbyCatalog(options?: { fetchImpl?: typeof fetch; signal?: AbortSignal }): Promise<LobbyCatalog>;
export function lobbySelection(catalog: LobbyCatalog, selected?: { operatorId?: string | null; roomKey?: string | null; dealerId?: string | null }): {
  operator: Operator | null; room: Room | null; dealer: RoomDealer | null; availableRooms: Room[]; availableDealers: RoomDealer[];
};
export function lobbyQuerySelection(catalog: LobbyCatalog, search?: string): {
  operatorId: string | null; roomKey: string | null; dealerId: string | null; unavailable: boolean;
};
export function playUrlFor(selection: { operator: Operator; room: Room; dealer: Dealer }): string | undefined;
