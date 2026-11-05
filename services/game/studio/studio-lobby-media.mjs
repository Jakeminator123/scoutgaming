// Lobbymedia for Admin: POST /api/studio-lobby-media derives one dealer's lobby still and silent lobby loop from the
// dealer's registered base loop with the engine's ffmpeg and answers with the files (base64) and the facts behind
// them. The same Studio administrator session as the preview transport authorizes the call; the Vercel ingress
// forwards it. Nothing is written here: Admin stores the files as `portrait` materials and binds them on the
// dealer with CAS on the project revision, so a stale tab or a changed base loop can never persist pictures of
// other bytes. Deriving is no visual approval.
import {createHash} from 'node:crypto';
import {ownDealerIdle} from '../../../packages/presentation/runtime/registered-idle.mjs';
import {registeredDealerIds} from '../../../packages/presentation/contracts/dealer-identity.mjs';
import {canonicalStudioJson, validateStudioScope} from '../../../packages/studio-registry/server/document-contract.mjs';
import {clipFitInventory} from './studio-clip-fit.mjs';

export const STUDIO_LOBBY_MEDIA_PATH='/api/studio-lobby-media';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const fail=(code,statusCode=400)=>{throw Object.assign(Error(code),{code,statusCode});};
const json=(status,body)=>Response.json(body,{status,headers});
const same=(a,b)=>canonicalStudioJson(a)===canonicalStudioJson(b);
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,SHA256=/^[a-f0-9]{64}$/,REVISION=/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/;

async function readBody(request) {
  if(request.headers.get('content-type')?.split(';')[0]!=='application/json')fail('studio_lobby_media_json_required',415);
  let size=0,raw='';const decoder=new TextDecoder('utf-8',{fatal:true});
  try {for await(const chunk of request.body??[]){size+=chunk.byteLength;if(size>4096)fail('studio_lobby_media_request_too_large',413);raw+=decoder.decode(chunk,{stream:true});}raw+=decoder.decode();}
  catch(error){if(String(error.code).startsWith('studio_lobby_media_'))throw error;fail('studio_lobby_media_invalid_json');}
  let body;try{body=JSON.parse(raw);}catch{fail('studio_lobby_media_invalid_json');}
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(',')!=='expectedRevision,id,sha256'
    ||!UUID.test(body.id??'')||!SHA256.test(body.sha256??'')||!REVISION.test(body.expectedRevision??''))fail('studio_lobby_media_invalid_request');
  return body;
}
/** One derived file as Admin receives it: bytes as base64 with the facts Admin verifies after its own inspection. */
function file(part) {
  if(!part)return null;
  const {bytes,...facts}=part;
  return {...facts,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),data:Buffer.from(bytes).toString('base64')};
}

export function createStudioLobbyMedia({authorize,scope,repository,deriver,origin}={}) {
  scope=validateStudioScope(scope);
  if(typeof authorize!=='function'||!same(repository?.scope,scope)||typeof repository?.readPresentationSnapshot!=='function'
    ||typeof deriver?.derive!=='function')throw Error('Invalid Studio lobby media configuration');
  const checkedOrigin=new URL(origin);
  if(checkedOrigin.origin!==origin||checkedOrigin.username||checkedOrigin.password
    ||!(checkedOrigin.protocol==='https:'||checkedOrigin.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(checkedOrigin.hostname)))throw Error('Invalid Studio lobby media origin');
  async function handle(request) {
    const url=new URL(request.url);
    if(url.pathname!==STUDIO_LOBBY_MEDIA_PATH)return null;
    try {
      if(url.origin!==origin||request.headers.get('sec-fetch-site')==='cross-site')fail('studio_lobby_media_forbidden',403);
      if(request.method!=='POST')fail('studio_lobby_media_method_not_allowed',405);
      if(url.search)fail('studio_lobby_media_invalid_request');
      if(request.headers.get('origin')!==origin)fail('studio_lobby_media_origin_rejected',403);
      const actor=await authorize(request);
      if(!['admin','superadmin'].includes(actor?.role)||!actor.user||!same(actor.scope,scope))fail('studio_lobby_media_forbidden',403);
      const body=await readBody(request);
      const snapshot=await repository.readPresentationSnapshot();
      if(!same(snapshot.scope,scope))fail('studio_lobby_media_forbidden',403);
      const project=snapshot.projectDocument?.value;if(!project)fail('studio_lobby_media_snapshot_unavailable',503);
      const record=snapshot.mediaRows.find(row=>row.id===body.id);
      if(!record)fail('studio_lobby_media_media_missing',404);
      if(record.revision!==body.expectedRevision||record.sha256!==body.sha256)fail('studio_lobby_media_conflict',409);
      if(record.deletion||record.classification.archived)fail('studio_lobby_media_media_archived',409);
      const dealerId=record.classification.dealerId;
      if(!registeredDealerIds(project).has(dealerId))fail('studio_lobby_media_dealer_unknown',404);
      // Only the dealer's saved base loop (Grundloop) is the lobby's source: the lobby shows the dealer as the table does.
      const base=ownDealerIdle(project,clipFitInventory(snapshot.mediaRows),dealerId);
      if(!base||base.id!==record.id||base.sha256!==record.sha256)fail('studio_lobby_media_not_base',422);
      if(record.contentType!=='video/mp4')fail('studio_lobby_media_unsupported',422);
      const derived=await deriver.derive({record,signal:request.signal});
      if(request.signal.aborted)fail('studio_lobby_media_cancelled',408);
      return json(200,{media:{id:record.id,sha256:record.sha256,revision:record.revision,dealerId},source:{id:record.id,sha256:record.sha256},
        still:file(derived.still),loop:file(derived.loop),crop:derived.crop,measure:derived.measure,warnings:derived.warnings??[]});
    } catch(error) {
      const status=[400,401,403,404,405,408,409,413,415,422,503].includes(error.statusCode)?error.statusCode:503;
      const code=/^(?:studio|lobby_media)_[a-z0-9_]{1,100}$/.test(error.code??'')?error.code:'studio_lobby_media_unavailable';
      return json(status,{error:code,...(typeof error.detail==='string'?{detail:error.detail.slice(0,400)}:{})});
    }
  }
  return Object.freeze({handle});
}
