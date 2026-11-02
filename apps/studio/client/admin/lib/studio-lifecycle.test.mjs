import test from 'node:test';
import assert from 'node:assert/strict';
import { addDealer, createEmptyProject, defaultPresentationLane } from '../../../../../packages/presentation/contracts/studio-model.mjs';
import { createLifecycleClient, lifecycleBank, lifecycleClipReferences, lifecycleFingerprint, clipLifecycleBlocker } from './studio-lifecycle.mjs';
import {createRetainedStudioMedia,RETAINED_BANK_VARIANTS} from '../../../../../packages/studio-registry/server/document-contract.mjs';
const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';
const sha256 = 'a'.repeat(64), token = 'b'.repeat(64);
const retirementImpact = (patch = {}) => ({ dealerId:'paow-v2',token,mediaCount:1,rooms:[],operators:[],compositions:[],restoreRooms:[],drafts:[],replacements:[],replacementRequired:false,blockers:[],retainedWindows:0,physicalDeletion:false,...patch });
const retiredProject = () => ({...createEmptyProject(),revision:'studio.project.retired',dealerTrash:[{schemaVersion:2,dealer:{id:'paow-v2',label:'PAOW'},lines:addDealer(createEmptyProject(),'paow-v2','PAOW').lines,compositions:[],idlePolicy:null,activeMediaIds:[],archivedAt:'2026-11-02T12:00:00.000Z'}]});

test('retirement checks and applies an explicit null replacement with exact revision and retained media', async () => {
  const f=fixture(),calls=[],impact=retirementImpact(),project=retiredProject();
  const client=createLifecycleClient({fetchImpl:async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return Response.json(url.endsWith('retire-check')?{impact}:{project,inventory:f.inventory,impact});}});
  const checked=await client.checkDealerRetirement(f.project,'paow-v2');
  const result=await client.retireDealer(f.project,'paow-v2',null,checked,false);
  assert.deepEqual(calls,[{url:'/studio/api/dealers/retire-check',body:{dealerId:'paow-v2',expectedRevision:f.project.revision,replacementDealerId:null}},
    {url:'/studio/api/dealers/retire',body:{dealerId:'paow-v2',expectedRevision:f.project.revision,replacementDealerId:null,impactToken:token,discardRestore:false}}]);
  assert.deepEqual(result.inventory,f.inventory,'media records remain available');
  await assert.rejects(client.retireDealer(f.project,'paow-v2',null,checked,false),/studio_invalid_request/,'a review cannot replay its write');
  assert.equal(calls.length,2);
});

test('retirement binds the reviewed choice and revision and requires restore acknowledgement', async () => {
  const f=fixture(),calls=[],room={id:'room-a',name:'Bord A',operatorId:'operator-a'};
  const impact=retirementImpact({rooms:[room],restoreRooms:[{...room,id:'restore-a'}],replacementRequired:true,replacements:[{id:'paow-alternate',label:'PAOW',compatible:true,blockers:[]},{id:'paow-other',label:'PAOW',compatible:true,blockers:[]}]});
  const client=createLifecycleClient({fetchImpl:async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return Response.json(url.endsWith('retire-check')?{impact}:{project:retiredProject(),inventory:f.inventory,impact});}});
  const checked=await client.checkDealerRetirement(f.project,'paow-v2','paow-alternate');
  await assert.rejects(client.retireDealer(f.project,'paow-v2','paow-other',checked,true),/studio_invalid_request/);
  await assert.rejects(client.retireDealer({...f.project,revision:'studio.project.new'},'paow-v2','paow-alternate',checked,true),/studio_invalid_request/);
  await assert.rejects(client.retireDealer(f.project,'paow-v2','paow-alternate',checked,false),/studio_dealer_retirement_restore_confirmation/);
  await assert.rejects(client.retireDealer(f.project,'paow-v2','paow-alternate',checked,true,()=>false),/studio_conflict/);
  assert.equal(calls.length,1,'invalid choices and stale confirmations submit no mutation');
  await client.retireDealer(f.project,'paow-v2','paow-alternate',checked,true);
  assert.equal(calls[1].body.replacementDealerId,'paow-alternate');assert.equal(calls[1].body.discardRestore,true);
});

test('malformed retirement checks and server blockers never authorize a write', async () => {
  const f=fixture();
  for(const patch of [{dealerId:'other'},{physicalDeletion:true},{retainedWindows:-1},{restoreRooms:null},{replacementRequired:true},{replacements:[{id:'other',label:'Other',compatible:true,blockers:['incompatible']}]}]){
    let calls=0;const client=createLifecycleClient({fetchImpl:async()=>{calls++;return Response.json({impact:retirementImpact(patch)});}});
    await assert.rejects(client.checkDealerRetirement(f.project,'paow-v2'),/studio_lifecycle_response_invalid/);assert.equal(calls,1);
  }
  let calls=0;const client=createLifecycleClient({fetchImpl:async()=>{calls++;return Response.json({impact:retirementImpact({retainedWindows:1,blockers:['studio_dealer_retirement_active_window']})});}});
  const checked=await client.checkDealerRetirement(f.project,'paow-v2');
  await assert.rejects(client.retireDealer(f.project,'paow-v2',null,checked,false),/studio_dealer_retirement_active_window/);assert.equal(calls,1);
});

