import test from 'node:test';
import assert from 'node:assert/strict';
import {cloudPresentationFixture} from '../fixtures/cloud-presentation.mjs';
import { createOperatorStore } from '../../../../packages/operators/server/operator-store.mjs';
import { createPartnerBrandingApi as createApi, TABLE_COLOR_BRANDING_KEY } from '../../lib/partner-branding-api.mjs';
import { publishThroughDraft, withBrandingDrafts } from '../fixtures/branding-draft-store.mjs';

const scope = { environment: 'isolated-fixture', workspaceId: 'qa' };
const clock = () => 1_700_000_000_000;
const actor = 'brand-actor';
const operatorId = 'operator-unibet';
const room = (id='room-1',presentationLaneId='mobile-phone') => ({schemaVersion:2,id,name:id,operatorId,presentationLaneId,gameLaneId:'portrait-astrid',state:'live'});

function memoryPool() {
  const tables = { operators: [], operator_roles: [], operator_memberships: [], operator_packages: [], operatorAudits: [] };
  const pgError = code => Object.assign(new Error('fixture'), { code });
  const copy = row => structuredClone(row);
  async function dispatch(text, values = []) {
    if (text.startsWith('/* studio:layer-write-lock */') || text.startsWith('/* studio:runtime-retirements */')) {
      assert.deepEqual(values, [scope.environment, scope.workspaceId]);
      return {rows: []};
    }
    if (text.startsWith('/* studio:layer-scope-lock */')) {
      assert.equal(text, '/* studio:layer-scope-lock */ SELECT pg_advisory_xact_lock($3::integer,$4::integer) WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL');
      assert.deepEqual(values.slice(0, 2), [scope.environment, scope.workspaceId]);
      assert.equal(values.length, 4); assert.ok(values.slice(2).every(Number.isInteger));
      return {rows: []};
    }
    const tag = /\/\* operator-store:([a-z-]+) \*\//.exec(text)?.[1];
    if (!tag) throw new Error(`untagged query: ${text}`);
    const [environment, workspace] = values;
    const scoped = name => tables[name].filter(row => row.environment_id === environment && row.workspace_id === workspace);
    if (tag === 'list-operators') return { rows: scoped('operators').sort((a, b) => a.slug.localeCompare(b.slug)).map(copy) };
    if (tag === 'operator-by-slug') return { rows: scoped('operators').filter(row => row.slug === values[2]).map(copy) };
    if (tag === 'operator-by-id') return { rows: scoped('operators').filter(row => row.operator_id === values[2]).map(copy) };
    if (tag === 'list-roles' || tag === 'guard-roles') return { rows: scoped('operator_roles').filter(row => row.operator_id === values[2]).sort((a, b) => a.role_id.localeCompare(b.role_id)).map(copy) };
    if (tag === 'get-role') return { rows: scoped('operator_roles').filter(row => row.operator_id === values[2] && row.role_id === values[3]).map(copy) };
    if (tag === 'get-membership') return { rows: scoped('operator_memberships').filter(row => row.operator_id === values[2] && row.user_id === values[3]).map(copy) };
    if (tag === 'list-memberships' || tag === 'guard-memberships') return { rows: scoped('operator_memberships').filter(row => row.operator_id === values[2]).sort((a, b) => a.user_id.localeCompare(b.user_id)).map(copy) };
    if (tag === 'current-package') return { rows: scoped('operator_packages').filter(row => row.operator_id === values[2]).sort((a, b) => Number(b.package_revision) - Number(a.package_revision)).slice(0, 1).map(copy) };
    if (tag === 'lock-operator') return { rows: scoped('operators').filter(row => row.operator_id === values[2]).map(copy) };
    if (tag === 'audit-write') { tables.operatorAudits.push(copy(values)); return {rows:[{event_id:values[3]}]}; }
    if (tag === 'create-operator') {
      if (scoped('operators').some(row => row.operator_id === values[2] || row.slug === values[3])) throw pgError('23505');
      const row = { environment_id: environment, workspace_id: workspace, operator_id: values[2], slug: values[3], name: values[4], status: values[5], created_at_ms: values[6] };
      tables.operators.push(row);
      return { rows: [copy(row)] };
    }
    if (tag === 'upsert-role') {
      if (!scoped('operators').some(row => row.operator_id === values[2])) throw pgError('23503');
      let row = tables.operator_roles.find(item => item.environment_id === environment && item.workspace_id === workspace && item.operator_id === values[2] && item.role_id === values[3]);
      if (!row) {
        row = { environment_id: environment, workspace_id: workspace, operator_id: values[2], role_id: values[3], label: values[4], permissions: values[5], delegable: values[6] };
        tables.operator_roles.push(row);
      } else Object.assign(row, { label: values[4], permissions: values[5], delegable: values[6] });
      return { rows: [copy(row)] };
    }
    if (tag === 'create-membership') {
      if (!scoped('operators').some(row => row.operator_id === values[2])) throw pgError('23503');
      if (!scoped('operator_roles').some(row => row.operator_id === values[2] && row.role_id === values[4])) throw pgError('23503');
      if (scoped('operator_memberships').some(row => row.operator_id === values[2] && row.user_id === values[3])) throw pgError('23505');
      const row = { environment_id: environment, workspace_id: workspace, operator_id: values[2], user_id: values[3], role_id: values[4], status: values[5], revision: 1, created_at_ms: values[6] };
      tables.operator_memberships.push(row);
      return { rows: [copy(row)] };
    }
    if (tag === 'publish-package') {
      if (!scoped('operators').some(row => row.operator_id === values[2])) throw pgError('23503');
      const revision = scoped('operator_packages').filter(row => row.operator_id === values[2]).reduce((max, row) => Math.max(max, Number(row.package_revision)), 0) + 1;
      const row = { environment_id: environment, workspace_id: workspace, operator_id: values[2], package_revision: revision, lanes: values[3], games: values[4], tables: values[5], branding: values[6], published_at_ms: values[7], rooms: values[8] };
      tables.operator_packages.push(row);
      return { rows: [copy(row)] };
    }
    throw new Error(`unknown tag ${tag}`);
  }
  async function query(text, values) {
    const command = String(text).trim();
    if (command === 'BEGIN' || command === 'COMMIT' || command === 'ROLLBACK' || command.startsWith('SET LOCAL')) {
      return { rows: [], command: command.startsWith('SET') ? 'SET' : command };
    }
    return dispatch(text, values);
  }
  return {
    query,
    async connect() { return { query, release() {} }; },
    packageCount: () => tables.operator_packages.length,
  };
}

