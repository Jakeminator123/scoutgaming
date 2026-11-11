// En publicering per spelbord (room-release.mjs, ADMIN-FORENKLING §7) på riktig
// PostgreSQL-SQL (PGlite, en session): produktens Studio-repository, operatörsbutik,
// J08-skrivare och 009-lagring. PGlite är en enda session: låskonkurrens mellan sessioner
// provas inte här (inte heller i tools/studio-isolated-qa.mjs). Samtidighet provas som
// CAS: en förberedelse vars revisioner, utkast, medieposter eller material ändras före
// transaktionen stoppas med 409 och skriver inget.
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createPglitePool} from '../../../../test/fixtures/pglite-pool.mjs';
import {planStudioMigrations,applyStudioMigrations} from '../../../../ops/neon-studio/migrations.mjs';
import {createStudioRepository} from '../../../../packages/studio-registry/server/document-repository.mjs';
import {layerMeasurementAuthority} from '../../../../packages/studio-registry/server/layer-measurement-authority.mjs';
import {createOperatorStore} from '../../../../packages/operators/server/operator-store.mjs';
import {runtimeCatalogJson,runtimeCatalogRevision} from '../../../../packages/studio-registry/server/runtime-catalog.mjs';
import {PRESENTATION_CAPABILITY_VERSION_HEADER,presentationCapabilitiesForVersion} from '../../../../packages/presentation/capability-contract.mjs';
import {readRuntimeCatalogFixture} from '../../../../test/fixtures/runtime-media-catalog.mjs';
import {layerAssetPath} from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import {nativeRoomMaterialFixture,nativeRoomMaterialChoicesFixture} from '../../../../test/fixtures/native-room-game-material.mjs';
import {applyDealerVoiceProfile} from '../../../../packages/presentation/contracts/dealer-voice-profile.mjs';
import {wrapNativePresentationRepository} from '../../lib/presentation-runtime-readiness.mjs';
import {createOperatorPackageApi} from '../../lib/operator-package-api.mjs';
import {createOperatorMaterialStore} from '../../lib/operator-material-store.mjs';
import {createRoomGameConfigApi} from '../../lib/rooms/room-game-config-api.mjs';
import {registeredDesignCatalog} from '../../lib/design-preview-catalog.mjs';
import {createStudioAdminApi} from '../../lib/studio-admin-api.mjs';
import {createNativePresentationMutationTransaction} from '../../lib/studio-native-runtime.mjs';
import {isPresentationRoomReadQuery} from '../../lib/studio-admin-contract.mjs';
import {StudioStorageError} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {draftReviewSurfaces,isDraftValidationFailure,lostDraftChoices,packageChangeDetail,roomReleaseErrorBody,ROOM_RELEASE_CODES,samePresentation} from '../../lib/rooms/room-release.mjs';
import {PRESENTATION_PACKAGE_TOO_LARGE,presentationPackageSize} from '../../../../packages/presentation/contracts/presentation-package-size.mjs';
import {withNativeFilmedPlanningReadiness} from '../../../../packages/presentation/server/native-filmed-readiness-context.mjs';
import {publicEditableBranding} from '../../../../packages/operators/contracts/branding.mjs';
import {defaultCompositionSettings} from '../../../../packages/presentation/contracts/composition-settings.mjs';
import {createPartnerBrandingApi} from '../../lib/partner-branding-api.mjs';
import {operatorAuditContext} from '../../lib/operator-audit-context.mjs';
import {readPackagePresentation,withPackagePresentation} from '../../../../packages/presentation/server/presentation-package.mjs';
import {validatePresentationPackage} from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import {compactBackgroundExperience} from '../../../../packages/presentation/contracts/background-experience.mjs';
import {canonicalStudioJson} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {fullBackgroundExperienceFixture} from '../../../../test/fixtures/background-experience-full.mjs';
import {resolveNativeRoomGameMaterial} from '../../../../packages/presentation/server/native-room-game-material.mjs';
import {incompressibleTake,incompressibleText} from '../fixtures/large-package.mjs';
import {createTableCardFlow} from '../../components/table-card-flow.mjs';
import {createRoomGameConfigClient} from '../../lib/rooms/room-game-config-client.mjs';

// Utan konto-id: en betrodd adapter utan rätt att publicera utseende (som före andra versionen).
const actor={user:'release-admin',role:'admin'};
// En N1-administratör med konto: får publicera utseende (internal-admin, presentations.configure).
const designer={user:'release-designer',role:'admin',accountId:'release-designer-1'};
const POST='POST /admin-app/api/admin/operator-package',GET='GET /admin-app/api/admin/room-release';
const code=(expected,status,extra={})=>error=>error?.code===expected&&error.statusCode===status
  &&Object.entries(extra).every(([key,value])=>error[key]===value);

// En egen databas per fixtur: medieposternas id och sökvägar är globala i registret.
// Scope och spelbords-id skiljer ändå fixturerna åt (spelinställningarnas tabeller saknar scope).
// Delproven i samma fixtur körs i ordning och bygger vidare på varandras publiceringar.
let fixtures=0;
// largeNotes: okomprimerbara etiketter, inramningar och repliktexter på fixturens egna (mätta) tagningar (notiser fryses inte), så att bolagets
// paket är över 30 720 tecken redan från början. limits.engineVersion: motorn svarar 406 över den
// versionen (som en motor utan packageLimit). limits.storage: lagringens gräns i stället för databasens.
// choices: två dealers i samma miljö (dragan och paow); north-b spelar med paow som eget val.
async function releaseFixture(t,{without009=false,largeNotes=false,material={},choices=false}={}) {
  const n=++fixtures,scope={environment:`room-release-${n}`,workspaceId:'isolated'},id=name=>`r${n}-${name}`;
  const pool=await createPglitePool();t.after(()=>pool.end());
  const plan=await planStudioMigrations({pool});await applyStudioMigrations({pool,expectedTarget:plan.target,confirm:true});
  // Som en databas där 009 inte är applicerad: spelinställningarnas två tabeller saknas.
  if(without009)await pool.query('DROP TABLE croupier_game.shared_table_config_heads; DROP TABLE croupier_game.shared_table_configs');
  const source=choices?nativeRoomMaterialChoicesFixture():nativeRoomMaterialFixture({capture:false,...(largeNotes?{allSpeechSlots:true,speechText:incompressibleText(`release-size:${n}`)}:{}),...material}),lane=source.project.lanes[0].id,raw=createStudioRepository({pool,scope});
  if(largeNotes)source.records.filter(row=>row.classification.kind!=='idle').forEach((row,index)=>incompressibleTake(row,`release-size:${n}:${index}`));
  // Fixturens andra dealer (paow) finns bara i den frysta presentationens miljö och dealerlista; här fryser Admin
  // från projektet, så projektets miljö får båda dealers (som partner-postgres.mjs) och paow sin filmade profil.
  if(choices){
    const saved=source.project.lanes[0];
    saved.dealers=['dragan','paow'];saved.layers.dealer.allowed=[...saved.dealers];
    saved.operatorAdjustable=[...new Set([...saved.operatorAdjustable,'dealer'])];
    for(const dealer of source.project.dealers){
      const frozen=source.presentation.registeredDealers.find(row=>row.id===dealer.id);
      if(frozen?.filmedProfile&&!dealer.filmedProfile)dealer.filmedProfile=structuredClone(frozen.filmedProfile);
    }
  }
  const io={fetches:0,verified:0},limits={engineVersion:null,storage:null},checked=[];
  // Den nativa grinden frågar spelmotorn om förmåga; här svarar en fast fixtur på begärd version.
  // Som studio-native-runtime.mjs läses lagringens gräns före SQL för paket över 30 720 tecken.
  const repository=wrapNativePresentationRepository(raw,{env:{CROUPIER_BACKEND_ORIGIN:'https://runtime.example.invalid'},
    fetchImpl:async(_url,init)=>{
      io.fetches++;const version=Number(init.headers[PRESENTATION_CAPABILITY_VERSION_HEADER]??3);
      return limits.engineVersion!==null&&version>limits.engineVersion?new Response(null,{status:406}):Response.json(presentationCapabilitiesForVersion(version));
    },presentationStorage:async()=>limits.storage??(await createOperatorStore({sql:pool,scope})).assertExtendedPresentationReady()});
  const catalog=readRuntimeCatalogFixture();
  await pool.query('INSERT INTO croupier_studio.runtime_media_catalogs(environment_id,workspace_id,revision,value) VALUES($1,$2,$3,$4::jsonb)',
    [scope.environment,scope.workspaceId,runtimeCatalogRevision(catalog),runtimeCatalogJson(catalog)]);
  const rooms=[['north-a','north'],['north-b','north'],['south','south']].map(([name,operatorId])=>({schemaVersion:2,id:id(name),name:id(name),operatorId,
    presentationLaneId:lane,gameLaneId:'fixture-lane',state:'live'}));
  await raw.initializeDocument('project',{value:source.project,revision:source.project.revision,actor:'fixture'});
  await raw.initializeDocument('administration',{value:{rooms:[],gameLane:'fixture-lane',gameLanes:[{schemaVersion:1,id:'fixture-lane',label:'Fixture',
    renderer:'portrait-video',dealer:'dragan',mediaCollection:'dragan-presentation'}]},revision:'admin-initial',actor:'fixture'});
  for(const {revision,updatedAt,mediaTiming,...record} of structuredClone(source.records)) {
    const {media}=await raw.registerMedia(record,{actor:'fixture'});
    await raw.saveMediaTiming(record.id,{sha256:record.sha256,expectedRevision:media.revision,mediaTiming,actor:'fixture'});
  }
  const direct=await createOperatorStore({sql:pool,scope});
  for(const id of ['north','south'])await direct.createOperator({actor:'fixture',operatorId:id,slug:id,name:id});
  const videoRegistry={loadCaptured:async snapshot=>({videos:snapshot.mediaRows.map(row=>({...row,dealer:row.classification.dealerId,bytes:row.size,
    available:true,integrity:'verified'})),families:[],summary:{readable:true,snapshotReadable:true}}),
    // The provider check (Blob metadata, outside SQL) gets only clips the live package does not carry.
    verifyCapturedMedia:async preconditions=>{io.verified++;checked.push(preconditions.map(row=>row.id).sort());}};
  const api=createOperatorPackageApi({pool,scope,repository,videoRegistry});
  const post=async(body,extra={})=>{const context={body,actor,scope,...extra};return api.handlers.get(POST)({...context,prepared:await api.preparations.get(POST)(context)});};
  for(const operatorId of ['north','south']) {
    await post({operatorId,lanes:[lane]});
    const pack=await direct.getCurrentPackage(operatorId);
    await direct.publishPackage({actor:'fixture',operatorId,expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,
      tables:rooms.filter(room=>room.operatorId===operatorId).map(room=>room.id),rooms:rooms.filter(room=>room.operatorId===operatorId),
      branding:choices&&operatorId==='north'?{...pack.branding,roomOverrides:{[id('north-b')]:{dealer:'paow'}}}:pack.branding});
  }
  // Spelinställningarnas utkast sparas med den befintliga J08-åtgärden.
  const configs=createRoomGameConfigApi({repository:raw,scope});
  const saveDraft=async(room,gameConfig,operatorId='north')=>{
    const roomId=id(room);
    const admin=await raw.readDocument('administration'),pack=await direct.getCurrentPackage(operatorId);
    return configs.handlers.get('POST /admin-app/api/admin/room-game-config')({actor,scope,body:{action:'save-draft',operatorId,roomId,
      expectedAdministrationRevision:admin.revision,expectedPackageRevision:pack.revision,gameConfig}});
  };
  const read=(room='north-a',operatorId='north',extra={})=>api.handlers.get(GET)({actor,scope,
    request:new Request(`https://studio.invalid/admin-app/api/admin/room-release?operatorId=${operatorId}&roomId=${id(room)}`),...extra});
  const bodyOf=(view,patch={})=>({action:'publish-room',operatorId:view.operatorId,roomId:view.roomId,gameConfig:view.gameConfig,
    expectedPackageRevision:view.revisions.package,expectedProjectRevision:view.revisions.project,
    expectedAdministrationRevision:view.revisions.administration,previewToken:view.previewToken,...patch});
  const rows=async(sql,values=[])=>(await pool.query(sql,values)).rows;
  // Allt som en publicering kan skriva, för "ingen skrivning"-kontrollerna.
  const own=[scope.environment],prefix=[`r${n}-%`];
  const persisted=async()=>({packages:await rows('SELECT operator_id,package_revision,branding FROM croupier_studio.operator_packages WHERE environment_id=$1 ORDER BY operator_id,package_revision',own),
    documents:await rows('SELECT kind,revision FROM croupier_studio.documents WHERE environment_id=$1 ORDER BY kind',own),
    audits:await rows('SELECT count(*)::int AS count FROM croupier_studio.operator_audit_events WHERE environment_id=$1',own),
    drafts:await rows('SELECT operator_id,draft_revision,action,published_package_revision FROM croupier_studio.operator_branding_drafts WHERE environment_id=$1 ORDER BY operator_id,draft_revision',own),
    ...(!without009?{configs:await rows('SELECT room_id,version,body FROM croupier_game.shared_table_configs WHERE room_id LIKE $1 ORDER BY room_id,version',prefix),
      heads:await rows('SELECT room_id,version FROM croupier_game.shared_table_config_heads WHERE room_id LIKE $1 ORDER BY room_id',prefix)}:{})});
  return {pool,raw,repository,videoRegistry,api,direct,io,checked,limits,lane,source,scope,id,post,read,saveDraft,bodyOf,rows,persisted,publish:view=>post(bodyOf(view))};
}