test('lost retirement response consumes the confirmation and never retries', async () => {
  const f=fixture();let calls=0;
  const client=createLifecycleClient({fetchImpl:async url=>{calls++;if(url.endsWith('retire-check'))return Response.json({impact:retirementImpact()});throw Error('connection lost');}});
  const checked=await client.checkDealerRetirement(f.project,'paow-v2');
  await assert.rejects(client.retireDealer(f.project,'paow-v2',null,checked,false),/connection lost/);
  await assert.rejects(client.retireDealer(f.project,'paow-v2',null,checked,false),/studio_invalid_request/);
  assert.equal(calls,2);
});

test('retirement refuses an unconfirmed success response', async () => {
  const f=fixture();
  for(const response of [{project:f.project,inventory:f.inventory,impact:retirementImpact()},
    {project:retiredProject(),inventory:f.inventory,impact:retirementImpact({physicalDeletion:true})},
    {project:{...createEmptyProject(),revision:'studio.project.retired'},inventory:f.inventory,impact:retirementImpact()}]){
    const client=createLifecycleClient({fetchImpl:async url=>Response.json(url.endsWith('retire-check')?{impact:retirementImpact()}:response)});
    const checked=await client.checkDealerRetirement(f.project,'paow-v2');
    await assert.rejects(client.retireDealer(f.project,'paow-v2',null,checked,false),/studio_lifecycle_response_invalid/);
  }
});
function fixture() {
  const project = addDealer(createEmptyProject(), 'paow-v2', 'PAOW');
  const video = { id: a, label: 'POW3 is a label', sha256, revision: 'studio.clip.1', available: true, integrity: 'verified',
    classification: { label: 'POW3 is a label', dealerId: 'paow-v2', eventId: 'idle.ready', kind: 'idle', role: 'standard', situation: '', notes: '' } };
  const inventory = { videos: [video] };
  const catalog = { source: 'registered', administration: { dealers: [{ id: 'paow-v2', name: 'PAOW', archived: false }], rooms: [], operators: [] } };
  return { project, video, inventory, catalog };
}
test('registry ownership never manufactures POW3 or aliases paow-v2 from labels', () => {
  const f = fixture();
  f.inventory.videos.push({ ...f.video, id: b, label: 'PAOW', classification: { ...f.video.classification, dealerId: 'other' } });
  assert.equal(lifecycleBank(f.project, f.inventory, f.catalog, 'pow3'), null);
  assert.equal(lifecycleBank(f.project, f.inventory, f.catalog, 'paow'), null);
  assert.deepEqual(lifecycleBank(f.project, f.inventory, f.catalog, 'paow-v2').videos.map(row => row.id), [a]);
  assert.equal(lifecycleBank(f.project, f.inventory, { ...f.catalog, source: 'demo' }, 'paow-v2'), null);
});
test('exact usage includes another dealer, loops, policy and composition; same text in a label is harmless', () => {
  const f = fixture(), line = f.project.lines.find(row => row.dealerId === 'paow-v2');
  line.label = a;
  assert.deepEqual(lifecycleClipReferences(f.project, a), []);
  line.variants[0].videoGenerationId = a;
  f.project.dealerIdlePolicies = [{ dealerId: 'other', policy: { base: [{ videoId: a }], variants: [] } }];
  f.project.mediaPolicy = [{ familyId: 'unrelated-family', variants: [{ videoId: a }] }];
  const lane = defaultPresentationLane('paow-v2'); lane.idle = { variants: [a] }; f.project.lanes = [lane];
  assert.deepEqual(lifecycleClipReferences(f.project, a).map(row => row.kind), ['line', 'idle', 'family', 'composition']);
  assert.equal(clipLifecycleBlocker(f.project, f.video, 'paow-v2', 'archive'), 'studio_media_in_use');
});
test('batch preflight preserves every file if any selected clip belongs elsewhere or is protected', async () => {
  for (const patch of [{ classification: { ...fixture().video.classification, dealerId: 'other' } }, { deletion: {state:'pending'} }, { bindingScope: 'shared-local' }, { revision: undefined }, { sha256: undefined }]) {
    const f = fixture(); f.inventory.videos.push({ ...f.video, id: b, ...patch });
    let calls = 0;
    const client = createLifecycleClient({ fetchImpl: async () => { calls++; return Response.json({}); } });
    await assert.rejects(client.archiveClips({ ...f, dealerId: 'paow-v2', ids: [a, b], archived: true }));
    assert.equal(calls, 0);
    assert.equal(f.video.classification.archived, undefined);
  }
});