async function seeded(lanes = ['vip-table', 'mobile-phone']) {
  const pool = memoryPool();
  const store = await createOperatorStore({ sql: pool, scope, now: clock });
  await store.createOperator({ actor, operatorId, slug: 'unibet', name: 'Unibet' });
  await store.upsertRole({
    actor, operatorId, roleId: 'partner-admin', label: 'Partner administrator',
    permissions: ['overview.read', 'tables.read', 'presentations.configure'], delegable: false,
  });
  await store.upsertMembership({ actor, operatorId, userId: 'staff-1', roleId: 'partner-admin', status: 'active' });
  await store.publishPackage({
    actor, operatorId, lanes, games: ['blackjack'], tables: ['table-a'], rooms: [room('table-a',lanes[0])],
    branding: { [TABLE_COLOR_BRANDING_KEY]: '#112233', name: 'Unibet' },
  });
  const listed = await store.listOperators();
  const bySlug = await store.getOperatorBySlug('unibet');
  const role = await store.getRole(operatorId, 'partner-admin');
  const membership = await store.getMembership(operatorId, 'staff-1');
  assert.equal(listed[0].slug, 'unibet');
  assert.equal(bySlug.id, operatorId);
  assert.equal(role.id, 'partner-admin');
  assert.equal(membership.roleId, 'partner-admin');
  return { pool, store };
}