test('room release on PostgreSQL with the 009 game-settings storage',async t=>{
  const f=await releaseFixture(t);
  const room=name=>f.id(name),binding=async name=>(await f.direct.getCurrentPackage('north')).branding.roomGameConfigVersions?.[room(name)];

  await t.test('a room without a draft or published settings is blocked',async()=>{
    const view=await f.read();
    assert.equal(view.ready,false);assert.equal(view.changed,false);
    assert.deepEqual(view.blockers,[{area:'settings',code:'studio_room_game_config_missing'}]);
  });

  await t.test('one publication raises the package by exactly one and reads its receipt from the written rows',async t=>{
    await f.saveDraft('north-a',{language:'sv',limitPreset:'prive'});
    const provider=t.mock.method(globalThis,'fetch',()=>{throw Error('unexpected provider request');});
    const io={...f.io},view=await f.read();
    assert.deepEqual(f.io,io,'the preview makes no capability fetch and no Blob verification');assert.equal(provider.mock.callCount(),0);
    provider.mock.restore();
    assert.equal(view.ready,true,JSON.stringify(view.blockers));assert.deepEqual(view.blockers,[]);
    assert.deepEqual(view.gameConfig,{language:'sv',limitPreset:'prive'});assert.match(view.previewToken,/^[a-f0-9]{64}$/);
    assert.deepEqual(view.changes,[{area:'settings',before:null,after:{language:'sv',limitPreset:'prive'}}]);
    assert.equal(view.live.settings,null);assert.equal(view.candidate.roomChoices.dealer,'dragan');assert.equal(view.candidate.clips.count,f.source.records.length);
    assert.equal(view.candidate.speech.every(row=>row.language==='sv'&&row.approvedBy==='unit-test-fixture'),true);
    assert.deepEqual(view.affectedRooms,[{id:room('north-b'),name:room('north-b'),bound:false,rebinds:false}],'only the company\'s own rooms');
    assert.equal(typeof view.revisions.roomGameConfigDraft,'string');
    const southBefore=await f.direct.getCurrentPackage('south'),before=await f.direct.getCurrentPackage('north');
    assert.equal(view.revisions.package,before.revision);
    // The company's first package checked every clip; this room publication carries the same ones.
    assert.deepEqual(f.checked[0],[...new Set(f.source.records.map(row=>row.id))].sort());
    const verified=f.io.verified;
    const receipt=await f.publish(view),after=await f.direct.getCurrentPackage('north');
    assert.equal(f.io.verified,verified+1);assert.deepEqual(f.checked.at(-1),[],'no provider check for clips already live');
    assert.equal(receipt.previousPackageRevision,before.revision);assert.equal(receipt.packageRevision,before.revision+1);assert.equal(after.revision,before.revision+1);
    assert.equal(await binding('north-a'),receipt.configVersion);
    assert.deepEqual(receipt.gameConfig,{language:'sv',limitPreset:'prive'});assert.equal(receipt.actor,actor.user);
    assert.equal(receipt.publishedAt,new Date(after.publishedAtMs).toISOString());assert.deepEqual(receipt.changes,view.changes);
    const [head]=await f.rows('SELECT version FROM croupier_game.shared_table_config_heads WHERE room_id=$1',[room('north-a')]);
    assert.equal(head.version,receipt.configVersion);
    const [stored]=await f.rows('SELECT body FROM croupier_game.shared_table_configs WHERE room_id=$1 AND version=$2',[room('north-a'),receipt.configVersion]);
    const config=JSON.parse(stored.body);
    assert.equal(config.packageRevision,after.revision);assert.equal(config.operatorId,'north');assert.equal(config.limitPreset,'prive');
    assert.equal(config.material.dealerId,'dragan');assert.match(config.material.revision,/^native-film-v2-[a-f0-9]{64}$/);
    const admin=await f.raw.readDocument('administration');
    assert.equal(admin.revision,receipt.administrationRevision);assert.deepEqual(admin.value.roomGameConfigs,[],'the room draft is removed');
    assert.deepEqual(await f.direct.getCurrentPackage('south'),southBefore,'another company is untouched');
    // Inget kvar att publicera, och den gamla förhandsvisningen kan inte publicera igen.
    const again=await f.read();
    assert.equal(again.changed,false);assert.equal(again.ready,false);assert.deepEqual(again.changes,[]);assert.deepEqual(again.live.settings,{language:'sv',limitPreset:'prive'});
    const stable=await f.persisted();
    await assert.rejects(f.publish(view),code('studio_conflict',409,{step:'package'}));
    await assert.rejects(f.publish(again),code('studio_release_invalid',422,{reason:'studio_release_unchanged'}));
    assert.deepEqual(await f.persisted(),stable);
    // Ett utkast lika med live: vägran tar bort det med CAS, så att det inte ligger kvar som väntande.
    await f.saveDraft('north-a',{language:'sv',limitPreset:'prive'});
    const noop=await f.read(),pending=await f.persisted();
    assert.equal(noop.changed,false);assert.equal(typeof noop.revisions.roomGameConfigDraft,'string');
    await assert.rejects(f.publish(noop),code('studio_release_invalid',422,{reason:'studio_release_unchanged'}));
    const cleared=await f.read(),left=await f.persisted();
    assert.equal(cleared.revisions.roomGameConfigDraft,null,'the no-op draft is removed');
    assert.deepEqual((await f.raw.readDocument('administration')).value.roomGameConfigs,[]);
    assert.deepEqual({...left,documents:null},{...pending,documents:null},'only the administration document moves');
  });

  await t.test('a stale preview is a 409 before provider I/O and writes nothing',async()=>{
    await f.saveDraft('north-a',{language:'sv',limitPreset:'casual'});
    const view=await f.read(),before=await f.persisted(),io={...f.io};
    assert.equal(view.ready,true);
    for(const patch of [{previewToken:'0'.repeat(64)},{gameConfig:{language:'en',limitPreset:'casual'}}])
      await assert.rejects(f.post(f.bodyOf(view,patch)),code('studio_release_preview_stale',409));
    // Changed metadata on an approved take changes the frozen candidate without moving any revision.
    const speech=f.source.records.find(row=>row.classification.kind==='speech'),media=await f.raw.getMedia(speech.id);
    await f.raw.classifyMedia(speech.id,{sha256:speech.sha256,expectedRevision:media.revision,metadata:{...media.classification,label:'Ny etikett'},actor:'fixture'});
    const changed=await f.persisted();
    await assert.rejects(f.publish(view),code('studio_release_preview_stale',409));
    assert.deepEqual(f.io,io,'stale previews stop before Blob verification and capability checks');
    assert.deepEqual(await f.persisted(),changed);assert.deepEqual(changed.packages,before.packages);
    for(const [patch,step] of [[{expectedProjectRevision:'project-old'},'project'],[{expectedAdministrationRevision:'admin-old'},'administration'],[{expectedPackageRevision:1},'package']])
      await assert.rejects(f.post(f.bodyOf(view,patch)),code('studio_conflict',409,{step}));
    for(const patch of [{previewToken:'X'},{gameConfig:{language:'de',limitPreset:'casual'}},{roomId:'../room'},{extra:true}])
      await assert.rejects(f.post(f.bodyOf(view,patch)),code('studio_release_invalid',422));
    assert.deepEqual(await f.persisted(),changed);
  });

  await t.test('K05 material gate: no approved speech in the room language blocks and refuses before Blob verification',async()=>{
    await f.saveDraft('north-a',{language:'en',limitPreset:'casual'});
    const view=await f.read(),unavailable={area:'speech',code:'studio_room_game_material_unavailable',materialReason:'native_material_speech_unbound'};
    assert.equal(view.ready,false);assert.deepEqual(view.blockers,[unavailable]);
    const before=await f.persisted(),verified=f.io.verified;
    await assert.rejects(f.publish(view),code('studio_room_game_material_unavailable',422,{materialReason:'native_material_speech_unbound'}));
    assert.deepEqual(await f.persisted(),before);assert.equal(f.io.verified,verified);
  });

  await t.test('the neighbour room keeps its binding; a changed presentation rebinds it with its own settings',async()=>{
    await f.saveDraft('north-b',{language:'sv',limitPreset:'high'});
    const first=await f.publish(await f.read('north-b'));
    const neighbour=async()=>({binding:await binding('north-b'),
      heads:await f.rows('SELECT version FROM croupier_game.shared_table_config_heads WHERE room_id=$1',[room('north-b')]),
      configs:await f.rows('SELECT version,body FROM croupier_game.shared_table_configs WHERE room_id=$1 ORDER BY version',[room('north-b')])});
    const kept=await neighbour();assert.equal(kept.binding,first.configVersion);
    await f.saveDraft('north-a',{language:'sv',limitPreset:'casual'});
    const view=await f.read();
    assert.deepEqual(view.affectedRooms,[{id:room('north-b'),name:room('north-b'),bound:true,rebinds:false}]);
    const receipt=await f.publish(view);
    assert.deepEqual(await neighbour(),kept,'publishing room A leaves room B\'s binding, head and config untouched');
    assert.equal(await binding('north-a'),receipt.configVersion);
    // A new frozen candidate (changed media metadata) rebinds B: same settings, new package revision.
    const idle=f.source.records[0],media=await f.raw.getMedia(idle.id);
    await f.raw.classifyMedia(idle.id,{sha256:idle.sha256,expectedRevision:media.revision,metadata:{...media.classification,label:'Ny etikett'},actor:'fixture'});
    await f.saveDraft('north-a',{language:'sv',limitPreset:'prive'});
    const next=await f.read();
    assert.deepEqual(next.blockers,[]);assert.deepEqual(next.affectedRooms,[{id:room('north-b'),name:room('north-b'),bound:true,rebinds:true}]);
    const second=await f.publish(next),rebound=await neighbour(),pack=await f.direct.getCurrentPackage('north');
    assert.deepEqual(f.checked.at(-1),[],'a relabelled clip is the same Blob object and is not checked again');
    assert.equal(second.packageRevision,receipt.packageRevision+1);assert.notEqual(rebound.binding,kept.binding);
    const body=JSON.parse(rebound.configs.find(row=>row.version===rebound.binding).body);
    assert.deepEqual([body.language,body.limitPreset,body.packageRevision],['sv','high',pack.revision]);
    assert.equal(rebound.heads[0].version,rebound.binding);
  });

  await t.test('a neighbour whose material J08 cannot rebind blocks the preview and is a 422 with its material reason',async()=>{
    // En ny fryst kandidat (ändrad metadata) binder om grannrummet B.
    const idle=f.source.records[0],media=await f.raw.getMedia(idle.id);
    await f.raw.classifyMedia(idle.id,{sha256:idle.sha256,expectedRevision:media.revision,metadata:{...media.classification,label:'Grannrummet binds om'},actor:'fixture'});
    const version=await binding('north-b'),[{body:original}]=await f.rows('SELECT body FROM croupier_game.shared_table_configs WHERE room_id=$1 AND version=$2',[room('north-b'),version]);
    const store=async change=>{const value=JSON.parse(original);change(value);
      await f.pool.query('UPDATE croupier_game.shared_table_configs SET body=$3 WHERE room_id=$1 AND version=$2',[room('north-b'),version,JSON.stringify(value)]);};
    try {
      for(const [change,materialReason] of [
        // Icke-nativt material: J08 vägrar en ändrad presentation (fail utan skäl).
        [value=>{value.material.revision='legacy-room-material';delete value.material.film;},undefined],
        // Nativt material på ett språk utan godkänt tal: J08:s omlösning kastar med skäl.
        [value=>{value.language='en';value.material.language='en';},'native_material_speech_unbound']]) {
        await store(change);
        const view=await f.read();
        const blocker={area:'rooms',code:'studio_room_game_material_unavailable',roomId:room('north-b'),...(materialReason?{materialReason}:{})};
        assert.equal(view.ready,false);assert.deepEqual(view.blockers,[blocker]);
        const before=await f.persisted();
        await assert.rejects(f.publish(view),error=>code('studio_room_game_material_unavailable',422)(error)&&error.materialReason===materialReason);
        assert.deepEqual(await f.persisted(),before);
      }
    } finally {
      await f.pool.query('UPDATE croupier_game.shared_table_configs SET body=$3 WHERE room_id=$1 AND version=$2',[room('north-b'),version,original]);
    }
  });

  await t.test('HTTP: exact read query, {error, code, step} and runtime negotiation before SQL',async()=>{
    const origin='https://studio.invalid',transactions=[];
    const mutationTransaction=createNativePresentationMutationTransaction({repository:f.repository,boDb:{transaction:work=>work()},pool:f.pool,scope:f.scope});
    const http=createStudioAdminApi({authorize:async()=>({...actor,scope:f.scope}),allowedOrigins:[origin],publicHosts:['studio.invalid'],
      handlers:f.api.handlers,preparations:f.api.preparations,mutationTransaction:(work,options)=>{transactions.push(options);return mutationTransaction(work,options);}});
    for(const query of ['operatorId=north','operatorId=north&roomId=r1-north-a&roomId=x','operatorId=north&roomId=r1-north-a&gameConfig=x','operatorId=north&roomId=../x'])
      assert.equal(isPresentationRoomReadQuery('GET',new URL(`${origin}/admin-app/api/admin/room-release?${query}`)),false,query);
    assert.equal(isPresentationRoomReadQuery('GET',new URL(`${origin}/admin-app/api/admin/room-release?operatorId=north&roomId=r1-north-a`)),true);
    assert.equal((await http.handle(new Request(`${origin}/admin-app/api/admin/room-release?operatorId=north`))).status,404);
    await f.saveDraft('north-a',{language:'sv',limitPreset:'casual'});
    const io={...f.io},read=await http.handle(new Request(`${origin}/admin-app/api/admin/room-release?operatorId=north&roomId=${room('north-a')}`));
    assert.equal(read.status,200);assert.equal(read.headers.get('cache-control'),'private, no-store');assert.deepEqual(f.io,io);
    const view=await read.json();assert.equal(view.ready,true);
    const foreign=await http.handle(new Request(`${origin}/admin-app/api/admin/room-release?operatorId=south&roomId=${room('north-a')}`));
    assert.equal(foreign.status,404);assert.deepEqual(await foreign.json(),{error:'studio_room_not_found',code:'studio_room_not_found'});
    const request=body=>new Request(`${origin}/admin-app/api/admin/operator-package`,{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify(body)});
    const stale=await http.handle(request(f.bodyOf(view,{previewToken:'f'.repeat(64)})));
    assert.equal(stale.status,409);assert.deepEqual(await stale.json(),{error:'studio_release_preview_stale',code:'studio_release_preview_stale'});
    const old=await http.handle(request(f.bodyOf(view,{expectedPackageRevision:1})));
    assert.equal(old.status,409);assert.deepEqual(await old.json(),{error:'studio_conflict',code:'studio_conflict',step:'package'});
    const invalid=await http.handle(request(f.bodyOf(view,{gameConfig:{language:'sv',limitPreset:'custom'}})));
    assert.equal(invalid.status,422);assert.deepEqual(await invalid.json(),{error:'studio_release_invalid',code:'studio_release_invalid'});
    const published=await http.handle(request(f.bodyOf(view)));
    assert.equal(published.status,200);assert.equal((await published.json()).packageRevision,view.revisions.package+1);
    const options=transactions.at(-1);
    assert.deepEqual(options.presentationDocuments,['project','administration']);assert.deepEqual(options.presentationOperatorIds,['north']);
    assert.equal(options.presentationMutation[0].kind,'presentation-package');
    assert.deepEqual(options.presentationMutation.slice(1),[{kind:'administration',value:{roomGameConfigs:[]}},{kind:'native-film-planning',value:{}}]);
    const repeat=await http.handle(request(f.bodyOf(view)));
    assert.equal(repeat.status,409);assert.deepEqual(await repeat.json(),{error:'studio_conflict',code:'studio_conflict',step:'package'});
  });

  await t.test('company isolation, role and scope, and J08 CAS: one concurrent winner, a moved room head is a conflict',async()=>{
    for(const [name,operatorId] of [['north-a','south'],['south','north'],['missing','north']])
      await assert.rejects(f.read(name,operatorId),code('studio_room_not_found',404));
    await assert.rejects(f.read('north-a','north',{actor:{user:'partner',role:'partner'}}),{statusCode:403});
    await assert.rejects(f.read('north-a','north',{scope:{...f.scope,workspaceId:'other'}}),{statusCode:403});
    await f.saveDraft('north-a',{language:'sv',limitPreset:'high'});
    const view=await f.read(),before=await f.persisted();
    await assert.rejects(f.post(f.bodyOf(view,{operatorId:'south'})),code('studio_room_not_found',404));
    await assert.rejects(f.post(f.bodyOf(view),{actor:{user:'partner',role:'partner'}}),{statusCode:403});
    assert.deepEqual(await f.persisted(),before);
    // Two preparations of the same preview: one commits, the other meets the package CAS.
    const context={body:f.bodyOf(view),actor,scope:f.scope},prepare=()=>f.api.preparations.get(POST)(context);
    const [one,two]=[await prepare(),await prepare()];
    const outcomes=await Promise.allSettled([one,two].map(prepared=>f.api.handlers.get(POST)({...context,prepared})));
    assert.equal(outcomes.filter(row=>row.status==='fulfilled').length,1);
    assert.ok(code('studio_conflict',409,{step:'package'})(outcomes.find(row=>row.status==='rejected').reason));
    assert.equal((await f.direct.getCurrentPackage('north')).revision,view.revisions.package+1);
    await assert.rejects(f.api.handlers.get(POST)({...context,prepared:{...one}}),code('studio_release_invalid',422),'a copied preparation never writes');
    // Varje revision läses om under låset: en ändring efter förberedelsen är 409 och skriver inget.
    await f.saveDraft('north-a',{language:'sv',limitPreset:'casual'});
    const late=async(change,check)=>{
      const fresh=await f.read(),later={body:f.bodyOf(fresh),actor,scope:f.scope};
      assert.equal(fresh.ready,true,JSON.stringify(fresh.blockers));
      const prepared=await f.api.preparations.get(POST)(later);
      await change();const stable=await f.persisted();
      await assert.rejects(f.api.handlers.get(POST)({...later,prepared}),check);
      assert.deepEqual(await f.persisted(),stable);
    };
    await late(async()=>{const doc=await f.raw.readDocument('project');
      await f.raw.saveDocument('project',{value:{...doc.value,lanes:doc.value.lanes.map((lane,index)=>index?lane:{...lane,label:`${lane.label} (ändrad)`})},expectedRevision:doc.revision,actor:'fixture'});},
    code('studio_conflict',409,{step:'project'}));
    await late(()=>f.saveDraft('north-b',{language:'sv',limitPreset:'prive'}),code('studio_conflict',409,{step:'administration'}));
    // Det nativa materialet binder varje infångad post för dealern; omkontrollen av de infångade
    // medieposterna svarar före materialkontrollen (som annars ger 422).
    const action=f.source.records.find(row=>row.classification.kind==='action');
    await late(async()=>{const media=await f.raw.getMedia(action.id);
      await f.raw.classifyMedia(action.id,{sha256:action.sha256,expectedRevision:media.revision,metadata:{...media.classification,label:'Ändrad efter förberedelsen'},actor:'fixture'});},
    code('studio_conflict',409,{step:'media'}));
    // Another writer moved room A's head without a package: the J08 head CAS refuses and nothing is written.
    await f.saveDraft('north-a',{language:'sv',limitPreset:'casual'});
    const moved='room-config-00000000-0000-4000-8000-000000000099',ready=await f.read();
    await f.pool.query('INSERT INTO croupier_game.shared_table_configs(room_id,version,body) VALUES($1,$2,$3)',[room('north-a'),moved,'{}']);
    await f.pool.query('UPDATE croupier_game.shared_table_config_heads SET version=$2 WHERE room_id=$1',[room('north-a'),moved]);
    const stable=await f.persisted();
    await assert.rejects(f.publish(ready),code('studio_conflict',409,{step:'room_config_head'}));
    assert.deepEqual(await f.persisted(),stable);
    // From north-b's side the moved head is a blocker for north-a, as J08 refuses it there too (409).
    assert.deepEqual((await f.read('north-b')).blockers.filter(row=>row.area==='rooms'),
      [{area:'rooms',code:'studio_room_game_material_unavailable',roomId:room('north-a'),roomReason:'unreadable'}]);
    await f.pool.query('UPDATE croupier_game.shared_table_config_heads SET version=$2 WHERE room_id=$1',[room('north-a'),await binding('north-a')]);
  });

  await t.test('company material changed after the preparation is a 409 at step materials',async()=>{
    const materials=sql=>createOperatorMaterialStore({sql,scope:f.scope});
    const api=createOperatorPackageApi({pool:f.pool,scope:f.scope,repository:f.repository,videoRegistry:f.videoRegistry,materials});
    const view=await api.handlers.get(GET)({actor,scope:f.scope,
      request:new Request(`https://studio.invalid/admin-app/api/admin/room-release?operatorId=north&roomId=${room('north-b')}`)});
    assert.equal(view.ready,true,JSON.stringify(view.blockers));
    const context={body:f.bodyOf(view),actor,scope:f.scope},prepared=await api.preparations.get(POST)(context);
    const materialId='0d0d0d0d-0000-4000-8000-00000000b0f1',sha256='6'.repeat(64);
    await materials(f.pool).appendMaterial({actor:'staff-1',audit:{actorId:'staff-1',accessClass:'internal-admin',requestId:randomUUID()},
      operatorId:'north',materialId,expectedRevision:0,state:'pending',source:'upload',asset:{schemaVersion:1,id:materialId,role:'background',
        label:'Bolagets bakgrund',sha256,size:4096,contentType:'image/png',width:1920,height:1080,pathname:`croupier/media/backgrounds/${materialId}/${sha256}.png`}});
    const stable=await f.persisted();
    await assert.rejects(api.handlers.get(POST)({...context,prepared}),code('studio_conflict',409,{step:'materials'}));
    assert.deepEqual(await f.persisted(),stable);
  });

  await t.test('an open appearance draft blocks a caller without the right to publish appearance, as before',async()=>{
    await f.saveDraft('north-b',{language:'sv',limitPreset:'casual'});
    const ready=await f.read('north-b'),context={body:f.bodyOf(ready),actor,scope:f.scope};
    assert.equal(ready.ready,true,JSON.stringify(ready.blockers));assert.equal(ready.appearanceDraft,null);
    const prepared=await f.api.preparations.get(POST)(context);
    const pack=await f.direct.getCurrentPackage('north');
    await f.direct.saveBrandingDraft({actor:'partner-1',operatorId:'north',expectedDraftRevision:0,expectedPackageRevision:pack.revision,branding:{color:'#112233'}});
    const view=await f.read('north-b');
    assert.equal(view.ready,false);assert.deepEqual(view.blockers,[{area:'roomChoices',code:'studio_room_choices_draft_pending',draftRevision:1}]);
    assert.deepEqual(view.appearanceDraft,{revision:1,included:false});assert.equal(view.changes.some(row=>row.area==='appearance'),false);
    const before=await f.persisted();
    await assert.rejects(f.publish(view),code('studio_room_choices_draft_pending',409));
    // Ett utkast sparat efter förberedelsen stoppas under låset.
    await assert.rejects(f.api.handlers.get(POST)({...context,prepared}),code('studio_room_choices_draft_pending',409));
    assert.deepEqual(await f.persisted(),before);
  });

});

