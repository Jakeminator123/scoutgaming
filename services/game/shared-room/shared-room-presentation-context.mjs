import {canonicalStudioJson} from '../../../packages/studio-registry/server/document-contract.mjs';
import {createFrozenDealerPresentationContext} from '../../../packages/presentation/server/frozen-dealer-presentation.mjs';
import {createGameEntrySelector} from '../../../packages/presentation/server/game-entry-selector.mjs';
import {readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {validateLayerAsset} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {revalidatePrivateMedia} from '../../../packages/studio-registry/server/private-media-revalidation.mjs';
import {availableMaterialSelection} from '../../../packages/presentation/contracts/material-availability.mjs';
import {laneMaterialIds} from '../../../packages/presentation/contracts/presentation-layers.mjs';

const same=(a,b)=>canonicalStudioJson(a)===canonicalStudioJson(b);
const fail=()=>{throw Object.assign(Error('shared_room_presentation_stale'),{code:'shared_room_presentation_stale',statusCode:409});};
const urlForRoom=src=>typeof src==='string'?src.replace('/api/presentation/registered-video/','/api/presentation/room-video/')
  .replace('/api/presentation/registered-idle/','/api/presentation/room-idle/'):src;
const videoForRoom=video=>video?{...video,src:urlForRoom(video.src)}:video;

/** Rörligt tal på delat bord (8 Nov 2026): the speech evidence of a room answer is the frozen presentation the
 * room's active config serves, as captured by readPlanPresentationContextLocked (binding, head, configMatches,
 * games, effect and adapter synthesis), never a package a generic reader derives again. The answer's context must
 * be exactly that capture's. Clips are named by room-video URLs like every clip at the table. Metadata only. */
export async function roomSpeechPresentation(captured,presentationContext) {
  if(!captured?.context||!same(captured.context,presentationContext))fail();
  const view=createActiveRoomPresentationContext({saved:captured.saved,context:captured.context,
    availability:captured.availability,privateMedia:()=>fail()});
  const frozenContext=await view.resolve(captured.context);
  return {frozenContext,publicVideo:id=>view.publicVideo(frozenContext,id)};
}

/** Request-local view of the one active config's exact package. This factory
 * owns no SQL reader and cannot choose another historical package. Its caller
 * captures current authority before and after any unlocked provider work. */
export function createActiveRoomPresentationContext({saved,context,availability,privateMedia,signal,request:activeRequest}={}) {
  if(typeof privateMedia!=='function')throw new TypeError('Explicit private media port required');
  async function fetchPrivate(record,request) {
    signal?.throwIfAborted();
    const providerRequest=new Request(request,{signal:signal?AbortSignal.any([signal,request.signal]):request.signal});
    const result=await privateMedia(record,providerRequest);
    try{signal?.throwIfAborted();return result;}
    catch(error){try{await result.body?.cancel();}catch{}throw error;}
  }
  const frozen=createFrozenDealerPresentationContext({
    readCurrentContext:async(slug,revision)=>{
      signal?.throwIfAborted();if(slug!==context.operatorSlug||revision!==context.packageRevision)fail();return saved;
    },readPresentation:readPackagePresentation,privateMedia:fetchPrivate,
  });
  const mediaAllowed=id=>!availability||availability.media.some(row=>row.id===id);
  const unavailable=()=>new Response(null,{status:410,headers:{'Cache-Control':'private, no-store'}});
  const resolve=async input=>{
    if(!same(input,context))fail();const value=await frozen.resolve(input);
    if(availability){
      value.records=value.records.filter(row=>mediaAllowed(row.id));
      value.inventory.videos=value.inventory.videos.filter(row=>mediaAllowed(row.id));
      value.idleInventory.videos=value.idleInventory.videos.filter(row=>mediaAllowed(row.id));
      if(value.record&&!mediaAllowed(value.record.id))value.record=null;
      if(!availability.dealerAvailable){delete value.filmedProfile;delete value.studioFilmedProfile;}
    }
    return value;
  };
  async function configuration(input) {
    await resolve(input);const value=await frozen.configuration(input);
    value.dealerIdle=Object.fromEntries(Object.entries(value.dealerIdle).filter(([,video])=>video&&mediaAllowed(video.id)).map(([id,video])=>[id,videoForRoom(video)]));
    if(value.inventory)value.inventory.videos=value.inventory.videos.filter(video=>mediaAllowed(video.id)).map(videoForRoom);
    if(availability&&!availability.dealerAvailable){delete value.filmedProfile;value.idlePolicy=null;}
    return value;
  }
  async function selection() {
    const select=createGameEntrySelector({game:'blackjack',log:()=>{},
      policy:{readSaved:async()=>({administration:saved.administration,project:{}}),readGameConfiguration:()=>fail()},
      packages:{resolve:async()=>({operator:saved.operator,package:saved.package,roomAuthorityPackage:saved.roomAuthorityPackage})}});
    const result=await select(new URLSearchParams({operator:context.operatorSlug,table:context.roomId}));
    if(result.status!==200||result.selection?.roomId!==context.roomId||result.selection.packageRevision!==context.packageRevision
      ||result.selection.dealer!==context.dealerId)fail();
    const value=availability?availableMaterialSelection(result.selection,availability):structuredClone(result.selection);
    if(value.composition)value.composition.assets=value.composition.assets.map(asset=>({...asset,
      src:'/api/presentation/room-layers/'+[context.operatorSlug,context.roomId,context.packageRevision,asset.id].join('/')}));
    return value;
  }
  async function response(request=activeRequest) {
    const url=new URL(request.url);
    if(!['GET','HEAD'].includes(request.method))fail();
    const parts=/^\/api\/presentation\/room-(idle|video)\/([^/]+)\/([^/]+)\/([1-9][0-9]{0,15})\/([^/]+)(?:\/([^/]+))?$/.exec(url.pathname);
    if(!parts||url.search||url.hash||parts[1]==='idle'&&parts[6]||parts[1]==='video'&&!parts[6])fail();
    const resolved=await resolve({operatorSlug:parts[2],roomId:parts[3],packageRevision:Number(parts[4]),dealerId:parts[5]});
    if(parts[1]==='idle'?!resolved.record:!resolved.records.some(row=>row.id===parts[6]))return unavailable();
    url.pathname=url.pathname.replace('/api/presentation/room-'+parts[1]+'/','/api/presentation/registered-'+parts[1]+'/');
    // A room-video URL names an immutable package revision, its dealer and a media id: the record it resolves to (and
    // its sha256, the ETag the reader verified the served bytes against) can never change, so the browser may keep the
    // file (frozen-dealer-presentation.mjs, private-media-revalidation.mjs). room-idle names no media id and revalidates.
    return frozen.response(new Request(url,{method:request.method,headers:request.headers,signal:request.signal}),{immutable:parts[1]==='video'});
  }
  async function layerResponse(request=activeRequest) {
    const url=new URL(request.url),parts=/^\/api\/presentation\/room-layers\/([^/]+)\/([^/]+)\/([1-9][0-9]{0,15})\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(url.pathname);
    if(!parts||url.search||url.hash||!['GET','HEAD'].includes(request.method)
      ||parts[1]!==context.operatorSlug||parts[2]!==context.roomId||Number(parts[3])!==context.packageRevision)fail();
    const resolved=await resolve(context),presentation=readPackagePresentation(saved.package);
    const asset=presentation.assets.find(row=>row.id===parts[4]&&laneMaterialIds(resolved.lane).includes(row.id));
    if(!asset)fail();
    if(availability&&!availability.assets.some(row=>row.id===asset.id))return unavailable();
    const {pathname,sha256,size,contentType}=validateLayerAsset(asset);
    signal?.throwIfAborted();
    const response=await fetchPrivate({provider:'vercel-blob',pathname,sha256,size,contentType},request);
    return revalidatePrivateMedia(response,request,sha256);
  }
  // Exactly the clips (response) and layers (layerResponse) this active config serves, with the same filters, for
  // a short read grant (shared-room-presentation-access.mjs). Storage identities only; no URL or caller input.
  async function grantable() {
    const resolved=await resolve(context),lane=laneMaterialIds(resolved.lane);
    const identity=({id,pathname,sha256,size,contentType})=>({id,pathname,sha256,size,contentType});
    const media=resolved.schemaVersion===3?resolved.records.filter(row=>row.classification?.dealerId===context.dealerId).map(identity):[];
    const assets=readPackagePresentation(saved.package).assets
      .filter(asset=>lane.includes(asset.id)&&(!availability||availability.assets.some(row=>row.id===asset.id)))
      .map(asset=>identity({...validateLayerAsset(asset),id:asset.id}));
    return {context:{...context},media,assets};
  }
  return Object.freeze({resolve,configuration,selection,publicVideo:(resolved,id)=>videoForRoom(frozen.publicVideo(resolved,id)),response,layerResponse,grantable});
}