function apiFor(store, lanes) {
  return createPartnerBrandingApi({
    store: withBrandingDrafts(store),
    readProject: async () => ({ project: { lanes } }),
  });
}

test('adjustable uses only saved package lanes and does not manufacture a standard lane', async () => {
  const { store } = await seeded(['mobile-phone', 'missing-lane']);
  const fallback = apiFor(store, [{ id: 'vip-table', operatorAdjustable: ['dealer'] }]);
  const fallen = await fallback.readState({ operatorId });
  assert.deepEqual(fallen.adjustable, []);
  assert.equal(fallen.packageRevision, 1);
  const pinned = apiFor(store, [{ id: 'mobile-phone', operatorAdjustable: ['dealer'] }]);
  assert.deepEqual((await pinned.readState({ operatorId })).adjustable, ['dealer']);
  const mixed = apiFor(store, [
    { id: 'mobile-phone', operatorAdjustable: ['table.color'] },
    { id: 'vip-table', operatorAdjustable: ['branding', 'background'] },
  ]);
  const { store: both } = await seeded(['vip-table', 'mobile-phone']);
  assert.deepEqual((await apiFor(both, [
    { id: 'mobile-phone', operatorAdjustable: ['table.color'] },
    { id: 'vip-table', operatorAdjustable: ['branding', 'background'] },
  ]).readState({ operatorId })).adjustable, ['table.color', 'background', 'branding']);
  await assert.rejects(() => mixed.readState({ operatorId: 'missing-operator' }), error => error.statusCode === 404);
});

test('a package without a frozen presentation is never changed through the draft, and nothing is published', async () => {
  const { pool, store } = await seeded();
  const api = apiFor(store, [
    { id: 'mobile-phone', operatorAdjustable: ['table.color', 'branding'] },
    { id: 'vip-table', operatorAdjustable: [] },
  ]);
  const before = await store.getCurrentPackage(operatorId);
  for (const branding of [{ [TABLE_COLOR_BRANDING_KEY]: '#00ff00' }, { lane: 'mobile-phone' }]) {
    await assert.rejects(() => api.command({ operatorId, actor, action: 'save-draft', expectedDraftRevision: 0, expectedPackageRevision: 1, branding }),
      error => error.statusCode === 409);
  }
  // Fields outside the editable surface are refused before anything else.
  for (const branding of [{ logo: 'mark' }, { name: 'Nord' }, { constructor: 'nope' }]) {
    await assert.rejects(() => api.command({ operatorId, actor, action: 'save-draft', expectedDraftRevision: 0, expectedPackageRevision: 1, branding }),
      error => error.statusCode === 422);
  }
  assert.equal(pool.packageCount(), 1);
  assert.deepEqual(await store.getCurrentPackage(operatorId), before);
});

import {withPackagePresentation} from '../../../../packages/presentation/server/presentation-package.mjs';
import { defaultPresentationLane } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { defaultCompositionSettings } from '../../../../packages/presentation/contracts/composition-settings.mjs';
import { savedBlackjackTableGeometry } from '../../../../test/fixtures/saved-table-geometry.mjs';
import { layerAssetPath } from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import {wrapNativePresentationRepository} from '../../lib/presentation-runtime-readiness.mjs';
import {presentationCapabilitiesForVersion} from '../../../../packages/presentation/capability-contract.mjs';