// Preview 29 Oct 2026: a new room was open and published (package version 2) without game settings; the lobby
// offered it and the shared table refused every seat. The registered catalog now flags it for Admin and the lobby
// until the room's Publicera binds its settings, read here from the rows this publication writes.
test('a room whose speech slots hold silent gestures releases without any approved take or line language',async t=>{
  const f=await releaseFixture(t,{material:{silentGestureSlots:['blackjack','dealerblackjack','dealerbust','double','goodluck','insurance','lose','placebets','push','win']}});
  await f.saveDraft('north-a',{language:'en',limitPreset:'prive'});
  const view=await f.read();
  assert.equal(view.ready,true,JSON.stringify(view.blockers));
  assert.equal(view.candidate.speech.length,10);
  assert.ok(view.candidate.speech.every(row=>row.silentGesture===true&&row.language===null&&row.takeId===null&&row.approvedBy===null));
  const receipt=await f.publish(view);
  const [stored]=await f.rows('SELECT body FROM croupier_game.shared_table_configs WHERE room_id=$1 AND version=$2',[f.id('north-a'),receipt.configVersion]);
  const config=JSON.parse(stored.body);
  assert.equal(config.language,'en');assert.match(config.material.revision,/^native-film-v2-[a-f0-9]{64}$/);
  for(const row of f.source.records.filter(item=>item.classification.silentGesture))assert.ok(config.material.media.some(ref=>ref.id===row.id));
});

test('an open room without published game settings is flagged in Admin and the lobby until the room release binds them',async t=>{
  const f=await releaseFixture(t),store=await createOperatorStore({sql:f.pool,scope:f.scope});
  const policy={readSaved:async()=>{
    const project=await f.raw.readDocument('project'),administration=await f.raw.readDocument('administration');
    return {project:project.value,administration:administration.value,projectRevision:project.revision,administrationRevision:administration.revision};
  }};
  const flagged=async()=>{
    const catalog=await registeredDesignCatalog({store,policy});
    return {admin:catalog.administration.rooms.filter(row=>row.settingsMissing).map(row=>row.id).sort(),
      lobby:catalog.lobby.catalogs.flatMap(row=>row.rooms.filter(room=>room.status==='preparing').map(room=>room.id)).sort(),
      open:catalog.lobby.catalogs.flatMap(row=>row.rooms.filter(room=>!room.status).map(room=>room.id)).sort()};
  };
  const all=['north-a','north-b','south'].map(f.id).sort();
  const before=await flagged();
  assert.deepEqual(before.admin,all,'every published room without settings is flagged');
  assert.deepEqual(before.open,[],'no room is offered as open without settings');
  assert.deepEqual(before.lobby,all,'the lobby lists them as being prepared');
  assert.deepEqual(await f.rows('SELECT room_id FROM croupier_game.shared_table_config_heads WHERE room_id LIKE $1',[`r%-%`]),[],'no head yet: the table would refuse with room_config_missing');
  await f.saveDraft('north-a',{language:'sv',limitPreset:'prive'});
  const receipt=await f.publish(await f.read());
  const [head]=await f.rows('SELECT version FROM croupier_game.shared_table_config_heads WHERE room_id=$1',[f.id('north-a')]);
  assert.equal(head.version,receipt.configVersion);
  const after=await flagged();
  assert.deepEqual(after.admin,['north-b','south'].map(f.id).sort(),'only the published room loses its warning; its sibling and the other company keep theirs');
  assert.deepEqual(after.lobby,['north-b','south'].map(f.id).sort());
  assert.deepEqual(after.open,[f.id('north-a')],'the lobby offers the room once its settings are published');
  // Granskning PR #642: the table also refuses a binding whose published head is missing (room_config_missing).
  // Admin and the lobby read the same head, so they say the same as the table.
  await f.pool.query('DELETE FROM croupier_game.shared_table_config_heads WHERE room_id=$1',[f.id('north-a')]);
  const headless=await flagged();
  assert.deepEqual(headless.admin,all,'a binding without its published head is flagged in Admin');
  assert.deepEqual(headless.lobby,all,'and shown as being prepared in the lobby');
  assert.deepEqual(headless.open,[]);
});

test('without the 009 game-settings storage the preview blocks and publication is a 503 before any write',async t=>{
  const f=await releaseFixture(t,{without009:true});
  assert.equal((await f.rows("SELECT to_regclass('croupier_game.shared_table_configs')::text AS configs"))[0].configs,null);
  await f.saveDraft('north-a',{language:'sv',limitPreset:'prive'});
  const view=await f.read(),before=await f.persisted();
  assert.equal(view.ready,false);assert.ok(view.blockers.some(row=>row.code==='studio_room_config_storage_missing'));
  await assert.rejects(f.publish(view),code('studio_room_config_storage_missing',503));
  assert.deepEqual(await f.persisted(),before);
});

