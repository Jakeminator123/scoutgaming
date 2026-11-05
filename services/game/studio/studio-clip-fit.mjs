// Klippassning for Admin: POST /api/studio-clip-fit measures one registered blackjack clip against its dealer's
// base loop with the engine's ffmpeg and answers with the fit and the facts behind it. The same Studio
// administrator session as the preview transport authorizes the call; the Vercel ingress forwards it. Nothing is
// written here: Admin saves the returned fit through its own classify write (CAS on the clip's revision), so a
// stale tab or a changed file can never persist a measurement for other bytes.
import {ownDealerIdle} from '../../../packages/presentation/runtime/registered-idle.mjs';
import {registeredDealerIds} from '../../../packages/presentation/contracts/dealer-identity.mjs';
import {clipFitEligible} from '../../../packages/presentation/contracts/clip-fit-status.mjs';
import {dealerFitFrame} from '../../../packages/presentation/contracts/clip-fit-measure.mjs';
import {canonicalStudioJson, validateStudioScope} from '../../../packages/studio-registry/server/document-contract.mjs';

export const STUDIO_CLIP_FIT_PATH='/api/studio-clip-fit';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const fail=(code,statusCode=400)=>{throw Object.assign(Error(code),{code,statusCode});};
const json=(status,body)=>Response.json(body,{status,headers});
const same=(a,b)=>canonicalStudioJson(a)===canonicalStudioJson(b);
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,SHA256=/^[a-f0-9]{64}$/,REVISION=/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/;

async function readBody(request) {
  if(request.headers.get('content-type')?.split(';')[0]!=='application/json')fail('studio_clip_fit_json_required',415);
  let size=0,raw='';const decoder=new TextDecoder('utf-8',{fatal:true});
  try {for await(const chunk of request.body??[]){size+=chunk.byteLength;if(size>4096)fail('studio_clip_fit_request_too_large',413);raw+=decoder.decode(chunk,{stream:true});}raw+=decoder.decode();}
  catch(error){if(error.code)throw error;fail('studio_clip_fit_invalid_json');}
  let body;try{body=JSON.parse(raw);}catch{fail('studio_clip_fit_invalid_json');}
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(',')!=='expectedRevision,id,sha256'
    ||!UUID.test(body.id??'')||!SHA256.test(body.sha256??'')||!REVISION.test(body.expectedRevision??''))fail('studio_clip_fit_invalid_request');
  return body;
}
/** The snapshot's media rows as the inventory the registered-idle resolver reads. */
export function clipFitInventory(mediaRows) {
  return {families:[],videos:mediaRows.filter(row=>!row.deletion&&!row.classification?.archived).map(row=>({id:row.id,dealer:row.classification.dealerId,sha256:row.sha256,bytes:row.size,
    available:true,integrity:'verified',eventId:row.classification.eventId,playbackType:'once',fileName:row.classification.label,classification:row.classification}))};
}

/**
 * The dealer's action clips that end in VILA and so can lend a REDO segment its frame, nearest first: the same
 * slot, then the same event, then the rest of the dealer's clips. At most twelve; the measurer fetches each only
 * when a REDO segment still lacks a donor.
 */
export function clipFitSiblings(mediaRows,record) {
  const own=record.classification;
  const rank=row=>row.classification.eventId===own.eventId&&row.classification.situation===own.situation?0:row.classification.eventId===own.eventId?1:2;
  return mediaRows.filter(row=>row.id!==record.id&&!row.deletion&&!row.retainedBank&&row.contentType==='video/mp4'&&row.mediaTiming?.video
      &&row.classification.dealerId===own.dealerId&&row.classification.kind==='action'&&!row.classification.archived&&!row.classification.familyId
      &&row.classification.endPose==='VILA'&&clipFitEligible(row.classification))
    .sort((a,b)=>rank(a)-rank(b)||a.id.localeCompare(b.id)).slice(0,12);
}

