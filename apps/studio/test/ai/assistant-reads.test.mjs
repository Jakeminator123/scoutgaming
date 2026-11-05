import {assistantWrite} from '../../lib/assistant/context.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readAssistantData,assistantNavigation,validateAssistantRead,assistantReadAllowed} from '../../lib/assistant/reads.mjs';
import {prepareAssistantAction,executeAssistantAction} from '../../lib/assistant/actions.mjs';
import {createEmptyProject,addDealer} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {dealerPersonaProfileView} from '../../../../packages/presentation/contracts/dealer-chat-persona.mjs';
const origin='https://studio.example.invalid',scope={environment:'test',workspaceId:'robot-test'},actor={accountId:'1',user:'admin-test',role:'admin',scope};
const config={scope,apiBase:'/studio/api/admin',authBase:'/studio/api/auth',allowedOrigins:[origin,'https://lab.example.invalid'],publicHosts:['studio.example.invalid','lab.example.invalid']};
const req=()=>new Request(origin+'/studio/api/assistant',{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body:'{}'});
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
function fixture(){
 const state={project:createEmptyProject(),media:{id,revision:'media-r1',sha256:'a'.repeat(64),pathname:'private/path.mp4',size:500,contentType:'video/mp4',classification:{dealerId:'astrid',label:'First clip',notes:'test',archived:false}},references:[],mutations:0};
 const runtime={config,authorize:async()=>actor,repository:{readDocument:async()=>({revision:'project-r1',value:structuredClone(state.project)}),getMedia:async()=>structuredClone(state.media),findMediaReferences:async()=>({references:state.references}),listMedia:async()=>[structuredClone(state.media)]},videoRegistry:async()=>({videos:[]})};
 return {state,runtime};
}
test('registry reading searches stored metadata but excludes storage paths, keys and hidden columns',async()=>{
 const h=fixture();h.state.media.apiKey='SECRET';h.state.media.signedUrl='SECRET';h.state.media.classification.secret='SECRET';
 const result=await readAssistantData(h.runtime,req(),{source:'media',query:'first',offset:0});
 assert.equal(result.items[0].label,'First clip');assert.equal(result.total,1);assert.equal(result.complete,true);assert.ok(!JSON.stringify(result).includes('SECRET'));assert.ok(!JSON.stringify(result).includes('private/path'));
});
test('query pagination preserves total and explicit continuation',async()=>{
 const h=fixture();h.runtime.repository.listMedia=async()=>Array.from({length:85},(_,i)=>({...h.state.media,id:String(i).padStart(3,'0')}));
 const page=await readAssistantData(h.runtime,req(),{source:'media',query:'',offset:40});
 assert.equal(page.items.length,40);assert.equal(page.total,85);assert.equal(page.nextOffset,80);assert.equal(page.items[0].id,'040');
});
test('dealer reads report saved speech state for active and archived dealers',async()=>{
 const h=fixture();h.state.project.dealers=[{id:'active',label:'Active',speechProfile:{state:'enabled'}},{id:'draft',label:'Draft',speechProfile:{state:'preparation'}}];
 h.state.project.dealerTrash=[{dealer:{id:'archived',label:'Archived',speechProfile:{state:'preparation'}}}];
 const page=await readAssistantData(h.runtime,req(),{source:'dealers',query:'',offset:0});
 assert.deepEqual(page.items.map(({id,archived,speechEnabled})=>({id,archived,speechEnabled})),[{id:'active',archived:false,speechEnabled:true},{id:'archived',archived:true,speechEnabled:false},{id:'draft',archived:false,speechEnabled:false}]);
});
test('navigation only builds known same-site routes and readers reject endpoint or SQL injection',()=>{
 assert.deepEqual(assistantNavigation({page:'import',targetId:'dragge'}),{href:'/admin/clips?panel=intake&dealer=dragge',label:'Lägg till klipp'});
 for(const value of [{page:'https://evil.invalid',targetId:null},{page:'import',targetId:'a&token=secret'},{page:'__proto__',targetId:null}])assert.throws(()=>assistantNavigation(value));
 for(const value of [{source:'sql',query:'SELECT *',offset:0},{source:'media',query:'',offset:-1},{source:'media',query:'',offset:0,url:'/secrets'}])assert.throws(()=>validateAssistantRead(value));
});
test('dealer creation prepares a revision-bound empty dealer and rejects duplicate IDs',async()=>{
 const h=fixture(),proposal={action:'dealer.create',targetId:'dragge',value:'Dragge'};
 const prepared=await prepareAssistantAction(h.runtime,req(),proposal);
 assert.equal(prepared.plan.body.expectedRevision,'project-r1');assert.equal(h.state.project.dealers.length,0);
 assert.equal(prepared.plan.body.project.dealers[0].id,'dragge');assert.ok(prepared.plan.body.project.lines.every(line=>line.variants.every(v=>v.videoGenerationId===null)));
 assert.ok(prepared.review.question.includes('skapa'));h.state.project=prepared.plan.body.project;
 await assert.rejects(prepareAssistantAction(h.runtime,req(),proposal),{code:'assistant_invalid_dealer'});
});
test('clip rename binds exact prior metadata and bytes while preserving placement',async()=>{
 const h=fixture(),prepared=await prepareAssistantAction(h.runtime,req(),{action:'media.rename',targetId:id,value:'New name'});
 assert.equal(prepared.plan.path,'/videos/classify');assert.equal(prepared.plan.body.previous.label,'First clip');assert.equal(prepared.plan.body.metadata.label,'New name');assert.equal(prepared.plan.body.metadata.dealerId,'astrid');assert.equal(prepared.plan.body.sha256,h.state.media.sha256);assert.equal(h.state.media.classification.label,'First clip');
});
test('archive preserves bytes, blocks active references and refuses immutable bank clips',async()=>{
 const h=fixture(),proposal={action:'media.archive',targetId:id,value:null};
 const prepared=await prepareAssistantAction(h.runtime,req(),proposal);assert.equal(prepared.plan.path,'/videos/archive');assert.equal(prepared.plan.body.archived,true);assert.equal(prepared.review.permanent,false);
 h.state.references=[{historical:false}];await assert.rejects(prepareAssistantAction(h.runtime,req(),proposal),{code:'assistant_media_in_use'});
 h.state.references=[];h.state.media.retainedBank=true;await assert.rejects(prepareAssistantAction(h.runtime,req(),proposal),{code:'assistant_target_unavailable'});
});
test('permanent clip deletion requires native eligibility and keeps byte identity through purge',async()=>{
 for(const changed of [false,true]){
 const h=fixture();let purged=false;h.state.media.classification.archived=true;
 h.runtime.mediaDeletion={check:async()=>({allowed:true}),remove:async(_body,{stillAuthorized})=>{await stillAuthorized();h.state.media.revision='tombstone';if(changed)h.state.media.sha256='b'.repeat(64);await stillAuthorized();purged=true;}};
 const prepared=await prepareAssistantAction(h.runtime,req(),{action:'media.delete',targetId:id,value:null});assert.equal(prepared.review.confirmation,'RADERA '+id);
 if(changed)await assert.rejects(executeAssistantAction(h.runtime,req(),prepared));else await executeAssistantAction(h.runtime,req(),prepared);assert.equal(purged,!changed);
 h.runtime.mediaDeletion.check=async()=>({allowed:false});await assert.rejects(prepareAssistantAction(h.runtime,req(),{action:'media.delete',targetId:id,value:null}),{code:'assistant_delete_blocked'});
 }
});