// The limit that applies is min(the engine's advertised packageLimit, the storage's). Bolagets paket
// är redan över 30 720 tecken: med Studio 026 (fixturens PostgreSQL) och en motor som annonserar
// v50 publiceras det; utan annonsen (406) eller med 020:s lagring gäller 30 720 före varje skrivning.
test('a package over 30720 characters publishes with 026 and v50, and without either the publication is refused before any write',async t=>{
  const f=await releaseFixture(t,{largeNotes:true});
  await f.saveDraft('north-a',{language:'sv',limitPreset:'prive'});
  const current=await f.direct.getCurrentPackage('north');
  assert.ok(current.branding._scoutPresentation.data.length>30720,'the fixture package is over the old limit');
  assert.ok(canonicalStudioJson(current.branding).length>32768,'stored past the 020 CHECK, so 026 is applied');
  for(const [change,label] of [[()=>{f.limits.engineVersion=49;},'motor utan v50'],[()=>{f.limits.storage={brandingLimit:32768,packageLimit:30720};},'lagring 020']]){
    // A package already over 30 720 exists only if v50 and 026 held when it was written, so these
    // states follow a rollback. The preview may rewrite it at its own size, but the publication
    // still meets the engine's and the storage's limit before SQL: 413 naming 30 720, no write.
    change();
    const view=await f.read(),before=await f.persisted();
    await assert.rejects(f.publish(view),error=>error?.code===PRESENTATION_PACKAGE_TOO_LARGE&&error.statusCode===413
      &&presentationPackageSize(error.details)?.limit===30720&&error.details.size>30720);
    assert.deepEqual(await f.persisted(),before,label);
    f.limits.engineVersion=null;f.limits.storage=null;
  }
  const view=await f.read();
  assert.deepEqual(view.blockers,[]);assert.equal(view.ready,true);
  const receipt=await f.publish(view),pack=await f.direct.getCurrentPackage('north'),envelope=pack.branding._scoutPresentation;
  assert.equal(receipt.ok,true);assert.equal(pack.revision,receipt.packageRevision);
  assert.ok(envelope.data.length>30720&&envelope.data.length<=122880);
  t.diagnostic(`kuvert ${envelope.data.length} tecken, branding ${canonicalStudioJson(pack.branding).length} tecken`);
  assert.equal(readPackagePresentation(pack).lanes.length,pack.lanes.length);
});

test('the release error body carries the size of a publication that does not fit, and only a valid one',()=>{
  assert.ok(ROOM_RELEASE_CODES.includes(PRESENTATION_PACKAGE_TOO_LARGE));
  const error=Object.assign(new StudioStorageError(PRESENTATION_PACKAGE_TOO_LARGE,413),{details:{size:30812,limit:30720,measure:'compressed',extra:'x'}});
  assert.deepEqual(roomReleaseErrorBody(error,413),{error:PRESENTATION_PACKAGE_TOO_LARGE,code:PRESENTATION_PACKAGE_TOO_LARGE,
    details:{size:30812,limit:30720,measure:'compressed'}});
  for(const details of [undefined,{size:1,limit:2,measure:'compressed'},{size:3,limit:2,measure:'private path'}])
    assert.deepEqual(roomReleaseErrorBody(Object.assign(new StudioStorageError(PRESENTATION_PACKAGE_TOO_LARGE,413),{details}),413),
      {error:PRESENTATION_PACKAGE_TOO_LARGE,code:PRESENTATION_PACKAGE_TOO_LARGE});
  assert.equal(roomReleaseErrorBody(new StudioStorageError('studio_invalid_presentation',413),413),null);
});

// Som i produktionen: bolagets version är publicerad med det tidigare upplevelseformatet (full
// precision) och fyra spelbord har bundna spelinställningar, tre av dem i miljöer med upplevelse.
// Med den nya skrivaren publiceras ETT spelbord; de oförändrade upplevelserna är samma miljö.
test('a version frozen with full-precision experiences: one room publishes, its three neighbours neither rebind nor block',async t=>{
  const f=await releaseFixture(t),names=['north-a','north-b','north-c','north-d'];
  const project=await f.raw.readDocument('project'),base=project.value.lanes.find(lane=>lane.id===f.lane);
  const experiences=[1,2,3].map(n=>fullBackgroundExperienceFixture({seed:`release-experience-${n}`}));
  const laneIds=experiences.map((_,n)=>`${f.lane}-upplevelse-${n+1}`);
  const lanes=experiences.map(({experience,background},n)=>({...structuredClone(base),id:laneIds[n],label:`Upplevelse ${n+1}`,
    layers:{...structuredClone(base.layers),background:{enabled:true,mode:'image',default:background.id,allowed:[background.id]}},backgroundExperience:experience}));
  await f.raw.saveDocument('project',{expectedRevision:project.revision,actor:'fixture',layerMeasurementAuthority,value:{...project.value,
    layerAssets:[...(project.value.layerAssets??[]),...experiences.flatMap(row=>row.assets)],lanes:[...project.value.lanes,...lanes]}});
  await f.post({operatorId:'north',lanes:[f.lane,...laneIds]});
  // The same version as the earlier writer froze it: every experience with its exact saved geometry.
  const captured=await f.direct.getCurrentPackage('north'),presentation=readPackagePresentation(captured);
  const old=validatePresentationPackage({...presentation,lanes:presentation.lanes.map(lane=>{
    const index=laneIds.indexOf(lane.id);return index<0?lane:{...lane,backgroundExperience:structuredClone(experiences[index].experience)};})});
  const rooms=names.map((name,index)=>({schemaVersion:2,id:f.id(name),name:f.id(name),operatorId:'north',
    presentationLaneId:index?laneIds[index-1]:f.lane,gameLaneId:'fixture-lane',state:'live'}));
  await f.direct.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:captured.revision,lanes:captured.lanes,games:captured.games,
    tables:rooms.map(room=>room.id),rooms,branding:withPackagePresentation(captured.branding,old,{allowExtended:true})});
  // Every room's settings bound to that version by the existing J08 writer, which does not capture again.
  const configs=createRoomGameConfigApi({repository:f.raw,scope:f.scope,resolveMaterial:input=>resolveNativeRoomGameMaterial(input,{version:2})});
  for(const name of names){
    const draft=await f.saveDraft(name,{language:'sv',limitPreset:'casual'});
    const admin=await f.raw.readDocument('administration'),pack=await f.direct.getCurrentPackage('north');
    await withNativeFilmedPlanningReadiness(true,()=>configs.handlers.get('POST /admin-app/api/admin/room-game-config')({actor,scope:f.scope,body:{action:'publish',
      operatorId:'north',roomId:f.id(name),expectedAdministrationRevision:admin.revision,expectedPackageRevision:pack.revision,expectedDraftRevision:draft.draft.revision}}));
  }
  const before=await f.direct.getCurrentPackage('north'),frozen=readPackagePresentation(before);
  assert.equal(canonicalStudioJson(frozen),canonicalStudioJson(old),'the published version keeps the full-precision experiences');
  assert.equal(Object.keys(before.branding.roomGameConfigVersions).length,4);

  await t.test('publishing one room keeps the version and every neighbour configuration',async()=>{
    await f.saveDraft('north-b',{language:'sv',limitPreset:'high'});
    const view=await f.read('north-b');
    t.diagnostic(`förhandsvisning: ready=${view.ready}, hinder=${JSON.stringify(view.blockers)}, ändringar=${JSON.stringify(view.changes.map(row=>row.area))}, `
      +`grannar=${JSON.stringify(view.affectedRooms.map(row=>[row.name,row.bound,row.rebinds]))}`);
    assert.equal(view.ready,true,JSON.stringify(view.blockers));assert.deepEqual(view.blockers,[]);
    assert.deepEqual(view.changes.map(row=>row.area),['settings'],'an unchanged experience is not a changed presentation');
    assert.deepEqual(view.affectedRooms.map(row=>[row.id,row.bound,row.rebinds]),
      names.filter(name=>name!=='north-b').map(name=>[f.id(name),true,false]));
    await f.publish(view);
    const after=await f.direct.getCurrentPackage('north');
    assert.equal(canonicalStudioJson(readPackagePresentation(after)),canonicalStudioJson(old),'the frozen experiences keep their exact bytes');
    for(const name of names.filter(name=>name!=='north-b'))
      assert.equal(after.branding.roomGameConfigVersions[f.id(name)],before.branding.roomGameConfigVersions[f.id(name)],name);
    assert.notEqual(after.branding.roomGameConfigVersions[f.id('north-b')],before.branding.roomGameConfigVersions[f.id('north-b')]);
  });

  await t.test('an edited experience freezes compact, the unchanged ones keep their bytes',async()=>{
    const saved=await f.raw.readDocument('project'),value=structuredClone(saved.value);
    const edited=value.lanes.find(lane=>lane.id===laneIds[1]).backgroundExperience.profile.zones.find(zone=>!zone.mask&&!zone.description);
    edited.label='Bardisk ny';
    await f.raw.saveDocument('project',{value,expectedRevision:saved.revision,actor:'fixture'});
    await f.saveDraft('north-c',{language:'sv',limitPreset:'high'});
    const view=await f.read('north-c');
    assert.equal(view.ready,true,JSON.stringify(view.blockers));
    const previous=await f.direct.getCurrentPackage('north');
    await f.publish(view);
    const after=readPackagePresentation(await f.direct.getCurrentPackage('north')),lane=id=>after.lanes.find(row=>row.id===id).backgroundExperience;
    assert.deepEqual(lane(laneIds[1]),compactBackgroundExperience(value.lanes.find(row=>row.id===laneIds[1]).backgroundExperience));
    assert.notDeepEqual(lane(laneIds[1]),value.lanes.find(row=>row.id===laneIds[1]).backgroundExperience);
    for(const index of [0,2])assert.equal(canonicalStudioJson(lane(laneIds[index])),canonicalStudioJson(experiences[index].experience));
    const current=await f.direct.getCurrentPackage('north');
    assert.equal(current.revision,previous.revision+1);
    // Rooms in other environments keep their settings: their own frozen content did not change.
    for(const name of ['north-a','north-b','north-d'])
      assert.equal(current.branding.roomGameConfigVersions[f.id(name)],previous.branding.roomGameConfigVersions[f.id(name)],name);
  });
});

// Varje Spara utkast ger en ny projektrevision, och den fryses in i presentationen. Revisionen ensam är
// ingen ändring: spelbordet visar inte "Redo", men previewToken binder den och den följer med i nästa publicering.
test('a save without a content change is nothing to publish; a real change still is, and the token still binds the revisions',async t=>{
  const f=await releaseFixture(t),room=name=>f.id(name);
  const binding=async name=>(await f.direct.getCurrentPackage('north')).branding.roomGameConfigVersions[room(name)];
  const saveProject=async(change=value=>value)=>{const doc=await f.raw.readDocument('project');
    return (await f.raw.saveDocument('project',{value:change(structuredClone(doc.value)),expectedRevision:doc.revision,actor:'fixture'})).revision;};
  for(const name of ['north-a','north-b']){await f.saveDraft(name,{language:'sv',limitPreset:'casual'});await f.publish(await f.read(name));}
  const live=await f.read();
  assert.equal(live.changed,false);

  await t.test('two project revisions with the same content are unchanged, and no neighbour rebinds or blocks',async()=>{
    const revision=await saveProject(),view=await f.read(),frozen=readPackagePresentation(await f.direct.getCurrentPackage('north'));
    assert.notEqual(revision,live.revisions.project);assert.equal(view.revisions.project,revision);assert.notEqual(frozen.projectRevision,revision);
    assert.equal(view.changed,false);assert.equal(view.ready,false);assert.deepEqual(view.changes,[]);assert.deepEqual(view.blockers,[]);
    assert.deepEqual(view.affectedRooms,[{id:room('north-b'),name:room('north-b'),bound:true,rebinds:false}]);
    await assert.rejects(f.publish(view),code('studio_release_invalid',422,{reason:'studio_release_unchanged'}));
  });

  await t.test('the preview token still binds the project revision',async()=>{
    const view=await f.read(),before=await f.persisted();
    assert.notEqual(view.previewToken,live.previewToken,'same content, another revision: another token');
    await assert.rejects(f.publish(live),code('studio_conflict',409,{step:'project'}));
    await assert.rejects(f.post(f.bodyOf(live,{expectedProjectRevision:view.revisions.project})),code('studio_release_preview_stale',409));
    assert.deepEqual(await f.persisted(),before);
  });

  await t.test('a neighbour with non-native material is no blocker: J08 keeps its binding, and the publication freezes the new revision',async()=>{
    const version=await binding('north-b'),[{body:original}]=await f.rows('SELECT body FROM croupier_game.shared_table_configs WHERE room_id=$1 AND version=$2',[room('north-b'),version]);
    const stored=JSON.parse(original);stored.material.revision='legacy-room-material';delete stored.material.film;
    await f.pool.query('UPDATE croupier_game.shared_table_configs SET body=$3 WHERE room_id=$1 AND version=$2',[room('north-b'),version,JSON.stringify(stored)]);
    try {
      await f.saveDraft('north-a',{language:'sv',limitPreset:'prive'});
      const view=await f.read();
      assert.equal(view.ready,true,JSON.stringify(view.blockers));assert.deepEqual(view.blockers,[]);
      assert.deepEqual(view.changes.map(row=>row.area),['settings'],'only the settings differ');
      assert.deepEqual(view.affectedRooms,[{id:room('north-b'),name:room('north-b'),bound:true,rebinds:false}]);
      await f.publish(view);
      assert.equal(await binding('north-b'),version);
      assert.equal(readPackagePresentation(await f.direct.getCurrentPackage('north')).projectRevision,view.revisions.project,'the frozen bytes carry the saved revision');
    } finally {
      await f.pool.query('UPDATE croupier_game.shared_table_configs SET body=$3 WHERE room_id=$1 AND version=$2',[room('north-b'),version,original]);
    }
  });

  await t.test('a real content change is still a change',async()=>{
    await saveProject(value=>({...value,lanes:value.lanes.map(lane=>lane.id===f.lane?{...lane,label:`${lane.label} (ändrad)`}:lane)}));
    const view=await f.read();
    assert.equal(view.changed,true);assert.equal(view.ready,true,JSON.stringify(view.blockers));
    // Exactly what goes along: the room's own scene, whose name changed. The neighbour on the same scene rebinds.
    const label=(await f.raw.readDocument('project')).value.lanes.find(lane=>lane.id===f.lane).label;
    assert.deepEqual(view.changes,[{area:'package',lanes:[{id:f.lane,label,parts:['name'],own:true}],dealers:[]}]);
    assert.deepEqual(view.affectedRooms,[{id:room('north-b'),name:room('north-b'),bound:true,rebinds:true}]);
  });
});