export function createStudioClipFit({authorize,scope,repository,measurer,origin}={}) {
  scope=validateStudioScope(scope);
  if(typeof authorize!=='function'||!same(repository?.scope,scope)||typeof repository?.readPresentationSnapshot!=='function'
    ||typeof measurer?.measure!=='function')throw Error('Invalid Studio clip fit configuration');
  const checkedOrigin=new URL(origin);
  if(checkedOrigin.origin!==origin||checkedOrigin.username||checkedOrigin.password
    ||!(checkedOrigin.protocol==='https:'||checkedOrigin.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(checkedOrigin.hostname)))throw Error('Invalid Studio clip fit origin');
  async function handle(request) {
    const url=new URL(request.url);
    if(url.pathname!==STUDIO_CLIP_FIT_PATH)return null;
    try {
      if(url.origin!==origin||request.headers.get('sec-fetch-site')==='cross-site')fail('studio_clip_fit_forbidden',403);
      if(request.method!=='POST')fail('studio_clip_fit_method_not_allowed',405);
      if(url.search)fail('studio_clip_fit_invalid_request');
      if(request.headers.get('origin')!==origin)fail('studio_clip_fit_origin_rejected',403);
      const actor=await authorize(request);
      if(!['admin','superadmin'].includes(actor?.role)||!actor.user||!same(actor.scope,scope))fail('studio_clip_fit_forbidden',403);
      const body=await readBody(request);
      const snapshot=await repository.readPresentationSnapshot();
      if(!same(snapshot.scope,scope))fail('studio_clip_fit_forbidden',403);
      const project=snapshot.projectDocument?.value;if(!project)fail('studio_clip_fit_snapshot_unavailable',503);
      const record=snapshot.mediaRows.find(row=>row.id===body.id);
      if(!record)fail('studio_clip_fit_media_missing',404);
      if(record.revision!==body.expectedRevision||record.sha256!==body.sha256)fail('studio_clip_fit_conflict',409);
      if(record.deletion||record.classification.archived)fail('studio_clip_fit_media_archived',409);
      if(record.retainedBank||record.classification.familyId)fail('studio_clip_fit_retained_media',409);
      const dealerId=record.classification.dealerId;
      if(!registeredDealerIds(project).has(dealerId))fail('studio_clip_fit_dealer_unknown',404);
      if(!clipFitEligible(record.classification))fail('studio_clip_fit_not_applicable',422);
      if(record.contentType!=='video/mp4')fail('studio_clip_fit_unsupported',422);
      if(!record.mediaTiming?.video)fail('studio_clip_fit_timing_required',422);
      const base=ownDealerIdle(project,clipFitInventory(snapshot.mediaRows),dealerId);
      if(!base)fail('studio_clip_fit_reference_missing',422);
      const reference=snapshot.mediaRows.find(row=>row.id===base.id);
      if(!reference||reference.sha256!==base.sha256)fail('studio_clip_fit_reference_missing',422);
      const isReference=reference.id===record.id;
      if(!isReference&&reference.contentType!=='video/mp4')fail('studio_clip_fit_unsupported',422);
      // The dealer's frame comes from the base loop's own saved fit. Measuring the base loop itself keeps that
      // frame (its fit is the frame), so every other clip's saved fit stays consistent with it.
      const frame=dealerFitFrame(reference.classification.sourceFit);
      const siblings=clipFitSiblings(snapshot.mediaRows,record);
      const {reference:measure,...measured}=await measurer.measure({record,reference,frame,isReference,siblings,signal:request.signal});
      if(request.signal.aborted)fail('studio_clip_fit_cancelled',408);
      return json(200,{media:{id:record.id,sha256:record.sha256,revision:record.revision,dealerId},
        reference:{id:reference.id,sha256:reference.sha256,isReference,hasFit:Boolean(reference.classification.sourceFit),measure},
        frame,siblings:siblings.map(row=>row.id),...measured});
    } catch(error) {
      const status=[400,401,403,404,405,408,409,413,415,422,503].includes(error.statusCode)?error.statusCode:503;
      const code=/^(?:studio|clip_fit)_[a-z0-9_]{1,100}$/.test(error.code??'')?error.code:'studio_clip_fit_unavailable';
      return json(status,{error:code,...(typeof error.detail==='string'?{detail:error.detail.slice(0,400)}:{})});
    }
  }
  return Object.freeze({handle});
}
