import {filmBankOwnDealers,filmedProfileOrStandard,registeredFilmedProfile,registeredFilmedProfileById} from './registry.mjs';
import {validateFilmedDealProfile} from '../filmed-profile.mjs';

// A dealer's own filmed profile (Admin › Dealers › Landningar), saved compactly
// in dealers[].filmedProfile and frozen with the package row and room material.
// 'copy': geometry, tracks and take timing come from a code profile; only the
// clip binding (sha256) is the dealer's own. 'measured': own geometry, no tracks
// (the card shows at landing). Tracks are never stored in Studio. Code profiles
// (dragan) are seeds and never get a studio profile. Browser-safe.
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const exact=(value,required,optional=[])=>object(value)&&required.every(key=>Object.hasOwn(value,key))
  &&Object.keys(value).every(key=>required.includes(key)||optional.includes(key));
const fail=()=>{throw Object.assign(new Error('studio_filmed_profile_invalid'),{code:'studio_filmed_profile_invalid',statusCode:422});};
const TAKE_KEY=/^(?:[1-7]|dealer|hole|flip):(?:base|i|u|iu|v|iv)$/,POSES=['VILA','REDO'];
// Measured landings share Kevin's portrait plane; the card is a card, not the frame.
export const STUDIO_MEASURED_PLANE=Object.freeze({width:1080,height:1920,fps:24});
export const STUDIO_MEASURED_CARD_MAX=Object.freeze({width:216,height:320});
/** A copy may bind a longer clip than the code take (dealer-fabriken's -iu takes:
 * 68-81 frames against Kevin's 60, frames 0-59 identical). The take's window
 * (offsetFrames + tracked frames, every timed frame) ends at or before take.frames
 * (validateFilmedDealProfile), so any clip at least that long holds it; at most
 * twice as long. Returns the clip's frame count, or null when it does not fit. */
export function copyTakeFrames(take,frameCount) {
  return Number.isInteger(frameCount)&&Number.isInteger(take?.frames)&&frameCount>=take.frames&&frameCount<=take.frames*2?frameCount:null;
}

/** An appended return uses the base/i footage, not the separately filmed v/iv
 * take. Only that same-target, same-entry-pose derivation is supported. Timing
 * and tracks stay registered data; this is provenance, never visual approval. */
export function copiedFilmedTake(base,key,sourceTakeKey) {
  const destination=base?.takes.find(take=>take.key===key);
  if(!destination)return null;
  if(sourceTakeKey===undefined)return destination;
  const variant=destination.variant==='v'?'base':destination.variant==='iv'?'i':null;
  if(variant===null||sourceTakeKey!==`${destination.target}:${variant}`)return null;
  const source=base.takes.find(take=>take.key===sourceTakeKey);
  if(!source||source.startPose!==destination.startPose||source.endPose!=='REDO'||destination.endPose!=='VILA')return null;
  return {...source,key:destination.key,variant:destination.variant,endPose:destination.endPose};
}

