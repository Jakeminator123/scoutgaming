import type {StudioProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import type {DealerLobbyMedia,LobbyMediaStatus} from '../../../../../packages/presentation/contracts/lobby-media.mjs';
import type {VideoEntry,VideoInventory} from './connected-studio.mjs';
export const LOBBY_MEDIA_DERIVE_URL:string;
export const LOBBY_MEDIA_SAVE_URL:string;
export interface LobbyMediaDescription {status:LobbyMediaStatus;lobby:DealerLobbyMedia|null;base:VideoEntry|null;summary:string;action:string;canCreate:boolean}
export class LobbyMediaError extends Error {status:number;code:string|null}
export function lobbyMediaErrorMessage(status:number,code?:string|null):string;
export function dealerLobbyBase(project:StudioProject|null|undefined,inventory:VideoInventory|null|undefined,dealerId:string):VideoEntry|null;
export function describeLobbyMedia(project:StudioProject|null|undefined,inventory:VideoInventory|null|undefined,dealerId:string):LobbyMediaDescription;
export function createLobbyMedia(project:StudioProject,base:VideoEntry,options?:{fetchImpl?:typeof fetch;signal?:AbortSignal}):Promise<{project:StudioProject;lobby:DealerLobbyMedia;warnings:string[]}>;