test('frozen family clips cannot offer a rename that the original writer will reject',async()=>{
 const h=fixture();h.state.media.classification.familyId='frozen-family';
 await assert.rejects(prepareAssistantAction(h.runtime,req(),{action:'media.rename',targetId:id,value:'Ny'}),{code:'assistant_media_immutable'});
});

test('successful native mutations do not fail after saving a large project receipt',async()=>{
 const result=await assistantWrite(Response.json({project:'x'.repeat(150000)}));assert.deepEqual(result,{completed:true});
 await assert.rejects(assistantWrite(Response.json({error:'conflict'},{status:409})),{code:'assistant_dependency_unavailable'});
});

// Klippkartan för Adminroboten: one dealer with a grundloop, two vila clips, two
// givklipp for plats 4 and a variant a rule may choose.
const uuid=n=>`${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const timing=(id,frames,fps=24)=>({schemaVersion:1,mediaId:id,sha256:'c'.repeat(64),size:900,recordedSpeechIdentitySha256:null,
  video:{trackId:1,frameCount:frames,fps,firstPtsUs:0,lastPtsUs:Math.round((frames-1)*1e6/fps),endUs:Math.ceil(frames*1e6/fps)},audio:[],endUs:Math.ceil(frames*1e6/fps),audioTailUs:0});
const clip=(id,classification,frames)=>({id,revision:'m-'+id,sha256:'d'.repeat(64),pathname:'private/dealers/linnea/'+id+'.mp4',size:900,contentType:'video/mp4',
  classification:{dealerId:'linnea',role:'standard',notes:'',archived:false,...classification},...(frames?{mediaTiming:timing(id,frames)}:{})});
function clipFixture(){
  const h=fixture(),[base,smile,glance,deal,quick,archived]=[1,2,3,4,5,6].map(uuid);
  const project=addDealer(createEmptyProject(),'linnea','Linnea');
  const centre=project.lines.find(line=>line.dealerId==='linnea'&&line.eventId==='deal.player.centre'),assetId=centre.variants[0].assetId;
  centre.variants.push({id:'linnea.deal.player.centre.slot.box3',label:'Plats 4',priority:0,triggerIds:[],assetId,videoGenerationId:deal},
    {id:'linnea.deal.player.centre.variant1',label:'Snabb giv',priority:10,triggerIds:[],assetId,videoGenerationId:quick,selection:{rules:true,model:false,random:false}});
  project.dealerIdlePolicies=[{dealerId:'linnea',policy:{schemaVersion:1,familyId:'linnea/idle.ready/ready',base:[{videoId:base,weight:100,durationMs:4000}],
    variants:[{videoId:smile,durationMs:3000,use:'openclaw',automatic:null,description:'Varmt leende vid en vänlig hälsning.'},{videoId:glance,durationMs:2000,use:'rotation',automatic:null}],
    rotation:{clips:[{videoId:base,phase:'any',from:'rest',to:'rest',weight:60,head:false,calm:true},{videoId:smile,phase:'any',from:'rest',to:'rest',weight:20,head:false,calm:true},
      {videoId:glance,phase:'any',from:'rest',to:'rest',weight:20,head:true,calm:false}]}}}];
  project.clipLabels={[smile]:'Ler mot spelaren'};
  h.state.project=project;
  const media=[clip(base,{eventId:'idle.ready',situation:'',kind:'idle',label:'Andas'},96),clip(smile,{eventId:'idle.ready',situation:'',kind:'idle',role:'variant',label:'ler.mp4'},72),
    clip(glance,{eventId:'idle.ready',situation:'',kind:'idle',role:'variant',label:'Blick åt höger'},48),
    clip(deal,{eventId:'deal.player.centre',situation:'box3',kind:'action',label:'pos4',startPose:'REDO',endPose:'REDO'},39),
    clip(quick,{eventId:'deal.player.centre',situation:'box3',kind:'action',label:'pos4 kort',startPose:'REDO',endPose:'REDO'},30),
    clip(archived,{eventId:'deal.player.centre',situation:'box3',kind:'action',label:'Gammal',archived:true},20),
    clip(uuid(7),{dealerId:'dragan',eventId:'idle.ready',situation:'',kind:'idle',label:'Annan dealer'},50)];
  h.runtime.repository.listMedia=async()=>structuredClone(media);
  return {h,ids:{base,smile,glance,deal,quick,archived}};
}
test('clip map read uses Admin words and stored facts, never storage paths or hashes',async()=>{
  const {h,ids}=clipFixture(),read=await readAssistantData(h.runtime,req(),{source:'clips',query:'',offset:0});
  assert.equal(read.total,5,'archived clips and unregistered dealers are not part of the clip map');
  const row=id=>read.items.find(item=>item.id===id);
  assert.deepEqual({name:row(ids.smile).name,slotName:row(ids.smile).slotName,groupName:row(ids.smile).groupName,description:row(ids.smile).description},
    {name:'Ler mot spelaren',slotName:'Basloop och beteendeklipp',groupName:'Vila',description:'Varmt leende vid en vänlig hälsning.'});
  assert.deepEqual(row(ids.base).tags,['grundloop','standard','lugn','längst']);assert.equal(row(ids.base).durationMs,4000);assert.equal(row(ids.base).frames,96);
  assert.deepEqual(row(ids.smile).tags,['variant','lugn','openclaw']);assert.equal(row(ids.smile).rule.use,'openclaw');
  assert.deepEqual(row(ids.glance).tags,['variant','huvudrörelse','kortast']);
  assert.deepEqual({slot:row(ids.deal).slot,slotName:row(ids.deal).slotName,standard:row(ids.deal).standard,variantId:row(ids.deal).variantId,pose:row(ids.deal).pose},
    {slot:'deal.player.centre/box3',slotName:'Plats 4',standard:true,variantId:'linnea.deal.player.centre.slot.box3',pose:{start:'REDO',end:'REDO',template:false}});
  assert.deepEqual(row(ids.quick).choice,{rules:true,openclaw:false,random:false});assert.deepEqual(row(ids.quick).tags,['variant','regel','kortast']);
  assert.equal(row(ids.deal).fit.state,'missing');assert.equal(row(ids.deal).use,'Standard i utkastet');
  const text=JSON.stringify(read);for(const secret of ['private/dealers','d'.repeat(64),'c'.repeat(64)])assert.ok(!text.includes(secret),secret);
});
test('a description maps to existing variants and words that explain nothing are reported',async()=>{
  const {h,ids}=clipFixture(),read=query=>readAssistantData(h.runtime,req(),{source:'clips',query,offset:0});
  const calm=await read('lugn');assert.deepEqual(calm.items.map(row=>row.id).sort(),[ids.base,ids.smile].sort());assert.deepEqual(calm.items[0].matched,[{term:'lugn',by:'tag',value:'lugn'}]);
  const happy=await read('glad');assert.deepEqual(happy.items.map(row=>row.id),[ids.smile]);assert.equal(happy.items[0].matched[0].by,'text');
  const quick=await read('Linnea, snabb giv');assert.deepEqual(quick.direction,{terms:['snabb','giv'],unmatched:[],dealerIds:['linnea']});
  assert.equal(quick.items[0].id,ids.quick);assert.equal(quick.items[0].matched.length,2);assert.ok(quick.items.every(row=>row.dealerId==='linnea'));
  const none=await read('regnbåge');assert.equal(none.total,0);assert.deepEqual(none.direction.unmatched,['regnbåge']);assert.match(none.notice,/Inget klipp förklaras av: regnbåge/);
  const exact=await read(ids.deal);assert.deepEqual(exact.items.map(row=>row.id),[ids.deal]);
});
test('dealer reads carry the saved Personlighet or the standard proposal',async()=>{
  const h=fixture();h.state.project=addDealer(addDealer(createEmptyProject(),'paow','Paow'),'nora','Nora');
  const saved=dealerPersonaProfileView({id:'paow'}).profile;h.state.project.dealers.find(row=>row.id==='paow').personaProfile={...saved,persona:'Lugn och varm.',replyStyle:{maxSentences:1,maxCharacters:120}};
  const page=await readAssistantData(h.runtime,req(),{source:'dealers',query:'',offset:0});
  assert.deepEqual(page.items.find(row=>row.id==='paow').persona,{source:'saved',language:saved.language,persona:'Lugn och varm.',presentationStyle:'',replyStyle:{maxSentences:1,maxCharacters:120}});
  assert.equal(page.items.find(row=>row.id==='nora').persona.source,'automatic','a dealer without a saved or registered persona reads as the automatic one');
});
test('the OpenClaw mode may read only the clip map and dealers',()=>{
  for(const source of ['dealers','clips'])assert.equal(assistantReadAllowed('openclaw',{source,query:'',offset:0}),true);
  for(const source of ['media','companies','rooms','materials','compositions'])assert.equal(assistantReadAllowed('openclaw',{source,query:'',offset:0}),false,source);
  assert.equal(assistantReadAllowed('help',{source:'clips',query:'',offset:0}),false);assert.equal(assistantReadAllowed('admin',{source:'media',query:'',offset:0}),true);
});
