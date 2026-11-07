// Lobbymedia from Admin: the engine derives a dealer's lobby still and silent lobby loop from the dealer's base loop
// (POST /api/studio-lobby-media, ffmpeg on Render) and Admin stores them as `portrait` materials bound on the dealer
// (POST /admin-app/api/dealers/lobby-media, CAS on the project revision). The lobby shows the dealer's name until they
// exist; a changed base loop makes them stale, never broken. Nothing here is a visual approval.
import {lobbyMediaStatus} from '../../../../../packages/presentation/contracts/lobby-media.mjs';
import {ownDealerIdle} from '../../../../../packages/presentation/runtime/registered-idle.mjs';

export const LOBBY_MEDIA_DERIVE_URL='/api/studio-lobby-media', LOBBY_MEDIA_SAVE_URL='/admin-app/api/dealers/lobby-media';
const SHA256=/^[a-f0-9]{64}$/;

const SUMMARY=Object.freeze({
  unavailable:'Ingen grundloop är kopplad i det sparade utkastet; lobbymedia skapas ur grundloopen när den finns.',
  missing:'Lobbyn visar dealerns namn tills lobbybild och lobbyloop har skapats ur grundloopen.',
  stale:'Grundloopen har bytts sedan lobbymedia skapades. Skapa om så lobbyn visar den nya.',
  current:'Lobbybild och lobbyloop är skapade ur den kopplade grundloopen. Publicera spelborden så lobbyn visar dem.',
});
const MESSAGES=Object.freeze({
  studio_lobby_media_not_base:'Bara dealerns kopplade grundloop kan bli lobbymedia. Spara utkastet med grundloopen i Vila först.',
  studio_lobby_media_unsupported:'Bara en MP4-grundloop kan bli lobbymedia.',
  studio_lobby_media_busy:'Spelmotorn arbetar redan med lobbymedia. Vänta en stund och försök igen.',
  lobby_media_busy:'Spelmotorn arbetar redan med lobbymedia. Vänta en stund och försök igen.',
  studio_lobby_media_unavailable:'Lobbymedia kan inte skapas på spelmotorn just nu.',
  lobby_media_decoder_unavailable:'Spelmotorn saknar ffmpeg; lobbymedia kan inte skapas där.',
  lobby_media_not_applicable:'Grundloopen har ingen grön nyckel att frilägga; lobbymedia kan inte skapas ur den.',
  lobby_media_timeout:'Skapandet tog för lång tid och avbröts.',
  lobby_media_stale:'Utkastet har sparats om sedan det lästes in. Läs om registret och skapa igen.',
  lobby_media_source_invalid:'Grundloopen i registret är inte längre den som utkastet kopplar. Läs om registret och skapa igen.',
  lobby_media_dealer_missing:'Dealern finns inte längre i det sparade utkastet.',
  lobby_media_loop_audio:'Loopen fick ett ljudspår och sparades inte.',
  lobby_media_invalid_file:'De skapade filerna kunde inte läsas av Admin och sparades inte.',
  lobby_media_unavailable:'Lobbymedia kan inte sparas just nu. Försök igen.',
  studio_presentation_runtime_update_required:'Spelservern behöver uppdateras innan lobbymedia kan sparas. Utkastet är kvar.',
  studio_request_rejected:'Du saknar behörighet att spara material.',
  studio_login_required:'Din session har gått ut. Logga in igen.',
});
export function lobbyMediaErrorMessage(status,code) {
  if (typeof code==='string'&&Object.hasOwn(MESSAGES,code)) return MESSAGES[code];
  if (status===409) return 'Grundloopen eller utkastet har ändrats sedan registret lästes in. Läs om och försök igen.';
  if (status===404) return 'Grundloopen eller dealern finns inte längre i registret.';
  if (status===401||status===403) return 'Logga in igen för att skapa lobbymedia.';
  if (status===408) return 'Skapandet avbröts innan det blev klart.';
  return 'Lobbymedia kunde inte skapas'+(status?' ('+status+')':'')+'. Lobbyn visar dealerns namn tills det lyckas.';
}
export class LobbyMediaError extends Error { constructor(message,status=0,code=null) { super(message); this.name='LobbyMediaError'; this.status=status; this.code=code; } }

/** The dealer's saved base loop as the registry shows it, or null: the only source lobbymedia is derived from. */
export function dealerLobbyBase(project,inventory,dealerId) {
  const base=project&&inventory?ownDealerIdle(project,inventory,dealerId):null;
  return base&&typeof base.revision==='string'&&SHA256.test(base.sha256??'')?base:null;
}
/** Where the dealer's lobbymedia stands against the saved base loop, with the words the card shows. */
export function describeLobbyMedia(project,inventory,dealerId) {
  const base=dealerLobbyBase(project,inventory,dealerId),lobby=project?.dealers?.find(dealer=>dealer.id===dealerId)?.lobby??null;
  const status=lobbyMediaStatus(lobby,base);
  return {status,lobby,base,summary:SUMMARY[status],action:status==='current'?'Skapa om lobbymedia':'Skapa lobbymedia ur grundloopen',canCreate:status!=='unavailable'};
}

async function post(fetchImpl,url,body,signal) {
  let response;
  try {
    response=await fetchImpl(url,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,
      headers:{'Content-Type':'application/json',accept:'application/json'},body:JSON.stringify(body)});
  } catch {
    if (signal?.aborted) throw new LobbyMediaError(lobbyMediaErrorMessage(408),408);
    throw new LobbyMediaError(lobbyMediaErrorMessage(0));
  }
  const result=await response.json().catch(()=>null);
  return {response,result};
}
/**
 * Derives and stores the dealer's lobbymedia from its saved base loop. `project` is the saved project the clip map
 * shows (its revision is the CAS); the answer carries the saved project with the materials and the binding.
 */
export async function createLobbyMedia(project,base,{fetchImpl=fetch,signal}={}) {
  if (!project||!base) throw new LobbyMediaError(SUMMARY.unavailable,422);
  const derived=await post(fetchImpl,LOBBY_MEDIA_DERIVE_URL,{id:base.id,sha256:base.sha256,expectedRevision:base.revision},signal);
  if (!derived.response.ok) throw new LobbyMediaError(lobbyMediaErrorMessage(derived.response.status,derived.result?.error),derived.response.status,derived.result?.error??null);
  const files=derived.result;
  if (files?.media?.id!==base.id||files.media.sha256!==base.sha256||files.source?.id!==base.id||typeof files.still?.data!=='string') throw new LobbyMediaError('Spelmotorn gav filer som inte kunde verifieras. Inget sparades.');
  const part=file=>file?{data:file.data,contentType:file.contentType}:null;
  const saved=await post(fetchImpl,LOBBY_MEDIA_SAVE_URL,{dealerId:base.classification.dealerId,expectedRevision:project.revision,source:files.source,still:part(files.still),loop:part(files.loop)},signal);
  if (!saved.response.ok||saved.result?.ok!==true||!saved.result.project) throw new LobbyMediaError(lobbyMediaErrorMessage(saved.response.status,saved.result?.code??saved.result?.error),saved.response.status,saved.result?.code??saved.result?.error??null);
  return {project:saved.result.project,lobby:saved.result.lobby,warnings:Array.isArray(files.warnings)?files.warnings:[]};
}