test('registered retained media uses exact client archive, restore and delete requests without changing original metadata',async()=>{
  const project=addDealer(createEmptyProject(),'astrid','Astrid');
  const record=createRetainedStudioMedia(RETAINED_BANK_VARIANTS[0].id);
  const video={...record,retainedBank:true,revision:'studio.retained.1',bindingScope:'shared-local'},inventory={videos:[video]},calls=[];
  const client=createLifecycleClient({fetchImpl:async(url,init)=>{
    const body=JSON.parse(init.body);calls.push({url,body});
    if(url.endsWith('/archive'))return Response.json({videos:[{...video,classification:{...video.classification,archived:body.archived}}]});
    if(url.endsWith('/delete-check'))return Response.json({allowed:true});
    return Response.json({project,inventory:{videos:[]}});
  }});
  for(const archived of [true,false,true]){
    assert.deepEqual(await client.archiveClips({project,inventory,dealerId:'astrid',ids:[video.id],archived}),[video.id]);
    assert.deepEqual(calls.at(-1).body,{id:record.id,sha256:record.sha256,previous:video.classification,archived});
    video.classification={...record.classification,archived};
  }
  assert.equal((await client.checkClipDeletion(project,inventory,'astrid',video.id)).allowed,true);
  await client.deleteClip(project,inventory,'astrid',video.id);
  for(const call of calls.slice(-2))assert.deepEqual(call.body,{id:record.id,sha256:record.sha256,expectedRevision:video.revision});
});
test('duplicate media IDs and a speech reference fail closed before archive requests', async () => {
  const f = fixture(); let calls = 0;
  const client = createLifecycleClient({ fetchImpl: async () => { calls++; return Response.json({}); } });
  f.inventory.videos.push(structuredClone(f.video));
  await assert.rejects(client.archiveClips({ ...f, dealerId: 'paow-v2', ids: [a], archived: true }), /studio_media_snapshot_incomplete/);
  f.inventory.videos.pop();
  f.project.dealers[0].speechProfile = { reference: { videoId: a } };
  assert.equal(lifecycleClipReferences(f.project, a)[0].kind, 'speech');
  await assert.rejects(client.archiveClips({ ...f, dealerId: 'paow-v2', ids: [a], archived: true }), /studio_media_in_use/);
  assert.equal(calls, 0);
});
test('archive sends exact previous metadata and hash; partial batch stops without repeating a write', async () => {
  const f = fixture(); f.inventory.videos.push({ ...f.video, id: b });
  const calls = [];
  const client = createLifecycleClient({ fetchImpl: async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), init });
    if (calls.length === 2) return Response.json({ code: 'studio_media_published' }, { status: 409 });
    return Response.json({ videos: [{ ...f.video, classification: { ...f.video.classification, archived: true } }] });
  } });
  await assert.rejects(client.archiveClips({ ...f, dealerId: 'paow-v2', ids: [a, b], archived: true }), error => {
    assert.deepEqual(error.completed, [a]); return error.code === 'studio_media_published';
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, '/studio/api/videos/archive');
  assert.deepEqual(calls[0].body, { id: a, sha256, previous: f.video.classification, archived: true });
  assert.equal(calls[0].init.redirect, 'error'); assert.equal(calls[0].init.credentials, 'same-origin');
});
test('changed selection/hash/revision invalidates review and stale actions make no request', async () => {
  const f = fixture(), before = lifecycleFingerprint(f.project, f.inventory, 'paow-v2', [a]);
  f.video.revision = 'studio.clip.2';
  assert.notEqual(lifecycleFingerprint(f.project, f.inventory, 'paow-v2', [a]), before);
  f.video.classification.archived = true;
  let calls = 0;
  const client = createLifecycleClient({ fetchImpl: async () => { calls++; return Response.json({}); } });
  await assert.rejects(client.archiveClips({ ...f, dealerId: 'paow-v2', ids: [a], archived: false, stillCurrent: () => false }), /studio_conflict/);
  await assert.rejects(client.deleteClip(f.project, f.inventory, 'paow-v2', a, () => false), /studio_conflict/);
  assert.equal(calls, 0);
});
test('permanent clip deletion sends the exact id, hash and revision to delete-check and delete', async () => {
  const f = fixture(); f.video.classification.archived = true;
  const calls = [];
  const client = createLifecycleClient({ fetchImpl: async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    if (url.endsWith('/videos/delete-check')) return Response.json({ allowed: true });
    return Response.json({ project: f.project, inventory: { videos: [{ ...f.video, deletion: { state: 'deleted' } }] } });
  } });
  assert.equal((await client.checkClipDeletion(f.project, f.inventory, 'paow-v2', a)).allowed, true);
  await client.deleteClip(f.project, f.inventory, 'paow-v2', a);
  assert.deepEqual(calls.map(call => call.url), ['/studio/api/videos/delete-check', '/studio/api/videos/delete']);
  for (const call of calls) assert.deepEqual(call.body, { id: a, sha256, expectedRevision: 'studio.clip.1' });
});
test('archived dealer must be restored before individual media; archive drafts protect permanent deletion', () => {
  const f = fixture(), dealer = f.project.dealers.pop();
  f.video.classification.archived = true;
  f.project.dealerTrash = [{ dealer, lines: [{ label: 'Archived speech', dealerId: dealer.id, variants: [{ label: 'Exact take', videoGenerationId: a }] }] }];
  assert.equal(clipLifecycleBlocker(f.project, f.video, dealer.id, 'restore'), 'studio_dealer_not_registered');
  assert.equal(clipLifecycleBlocker(f.project, f.video, dealer.id, 'delete'), 'studio_media_in_use');
});
test('dealer cascade requires a valid matching impact token; malformed checks authorize no action', async () => {
  const f = fixture(); let calls = 0;
  const client = createLifecycleClient({ fetchImpl: async () => { calls++; return Response.json({ impact: { token, dealerId: 'other', mediaCount: 1, speechEnabled: false, compositions: [], rooms: [], operators: [] } }); } });
  await assert.rejects(client.checkDealerArchive(f.project, 'paow-v2'), /studio_lifecycle_response_invalid/);
  await assert.rejects(client.dealerLifecycle(f.project, 'paow-v2', true, { token: 'bad', dealerId: 'paow-v2' }), /studio_invalid_request/);
  assert.equal(calls, 1);
  f.video.classification.archived = true;
  await assert.rejects(client.checkClipDeletion(f.project, f.inventory, 'paow-v2', a), /studio_lifecycle_response_invalid/);
});
test('unconfirmed response stays uncertain and is not counted as a completed clip', async () => {
  const f = fixture(); let calls = 0;
  const client = createLifecycleClient({ fetchImpl: async () => { calls++; return Response.json({ videos: [{ ...f.video, sha256: 'c'.repeat(64), classification: { ...f.video.classification, archived: true } }] }); } });
  await assert.rejects(client.archiveClips({ ...f, dealerId: 'paow-v2', ids: [a], archived: true }), error => { assert.deepEqual(error.completed, []); return error.code === 'studio_lifecycle_response_invalid'; });
  assert.equal(calls, 1);
});