// Andra versionen (ADMIN-FORENKLING §7 punkt 3): bolagets utseendeutkast följer med i samma
// transaktion för den som får publicera utseende. Egen fixtur: provet ovan flyttar north-a:s huvud.
test('room release with the company appearance draft in the same transaction',async t=>{
  const f=await releaseFixture(t);
  const room=name=>f.id(name);
  // Andra versionen: utkastet följer med i samma transaktion för den som får publicera utseende.
  const as=(who,view,extra={})=>{const context={body:f.bodyOf(view),actor:who,scope:f.scope,...extra};
    return f.api.preparations.get(POST)(context).then(prepared=>({context,prepared}));};
  const latestDraft=async operatorId=>(await f.rows(`SELECT draft_revision::int,action,published_package_revision::int,base_package_revision::int FROM croupier_studio.operator_branding_drafts
    WHERE environment_id=$1 AND operator_id=$2 ORDER BY draft_revision DESC LIMIT 1`,[f.scope.environment,operatorId]))[0];

  await t.test('the appearance draft is a changed area and is published and consumed in the same transaction',async()=>{
    await f.saveDraft('north-a',{language:'sv',limitPreset:'prive'});
    const start=await f.direct.getCurrentPackage('north');
    await f.direct.saveBrandingDraft({actor:'partner-1',operatorId:'north',expectedDraftRevision:0,expectedPackageRevision:start.revision,branding:{color:'#112233'}});
    const southPack=await f.direct.getCurrentPackage('south');
    await f.direct.saveBrandingDraft({actor:'partner-2',operatorId:'south',expectedDraftRevision:0,expectedPackageRevision:southPack.revision,branding:{color:'#445566'}});
    // Utseendes egen granskning gäller: bordsfärgen går inte att ändra i den här miljön.
    const misfit=await f.read('north-a','north',{actor:designer}),untouched=await f.persisted();
    assert.equal(misfit.ready,false);assert.deepEqual(misfit.appearanceDraft,{revision:1,included:true});
    assert.deepEqual(misfit.blockers,[{area:'roomChoices',code:'studio_release_invalid',reason:'studio_room_choices_draft_invalid'}]);
    await assert.rejects(f.post(f.bodyOf(misfit),{actor:designer}),code('studio_release_invalid',422,{reason:'studio_room_choices_draft_invalid'}));
    assert.deepEqual(await f.persisted(),untouched);
    const before=await f.direct.getCurrentPackage('north');
    await f.direct.saveBrandingDraft({actor:'partner-1',operatorId:'north',expectedDraftRevision:1,expectedPackageRevision:before.revision,branding:{dealer:'dragan'}});
    const view=await f.read('north-a','north',{actor:designer});
    assert.equal(view.ready,true,JSON.stringify(view.blockers));assert.deepEqual(view.blockers,[]);
    assert.deepEqual(view.appearanceDraft,{revision:2,included:true});assert.equal(view.revisions.brandingDraft,2);
    const appearance=view.changes.find(row=>row.area==='appearance');
    assert.equal(appearance.draftRevision,2);assert.ok(appearance.changes.some(row=>row.roomId===null&&row.key==='dealer'&&row.after==='dragan'),JSON.stringify(appearance));
    assert.ok(view.changes.some(row=>row.area==='settings'));
    // Samma förhandsvisning utan rätten är en annan: utkastet hindrar i stället.
    assert.notEqual((await f.read('north-a')).previewToken,view.previewToken);
    const {context,prepared}=await as(designer,view);
    const receipt=await f.api.handlers.get(POST)({...context,prepared}),after=await f.direct.getCurrentPackage('north');
    assert.equal(receipt.packageRevision,before.revision+1);assert.equal(after.revision,before.revision+1,'one package revision for settings and appearance');
    assert.equal(receipt.appearanceDraftRevision,2);assert.deepEqual(receipt.changes,view.changes);
    assert.equal(after.branding.dealer,'dragan');assert.equal(after.branding.roomGameConfigVersions[room('north-a')],receipt.configVersion);
    // Samma journalrad som "Publicera granskat utkast": draft.publish med det nya paketets revision.
    assert.deepEqual(await latestDraft('north'),{draft_revision:3,action:'draft.publish',published_package_revision:after.revision,base_package_revision:before.revision});
    assert.equal((await f.direct.getBrandingDraft('north')).action,'draft.publish');
    const again=await f.read('north-a','north',{actor:designer});
    assert.equal(again.appearanceDraft,null);assert.equal(again.changed,false);assert.deepEqual(again.blockers,[]);
    // Bolagsisolering: det andra bolagets utkast och paket är orörda.
    assert.deepEqual(await f.direct.getCurrentPackage('south'),southPack);assert.equal((await latestDraft('south')).action,'draft.save');
    await assert.rejects(f.read('south','north',{actor:designer}),code('studio_room_not_found',404));
    // Bara utseendet ändras: utkastet ensamt är något att publicera.
    await f.direct.saveBrandingDraft({actor:'partner-1',operatorId:'north',expectedDraftRevision:3,expectedPackageRevision:after.revision,
      branding:{dealer:'dragan',roomOverrides:{[room('north-a')]:{dealer:'dragan'}}}});
    const only=await f.read('north-a','north',{actor:designer});
    assert.equal(only.ready,true,JSON.stringify(only.blockers));assert.deepEqual(only.changes.map(row=>row.area),['appearance']);
    const second=await f.post(f.bodyOf(only),{actor:designer});
    assert.equal(second.packageRevision,after.revision+1);
    assert.deepEqual((await f.direct.getCurrentPackage('north')).branding.roomOverrides,{[room('north-a')]:{dealer:'dragan'}});
    assert.equal((await latestDraft('north')).action,'draft.publish');
  });

  await t.test('a draft changed after the preview or the preparation is a 409 and writes nothing',async()=>{
    let pack=await f.direct.getCurrentPackage('north');
    const save=async branding=>f.direct.saveBrandingDraft({actor:'partner-1',operatorId:'north',expectedDraftRevision:(await latestDraft('north')).draft_revision,
      expectedPackageRevision:pack.revision,branding});
    await save({dealer:'dragan'});
    const view=await f.read('north-a','north',{actor:designer});
    assert.equal(view.ready,true,JSON.stringify(view.blockers));
    await save({});
    let stable=await f.persisted();
    await assert.rejects(f.post(f.bodyOf(view),{actor:designer}),code('studio_release_preview_stale',409));
    assert.deepEqual(await f.persisted(),stable);
    const fresh=await f.read('north-a','north',{actor:designer}),{context,prepared}=await as(designer,fresh);
    await save({dealer:'dragan'});
    stable=await f.persisted();
    await assert.rejects(f.api.handlers.get(POST)({...context,prepared}),code('studio_conflict',409,{step:'room_choices'}));
    assert.deepEqual(await f.persisted(),stable);
    // Ett utkast som slängs efter förberedelsen är också en konflikt, inte en tyst publicering.
    const third=await f.read('north-a','north',{actor:designer}),next=await as(designer,third);
    pack=await f.direct.getCurrentPackage('north');
    await f.direct.saveBrandingDraft({actor:'partner-1',operatorId:'north',expectedDraftRevision:(await latestDraft('north')).draft_revision,expectedPackageRevision:pack.revision,
      branding:{...Object.fromEntries(['lane','table','background','dealer','color'].filter(key=>Object.hasOwn(pack.branding,key)).map(key=>[key,pack.branding[key]])),
        ...(pack.branding.roomOverrides?{roomOverrides:pack.branding.roomOverrides}:{})},sourcePackageRevision:pack.revision});
    stable=await f.persisted();
    await assert.rejects(f.api.handlers.get(POST)({...next.context,prepared:next.prepared}),code('studio_conflict',409,{step:'room_choices'}));
    assert.deepEqual(await f.persisted(),stable);
  });

  await t.test('a failure in a later step rolls back the draft status with the package and the settings',async()=>{
    const pack=await f.direct.getCurrentPackage('north'),open=await latestDraft('north');
    await f.direct.saveBrandingDraft({actor:'partner-1',operatorId:'north',expectedDraftRevision:open.draft_revision,expectedPackageRevision:pack.revision,branding:{}});
    await f.saveDraft('north-a',{language:'sv',limitPreset:'high'});
    // Borttagningen av spelbordets utkast (efter J08-skrivaren och utkastets publicering) misslyckas.
    let injected=0;
    const failing={...f.repository,saveDocument:(kind,...rest)=>kind==='administration'
      ?(injected++,Promise.reject(new StudioStorageError('injected_failure',503))):f.repository.saveDocument(kind,...rest)};
    const api=createOperatorPackageApi({pool:f.pool,scope:f.scope,repository:failing,videoRegistry:f.videoRegistry});
    const view=await api.handlers.get(GET)({actor:designer,scope:f.scope,
      request:new Request(`https://studio.invalid/admin-app/api/admin/room-release?operatorId=north&roomId=${room('north-a')}`)});
    assert.equal(view.ready,true,JSON.stringify(view.blockers));assert.ok(view.changes.some(row=>row.area==='appearance'));
    const context={body:f.bodyOf(view),actor:designer,scope:f.scope},prepared=await api.preparations.get(POST)(context);
    const stable=await f.persisted(),draftBefore=await latestDraft('north');
    // Repositoryt redovisar ett okänt fel i transaktionen som 503 utan intern kod.
    await assert.rejects(api.handlers.get(POST)({...context,prepared}),{statusCode:503});assert.equal(injected,1);
    assert.deepEqual(await f.persisted(),stable,'no package, no settings and no draft.publish row');
    assert.deepEqual(await latestDraft('north'),draftBefore);assert.equal((await f.direct.getBrandingDraft('north')).action,'draft.save');
    // Utan felet publiceras samma förhandsvisning, med utkastet.
    const receipt=await f.post(f.bodyOf(view),{actor:designer});
    assert.equal(receipt.appearanceDraftRevision,draftBefore.draft_revision);assert.equal((await latestDraft('north')).action,'draft.publish');
  });

  await t.test('a temporary failure in the appearance review is not draft_invalid: it passes through and writes nothing',async()=>{
    const pack=await f.direct.getCurrentPackage('north'),open=await latestDraft('north');
    await f.direct.saveBrandingDraft({actor:'partner-1',operatorId:'north',expectedDraftRevision:open.draft_revision,expectedPackageRevision:pack.revision,branding:{dealer:'dragan'}});
    // En butik utan listPackages: Utseendes granskning svarar 503 (requireDraftStore), som när databasen inte svarar.
    const storeFactory=async options=>{const {listPackages:_omitted,...rest}=await createOperatorStore(options);return rest;};
    const api=createOperatorPackageApi({pool:f.pool,scope:f.scope,repository:f.repository,videoRegistry:f.videoRegistry,storeFactory});
    const request=()=>new Request(`https://studio.invalid/admin-app/api/admin/room-release?operatorId=north&roomId=${room('north-a')}`);
    const stable=await f.persisted();
    await assert.rejects(api.handlers.get(GET)({actor:designer,scope:f.scope,request:request()}),code('partner_branding_rejected',503));
    // Med hela butiken granskas samma utkast och är redo: felet ovan var tillfälligt, inte utkastets.
    const view=await f.read('north-a','north',{actor:designer});
    assert.equal(view.ready,true,JSON.stringify(view.blockers));assert.ok(view.changes.some(row=>row.area==='appearance'));
    const context={body:f.bodyOf(view),actor:designer,scope:f.scope};
    await assert.rejects(api.preparations.get(POST)(context).then(prepared=>api.handlers.get(POST)({...context,prepared})),code('partner_branding_rejected',503));
    assert.deepEqual(await f.persisted(),stable);
  });

  await t.test('the store refuses a wrong or an already published draft revision with 409 room_choices and writes nothing',async()=>{
    // Direkt på butiken (publishRoomGameConfig): rummets publicering kontrollerar samma sak under låset
    // innan butiken anropas, så bara det här provet fäller butikens eget skydd.
    let open=await latestDraft('north');
    await f.direct.saveBrandingDraft({actor:'partner-1',operatorId:'north',expectedDraftRevision:open.draft_revision,
      expectedPackageRevision:(await f.direct.getCurrentPackage('north')).revision,branding:{dealer:'dragan',roomOverrides:{[room('north-a')]:{dealer:'dragan'}}}});
    open=await latestDraft('north');assert.equal(open.action,'draft.save');
    const call=async revision=>{
      const pack=await f.direct.getCurrentPackage('north');
      const [head]=await f.rows('SELECT version FROM croupier_game.shared_table_config_heads WHERE room_id=$1',[room('north-a')]);
      const [stored]=await f.rows('SELECT body FROM croupier_game.shared_table_configs WHERE room_id=$1 AND version=$2',[room('north-a'),head.version]);
      const config=JSON.parse(stored.body);
      // Som i room-release.mjs: spelmotorn har bekräftat nativ filmplanering (fixturen svarar v29).
      return withNativeFilmedPlanningReadiness(true,()=>f.direct.publishRoomGameConfig({actor:'fixture',operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,branding:pack.branding},
        {roomId:room('north-a'),gameConfig:{language:config.language,limitPreset:config.limitPreset},material:config.material},{expectedDraftRevision:revision}));
    };
    let stable=await f.persisted();
    for(const wrong of [open.draft_revision-1,open.draft_revision+1]) {
      await assert.rejects(call(wrong),code('studio_conflict',409,{step:'room_choices'}));
      assert.deepEqual(await f.persisted(),stable,'a wrong draft revision writes nothing');
    }
    // Rätt revision: samma anrop publicerar paketet och markerar utkastet (kontroll av att anropet i övrigt är giltigt).
    const before=await f.direct.getCurrentPackage('north'),result=await call(open.draft_revision);
    assert.equal(result.package.revision,before.revision+1);
    const published=await latestDraft('north');
    assert.deepEqual([published.draft_revision,published.action,published.published_package_revision],[open.draft_revision+1,'draft.publish',before.revision+1]);
    // Ett redan publicerat utkast går inte att publicera igen, inte ens med sin exakta revision.
    stable=await f.persisted();
    await assert.rejects(call(published.draft_revision),code('studio_conflict',409,{step:'room_choices'}));
    assert.deepEqual(await f.persisted(),stable,'an already published draft writes nothing');
  });
});