const tableId='11111111-1111-4111-8111-111111111111', backgroundId='22222222-2222-4222-8222-222222222222';
function makePresentation(layered=true,operatorAdjustable=['table','table.color','background','dealer','branding']) {
  const assets=[['table',tableId,'Bordbild','image/png'],['background',backgroundId,'Bakgrundsfilm','video/webm']].map(([role,id,label,contentType])=>{
    const asset={schemaVersion:1,id,role,label,contentType,sha256:'a'.repeat(64),size:32,width:1920,height:1080};
    return {...asset,pathname:layerAssetPath(asset)};
  });
  const lane={...defaultPresentationLane('astrid'),label:'Tilldelad presentation',dealers:['astrid','nora'],operatorAdjustable,
    layers:{table:{enabled:true,default:tableId,allowed:[tableId],colors:['#112233']},background:{enabled:true,mode:'video',default:backgroundId,allowed:[backgroundId]},dealer:{enabled:true,default:'astrid',allowed:['astrid','nora']}},
    ...(layered?{composition:defaultCompositionSettings()}: {})};
  return cloudPresentationFixture({lanes:[lane],assets}).presentation;
}

const draft=(api,branding,{expectedPackageRevision=1,expectedDraftRevision=0}={})=>api.command({operatorId,actor,action:'save-draft',expectedDraftRevision,expectedPackageRevision,branding});

test('canonical package rejects incompatible baked layer choices while retaining approved playback',async()=>{
  const presentation=makePresentation(false);
  const current={operatorId,revision:1,lanes:['mobile-phone'],games:['blackjack'],tables:['room-1'],rooms:[room()],branding:withPackagePresentation({},presentation)};
  let writes=0;
  const api=createPartnerBrandingApi({store:withBrandingDrafts({getCurrentPackage:async()=>current,publishPackage:async()=>{writes++;return current;}}),readProject:async()=>assert.fail('published package must be authoritative')});
  assert.deepEqual((await api.readState({operatorId})).adjustable,['dealer','branding']);
  for(const branding of [{table:tableId},{background:backgroundId},{color:'#112233'}])await assert.rejects(draft(api,branding),error=>error.statusCode===422);
  assert.equal(writes,0);
  const saved=await publishThroughDraft(api,{operatorId,actor,expectedPackageRevision:1,branding:{lane:'mobile-phone',dealer:'nora'}});
  assert.equal(saved.presentation.lanes[0].layers.dealer.default,'astrid');
  assert.equal(writes,1);
});
test('canonical separate layers accept exact assigned assets and preserve games, room IDs and N1 metadata',async()=>{
  const presentation=makePresentation();
  let current={operatorId,revision:1,lanes:['mobile-phone'],games:['blackjack'],tables:['room-1'],rooms:[room()],branding:withPackagePresentation({name:'Unibet'},presentation)};
  const api=createPartnerBrandingApi({store:withBrandingDrafts({getCurrentPackage:async()=>current,publishPackage:async input=>{current={...current,...input,revision:current.revision+1};return current;}}),readProject:async()=>assert.fail('no live catalogue fallback')});
  await assert.rejects(draft(api,{background:'foreign-asset'}),error=>error.statusCode===422);
  const saved=await publishThroughDraft(api,{operatorId,actor,expectedPackageRevision:1,branding:{lane:'mobile-phone',background:backgroundId,table:tableId,color:'#112233',dealer:'nora'}});
  assert.equal(saved.packageRevision,2);
  assert.equal(saved.branding.table,tableId);
  assert.equal(saved.presentation.assets.find(asset=>asset.id===tableId).contentType,'image/png');
  assert.deepEqual(current.games,['blackjack']);
  assert.deepEqual(current.tables,['room-1']);
  assert.deepEqual(current.lanes,['mobile-phone']);
  assert.equal(current.branding.name,'Unibet','N1 metadata is kept');
});

