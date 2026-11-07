import * as savedGameDocumentContract from '../../../../packages/studio-registry/server/document-contract.mjs';

import test from 'node:test';
import assert from 'node:assert/strict';
import {combinedPool} from '../fixtures/lifecycle-pool.mjs';
import {cloudPresentationFixture} from '../fixtures/cloud-presentation.mjs';
import {addDealer,createSeedProject,defaultPresentationLane} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {layerAssetPath} from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import {dealerArchiveCompositionIds,readDealerArchiveImpact,applyDealerArchiveImpact,withoutPresentationLanes} from '../../lib/dealers/dealer-archive-impact.mjs';
import {createStudioRepository} from '../../../../packages/studio-registry/server/document-repository.mjs';
import {createOperatorStore} from '../../../../packages/operators/server/operator-store.mjs';
import {readPackagePresentation,withPackagePresentation,encodePresentationPackage} from '../../../../packages/presentation/server/presentation-package.mjs';
import {EXTENDED_PRESENTATION_FORMAT} from '../../../../packages/presentation/server/presentation-storage.mjs';
import {mergeFrozenDealerPlayback} from '../../../../packages/presentation/contracts/frozen-dealer-playback.mjs';
import {nativeRoomMaterialFixture} from '../../../../test/fixtures/native-room-game-material.mjs';
import {readOperatorLifecycle} from '../../../../packages/operators/server/operator-lifecycle.mjs';
import { createSavedGamePolicy } from '../../../../packages/presentation/server/saved-game-policy.mjs';
import {resolveNativeRoomGameMaterial} from '../../../../packages/presentation/server/native-room-game-material.mjs';
import {changeDealerLifecycle} from '../../lib/dealers/dealer-lifecycle.mjs';
import {fixture as sqlFixture} from '../fixtures/standard-appearance.mjs';
import {createStudioDealerApi} from '../../lib/studio-dealer-api.mjs';
import {createNativePresentationMutationTransaction} from '../../lib/studio-native-runtime.mjs';
import {wrapNativePresentationRepository} from '../../lib/presentation-runtime-readiness.mjs';
import {presentationCapabilitiesForVersion,PRESENTATION_CAPABILITY_VERSION_HEADER} from '../../../../packages/presentation/capability-contract.mjs';
import {roomGameLockKeys} from '../../../../packages/presentation/server/room-game-publication.mjs';
import {createPostgresTableStore} from '../../../../services/game/games/blackjack/table/postgres-store.mjs';
import {activeMaterialPins} from '../../lib/material-active-rounds.mjs';

const { validateStudioGameAdministration } = createSavedGamePolicy({ documentContract: savedGameDocumentContract });

const scope={environment:'dealer-archive-impact',workspaceId:'isolated'};
const lane=(dealerId)=>({...defaultPresentationLane(dealerId),id:dealerId+'-room',label:dealerId+' scene'});
const adapter=dealer=>({schemaVersion:1,id:'room-lane-'+dealer,label:dealer,renderer:'portrait-video',dealer,mediaCollection:dealer+'-presentation'});
const room=dealer=>({schemaVersion:2,id:dealer+'-table',name:dealer+' table',operatorId:'north',presentationLaneId:dealer+'-room',gameLaneId:'room-lane-'+dealer,state:'live'});
async function fixture({labelCollision=false,measuredBank=false,illustration=null}={}){
  const pool=combinedPool(scope,{extendedPresentationReady:measuredBank}),repository=createStudioRepository({pool,scope});
  const keptDealer=measuredBank?'dragan':'linnea';
  const cloud=cloudPresentationFixture({lanes:[lane('paow'),{...lane(keptDealer),...(labelCollision?{label:'paow'}:{}),...(illustration?{illustration:illustration.id}:{})}],...(illustration?{assets:[illustration]}:{})});
  if(measuredBank){
    const bank=nativeRoomMaterialFixture({capture:false,allSpeechSlots:true});
    cloud.project.lines=[...cloud.project.lines.filter(row=>row.dealerId!==keptDealer),...bank.project.lines];
    const registeredDealers=cloud.presentation.registeredDealers.map(row=>row.id===keptDealer?bank.presentation.registeredDealers[0]:row);
    const playback=mergeFrozenDealerPlayback(cloud.presentation,bank.presentation,{registeredDealers,preservedDealerIds:['paow']});
    cloud.presentation={...cloud.presentation,registeredDealers,playback};
    cloud.mediaRows=[...cloud.mediaRows.filter(row=>row.classification.dealerId!==keptDealer),...bank.records.map(row=>({...row,revision:'fixture-media-1'}))];
  }
  const project=await repository.initializeDocument('project',{value:cloud.project,actor:'fixture'});
  await repository.initializeDocument('administration',{value:{rooms:[],gameLanes:[adapter('paow'),adapter(keptDealer)],gameLane:'room-lane-paow'},actor:'fixture'});
  for(const {revision,...record} of cloud.mediaRows)pool.setMedia(record,revision);
  const stored=work=>repository.transaction(()=>repository.withTransactionClient(async client=>work(await createOperatorStore({sql:client,scope,transaction:fn=>repository.withTransactionClient(fn)}))));
  await stored(store=>store.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:null,lanes:['paow-room',keptDealer+'-room'],games:['blackjack'],tables:['paow-table',keptDealer+'-table'],rooms:[room('paow'),room(keptDealer)],branding:withPackagePresentation({dealer:'paow',roomOverrides:{'paow-table':{dealer:'paow'},[keptDealer+'-table']:{dealer:keptDealer}}},cloud.presentation,{allowExtended:measuredBank})}));
  const unrelated=withoutPresentationLanes(cloud.presentation,['paow-room']);
  await stored(store=>store.publishPackage({actor:'fixture',operatorId:'other',expectedRevision:null,lanes:[keptDealer+'-room'],games:['blackjack'],tables:[],branding:withPackagePresentation(labelCollision?{label:'paow'}:{},unrelated,{allowExtended:measuredBank})}));
  const input={repository,dealerId:'paow',expectedRevision:project.revision};
  return {pool,repository,cloud,project,stored,input,read:()=>readDealerArchiveImpact(input),pack:id=>stored(store=>store.getCurrentPackage(id))};
}


