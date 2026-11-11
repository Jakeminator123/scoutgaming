import test from 'node:test';
import assert from 'node:assert/strict';
import {createPartnerRoomSettingsClient,createRoomGameConfigClient} from '../../lib/rooms/room-game-config-client.mjs';
const context={operatorId:'operator-one',roomId:'room-123'};
const fields={language:'sv',limitPreset:'prive'};
const result=(extra={})=>({ok:true,...context,administrationRevision:'admin-1',packageRevision:4,draft:null,published:null,publication:{ready:false},...extra});
const draft=(extra={})=>result({administrationRevision:'admin-2',draft:{revision:'draft-2',gameConfig:fields},publication:{ready:true},...extra});
const published=()=>result({administrationRevision:'admin-3',packageRevision:5,published:{configVersion:'config-3',packageRevision:5,gameConfig:fields,betMs:20000,actionMs:15000}});

test('read is scoped, credentialed, uncached and rejects a different room receipt',async()=>{
 const calls=[];const client=createRoomGameConfigClient({fetchImpl:async(url,init)=>{calls.push({url,init});return Response.json(result());}});
 assert.equal((await client.read(context)).roomId,context.roomId);
 const url=new URL(calls[0].url,'https://fixture.invalid');
 assert.equal(url.pathname,'/api/admin/room-game-config');assert.equal(url.searchParams.get('roomId'),context.roomId);
 assert.equal(url.searchParams.get('operatorId'),context.operatorId);assert.equal(calls[0].init.credentials,'same-origin');assert.equal(calls[0].init.cache,'no-store');assert.equal(calls[0].init.redirect,'error');
 const wrong=createRoomGameConfigClient({fetchImpl:async()=>Response.json(result({roomId:'other'}))});
 await assert.rejects(wrong.read(context),/kvitto/);
});

test('save sends only the agreed fields and exact administration/package revisions',async()=>{
 let body;const client=createRoomGameConfigClient({fetchImpl:async(url,init)=>{body=JSON.parse(init.body);return Response.json(draft());}});
 await client.save(context,result(),fields);
 assert.deepEqual(body,{action:'save-draft',...context,expectedAdministrationRevision:'admin-1',expectedPackageRevision:4,gameConfig:fields});
 await assert.rejects(client.save(context,result(),{...fields,betMs:500}),/giltigt/);
 const bad=createRoomGameConfigClient({fetchImpl:async()=>Response.json(draft({packageRevision:5}))});
 await assert.rejects(bad.save(context,result(),fields),/verifieras/);
});

test('publication refers only to saved draft and verifies version and package together',async()=>{
 let body;const client=createRoomGameConfigClient({fetchImpl:async(url,init)=>{body=JSON.parse(init.body);return Response.json(published());}});
 const next=await client.publish(context,draft());
 assert.deepEqual(body,{action:'publish',...context,expectedAdministrationRevision:'admin-2',expectedPackageRevision:4,expectedDraftRevision:'draft-2'});
 assert.equal(next.published.configVersion,'config-3');assert.equal(next.draft,null);
 await assert.rejects(client.publish(context,result()),/Spara/);
 const bad=createRoomGameConfigClient({fetchImpl:async()=>Response.json({...published(),published:{...published().published,packageRevision:4}})});
 await assert.rejects(bad.publish(context,draft()),/verifieras/);
});

// Bolagets väg (Partnerportalens spelbordskort): samma utkast och publicering, utan administrationens revision.
const partnerReceipt=(extra={})=>{const {administrationRevision:_hidden,...rest}=result(extra);return rest;};
test('the company saves and publishes on its own route with the read draft revision and no administration revision',async()=>{
 const calls=[];const client=createPartnerRoomSettingsClient({operatorSlug:'north',fetchImpl:async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});
  return Response.json(calls.length===1?partnerReceipt({draft:{revision:'draft-2',gameConfig:fields},publication:{ready:true}})
   :partnerReceipt({packageRevision:5,published:{configVersion:'config-3',packageRevision:5,gameConfig:fields,betMs:20000,actionMs:15000}}));}});
 const saved=await client.save(context,{packageRevision:4,draft:{revision:'draft-1',gameConfig:{language:'en',limitPreset:'prive'}}},fields);
 assert.equal(calls[0].url,'/admin-app/api/partner/room-settings?operator=north');
 assert.deepEqual(calls[0].body,{action:'save-draft',roomId:context.roomId,expectedPackageRevision:4,expectedDraftRevision:'draft-1',gameConfig:fields});
 await client.publish(context,saved);
 assert.deepEqual(calls[1].body,{action:'publish',roomId:context.roomId,expectedPackageRevision:4,expectedDraftRevision:'draft-2'});
 const first=createPartnerRoomSettingsClient({operatorSlug:'north',fetchImpl:async(url,init)=>{calls.push({body:JSON.parse(init.body)});return Response.json(partnerReceipt({draft:{revision:'draft-2',gameConfig:fields}}));}});
 await first.save(context,{packageRevision:4,draft:null},fields);assert.equal(calls.at(-1).body.expectedDraftRevision,null,'utan utkast skickas null');
});

test('a company receipt carrying the administration revision, or for another room, is refused',async()=>{
 const leaky=createPartnerRoomSettingsClient({operatorSlug:'north',fetchImpl:async()=>Response.json(draft())});
 await assert.rejects(leaky.save(context,{packageRevision:4,draft:null},fields),/kvitto/);
 const other=createPartnerRoomSettingsClient({operatorSlug:'north',fetchImpl:async()=>Response.json(partnerReceipt({roomId:'other',draft:{revision:'draft-2',gameConfig:fields}}))});
 await assert.rejects(other.save(context,{packageRevision:4,draft:null},fields),/kvitto/);
 const refused=createPartnerRoomSettingsClient({operatorSlug:'north',fetchImpl:async()=>Response.json({error:'x',reason:'not-allowed'},{status:422})});
 await assert.rejects(refused.save(context,{packageRevision:4,draft:null},fields),error=>error.status===422);
});