test('a live choice the new template removes does not stop a draft that leaves it unchanged; a changed choice it lacks does',async t=>{
  const f=await releaseFixture(t);
  // Bordsgrafikens id är materialets uuid.
  const green='00000000-0000-4000-8000-00000000a001',blue='00000000-0000-4000-8000-00000000a002';
  const asset=id=>{const row={schemaVersion:1,id,role:'table',label:id.slice(-4),contentType:'image/png',sha256:'a'.repeat(64),size:32,width:1920,height:1080};
    return {...row,pathname:layerAssetPath(row)};};
  const seed=await f.raw.readDocument('project');
  await f.raw.saveDocument('project',{value:{...seed.value,layerAssets:[...(seed.value.layerAssets??[]),asset(green),asset(blue)]},
    expectedRevision:seed.revision,actor:'fixture',layerMeasurementAuthority});
  const tables=async allowed=>{const doc=await f.raw.readDocument('project');
    await f.raw.saveDocument('project',{value:{...doc.value,lanes:doc.value.lanes.map((lane,index)=>index?lane
      :{...lane,layers:{...lane.layers,table:{...lane.layers.table,allowed}}})},expectedRevision:doc.revision,actor:'fixture'});};
  // Live: miljön har bordsgrafiken green och bolaget har valt den.
  await tables([green,blue]);
  await f.post({operatorId:'north',lanes:[f.lane]});
  const first=await f.direct.getCurrentPackage('north');
  await f.direct.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:first.revision,lanes:first.lanes,games:first.games,
    tables:first.tables,branding:{...first.branding,table:green}});
  await f.saveDraft('north-a',{language:'sv',limitPreset:'prive'});
  // Den nya miljön tar bort green.
  await tables([blue]);
  const live=await f.direct.getCurrentPackage('north');
  assert.equal(live.branding.table,green);
  // Utkastet är hela ytan: det bär live-valet green och ändrar bara dealern.
  await f.direct.saveBrandingDraft({actor:'partner-1',operatorId:'north',expectedDraftRevision:0,expectedPackageRevision:live.revision,
    branding:{table:green,dealer:'dragan'}});
  const view=await f.read('north-a','north',{actor:designer});
  assert.equal(view.ready,true,JSON.stringify(view.blockers));assert.deepEqual(view.appearanceDraft,{revision:1,included:true});
  const appearance=view.changes.find(row=>row.area==='appearance');
  assert.deepEqual(appearance.changes.filter(row=>row.roomId===null),[{roomId:null,key:'dealer',before:null,after:'dragan'}],'only the changed choice is reviewed');
  const receipt=await f.post(f.bodyOf(view),{actor:designer}),after=await f.direct.getCurrentPackage('north');
  assert.equal(receipt.appearanceDraftRevision,1);assert.equal(after.revision,live.revision+1);
  // Samma utfall som publiceringen utan utkast: miljön tappar green, dealern är utkastets.
  assert.equal(after.branding.dealer,'dragan');assert.equal(Object.hasOwn(after.branding,'table'),false);
  // Motprov: utkastet ändrar bordsgrafiken till green, som miljön inte har. Det stoppas och skriver inget.
  const published=await f.direct.getBrandingDraft('north');
  await f.direct.saveBrandingDraft({actor:'partner-1',operatorId:'north',expectedDraftRevision:published.revision,expectedPackageRevision:after.revision,
    branding:{table:green,dealer:'dragan'}});
  const misfit=await f.read('north-a','north',{actor:designer}),untouched=await f.persisted();
  assert.equal(misfit.ready,false);
  assert.deepEqual(misfit.blockers,[{area:'roomChoices',code:'studio_release_invalid',reason:'studio_room_choices_draft_invalid'}]);
  await assert.rejects(f.post(f.bodyOf(misfit),{actor:designer}),code('studio_release_invalid',422,{reason:'studio_room_choices_draft_invalid'}));
  assert.deepEqual(await f.persisted(),untouched);
});

test('a room material choice publishes against the frozen package when full publication is blocked by a paused room',async t=>{
  const f=await releaseFixture(t),a=f.id('north-a'),b=f.id('north-b');
  const green='00000000-0000-4000-8000-00000000b001',blue='00000000-0000-4000-8000-00000000b002';
  const asset=id=>{const row={schemaVersion:1,id,role:'background',label:id===green?'Green':'Blue',contentType:'image/png',sha256:'b'.repeat(64),size:32,width:1920,height:1080};
    return {...row,pathname:layerAssetPath(row)};};
  let project=await f.raw.readDocument('project');
  await f.raw.saveDocument('project',{expectedRevision:project.revision,actor:'fixture',layerMeasurementAuthority,value:{...project.value,
    layerAssets:[...(project.value.layerAssets??[]),asset(green),asset(blue)],lanes:project.value.lanes.map(lane=>lane.id!==f.lane?lane
      :{...lane,composition:defaultCompositionSettings(),layers:{...lane.layers,background:{enabled:true,mode:'image',default:green,allowed:[green,blue]}}})}});
  await f.post({operatorId:'north',lanes:[f.lane]});
  for(const name of ['north-a','north-b']){await f.saveDraft(name,{language:'sv',limitPreset:'casual'});await f.publish(await f.read(name));}
  let pack=await f.direct.getCurrentPackage('north');
  await f.direct.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,
    rooms:pack.rooms.map(room=>room.id===b?{...room,state:'pending'}:room),branding:pack.branding});
  pack=await f.direct.getCurrentPackage('north');
  await f.direct.saveBrandingDraft({actor:designer.user,operatorId:'north',expectedPackageRevision:pack.revision,expectedDraftRevision:0,
    branding:{...publicEditableBranding(pack.branding),roomOverrides:{[a]:{background:blue}}}});
  // An unpublished shared background change would affect the paused neighbour.
  // Full publication must refuse it; the narrow material writer keeps the frozen scene.
  project=await f.raw.readDocument('project');
  await f.raw.saveDocument('project',{expectedRevision:project.revision,actor:'fixture',value:{...project.value,
    lanes:project.value.lanes.map(lane=>lane.id!==f.lane?lane:{...lane,layers:{...lane.layers,
      background:{...lane.layers.background,default:blue}}})}});
  const view=await f.read('north-a','north',{actor:designer}),before=await f.persisted();
  // The preview says what J08 does: the paused neighbour would change, so the full publication is blocked by it.
  assert.equal(view.ready,false);
  assert.deepEqual(view.blockers,[{area:'rooms',code:'studio_room_game_material_unavailable',roomId:b,roomReason:'paused'}]);
  assert.deepEqual(view.affectedRooms,[{id:b,name:b,bound:true,rebinds:true}]);
  await assert.rejects(f.post(f.bodyOf(view),{actor:designer}),code('studio_conflict',409,{step:'room_config_head'}));
  assert.deepEqual(await f.persisted(),before,'the failed publication preserves both rooms, package, draft and audit');
  let authorized=true,failAudit=false;
  const readAdministration=()=>f.raw.readDocument('administration');
  const brandingApi=createPartnerBrandingApi({store:f.direct,readAdministration,readProject:()=>assert.fail('must keep the frozen presentation'),
    materials:{listMaterials:()=>assert.fail('must not merge unpublished company material')},
    withWriteContext:(work,options)=>f.repository.transaction(()=>f.repository.withTransactionClient(async client=>{
      const sql={query:(text,values)=>failAudit&&text.includes('operator-store:audit-write')?Promise.reject(new Error('injected audit failure')):client.query(text,values)};
      const store=await createOperatorStore({sql,scope:f.scope,transaction:callback=>callback(sql)});
      return work({store,readAdministration,reauthorize:async()=>authorized,withMutationContext:f.repository.withMutationContext});
    }),options)});
  const command=async(action,extra={})=>brandingApi.command({action,operatorId:'north',actor:designer.user,audit:operatorAuditContext(designer),
    expectedDraftRevision:(await f.direct.getBrandingDraft('north')).revision,expectedPackageRevision:pack.revision,...extra});
  const review=await command('review'),publish=extra=>command('publish-room-material',{roomId:a,reviewToken:review.reviewToken,...extra});
  const initialConfig=Object.fromEntries(before.configs.map(row=>[row.room_id,JSON.parse(row.body)]));
  await t.test('roles, room ownership and stale review or package are denied without writes',async()=>{
    for(const extra of [{audit:{...operatorAuditContext(designer),accessClass:'partner'}},{roomId:f.id('south')},{roomId:b},
      {expectedPackageRevision:pack.revision-1},{expectedDraftRevision:0},{reviewToken:'stale'}]) {
      await assert.rejects(publish(extra),error=>[403,404,409].includes(error.statusCode));
      assert.deepEqual(await f.persisted(),before);
    }
    authorized=false;await assert.rejects(publish(),{statusCode:403});authorized=true;
    assert.deepEqual(await f.persisted(),before);
  });
  await t.test('audit failure rolls back material package, native config and draft together',async()=>{
    failAudit=true;await assert.rejects(publish(),{statusCode:503});failAudit=false;
    assert.deepEqual(await f.persisted(),before);
  });
  const result=await publish(),after=await f.direct.getCurrentPackage('north'),persisted=await f.persisted();
  assert.equal(result.packageRevision,pack.revision+1);assert.equal(result.draft,null);
  assert.equal(after.branding.roomOverrides[a].background,blue);
  assert.deepEqual(readPackagePresentation(after),readPackagePresentation(pack),'the project save and new material are not captured');
  assert.equal(after.branding.roomGameConfigVersions[b],pack.branding.roomGameConfigVersions[b]);
  assert.deepEqual(persisted.configs.filter(row=>row.room_id===b),before.configs.filter(row=>row.room_id===b));
  const currentA=JSON.parse(persisted.configs.find(row=>row.room_id===a&&row.version===after.branding.roomGameConfigVersions[a]).body);
  assert.notEqual(currentA.configVersion,initialConfig[a].configVersion);assert.equal(currentA.packageRevision,after.revision);
  assert.equal(currentA.language,initialConfig[a].language);assert.equal(currentA.limitPreset,initialConfig[a].limitPreset);
  assert.equal((await f.raw.readDocument('project')).revision,(await f.read()).revisions.project);
  assert.deepEqual(persisted.documents,before.documents,'project, game-settings draft and administration are untouched');
  assert.equal(persisted.audits[0].count,before.audits[0].count+1,'the package audit commits');
  assert.equal(persisted.drafts.at(-1).action,'draft.publish');
  assert.equal(Number(persisted.drafts.at(-1).published_package_revision),after.revision,'the immutable draft journal binds the same package');
  pack=after;
  const save=async branding=>command('save-draft',{branding});
  const freshPublish=async extra=>{const review=await command('review');return command('publish-room-material',{roomId:a,reviewToken:review.reviewToken,...extra});};
  await t.test('other draft fields, other rooms and material outside the frozen package cannot enter the narrow publication',async()=>{
    const good={...publicEditableBranding(pack.branding),roomOverrides:{[a]:{background:green}}};
    const invalid=[{...good,dealer:'dragan'},{...good,roomOverrides:{[a]:{background:green},[b]:{dealer:'dragan'}}},
      {...good,roomOverrides:{...good.roomOverrides,[b]:{}}},
      {...good,roomOverrides:{...good.roomOverrides,[b]:{background:blue}}},
      {...good,roomOverrides:{[a]:{background:'00000000-0000-4000-8000-00000000ffff'}}},
      // Spelkonsolen is no material choice: it waits for the room's full publication.
      {...good,console:'noir'},{...good,roomOverrides:{[a]:{background:green,chips:'neon'}}}];
    for(const branding of invalid){
      // Use the store to inject an invalid existing draft as well: the publication
      // must defend its boundary independently of the save form and save validator.
      await f.direct.saveBrandingDraft({actor:designer.user,operatorId:'north',expectedPackageRevision:pack.revision,
        expectedDraftRevision:(await f.direct.getBrandingDraft('north')).revision,branding});
      const stable=await f.persisted();
      await assert.rejects(command('publish-room-material',{roomId:a,reviewToken:'unused'}),{statusCode:422});
      assert.deepEqual(await f.persisted(),stable);
    }
    await save(good);
  });
  await t.test('a changed administration invalidates the review and stale native media cannot be republished',async()=>{
    const review=await command('review'),admin=await f.raw.readDocument('administration');
    await f.raw.saveDocument('administration',{value:admin.value,expectedRevision:admin.revision,actor:'fixture'});
    let stable=await f.persisted();
    await assert.rejects(command('publish-room-material',{roomId:a,reviewToken:review.reviewToken}),{statusCode:409});
    assert.deepEqual(await f.persisted(),stable);
    const media=await f.raw.getMedia(f.source.records.find(row=>row.classification.kind==='action').id);
    await f.raw.classifyMedia(media.id,{sha256:media.sha256,expectedRevision:media.revision,metadata:{...media.classification,label:'Changed after freeze'},actor:'fixture'});
    stable=await f.persisted();
    await assert.rejects(freshPublish(),{statusCode:422});
    assert.deepEqual(await f.persisted(),stable);
  });
});