const change=(f,impact)=>changeDealerLifecycle({...f.input,body:{dealerId:f.input.dealerId,expectedRevision:f.input.expectedRevision,archived:true,impactToken:impact.token},mutationTransaction:work=>work(),stillAuthorized:async()=>'Admin'});

test('a new empty dealer can be checked and retired without administration or an active-round registry',async()=>{
 for(const action of ['archive','retire']){
  const pool=combinedPool(scope),raw=createStudioRepository({pool,scope});
  const repository={...raw,withTransactionClient:work=>raw.withTransactionClient(client=>work({...client,query:(sql,...args)=>{
   if(sql.includes('studio:material-persisted-rooms'))throw new savedGameDocumentContract.StudioStorageError('studio_material_pin_coverage_incomplete',503);
   return client.query(sql,...args);
  }}))};
  const saved=await repository.initializeDocument('project',{value:addDealer(createSeedProject(),'empty','Empty'),actor:'fixture'});
  await assert.rejects(activeMaterialPins({repository,entries:[],dealerId:'empty'}),{code:'studio_material_pin_coverage_incomplete'});
  const origin='https://empty.invalid',api=createStudioDealerApi({repository,mutationTransaction:work=>work(),
   videoRegistry:async()=>({videos:[],families:[],summary:{readable:true,snapshotReadable:true}}),
   authorize:async()=>({user:'Admin',role:'admin',scope}),
   config:{scope,apiBase:'/api/admin',unifiedUi:true,allowedOrigins:[origin],publicHosts:['empty.invalid']}});
  const request=(path,body)=>api.handle(new Request(origin+'/api/dealers/'+path,{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify(body)}));
  const body={dealerId:'empty',expectedRevision:saved.revision,...(action==='retire'?{replacementDealerId:null}:{})},before=pool.snapshot();
  const check=await request(action+'-check',body);assert.equal(check.status,200,await check.clone().text());
  assert.deepEqual(pool.snapshot(),before);const {impact}=await check.json();
  const result=await request(action,{...body,...(action==='retire'?{discardRestore:false}:{archived:true}),impactToken:impact.token});assert.equal(result.status,200,await result.clone().text());
  assert.equal((await repository.readDocument('project')).value.dealers.some(row=>row.id==='empty'),false);
  assert.equal(await repository.readDocument('administration'),null);
  assert.ok(!pool.trace.some(row=>/material-(persisted|round)/.test(row.marker)));
 }
});

test('archive plan is read-only and names current consumers without requiring their release',async()=>{
 const f=await fixture(),before=f.pool.snapshot(),plan=await f.read();
 assert.deepEqual(f.pool.snapshot(),before);assert.match(plan.impact.token,/^[a-f0-9]{64}$/);
 assert.deepEqual(plan.impact.rooms,[{id:'paow-table',name:'paow table',operatorId:'north'}]);
 assert.deepEqual(plan.packageChanges,[]);assert.deepEqual(plan.administration,plan.administrationDocument.value);
});