function expand(value,dealerId) {
  const source={studio:{dealerId,kind:value.kind,...(value.kind==='copy'?{base:value.base}:{})}};
  const repositoryPath=key=>`studio/${dealerId}/${key}`;
  if(value.kind==='copy') {
    const base=registeredFilmedProfileById(value.base);
    return validateFilmedDealProfile({...base,id:value.id,source,takes:base.takes.filter(take=>Object.hasOwn(value.takes,take.key))
      .map(take=>{
        const binding=value.takes[take.key],sourceTake=copiedFilmedTake(base,take.key,binding.sourceTakeKey);
        return {...sourceTake,sha256:binding.sha256,repositoryPath:repositoryPath(take.key),frames:binding.frames??sourceTake.frames};
      })});
  }
  return validateFilmedDealProfile({version:1,id:value.id,game:'blackjack',source,plane:{...value.plane},card:{...value.card},
    positions:structuredClone(value.positions),tracks:{},timingEvidence:'studio-measured',
    takes:Object.entries(value.takes).map(([key,take])=>{
      const [target,name]=key.split(':'),variant=name==='base'?'':name,contact=take.contactFrame??take.landFrame;
      return {key,target,variant,track:target+(variant.endsWith('v')?'v':''),sha256:take.sha256,repositoryPath:repositoryPath(key),
        frames:take.frames,offsetFrames:0,startPose:take.startPose,endPose:take.endPose,firstFaceFrame:contact,contactFrame:contact,
        landFrame:take.landFrame,clearFrame:take.clearFrame??take.landFrame};
    })});
}
function checked(value,dealerId) {
  if(!object(value)||value.schemaVersion!==1||typeof dealerId!=='string'||registeredFilmedProfile(dealerId)
    ||typeof value.id!=='string'||value.id.length>100||!/^studio-[a-z0-9-]+-[a-f0-9]{8}$/.test(value.id)||!value.id.startsWith(`studio-${dealerId}-`)) fail();
  const takes=object(value.takes)?Object.entries(value.takes):[];
  if(value.kind==='copy') {
    const base=exact(value,['schemaVersion','id','kind','base','takes'])&&registeredFilmedProfileById(value.base);
    // A copy binds the dealer's own clips: never the bank's own (Kevin's) media. The exception is a dealer the
    // register names as the bank's own (registry.mjs ownDealerIds): her clips are the bank's film, so she binds a
    // take's own bytes to that same take, as they are (no frames, no sourceTakeKey), and nothing else of the bank's.
    const own=new Map(base?base.takes.map(row=>[row.sha256,row.key]):[]),ownDealer=Boolean(base)&&filmBankOwnDealers(base.id).includes(dealerId);
    const foreign=(key,take)=>own.has(take.sha256)&&!(ownDealer&&own.get(take.sha256)===key&&exact(take,['sha256']));
    if(!base||!takes.length||takes.some(([key,take])=>{
      const row=copiedFilmedTake(base,key,take?.sourceTakeKey);
      return !row||!exact(take,['sha256'],['frames','sourceTakeKey'])||foreign(key,take)
        ||Object.hasOwn(take,'sourceTakeKey')&&(!Object.hasOwn(take,'frames')||take.frames<=row.frames)
        ||Object.hasOwn(take,'frames')&&(take.frames===row.frames||copyTakeFrames(row,take.frames)===null);
    })) fail();
  } else if(value.kind==='measured') {
    if(!exact(value,['schemaVersion','id','kind','plane','card','positions','takes','measuredAt'])||!takes.length||takes.length>128
      ||!exact(value.plane,['width','height','fps'])||Object.keys(STUDIO_MEASURED_PLANE).some(key=>value.plane[key]!==STUDIO_MEASURED_PLANE[key])
      ||!exact(value.card,['width','height'])||Object.keys(STUDIO_MEASURED_CARD_MAX).some(key=>!Number.isFinite(value.card[key])||value.card[key]<=0||value.card[key]>STUDIO_MEASURED_CARD_MAX[key])
      ||typeof value.measuredAt!=='string'||!Number.isFinite(Date.parse(value.measuredAt))||new Date(value.measuredAt).toISOString()!==value.measuredAt
      ||takes.some(([key,take])=>!TAKE_KEY.test(key)||!exact(take,['sha256','frames','startPose','endPose','landFrame'],['contactFrame','clearFrame'])
        ||!POSES.includes(take.startPose)||!POSES.includes(take.endPose))) fail();
  } else fail();
  if(takes.some(([,take])=>typeof take.sha256!=='string'||!/^[a-f0-9]{64}$/.test(take.sha256))) fail();
  try { return expand(value,dealerId); } catch { return fail(); }
}
/** The compact profile, unchanged, or a 422 studio_filmed_profile_invalid. */
export function validateStudioFilmedProfile(value,{dealerId}={}) {
  checked(value,dealerId);
  return structuredClone(value);
}
/** The full version-1 profile the engine and player read. */
export function expandStudioFilmedProfile(value,{dealerId}={}) {
  return checked(value,dealerId);
}
/** One optional style belongs to one real player-deal clip. Its independent
 * measured profile never derives another pose or copies a standard's timing. */
