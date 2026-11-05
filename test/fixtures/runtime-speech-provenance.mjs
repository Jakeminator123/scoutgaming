import {createHash} from 'node:crypto';
import {createMovingSpeechSourceSet} from '../../services/game/speech/moving/moving-speech-bank.mjs';
import workerRelease from '../../services/moving-gpu-worker/release.json' with {type:'json'};

export function boundSpeechFixture(){
 const environment='speech_test',workspaceId='bank-owner',sessionId='a'.repeat(32),id='22222222-2222-4222-8222-222222222222';
 const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
 const profile={schemaVersion:2,state:'enabled',voice:{provider:'elevenlabs',voiceId:'test',modelId:'test'},reference:{kind:'motion-video',videoId:id,sha256:'c'.repeat(64),offsetMs:0}};
 const sourceSet=createMovingSpeechSourceSet({dealerId:'nora',clips:[{videoId:id,sha256:'c'.repeat(64),bytes:32,fps:24,frameCount:2,width:1080,height:1920}],rest:{videoId:id,frame:0}});
 const prefix='croupier/media/dealers/nora/runtime/moving-bank/33333333-3333-4333-8333-333333333333/';
 const object=(sha256,size,extension,contentType)=>({provider:'vercel-blob',pathname:prefix+sha256+'.'+extension,sha256,size,contentType});
 const archive=object('d'.repeat(64),64,'bin','application/octet-stream');
 const receipt={status:'prepared',dealerId:'nora',workerAvatar:'nora',sourceSetSha256:sourceSet.sourceSetSha256,clips:1,poolFrames:2,visualApproval:false,
  files:Object.fromEntries(['pool.mp4','takes.json','sources.json','prep/meta.json','prep/latents.pt','prep/masks.npz','prep/bias.npz'].map(file=>[file,'e'.repeat(64)])),
  avatarSha256:archive.sha256,inputReceiptSha256:'f'.repeat(64)};
 const receiptBytes=Buffer.from(JSON.stringify(receipt)),receiptRecord=object(hash(receiptBytes),receiptBytes.length,'json','application/json');
 const manifest={schemaVersion:1,sourceSet,archive,receipt:receiptRecord},manifestBytes=Buffer.from(JSON.stringify(manifest));
 const manifestRecord=object(hash(manifestBytes),manifestBytes.length,'json','application/json');
 const binding={schemaVersion:1,releaseSha256:workerRelease.releaseSha256,dealerId:'nora',workerAvatar:'nora',profileRevision:hash(JSON.stringify(profile)),
  sourceSetSha256:sourceSet.sourceSetSha256,avatarSha256:archive.sha256,bankReceiptSha256:receiptRecord.sha256,sessionId,attemptId:'test-attempt',nonce:'1'.repeat(64)};
 const reference={id,revision:'media-proof',sha256:'c'.repeat(64),pathname:`croupier/media/dealers/nora/review/uploads/${id}/${'c'.repeat(64)}.mp4`};
 const record={id,sha256:reference.sha256,pathname:reference.pathname,size:32,contentType:'video/mp4',classification:{dealerId:'nora',kind:'action',archived:false}};
 const session={environment_id:environment,session_id:sessionId,endpoint_id:'test-endpoint',worker_id:'croupier-'+sessionId,holder_id:'test-holder',lease_resource:'stream-session',lease_fence:1,state:'reserved',job_id:null,created_at_ms:1,cancel_requested_at_ms:null,terminal_status:null,terminal_reason:null,released_at_ms:null};
 const request={environment_id:environment,request_key:'2'.repeat(64),owner_hash:'3'.repeat(64),request_id:'test-request',fingerprint:'4'.repeat(64),capability:'stream',state:'reserved',lease_resource:'stream-session',holder_id:'test-holder',lease_fence:1,created_at_ms:1,updated_at_ms:1};
 const bound={environment_id:environment,workspace_id:workspaceId,session_id:sessionId,request_key:request.request_key,project_revision:'studio-proof',binding,media_references:[reference],budget_id:'test-budget',budget_limit_micro_usd:100,reserved_micro_usd:10,created_at_ms:1};
 const media={environment_id:environment,workspace_id:workspaceId,id,revision:reference.revision,record};
 const project={revision:bound.project_revision,dealers:[{id:'nora',speechProfile:profile}]};
 const profileRow={environment_id:environment,workspace_id:workspaceId,session_id:sessionId,project_revision:bound.project_revision,value:project};
 const bytes=new Map([[manifestRecord.pathname,manifestBytes],[receiptRecord.pathname,receiptBytes]]),reads=[];
 const options={boundSpeechBanks:[{environment,sessionId,manifest:manifestRecord}],readSpeechBankObject:async object=>{reads.push(object.pathname);return bytes.get(object.pathname);}};
 return {session,request,bound,media,profileRow,manifest,manifestRecord,receipt,options,reads,bytes};
}

export function addBoundSpeech(h,fixture=boundSpeechFixture()){
 Object.assign(h.options,fixture.options);
 h.source['speech-sessions']=[{session:fixture.session,bound:fixture.bound,request:fixture.request}];
 h.source['speech-profiles']=[fixture.profileRow];h.source.media=[fixture.media];
 h.source['speech-environments']=[{environment_id:fixture.session.environment_id}];
 return fixture;
}