test('dealer archive removes live choices and clips while keeping rooms, packages, history and the other dealer',async()=>{
 const f=await fixture({measuredBank:true}),before=f.pool.snapshot(),admin=await f.repository.readDocument('administration'),plan=await f.read();
 const other=(await f.repository.listMedia()).filter(row=>row.classification.dealerId==='dragan');
 const project=await change(f,plan.impact);
 assert.ok(!project.dealers.some(row=>row.id==='paow'));assert.ok(project.dealerTrash.some(row=>row.dealer.id==='paow'));
 assert.ok((await f.repository.listMedia()).filter(row=>row.classification.dealerId==='paow').every(row=>row.classification.archived));
 assert.deepEqual(await f.repository.readDocument('administration'),admin);
 assert.deepEqual(f.pool.snapshot().packages,before.packages);
 assert.deepEqual((await f.repository.listMedia()).filter(row=>row.classification.dealerId==='dragan'),other);
});

test('archive rechecks project, administration, media and publication revisions before its first write',async()=>{
 for(const changed of ['project','administration','media','package']){
  const f=await fixture(),plan=await f.read();
  if(changed==='package')await f.stored(async store=>{const pack=await store.getCurrentPackage('north');await store.publishPackage({...pack,actor:'fixture',expectedRevision:pack.revision});});
  else if(changed==='media'){const row=(await f.repository.listMedia())[0];await f.repository.classifyMedia(row.id,{sha256:row.sha256,expectedRevision:row.revision,metadata:{...row.classification,label:'new label'},actor:'fixture'});}
  else{const doc=await f.repository.readDocument(changed);await f.repository.saveDocument(changed,{value:doc.value,expectedRevision:doc.revision,actor:'fixture'});}
  const before=f.pool.snapshot();await assert.rejects(change(f,plan.impact),{code:'studio_conflict'});assert.deepEqual(f.pool.snapshot(),before);
 }
});

test('archive has atomic rollback and exactly one winning concurrent confirmation',async()=>{
 const f=await fixture(),plan=await f.read(),before=f.pool.snapshot();
 f.pool.fail('audit');await assert.rejects(change(f,plan.impact));assert.deepEqual(f.pool.snapshot(),before);
 const results=await Promise.allSettled([change(f,plan.impact),change(f,plan.impact)]);
 assert.deepEqual(results.map(row=>row.status).sort(),['fulfilled','rejected']);
 assert.equal(results.find(row=>row.status==='rejected').reason.code,'studio_conflict');
});

test('real persisted window keeps its game config and room access after dealer withdrawal; foreign admins still cannot delete',async t=>{
 const f=await sqlFixture(t,'table',{differentDealer:true}),origin='https://archive.invalid';
 let actor={user:'synthetic-admin',role:'admin',scope:f.scope};
 const api=createStudioDealerApi({repository:f.raw,config:{scope:f.scope,apiBase:'/api/admin',unifiedUi:true,allowedOrigins:[origin],publicHosts:['archive.invalid']},
  authorize:async()=>actor,videoRegistry:async()=>({videos:[]}),mutationTransaction:work=>work()});
 const post=async(path,body)=>{const response=await api.handle(new Request(origin+'/api/dealers/'+path,{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify(body)}));return {status:response.status,body:await response.json()};};
 const body={dealerId:'dragan',expectedRevision:(await f.raw.readDocument('project')).revision},before=await f.snapshot(),old=await f.oldContext();
 for(const next of [{...actor,role:'player'},{...actor,scope:{...f.scope,workspaceId:'foreign'}}]){const previous=actor;actor=next;assert.equal((await post('archive-check',body)).status,403);actor=previous;}
 const check=await post('archive-check',body);assert.equal(check.status,200,JSON.stringify(check.body));
 const result=await post('archive',{...body,archived:true,impactToken:check.body.impact.token});assert.equal(result.status,200,JSON.stringify(result.body));
 const after=await f.snapshot(),current=await f.oldContext();
 assert.deepEqual(after.packages,before.packages);assert.deepEqual(after.configs,before.configs);assert.deepEqual(after.pins,before.pins);
 assert.deepEqual(current.config,old.config);assert.equal(current.availability.dealerAvailable,false);assert.deepEqual(current.availability.media,[]);
});