export function studioFilmedVariant(variant,{dealerId,eventId,baselineVariantId}={}) {
  if(!variant||!Object.hasOwn(variant,'filmedProfile'))return null;
  if(variant.id===baselineVariantId||!/^deal\.player\.(left|centre|right)$/.test(eventId??'')
    ||typeof variant.videoGenerationId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(variant.videoGenerationId)
    ||variant.filmedProfile?.kind!=='measured')fail();
  const measured=Object.values(variant.filmedProfile.takes??{});
  if(measured.length!==1||!Number.isInteger(measured[0]?.contactFrame)||!Number.isInteger(measured[0]?.clearFrame))fail();
  const profile=checked(variant.filmedProfile,dealerId),take=profile.takes[0];
  if(profile.takes.length!==1||!/^[1-7]$/.test(take.target)||take.frames>profile.plane.fps*60||take.clearFrame>=take.frames-1)fail();
  const box=Number(take.target)-1;
  if(eventId!==`deal.player.${box<2?'left':box<5?'centre':'right'}`)fail();
  return {profile,take};
}
/** Save/publication consumers pass a current, scoped media record. Container
 * measurement and audio handover are checked by the native material producer. */
export function assertStudioFilmedVariantMedia(variant,context,video) {
  const result=studioFilmedVariant(variant,context);if(!result)return;
  const {take}=result,metadata=video?.classification;
  if(video?.id!==variant.videoGenerationId||video.sha256!==take.sha256||video.deletion||metadata?.archived
    ||metadata?.dealerId!==context.dealerId||metadata.kind!=='action'||metadata.eventId!==context.eventId
    ||metadata.situation!==`box${Number(take.target)-1}`||metadata.startPose!==take.startPose||metadata.endPose!==take.endPose
    ||metadata.game==='roulette'||metadata.mediaType)fail();
}
/** A frozen package row (or saved project dealer) first, the code profile as seed and fallback. */
export function filmedProfileFor(dealerId,{registeredDealers,project}={}) {
  const row=(registeredDealers??project?.dealers??[]).find(item=>item?.id===dealerId);
  return row&&Object.hasOwn(row,'filmedProfile')?expandStudioFilmedProfile(row.filmedProfile,{dealerId}):registeredFilmedProfile(dealerId);
}
/** The dealer's film bank (a registered profile id, registry.mjs): a code dealer's own profile, the
 * base of a studio copy, the inherited reserve (PAOW) for a dealer without a profile (filmedProfileOrStandard). A measured
 * studio profile has its own landings and no bank; an invalid one has none either. */
export function filmBankFor(dealerId,{registeredDealers,project}={}) {
  const row=(registeredDealers??project?.dealers??[]).find(item=>item?.id===dealerId);
  if(row&&Object.hasOwn(row,'filmedProfile')) {
    try { const value=validateStudioFilmedProfile(row.filmedProfile,{dealerId});return value.kind==='copy'?value.base:null; } catch { return null; }
  }
  return filmedProfileOrStandard(dealerId)?.id??null;
}
/** True when the dealer has no landings of its own and silently gets the inherited reserve (PAOW,
 * filmedProfileOrStandard): no saved studio profile and no code profile. Admin names it on the dealer's page;
 * /snabb always saves a profile, so a new dealer never lands here. */
export function inheritsStandardLandings(dealerId,{registeredDealers,project}={}) {
  const row=(registeredDealers??project?.dealers??[]).find(item=>item?.id===dealerId);
  return typeof dealerId==='string'&&!(row&&Object.hasOwn(row,'filmedProfile'))&&!registeredFilmedProfile(dealerId)
    &&filmedProfileOrStandard(dealerId)?.inherited!==undefined;
}
/** The landings Admin draws with for a dealer (AI table and chair): the saved studio profile when there is one (a copy
 * or measured), else the code profile or the inherited reserve, as the game reads them. An invalid saved profile has none. */
export function dealerLandingsProfile(dealerId,{registeredDealers,project}={}) {
  const row=(registeredDealers??project?.dealers??[]).find(item=>item?.id===dealerId);
  if(row&&Object.hasOwn(row,'filmedProfile')) { try { return expandStudioFilmedProfile(row.filmedProfile,{dealerId}); } catch { return null; } }
  return filmedProfileOrStandard(dealerId);
}