test('only the choices the appearance draft changes are compared, and only validation failures become draft_invalid',()=>{
  const live={table:'green',dealer:'dragan',roomOverrides:{'r-a':{table:'blue'}}};
  // Kandidatens presentation tappar live-val som utkastet inte rör: inget hinder, som utan utkast.
  assert.deepEqual(lostDraftChoices({live,draft:{table:'green',dealer:'paow',roomOverrides:{'r-a':{table:'blue'}}},candidate:{dealer:'paow'}}),[]);
  assert.deepEqual(lostDraftChoices({live,draft:structuredClone(live),candidate:{}}),[]);
  // Utkastets egna val som försvinner är hinder, både bolagets och spelbordens.
  assert.deepEqual(lostDraftChoices({live,draft:{table:'green',dealer:'paow'},candidate:{table:'green'}}),['dealer']);
  assert.deepEqual(lostDraftChoices({live,draft:{...live,roomOverrides:{'r-a':{table:'blue'},'r-b':{dealer:'paow'}}},candidate:live}),['roomOverrides.r-b.dealer']);
  // Granskningen ser live och utkastet utan de live-val kandidaten tappar och utkastet inte rör; ändrade val står kvar.
  assert.deepEqual(draftReviewSurfaces({live,draft:{table:'green',dealer:'paow',roomOverrides:{'r-a':{table:'blue'}}},candidate:{dealer:'paow'}}),
    {live:{dealer:'dragan'},draft:{dealer:'paow'}});
  assert.deepEqual(draftReviewSurfaces({live,draft:{table:'red',dealer:'dragan',roomOverrides:{'r-a':{table:'blue'}}},candidate:{dealer:'dragan'}}),
    {live:{table:'green',dealer:'dragan'},draft:{table:'red',dealer:'dragan'}});
  assert.deepEqual(draftReviewSurfaces({live,draft:structuredClone(live),candidate:live}),{live,draft:live});
  for(const status of [400,409,413,422])assert.equal(isDraftValidationFailure(new StudioStorageError('partner_branding_rejected',status)),true,String(status));
  for(const status of [403,404,503])assert.equal(isDraftValidationFailure(new StudioStorageError('partner_branding_rejected',status)),false,String(status));
  assert.equal(isDraftValidationFailure(new StudioStorageError('studio_conflict',409)),false);
  assert.equal(isDraftValidationFailure(Object.assign(new Error('x'),{code:'partner_branding_rejected',statusCode:422})),false);
});

// Under låset kontrolleras varje fryst klipp mot registret (assertCapturedPresentationMedia). Det var ett SQL-anrop per
// klipp och kontroll, så tiden under låset växte med klippen i bolagets alla miljöer (emils-spelbolag, 6 nov 2026).
test('the publication rechecks its frozen clips with one SQL read per check, not one per clip',async t=>{
  const f=await releaseFixture(t);
  await f.saveDraft('north-a',{language:'sv',limitPreset:'prive'});
  const view=await f.read();
  assert.equal(view.ready,true,JSON.stringify(view.blockers));
  assert.ok(f.source.records.length>=4,'the fixture freezes several clips');
  const queries=[],connect=f.pool.connect;
  f.pool.connect=async(...args)=>{
    const client=await connect.apply(f.pool,args),query=client.query;
    client.query=(sql,values)=>{queries.push(String(sql));return query(sql,values);};
    return client;
  };
  t.after(()=>{f.pool.connect=connect;});
  const before=await f.direct.getCurrentPackage('north');
  const receipt=await f.publish(view);
  assert.equal(receipt.packageRevision,before.revision+1);
  const perClip=queries.filter(sql=>sql.includes('/* studio:read-media */')).length,batched=queries.filter(sql=>sql.includes('/* studio:read-media-many */')).length;
  assert.equal(perClip,0,'no read per clip');
  // Två kontroller: paketets frysta klipp och spelbordets material. Antalet följer inte antalet klipp.
  assert.ok(batched>=1&&batched<=2,`batched reads: ${batched}`);
});

// Jakob 7 nov 2026: ett röstbyte för en dealer blev en publicering där fem andra spelbord sades "bindas om". Två dealers
// i samma miljö: north-a spelar med dragan, north-b med paow. En publicering rör bara spelbord vars egen effekt ändras
// (J08:s regel); förhandsvisningen säger samma sak och namnger exakt vad som följer med.
test('a dealer change publishes narrowly: rooms with another dealer keep their configuration and are not listed',async t=>{
  const f=await releaseFixture(t,{choices:true}),room=name=>f.id(name),a=room('north-a'),b=room('north-b');
  const bindings=async()=>(await f.direct.getCurrentPackage('north')).branding.roomGameConfigVersions;
  const configOf=async(roomId,version)=>JSON.parse((await f.rows('SELECT body FROM croupier_game.shared_table_configs WHERE room_id=$1 AND version=$2',[roomId,version]))[0].body);
  for(const name of ['north-a','north-b']){
    await f.saveDraft(name,{language:'sv',limitPreset:'casual'});
    const view=await f.read(name);assert.equal(view.ready,true,JSON.stringify([name,view.blockers]));await f.publish(view);
  }
  assert.equal((await f.read('north-b')).candidate.dealerId,'paow');assert.equal((await f.read('north-a')).candidate.dealerId,'dragan');
  let labels=0;
  const relabel=async dealerId=>{
    const record=f.source.records.find(row=>row.classification.dealerId===dealerId&&row.classification.kind==='action'),media=await f.raw.getMedia(record.id);
    await f.raw.classifyMedia(record.id,{sha256:record.sha256,expectedRevision:media.revision,metadata:{...media.classification,label:`Ny etikett ${dealerId} ${++labels}`},actor:'fixture'});
  };
  const ownDealer=view=>view.changes.find(row=>row.area==='package')?.dealers.map(row=>[row.id,row.parts,row.own===true]);

  // The voice is the project's dealers[].speechProfile.voice: never frozen in the package (dealer-voice-profile.mjs).
  await t.test('a new voice alone is nothing to publish, and no room is listed',async()=>{
    const doc=await f.raw.readDocument('project');
    await f.raw.saveDocument('project',{value:applyDealerVoiceProfile(doc.value,'paow',{provider:'elevenlabs',voiceId:'A1b2C3d4E5f6G7h8I9j0'}),expectedRevision:doc.revision,actor:'fixture'});
    const view=await f.read('north-b');
    assert.equal(view.changed,false);assert.deepEqual(view.changes,[]);assert.deepEqual(view.blockers,[]);
    assert.deepEqual(view.affectedRooms,[{id:a,name:a,bound:true,rebinds:false}]);
  });

  await t.test('the dealer\'s own clips: its room gets a new version, the other dealer\'s room keeps its own',async()=>{
    await relabel('paow');
    const view=await f.read('north-b'),before=await bindings();
    assert.equal(view.ready,true,JSON.stringify(view.blockers));
    assert.deepEqual(ownDealer(view),[['paow',['clips'],true]],'only the room\'s own dealer goes along');
    assert.deepEqual(view.changes.find(row=>row.area==='package').lanes,[]);
    assert.deepEqual(view.affectedRooms,[{id:a,name:a,bound:true,rebinds:false}],'north-a is not said to rebind');
    // The same answer from north-a's side: paow's clips are another dealer's, and north-a's own effect is unchanged.
    const other=await f.read('north-a');
    assert.deepEqual(ownDealer(other),[['paow',['clips'],false]]);assert.deepEqual(other.affectedRooms,[{id:b,name:b,bound:true,rebinds:true}]);
    await f.publish(view);
    const after=await bindings();
    assert.equal(after[a],before[a],'the room with another dealer keeps its configVersion');assert.notEqual(after[b],before[b]);
    assert.equal((await configOf(b,after[b])).material.dealerId,'paow');
  });

  await t.test('another dealer\'s saved change goes along by name, and only that dealer\'s room gets a new version',async()=>{
    await relabel('dragan');
    const view=await f.read('north-b'),before=await bindings();
    assert.equal(view.ready,true,JSON.stringify(view.blockers));
    assert.deepEqual(ownDealer(view),[['dragan',['clips'],false]]);
    assert.deepEqual(view.affectedRooms,[{id:a,name:a,bound:true,rebinds:true}]);
    await f.publish(view);
    const after=await bindings(),moved=await configOf(a,after[a]);
    assert.notEqual(after[a],before[a]);assert.deepEqual([moved.language,moved.limitPreset,moved.material.dealerId],['sv','casual','dragan']);
  });

  await t.test('one room\'s dealer choice is published alone: only that room gets a new version, the scene is not captured again',async()=>{
    // A saved but unpublished clip of north-a's dealer until now, which the full publication would capture.
    // The new dealer's own clips must still match the registry (J08 checks them).
    await relabel('dragan');
    const pack=await f.direct.getCurrentPackage('north'),before=await f.persisted();
    const readAdministration=()=>f.raw.readDocument('administration');
    const brandingApi=createPartnerBrandingApi({store:f.direct,readAdministration,readProject:()=>assert.fail('must keep the frozen presentation'),
      materials:{listMaterials:()=>assert.fail('must not merge unpublished company material')},
      withWriteContext:(work,options)=>f.repository.transaction(()=>f.repository.withTransactionClient(async client=>{
        const store=await createOperatorStore({sql:client,scope:f.scope,transaction:callback=>callback(client)});
        return work({store,readAdministration,reauthorize:async()=>true,withMutationContext:f.repository.withMutationContext});
      }),options)});
    const command=async(action,extra={})=>brandingApi.command({action,operatorId:'north',actor:designer.user,audit:operatorAuditContext(designer),
      expectedDraftRevision:(await f.direct.getBrandingDraft('north'))?.revision??0,expectedPackageRevision:pack.revision,...extra});
    const live=publicEditableBranding(pack.branding);
    // The company's dealer is not one room's choice: still refused, nothing written.
    await command('save-draft',{branding:{...live,dealer:'paow'}});
    await assert.rejects(command('publish-room-material',{roomId:a,reviewToken:(await command('review')).reviewToken}),{statusCode:422});
    await command('save-draft',{branding:{...live,roomOverrides:{...live.roomOverrides,[a]:{dealer:'paow'}}}});
    const review=await command('review'),result=await command('publish-room-material',{roomId:a,reviewToken:review.reviewToken});
    const after=await f.direct.getCurrentPackage('north'),versions=after.branding.roomGameConfigVersions;
    assert.equal(result.packageRevision,pack.revision+1);assert.equal(after.branding.roomOverrides[a].dealer,'paow');
    assert.deepEqual(readPackagePresentation(after),readPackagePresentation(pack),'the scene is not captured again');
    assert.equal(versions[b],pack.branding.roomGameConfigVersions[b],'the other room keeps its configVersion');
    assert.notEqual(versions[a],pack.branding.roomGameConfigVersions[a]);
    const config=await configOf(a,versions[a]);
    assert.deepEqual([config.material.dealerId,config.language,config.limitPreset,config.packageRevision],['paow','sv','casual',after.revision]);
    assert.deepEqual((await f.persisted()).heads.filter(row=>row.room_id!==a),before.heads.filter(row=>row.room_id!==a));
  });
});

// Mergarens granskning av #1181: förhandsvisningen använder J08:s egen regel (retainedRoomGameMaterial), så den
// varken lovar en publicering som J08 vägrar eller spärrar en som J08 gör. Grannen north-b publicerades i en äldre
// version än den nuvarande.
test('a neighbour whose source version is unreadable or missing is a blocker for that neighbour, as J08 refuses it',async t=>{
  const f=await releaseFixture(t),a=f.id('north-a'),b=f.id('north-b');
  for(const name of ['north-b','north-a']){await f.saveDraft(name,{language:'sv',limitPreset:'casual'});await f.publish(await f.read(name));}
  const current=await f.direct.getCurrentPackage('north'),version=current.branding.roomGameConfigVersions[b];
  const [{body}]=await f.rows('SELECT body FROM croupier_game.shared_table_configs WHERE room_id=$1 AND version=$2',[b,version]);
  const source=JSON.parse(body).packageRevision,where='environment_id=$1 AND operator_id=$2 AND package_revision=$3',key=[f.scope.environment,'north',source];
  assert.ok(source<current.revision,'north-b is bound to an older version');
  const blocker=roomReason=>({area:'rooms',code:'studio_room_game_material_unavailable',roomId:b,roomReason});

  await t.test('an older version that cannot be decoded blocks only through that neighbour, never the whole preview (a)',async()=>{
    const [{branding}]=await f.rows(`SELECT branding FROM croupier_studio.operator_packages WHERE ${where}`,key);
    await f.pool.query(`UPDATE croupier_studio.operator_packages SET branding=$4 WHERE ${where}`,[...key,JSON.stringify({...JSON.parse(branding),_scoutPresentation:'not-a-package'})]);
    try {
      const view=await f.read('north-a');
      assert.equal(view.ready,false);assert.deepEqual(view.blockers,[blocker('unreadable')]);
      assert.deepEqual(view.affectedRooms,[{id:b,name:b,bound:true,rebinds:true}]);
    } finally {
      await f.pool.query(`UPDATE croupier_studio.operator_packages SET branding=$4 WHERE ${where}`,[...key,branding]);
    }
    assert.deepEqual((await f.read('north-a')).blockers,[]);
  });

  await t.test('a missing source version is a blocker, and J08 refuses the publication with 409 (b)',async()=>{
    await f.saveDraft('north-a',{language:'sv',limitPreset:'high'});
    await f.pool.query(`CREATE TEMP TABLE saved_package AS SELECT * FROM croupier_studio.operator_packages WHERE ${where}`,key);
    await f.pool.query(`DELETE FROM croupier_studio.operator_packages WHERE ${where}`,key);
    try {
      const view=await f.read('north-a'),before=await f.persisted();
      assert.equal(view.ready,false);assert.deepEqual(view.blockers,[blocker('unreadable')]);
      await assert.rejects(f.publish(view),code('studio_conflict',409));
      assert.deepEqual(await f.persisted(),before);
    } finally {
      await f.pool.query('INSERT INTO croupier_studio.operator_packages SELECT * FROM saved_package');
      await f.pool.query('DROP TABLE saved_package');
    }
    const view=await f.read('north-a');
    assert.equal(view.ready,true,JSON.stringify(view.blockers));assert.deepEqual(view.affectedRooms,[{id:b,name:b,bound:true,rebinds:false}]);
  });
});