test('dealer restore and purge send only the exact revision; stale or pending targets make no request', async () => {
  const f = fixture(), dealer = f.project.dealers.pop(), calls = [];
  f.project.revision = 'studio.project.7'; f.project.dealerTrash = [{ dealer, lines: [] }];
  const restored = { ...addDealer(createEmptyProject(), dealer.id, dealer.label), revision: 'studio.project.8' };
  const purged = { ...createEmptyProject(), revision: 'studio.project.9' };
  const client = createLifecycleClient({ fetchImpl: async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return Response.json({ project: url.endsWith('/dealers/archive') ? restored : purged, inventory: { videos: [] } });
  } });
  await client.dealerLifecycle(f.project, dealer.id, false);
  assert.deepEqual(calls[0], { url: '/studio/api/dealers/archive', body: { dealerId: dealer.id, expectedRevision: 'studio.project.7', archived: false } }, 'restore carries no impact token');
  await client.deleteDealer(f.project, dealer.id);
  assert.deepEqual(calls[1], { url: '/studio/api/dealers/delete', body: { dealerId: dealer.id, expectedRevision: 'studio.project.7' } });
  const active = addDealer(createEmptyProject(), dealer.id, dealer.label), impact = { dealerId: dealer.id, token, mediaCount: 0, speechEnabled: false, compositions: [], rooms: [], operators: [] };
  await assert.rejects(client.dealerLifecycle(active, dealer.id, true, impact, () => false), /studio_conflict/);
  await assert.rejects(client.dealerLifecycle(f.project, dealer.id, false, undefined, () => false), /studio_conflict/);
  await assert.rejects(client.deleteDealer(f.project, dealer.id, () => false), /studio_conflict/);
  f.project.dealerTrash[0].deletion = { state: 'pending', requestedAt: '2026-10-11T12:00:00.000Z', mediaIds: [] };
  await assert.rejects(client.dealerLifecycle(f.project, dealer.id, false), /studio_invalid_request/, 'a started purge cannot be restored');
  assert.equal(calls.length, 2);
});