test('a stale package revision is 409 and a field outside the template rights is 422; nothing is published',async()=>{
  let writes=0;
  const current={operatorId,revision:1,lanes:['mobile-phone'],games:['blackjack'],tables:['room-1'],rooms:[room()],branding:withPackagePresentation({},makePresentation(true,['table.color']))};
  const api=createPartnerBrandingApi({store:withBrandingDrafts({getCurrentPackage:async()=>structuredClone(current),publishPackage:async()=>{writes++;return current;}}),readProject:async()=>assert.fail('frozen only')});
  assert.deepEqual((await api.readState({operatorId})).adjustable,['table.color']);
  for(const branding of [{background:backgroundId},{table:tableId},{dealer:'nora'},{name:'Nord'},{constructor:'nope'},{_scoutPresentation:{}}])
    await assert.rejects(draft(api,branding),error=>error.statusCode===422);
  await assert.rejects(draft(api,{color:'#112233'},{expectedPackageRevision:9}),error=>error.statusCode===409);
  await assert.rejects(draft(api,{color:'#112233'},{expectedDraftRevision:4}),error=>error.statusCode===409);
  assert.equal((await draft(api,{color:'#112233'})).draft.branding.color,'#112233');
  assert.equal(writes,0);assert.equal(current.revision,1);
});

test('review with a stale package revision is 409 from the API itself; review never writes to the store',async()=>{
  // Review only reads, so the fixture's CAS in saveBrandingDraft/publishBrandingDraft never sees it:
  // the 409 must come from the API's own check of the package revision.
  let writes=0;
  const current={operatorId,revision:1,lanes:['mobile-phone'],games:['blackjack'],tables:['room-1'],rooms:[room()],branding:withPackagePresentation({},makePresentation(true,['table.color']))};
  const store=withBrandingDrafts({getCurrentPackage:async()=>structuredClone(current),publishPackage:async()=>{writes++;return current;}});
  const api=createPartnerBrandingApi({store,readProject:async()=>assert.fail('frozen only')});
  await draft(api,{color:'#112233'});
  const base={operatorId,actor,action:'review',expectedDraftRevision:1};
  await assert.rejects(api.command({...base,expectedPackageRevision:9}),error=>error.statusCode===409);
  assert.equal(typeof (await api.command({...base,expectedPackageRevision:1})).reviewToken,'string');
  assert.equal((await store.getBrandingDraft(operatorId)).revision,1);
  assert.equal(writes,0);
});

test('a package changed after the read is rejected by the atomic publisher',async()=>{
  const presentation=makePresentation();
  const current={operatorId,revision:1,lanes:['mobile-phone'],games:['blackjack'],tables:['room-1'],rooms:[room()],branding:withPackagePresentation({},presentation)};
  let attempts=0;
  const api=createPartnerBrandingApi({store:withBrandingDrafts({getCurrentPackage:async()=>structuredClone(current),publishPackage:async input=>{
    attempts++;
    assert.equal(input.expectedRevision,1);
    throw Object.assign(Error('changed while awaiting publication'),{statusCode:409});
  }}),readProject:async()=>assert.fail('no live fallback')});
  await assert.rejects(publishThroughDraft(api,{operatorId,actor,expectedPackageRevision:1,branding:{dealer:'nora'}}),error=>error.statusCode===409);
  assert.equal(attempts,1);
  assert.equal(current.revision,1);
});

function createPartnerBrandingApi(options) {
  const readAdministration=async()=>{
    const pack=await options.store.getCurrentPackage(operatorId);
    return {revision:'admin-fixture',value:{gameLane:'portrait-astrid',gameLanes:[{schemaVersion:1,id:'portrait-astrid',label:'Astrid',renderer:'portrait-video',dealer:'astrid',mediaCollection:'astrid-presentation'}],
      rooms:structuredClone(pack.rooms??[])}};
  };
  return createApi({...options,readAdministration,withWriteContext:work=>work({store:options.store,readAdministration,reauthorize:async()=>true})});
}