// J08 binds non-native material again when the only difference from its source is a removed scene
// (unchangedRetainedPresentation). The preview must not block it (e).
test('a non-native neighbour whose source only had one more scene is no blocker, and J08 gives it a new version',async t=>{
  const f=await releaseFixture(t),a=f.id('north-a'),b=f.id('north-b'),extra='fixture-extra';
  let project=await f.raw.readDocument('project');
  await f.raw.saveDocument('project',{expectedRevision:project.revision,actor:'fixture',value:{...project.value,
    lanes:[...project.value.lanes,{...structuredClone(project.value.lanes.find(lane=>lane.id===f.lane)),id:extra,label:'Extra'}]}});
  await f.post({operatorId:'north',lanes:[f.lane,extra]});
  await f.saveDraft('north-b',{language:'sv',limitPreset:'casual'});await f.publish(await f.read('north-b'));
  // North-b keeps a non-native config from the two-scene version.
  const version=(await f.direct.getCurrentPackage('north')).branding.roomGameConfigVersions[b];
  const [{body}]=await f.rows('SELECT body FROM croupier_game.shared_table_configs WHERE room_id=$1 AND version=$2',[b,version]);
  const legacy=JSON.parse(body);legacy.material.revision='legacy-room-material';delete legacy.material.film;
  await f.pool.query('UPDATE croupier_game.shared_table_configs SET body=$3 WHERE room_id=$1 AND version=$2',[b,version,JSON.stringify(legacy)]);
  // The extra scene leaves the company's version; north-b's own effect is unchanged, so J08 keeps it.
  await f.post({operatorId:'north',lanes:[f.lane]});
  const pack=await f.direct.getCurrentPackage('north');
  assert.deepEqual(pack.lanes,[f.lane]);assert.equal(pack.branding.roomGameConfigVersions[b],version);
  // The appearance draft changes only north-b's panel: its effect changes, its presentation is the source minus the scene.
  await f.direct.saveBrandingDraft({actor:designer.user,operatorId:'north',expectedPackageRevision:pack.revision,expectedDraftRevision:0,
    branding:{...publicEditableBranding(pack.branding),roomOverrides:{[b]:{console:'noir'}}}});
  await f.saveDraft('north-a',{language:'sv',limitPreset:'casual'});
  const view=await f.read('north-a','north',{actor:designer});
  assert.equal(view.ready,true,JSON.stringify(view.blockers));assert.deepEqual(view.blockers,[]);
  assert.deepEqual(view.affectedRooms,[{id:b,name:b,bound:true,rebinds:true}]);
  await f.post(f.bodyOf(view),{actor:designer});
  const after=await f.direct.getCurrentPackage('north');
  assert.notEqual(after.branding.roomGameConfigVersions[b],version,'J08 gave north-b a new version');
  const [{body:moved}]=await f.rows('SELECT body FROM croupier_game.shared_table_configs WHERE room_id=$1 AND version=$2',[b,after.branding.roomGameConfigVersions[b]]);
  assert.equal(JSON.parse(moved).material.revision,'legacy-room-material');
});

// What packageChangeDetail cannot place in a scene or a dealer is still a change, never "without changed content" (f).
test('a presentation change outside every scene and dealer is reported as other',()=>{
  const base=()=>({schemaVersion:3,projectRevision:'p-1',lanes:[],registeredDealers:[],assets:[{id:'loose',role:'background',label:'Lös'}],
    playback:{lines:[],media:[],assets:[],triggers:[],dealerIdlePolicies:[]}});
  assert.deepEqual(packageChangeDetail(base(),{...base(),projectRevision:'p-2'}),{lanes:[],dealers:[]},'the project revision is not content');
  assert.deepEqual(packageChangeDetail(base(),{...base(),assets:[{id:'loose',role:'background',label:'Ny'}]}),{lanes:[],dealers:[],other:true});
  assert.deepEqual(packageChangeDetail(base(),{...base(),playback:{...base().playback,triggers:[{id:'t-1'}]}}),{lanes:[],dealers:[],other:true});
});

// Produktionen 11 nov: Kalles Bolags fyra spelbordskort visade "1 ändring väntar på publicering" medan Översikten sa att
// inget väntade. Enda skillnaden var ordningen i scenernas bakgrundslistor: en ny infångning lägger Får använda-listan i
// listans ordning, den frysta scenen har kvar sin. Samma val i en annan ordning är ingen ändring (appearance-options.mjs
// sameOptions); ett nytt val, ett borttaget eller en annan standard är det fortfarande.
test('the same background and table options in another order are no change; another option or default still is',()=>{
  const lane=(backgrounds,tables=['t-1','t-2'],background=backgrounds[0])=>({id:'scene',label:'Scen',
    layers:{background:{enabled:true,mode:'image',default:background,allowed:backgrounds},table:{enabled:true,default:'t-1',allowed:tables},
      dealer:{enabled:true,default:'d-1',allowed:['d-1','d-2']}}});
  const presentation=(...args)=>({schemaVersion:3,projectRevision:'p-1',lanes:[lane(...args)],registeredDealers:[],assets:[],
    playback:{lines:[],media:[],assets:[],triggers:[],dealerIdlePolicies:[]}});
  const live=presentation(['bg-a','bg-b','bg-c','bg-d']);
  const reordered={...presentation(['bg-a','bg-d','bg-c','bg-b'],['t-2','t-1'],'bg-a'),projectRevision:'p-2'};
  assert.equal(samePresentation(live,reordered),true,'only the order differs');
  assert.deepEqual(packageChangeDetail(live,reordered),{lanes:[],dealers:[]});
  const added=presentation(['bg-a','bg-b','bg-c','bg-d','bg-e']);
  assert.equal(samePresentation(live,added),false,'a new background is a change');
  assert.deepEqual(packageChangeDetail(live,added),{lanes:[{id:'scene',label:'Scen',parts:['background']}],dealers:[]});
  const otherDefault=presentation(['bg-a','bg-b','bg-c','bg-d'],['t-1','t-2'],'bg-b');
  assert.equal(samePresentation(live,otherDefault),false,'another standard background is a change');
  const dealers={...live,lanes:[{...live.lanes[0],layers:{...live.lanes[0].layers,dealer:{enabled:true,default:'d-1',allowed:['d-2','d-1']}}}]};
  assert.equal(samePresentation(live,dealers),false,'the dealer list keeps its order: only background and table options are lists of choices');
  assert.deepEqual(live.lanes[0].layers.background.allowed,['bg-a','bg-b','bg-c','bg-d'],'the comparison changes no presentation');
});

// Mergarens granskning av #1185 (fynd 3): J08 prövar bara bundna spelbord som paketet behåller i tables. En bindning
// till ett spelbord utanför paketet är inget hinder i förhandsvisningen heller.
test('a binding to a room outside the package is no blocker, as J08 drops it',async t=>{
  const f=await releaseFixture(t),b=f.id('north-b'),gone=f.id('north-gone');
  await f.saveDraft('north-b',{language:'sv',limitPreset:'casual'});await f.publish(await f.read('north-b'));
  const current=await f.direct.getCurrentPackage('north'),key=[f.scope.environment,'north',current.revision];
  const where='environment_id=$1 AND operator_id=$2 AND package_revision=$3';
  const [{branding}]=await f.rows(`SELECT branding FROM croupier_studio.operator_packages WHERE ${where}`,key);
  const stale=JSON.parse(branding);stale.roomGameConfigVersions={...stale.roomGameConfigVersions,[gone]:`room-config-${'0'.repeat(8)}-0000-4000-8000-000000000000`};
  await f.pool.query(`UPDATE croupier_studio.operator_packages SET branding=$4 WHERE ${where}`,[...key,JSON.stringify(stale)]);
  assert.equal((await f.direct.getCurrentPackage('north')).branding.roomGameConfigVersions[gone],stale.roomGameConfigVersions[gone]);
  await f.saveDraft('north-a',{language:'sv',limitPreset:'casual'});
  const view=await f.read('north-a');
  assert.deepEqual(view.blockers,[]);assert.equal(view.ready,true);
  assert.deepEqual(view.affectedRooms.map(row=>[row.id,row.bound,row.rebinds]).sort(),[[b,true,false],[gone,true,false]].sort());
  await f.publish(view);
  assert.equal(Object.hasOwn((await f.direct.getCurrentPackage('north')).branding.roomGameConfigVersions,gone),false,'J08 publishes and drops it');
});

// Spelbordskortet (components/table-card-flow.mjs) mot den riktiga servern: Admins väg för nivå och språk
// (room-game-config-api.mjs med dealerns material) och spelbordets publicering (room-release.mjs, som använder utkastet).
// Ett språk som dealerns material nekar får aldrig ligga kvar som ett osynligt utkast som spärrar spelbordets Publicera.
test('the table card: a language the dealer material refuses leaves no draft behind that blocks the room publication',async t=>{
  const f=await releaseFixture(t),roomId=f.id('north-a');
  await f.saveDraft('north-a',{language:'sv',limitPreset:'prive'});await f.publish(await f.read());
  const configs=createRoomGameConfigApi({repository:f.raw,scope:f.scope,resolveMaterial:input=>resolveNativeRoomGameMaterial(input,{version:2})});
  const GET_CONFIG='GET /admin-app/api/admin/room-game-config',POST_CONFIG='POST /admin-app/api/admin/room-game-config';
  const readConfig=id=>configs.handlers.get(GET_CONFIG)({actor,scope:f.scope,request:new Request(`https://studio.invalid/admin-app/api/admin/room-game-config?operatorId=north&roomId=${id}`)});
  // Admins klient mot handlarna: samma svar och fel som routen.
  const settingsClient=createRoomGameConfigClient({fetchImpl:async(url,init={})=>{
    try{
      const body=init.body?JSON.parse(init.body):null,query=new URL(url,'https://studio.invalid').searchParams;
      return Response.json(body?await configs.handlers.get(POST_CONFIG)({actor,scope:f.scope,body}):await readConfig(query.get('roomId')));
    }catch(error){
      if(!Number.isInteger(error?.statusCode))throw error;
      return Response.json({error:error.code,...(error.materialReason?{materialReason:error.materialReason}:{})},{status:error.statusCode});
    }
  }});
  // Bolagets två läsningar som kortet gör dem: materialvalen ur bolagets paket och spelborden med sina inställningar.
  const branding=createPartnerBrandingApi({store:f.direct,readAdministration:()=>f.raw.readDocument('administration'),readProject:()=>assert.fail('frozen')});
  const read=async()=>{
    const state={...await branding.readState({operatorId:'north'}),canConfigure:true};
    const rooms=await Promise.all(state.rooms.map(async room=>{const receipt=await readConfig(room.id);
      return {id:room.id,name:room.label,game:room.game,state:'live',settings:{published:receipt.published?.gameConfig??null,draft:receipt.draft}};}));
    return Object.freeze({state,detail:{operator:{id:'north',slug:'north',name:'north'},revisions:{package:state.packageRevision},canConfigure:{presentations:true,tables:true},
      assignment:{dealers:[],backgrounds:[],tables:[],limitPresets:['casual','prive','high'],languages:['sv','en'],allow:{},source:{}},rooms}});
  };
  const source={load:read,refresh:read,subscribe:()=>()=>{}};
  const flow=createTableCardFlow({admin:true,operatorId:'north',operatorSlug:'north',room:{id:roomId,name:roomId,state:'live',laneId:f.lane},source,settingsClient,
    fetchImpl:()=>assert.fail('only level and language are published')});
  await flow.load();
  assert.equal(flow.getState().model.fields.language.value,'sv');
  flow.pick('language','en');
  await flow.save();
  assert.match(flow.getState().error,/^Inget publicerades: .*saknar godkänt tal på engelska\.$/);
  // Spelbordets publicering i Admin: inget nekat språk väntar, och det publicerade står kvar.
  const view=await f.read();
  assert.deepEqual(view.blockers.filter(row=>row.area==='speech'),[],'the refused language does not block the room publication');
  assert.deepEqual(view.changes,[],'nothing of the refused choice is waiting');
  assert.deepEqual(view.live.settings,{language:'sv',limitPreset:'prive'});
  const left=(await f.raw.readDocument('administration')).value.roomGameConfigs.filter(row=>row.roomId===roomId);
  assert.deepEqual(left.map(row=>row.gameConfig).filter(config=>config.language!=='sv'||config.limitPreset!=='prive'),[],'no saved choice differs from the published one');
  // Kortet visar inget sparat som väntar.
  assert.equal(flow.getState().model.settingsPending,null);
  // Ett utkast som redan ligger kvar (sparat i den gamla rutan Spelinställningar) syns på kortet och kan tas bort.
  await f.saveDraft('north-a',{language:'en',limitPreset:'prive'});
  await flow.reload();
  assert.deepEqual(flow.getState().model.settingsPending,{label:'språket Engelska',editable:true,reason:''});
  assert.deepEqual((await f.read()).blockers.filter(row=>row.area==='speech').length,1,'the old draft blocks the room publication');
  await flow.dropSettingsDraft();
  assert.equal(flow.getState().error,'');
  assert.equal(flow.getState().model.settingsPending,null);
  const cleared=await f.read();
  assert.deepEqual([cleared.blockers.filter(row=>row.area==='speech'),cleared.changes],[[],[]]);
});
