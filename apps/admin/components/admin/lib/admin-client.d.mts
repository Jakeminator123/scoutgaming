import type { StudioProject, StudioEvent } from '../../../../../packages/presentation/contracts/studio-model.mjs';
import type { VideoMetadata } from '../../../../../packages/presentation/contracts/video-intake.mjs';
export type VideoEntry = {id:string;label:string;available:boolean;integrity:string;previewUrl:string;contentType?:string;classification?:VideoMetadata;familyId?:string;duration?:number;sha256?:string;
  /** Registrets revision och serverns tidsmätning (finns när klippet är uppmätt). */
  revision?:string;mediaTiming?:unknown;deletion?:{state:'deleted'|'pending';requestedAt:string}};
export type MediaFamily = {id:string;dealerId:string;eventId:string;situation:string;playbackType:string;standardIds:string[];variantIds:string[]};
export type VideoInventory = {videos:VideoEntry[];families?:MediaFamily[]};
// The registered catalog (apps/admin/lib/design-preview-catalog.mjs): rooms carry their published state, dealers and play URL.
export type Room = { id:string; name:string; operatorId:string; game:string; compositionId:string; laneId:string; state:string; published:boolean; playable:boolean; dealerIds:string[]; dealers:{id:string;name:string}[]; dealerSource:'published'|'saved'; playUrl:string|null; materialWarning?:'catalog_game_material_mismatch';
  /** The dealer at the table: the frozen row's choice, else the saved scene's default (partner-assignment.mjs publishedRoomDealer). */
  dealerId?:string|null;
  /** The published scene when the catalog can describe it (image only for a fixed image background). */
  environment?:{kind:string;fixed:boolean;label:string;image?:string}|null;
  /** The saved environment's miljöbild through Admin's layer route, for the room picture only. */
  illustration?:string;
  /** A published blackjack room whose package binds no game settings: no seat can be taken (shown as "förbereds" when open). */
  settingsMissing?:true };
export type Catalog = { source:'registered'; readAt:string; administration:{ revisions:{project:string;administration:string}; operators:{id:string;name:string;slug:string;status:string;archivedAt:string|null;packageRevision:number|null;
    /** Bolag › Tilldelat (partner-assignment.mjs adminAssignmentView); null utan fryst presentation. */
    assignment?:{allow:Record<string,boolean>;adjustable:Record<string,boolean>;limitPresets:string[];languages:string[];options:{limitPresets:string[];languages:string[]};
      lists?:{dealers?:string[];backgrounds?:string[];tables?:string[]};
      /** De gällande listorna och varifrån de kommer (explicit eller derived). */
      current?:{dealers:string[];backgrounds:string[];tables:string[]};source?:Record<string,'explicit'|'derived'>}|null;
    /** Ett opublicerat utseendeutkast hos bolaget (cleanBrandingDraft); Nytt spelbord väntar då. */
    appearanceDraft?:boolean;
    /** Miljöerna i bolagets publicerade tilldelning (Nytt spelbord låser bara en miljö som inget annat bolag har). */
    packageLanes?:string[]}[]; rooms:Room[]; dealers:{id:string;name:string;archived:boolean}[]; compositions:{id:string;name:string;dealerIds:string[];defaultDealerId:string;illustration?:string}[] };
  /** Dealers whose moving bank the engine serves: env bank hash, or a "document" profile with an enabled document bank (studio-native-runtime withMovingSpeechDealers). */
  movingSpeech?:{dealerIds:string[]} };
export type ClipSlot = { id:string; eventId:string; situation:string; title:string; description:string; sourceType:StudioEvent['sourceType']; family:MediaFamily|null; game?:'roulette'; intakeOnly?:boolean; planned?:boolean; localOnly?:boolean };
export function clipSlots(project:StudioProject,inventory:VideoInventory,dealerId:string,game?:'blackjack'|'roulette'):ClipSlot[];
export function clipsForSlot(inventory:VideoInventory,dealerId:string,slot:ClipSlot):VideoEntry[];
export function currentClipId(project:StudioProject,dealerId:string,slot:ClipSlot,variantId?:string,inventory?:VideoInventory):string;
export function configuredClipIds(project:StudioProject,dealerId:string,slot:ClipSlot,variantId?:string,inventory?:VideoInventory):string[];
export function bindNativeFilmedBank(project:StudioProject,inventory:VideoInventory,dealerId:string):StudioProject;
export function filmedBankTakeShas(project:StudioProject,inventory:VideoInventory,dealerId:string):Set<string>;
export function bindClip(project:StudioProject,inventory:VideoInventory,dealerId:string,slot:ClipSlot,videoId:string,options?:{variantId?:string;durationMs?:number;asAlternative?:boolean}):StudioProject;
export function roomChoicesPath(operator:Catalog['administration']['operators'][number]|undefined,room:Room|undefined):string|null;
export function navigationKeepsStudioTab(event:Pick<MouseEvent,'button'|'metaKey'|'ctrlKey'|'shiftKey'|'altKey'>,anchor:Pick<HTMLAnchorElement,'target'|'hasAttribute'>):boolean;
export type CompositionUse = {roomId:string;roomName:string;operatorName:string};
export function compositionUses(catalog:Catalog,compositionId?:string):CompositionUse[];
export function uploadMetadata(project:StudioProject,dealerId:string,slot:ClipSlot,file:File,compositing:VideoMetadata['compositing']):VideoMetadata;
export type Workspace = {catalog:Catalog;project:StudioProject;inventory:VideoInventory};
export type SharedWorkspace = Partial<Workspace>;
export function shareWorkspace(part:SharedWorkspace|null|undefined):void;
export function readSharedWorkspace():SharedWorkspace|null;
export function subscribeSharedWorkspace(listener:()=>void):()=>void;
export function createStudioClient(options?:{fetchImpl?:typeof fetch;uploadImpl?:typeof import('../../../lib/upload-native-video.mjs').uploadNativeVideo}):{
  load(signal?:AbortSignal):Promise<Workspace>;
  save(project:StudioProject,signal?:AbortSignal):Promise<StudioProject>;
  upload(file:File,metadata:VideoMetadata,signal?:AbortSignal):Promise<{inventory:VideoInventory;video:VideoEntry}>;
};