test('empty and unresolved package selections cannot be republished through branding',async()=>{
 for(const lanes of [[],['mobile-phone']]){
  let writes=0;const current={operatorId,revision:1,lanes,games:['blackjack'],tables:[],branding:{name:'Company'}};
  const api=createPartnerBrandingApi({store:withBrandingDrafts({getCurrentPackage:async()=>current,publishPackage:async()=>{writes++;return current;}}),readProject:async()=>({lanes:[]})});
  assert.deepEqual((await api.readState({operatorId})).adjustable,[]);
  for(const branding of [{},{lane:'mobile-phone'}])await assert.rejects(draft(api,branding),error=>error.statusCode===409);
  assert.equal(writes,0);assert.equal(current.revision,1);assert.deepEqual(current.branding,{name:'Company'});
 }
});

function guardedLegacyFixture({version=21,anchors=true,acquireAnchors=false}={}){
  let locked=false,writes=0,armed=false;
  const calls=[],presentation=makePresentation();
  function addAnchors(value){
    const geometry=savedBlackjackTableGeometry(tableId);
    geometry.desktop.anchors={bets:{target:'scene',rect:{x:.1,y:.1,width:.8,height:.8}}};
    value.lanes[0].composition.blackjackTables=[geometry];
  }
  if(anchors)addAnchors(presentation);
  let current={operatorId,revision:1,lanes:['mobile-phone'],games:['blackjack'],tables:['room-1'],rooms:[room()],branding:withPackagePresentation({},presentation)};
  const store=withBrandingDrafts({getCurrentPackage:async()=>structuredClone(current),publishPackage:async input=>{
    assert.equal(locked,true);writes++;current={...current,...structuredClone(input),revision:2};return current;
  }});
  const repository=wrapNativePresentationRepository({transaction:async work=>{
    calls.push('BEGIN');locked=true;
    if(acquireAnchors&&armed){const changed=structuredClone(presentation);addAnchors(changed);current.branding=withPackagePresentation({},changed);}
    try{return await work();}finally{locked=false;}
  }},{env:{CROUPIER_BACKEND_ORIGIN:'https://render.example.invalid'},fetchImpl:async(_url,{headers})=>{
    assert.equal(locked,false,'legacy publication must not fetch under SQL lock');
    const requested=Number(headers['X-Presentation-Capability-Version']);calls.push(requested);
    return Response.json(presentationCapabilitiesForVersion(Math.min(requested,version)));
  }});
  const readAdministration=async()=>({revision:'admin-1',value:{gameLane:'portrait-astrid',gameLanes:[{schemaVersion:1,id:'portrait-astrid',label:'Astrid',renderer:'portrait-video',dealer:'astrid',mediaCollection:'astrid-presentation'}],
    rooms:[{schemaVersion:2,id:'room-1',name:'Room',operatorId,gameLaneId:'portrait-astrid',presentationLaneId:'mobile-phone',state:'live'}]}});
  const api=createApi({store,readProject:async()=>assert.fail('frozen payload only'),readAdministration,
    withWriteContext:(work,options)=>repository.transaction(()=>work({store,readAdministration,reauthorize:async()=>true,
      withMutationContext:repository.withMutationContext}),options)});
  // Save and review run first; the calls are counted from the publication itself.
  async function publish(){
    const base={operatorId,actor,expectedPackageRevision:1};
    await api.command({...base,action:'save-draft',expectedDraftRevision:0,branding:{color:'#112233'}});
    const review=await api.command({...base,action:'review',expectedDraftRevision:1});
    calls.length=0;armed=true;
    return api.command({...base,action:'publish',expectedDraftRevision:1,reviewToken:review.reviewToken});
  }
  return {publish,calls,get writes(){return writes;}};
}
for(const version of [19,20])test(`partner publication cannot copy frozen anchors to reader${version}`,async()=>{
  const f=guardedLegacyFixture({version});
  await assert.rejects(f.publish,error=>error.statusCode===503);
  assert.equal(f.writes,0);assert.deepEqual(f.calls,[21]);
});
test('partner publication preflights reader21 and checks the actual payload inside the mutation context',async()=>{
  const f=guardedLegacyFixture();
  assert.equal((await f.publish()).packageRevision,2);assert.equal(f.writes,1);assert.deepEqual(f.calls,[21,'BEGIN']);
  const changed=guardedLegacyFixture({version:19,anchors:false,acquireAnchors:true});
  await assert.rejects(changed.publish,error=>error.statusCode===503);
  assert.equal(changed.writes,0);assert.deepEqual(changed.calls,[4,'BEGIN']);
});

// A company package over 30 720 characters (written with v50 and Studio 026) is rewritable at its own
// size: the company's publication merges its material (here a revoked background leaves) and
// re-encodes the package without a limit context, and never answers 413.
test('the company merge re-encodes a published package over 30720 characters without 413',async()=>{
  const {createHash}=await import('node:crypto');
  const {nativeRoomMaterialFixture}=await import('../../../../test/fixtures/native-room-game-material.mjs');
  const {runWithPresentationPackageLimits,LARGE_WRITE_LIMITS,readPackagePresentation}=await import('../../../../packages/presentation/server/presentation-package.mjs');
  const {presentation}=nativeRoomMaterialFixture({capture:false,allSpeechSlots:true}),lane=presentation.lanes[0];
  presentation.playback.media.filter(row=>row.classification.kind==='action').forEach((row,index)=>{
    row.classification.notes=Array.from({length:16},(_,part)=>createHash('sha256').update(`partner-large:${index}:${part}`).digest('hex')).join(' ');
  });
  const id='0d0d0d0d-0000-4000-8000-00000000b001',sha256=createHash('sha256').update('material').digest('hex');
  const asset={schemaVersion:1,id,role:'background',label:'Bolagets bakgrund',sha256,size:4096,contentType:'image/png',width:1920,height:1080,pathname:`croupier/media/backgrounds/${id}/${sha256}.png`};
  lane.layers.background={enabled:true,mode:'image',default:null,allowed:[id]};lane.operatorAdjustable=['background','branding'];
  lane.composition??=defaultCompositionSettings();presentation.assets.push(asset);
  const branding=runWithPresentationPackageLimits({limits:LARGE_WRITE_LIMITS,overflowed:false},()=>withPackagePresentation({name:'Bolaget'},presentation,{allowExtended:true}));
  assert.ok(branding._scoutPresentation.data.length>30720,'the fixture package is over the legacy limit');
  let current={operatorId,revision:1,lanes:[lane.id],games:['blackjack'],tables:['room-1'],rooms:[room('room-1',lane.id)],branding};
  const store=withBrandingDrafts({getCurrentPackage:async()=>structuredClone(current),publishPackage:async input=>{current={...current,...input,revision:current.revision+1};return structuredClone(current);}});
  const materials={listMaterials:async()=>[{materialId:id,revision:3,state:'revoked',source:'upload',role:'background',asset,occurredAtMs:1,tableBinding:null}]};
  const readAdministration=async()=>({revision:'admin-fixture',value:{gameLane:'portrait-astrid',gameLanes:[{schemaVersion:1,id:'portrait-astrid',label:'Astrid',renderer:'portrait-video',dealer:'astrid',mediaCollection:'astrid-presentation'}],rooms:structuredClone(current.rooms)}});
  const api=createApi({store,readProject:async()=>assert.fail('frozen payload only'),readAdministration,materials,
    withWriteContext:work=>work({store,readAdministration,reauthorize:async()=>true,materials})});
  const saved=await publishThroughDraft(api,{operatorId,actor,expectedPackageRevision:1,branding:{lane:lane.id}});
  assert.equal(saved.packageRevision,2);
  const next=readPackagePresentation(current);
  assert.equal(next.assets.some(row=>row.id===id),false,'the revoked material left');
  assert.ok(current.branding._scoutPresentation.data.length>30720);
});
