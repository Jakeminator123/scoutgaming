import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { createSharedRoomService } from '../../services/game/shared-room/shared-room-service.mjs';
import {cloudPresentationFixture} from '../../apps/admin/test/fixtures/cloud-presentation.mjs';
import {defaultPresentationLane} from '../../packages/presentation/contracts/studio-model.mjs';
import {withPackagePresentation} from '../../packages/presentation/server/presentation-package.mjs';
import {dealerPersonaRevision} from '../../packages/director/engine.mjs';
import {dealerPersonaProfileView} from '../../packages/presentation/contracts/dealer-chat-persona.mjs';
import {nativeRoomFilmedVariantPublicationFixture} from '../fixtures/native-room-filmed-variants.mjs';
import {recordDealerPlaybackCondition} from '../../services/game/shared-room/room-playback-condition.mjs';

test('chat uses the locked package persona, scoped by company, config, room and package revision',async t=>{
  const cloud=cloudPresentationFixture({lanes:[defaultPresentationLane('paow')]});
  const future=cloud.presentation.registeredDealers.find(d=>d.id==='paow');
  future.personaProfile=dealerPersonaProfileView(future).profile;future.personaRevision=dealerPersonaRevision(future.label,future.personaProfile);
  let configVersion='config-a',packageRevision=3,operatorId='operator-a';
  const pack={operatorId,revision:packageRevision,lanes:cloud.presentation.lanes.map(l=>l.id),branding:withPackagePresentation({},cloud.presentation)};
  const h=setup(t,{repository:{sharedTransaction:work=>work()},
    authorize:()=>({...h.binding,operatorId}),
    lockedRead:(_spec,work)=>work({room:async()=>({configVersion})}),
    presentationContext:()=>({config:{configVersion},context:{operatorSlug:'company-a',roomId:'room-a',packageRevision,dealerId:'paow'},saved:{package:pack}}),
    snapshot:()=>({contract:'blackjack-table/1',roomId:'room-a',version:1,presentationVer:1,configVersion:'config-a',windowId:'window-a',phase:'idle',roundId:null,round:null,me:{id:'actor-a',seats:[0],active:true}})});
  await h.service.start();
  const first=await h.service.chatContext(request(),{roomId:'room-a'});
  assert.equal(first.persona.revision,dealerPersonaRevision('Paow',first.persona.profile));
  cloud.project.dealers.find(d=>d.id==='paow').personaProfile={...first.persona.profile,persona:'Nytt opublicerat utkast.'};
  assert.deepEqual((await h.service.chatContext(request(),{roomId:'room-a'})).persona,first.persona);
  packageRevision=4;const newer=await h.service.chatContext(request(),{roomId:'room-a'});assert.notEqual(newer.persona.scope,first.persona.scope);
  operatorId='operator-b';assert.notEqual((await h.service.chatContext(request(),{roomId:'room-a'})).persona.scope,newer.persona.scope);
  configVersion='changed-during-snapshot';await assert.rejects(h.service.chatContext(request(),{roomId:'room-a'}),{statusCode:503});
});

test('an automatic persona speaks the table language in chat; a played reply stays bound to the published revision',async t=>{
  const cloud=cloudPresentationFixture({lanes:[defaultPresentationLane('linnea')]});
  const future=cloud.presentation.registeredDealers.find(d=>d.id==='linnea');
  future.personaProfile=dealerPersonaProfileView(future).profile;future.personaRevision=dealerPersonaRevision(future.label,future.personaProfile);
  assert.equal(dealerPersonaProfileView({id:'linnea'}).source,'automatic');assert.equal(future.personaProfile.language,'en');
  let language='sv';
  const pack={operatorId:'operator-a',revision:3,lanes:cloud.presentation.lanes.map(l=>l.id),branding:withPackagePresentation({},cloud.presentation)};
  const h=setup(t,{repository:{sharedTransaction:work=>work()},authorize:()=>({...h.binding}),
    lockedRead:(_spec,work)=>work({room:async()=>({configVersion:'config-a'})}),
    presentationContext:()=>({config:{configVersion:'config-a',language},context:{operatorSlug:'company-a',roomId:'room-a',packageRevision:3,dealerId:'linnea'},saved:{package:pack}}),
    snapshot:()=>({contract:'blackjack-table/1',roomId:'room-a',version:1,presentationVer:1,configVersion:'config-a',windowId:'window-a',phase:'idle',roundId:null,round:null,me:{id:'actor-a',seats:[0],active:true}})});
  await h.service.start();
  const swedish=await h.service.chatContext(request(),{roomId:'room-a'});
  assert.equal(swedish.persona.displayName,future.label,'the role name is the display name from the dealer registry');
  assert.deepEqual(swedish.persona.profile,{...future.personaProfile,language:'sv'});
  assert.equal(swedish.playbackPersonaRevision,future.personaRevision,'a played reply stays bound to the published persona');
  language='en';const english=await h.service.chatContext(request(),{roomId:'room-a'});
  assert.deepEqual(english.persona.profile,future.personaProfile);assert.equal(english.persona.revision,future.personaRevision);
  // An explicit persona wins: a saved profile keeps its own language at a Swedish table.
  future.personaProfile={...future.personaProfile,persona:'Lugn och exakt.'};future.personaRevision=dealerPersonaRevision(future.label,future.personaProfile);
  pack.branding=withPackagePresentation({},cloud.presentation);language='sv';
  assert.equal((await h.service.chatContext(request(),{roomId:'room-a'})).persona.profile.language,'en');
});

const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const request = () => new Request('https://engine.invalid/shared-room/room-a', { headers: { origin: 'https://player.invalid' } });
function setup(t, hooks = {}) {
  const calls = [], ports = {}, config = {}, pool = { connect() { assert.fail('Composition must not create SQL outside its adapters'); }, query() {}, end() { assert.fail('Pool belongs to application'); } };
  const health = { running: false, failed: false, inFlight: false, lastSuccessAt: null, lastErrorAt: null };
  const binding = { actorId: 'actor-a', sessionId: 'digest-a', roomId: 'room-a', operatorId: 'operator-a', packageRevision: 3, expiresAt: Date.now() + 60000 };
  const options = { pool, walletMode: 'demo', origin: 'https://player.invalid', engineOrigin: 'https://engine.invalid',
    scope: { environment: 'test', workspaceId: 'workspace-a' }, auth: {}, repository: hooks.repository ?? {}, privateMedia:hooks.privateMedia, lockTimeoutMs: 200, statementTimeoutMs: 500 };
  const dependencies = {
    createAccess(value) { config.access = value; return {
      async authorize(req, context) { calls.push(['authorize', req, context]); return hooks.authorize ? hooks.authorize(req, context) : binding; },
      async revalidate(value, context) { calls.push(['revalidate', value, context]); return hooks.revalidate ? hooks.revalidate(value, context) : value; },
      ...(hooks.presentationContext ? { readPresentationContextLocked: (value, context) => hooks.presentationContext(value, context) } : {}),
      ...(hooks.planContext ? { readPlanPresentationContextLocked: value => hooks.planContext(value) } : {}),
      ...(hooks.windowContext ? { readWindowPresentationContext: value => hooks.windowContext(value) } : {}),
    }; },
    createReceiver(value) { config.receiver = value; return {
      async assertInstalled() { calls.push(['receiver-installed']); await hooks.installed?.(); },
      async sink(row) { calls.push(['persist', row]); return hooks.sink ? hooks.sink(row) : 'applied'; },
      async current(room) { calls.push(['current', room]); return hooks.current ? hooks.current(room) : { roomId: room, ver: 7 }; },
      async currentSnapshot(room) {return hooks.current?.(room);},
    }; },
    createRuntime(value) { config.runtime = value; return {
      async start() { calls.push(['runtime-start']); await hooks.start?.(); health.running = true; },
      async stop() { calls.push(['runtime-stop']); await hooks.stop?.(); health.running = false; },
      health: () => health,
      withSnapshotRead: (...args)=>hooks.lockedRead?.(...args),
      ...(hooks.store ? { store: hooks.store } : {}),
      ...(hooks.roomHealth ? { roomHealth: room => hooks.roomHealth(room) } : {}),
      coordinator: { async seen(room, actor) { calls.push(['seen', room, actor]); }, async snapshot(room, actor) { calls.push(['snapshot', room, actor]); return hooks.snapshot ? hooks.snapshot(room, actor) : { roomId: room, presentationVer: 7, me: { id: actor } }; },
        ...(hooks.acknowledge ? { acknowledgeDealerPlayback: (...args) => hooks.acknowledge(...args) } : {}) },
    }; },
    createChannel(value) { ports.channel = value; return {
      async prepare(req) { calls.push(['prepare']); const accepted = await value.authorize(req, { roomId: 'room-a', signal: req.signal }); return { attach: () => accepted }; },
      emitCommitted(room) { calls.push(['hint', room]); },
      emitActorsCommitted(actors, options) { calls.push(['actor-hint', actors, options]); },
      close() { calls.push(['channel-close']); hooks.channelClose?.(); },
      emitChat(room, entry) { calls.push(['chat', room, entry]); },
    }; },
    createUpgrade(value) { config.upgrade = value; return {
      handleUpgrade(req, socket, head) { calls.push(['upgrade', req, socket, head]); return req.url === '/unowned' ? false : value.channel.prepare(req); },
      async close() { calls.push(['upgrade-close']); await hooks.upgradeClose?.(); },
    }; },
    createPresentationAccess(value) {config.presentation=value;return {
      withActiveRoomPresentation:(args,work)=>hooks.presentation?.('active',args,work),
      withSharedCommittedReceipt:(args,work)=>hooks.presentation?.('receipt',args,work),
    };},
  };
  const service = createSharedRoomService(options, dependencies);
  t.after(() => service.close().catch(() => {}));
  return { service, calls, ports, config, pool, options, dependencies, health, binding };
}
const count = (h, name) => h.calls.filter(call => call[0] === name).length;

function playbackSetup(t) {
  const cloud = cloudPresentationFixture({ lanes: [defaultPresentationLane('paow')] });
  const dealer = cloud.presentation.registeredDealers.find(row => row.id === 'paow');
  dealer.personaProfile = dealerPersonaProfileView(dealer).profile;
  dealer.personaRevision = dealerPersonaRevision(dealer.label, dealer.personaProfile);
  const configVersion = 'room-config-11111111-1111-4111-8111-111111111111';
  const presentationContext = { operatorSlug: 'company-a', roomId: 'room-a', packageRevision: 3, dealerId: 'paow' };
  const pack = { operatorId: 'operator-a', revision: 3, lanes: cloud.presentation.lanes.map(row => row.id), branding: withPackagePresentation({}, cloud.presentation) };
  const current = { config: { configVersion }, context: presentationContext, saved: { operator: { id: 'operator-a' }, package: pack } };
  let inside = false, freshScope, freshReads = 0;
  const h = setup(t, {
    repository: { sharedTransaction: async work => {
      assert.equal(inside, false); inside = true;
      try { return await work(); } finally { inside = false; }
    } },
    presentationContext: (binding, options) => {
      assert.equal(inside, true); assert.equal(binding.actorId, 'actor-a');
      assert.equal(options.configVersion, configVersion); freshReads++;
      return structuredClone(current);
    },
    acknowledge: async (ctx, evidence) => {
      assert.equal(inside, true);
      const authority = await h.config.runtime.authorizeDealerPlayback({}, { ...ctx, configVersion, lockedPlayers: ['actor-a'] });
      freshScope = authority?.scope;
      assert.notEqual(freshScope, evidence.scope, 'the callback must derive its own authority');
      return { accepted: Boolean(authority), reason: authority ? 'recorded' : 'stale' };
    },
  });
  const input = () => ({ request: request(), playerId: 'actor-a', roomId: 'room-a', presentationContext: structuredClone(presentationContext),
    expected: { configVersion }, evidence: { scope: { forged: true } } });
  return { ...h, current, input, configVersion, dealer, freshScope: () => freshScope, freshReads: () => freshReads };
}

test('playback composition reauthenticates and derives company/persona scope inside the same transaction', async t => {
  const h = playbackSetup(t); await h.service.start();
  assert.equal((await h.service.acknowledgeDealerPlayback(h.input())).accepted, true);
  assert.equal(count(h, 'authorize'), 1); assert.equal(h.freshReads(), 1);
  assert.deepEqual(h.freshScope(), { operatorId: 'operator-a', operatorSlug: 'company-a', roomId: 'room-a', packageRevision: 3,
    dealerId: 'paow', configVersion: h.configVersion, personaRevision: h.dealer.personaRevision });
  assert.equal(count(h, 'hint'), 0); assert.equal(count(h, 'seen'), 0);
  await assert.rejects(h.config.runtime.authorizeDealerPlayback({}, { actorId: 'actor-a', roomId: 'room-a',
    authority: {}, configVersion: h.configVersion, lockedPlayers: ['actor-a'] }), { statusCode: 503 });
});

test('playback composition refuses another actor and stale publication before durable acceptance', async t => {
  const h = playbackSetup(t); await h.service.start();
  await assert.rejects(h.service.acknowledgeDealerPlayback({ ...h.input(), playerId: 'actor-b' }), { statusCode: 503 });
  assert.equal(h.freshReads(), 0);
  const cases = [
    input => { input.presentationContext.packageRevision++; },
    input => { input.expected.configVersion = 'room-config-22222222-2222-4222-8222-222222222222'; },
    () => { h.current.saved.operator.id = 'operator-b'; },
  ];
  for (const change of cases) {
    const input = h.input(); change(input);
    assert.deepEqual(await h.service.acknowledgeDealerPlayback(input), { accepted: false, reason: 'stale' });
  }
  assert.equal(h.freshReads(), 3);
});

// These are composition/port tests. HTTP framing, SQL atomicity and channel
// projections have their own real adapter tests; no listener or database is run.
test('construction shares explicit app ports/pool without I/O and rejects an implicit/external wallet', async t => {
  const h = setup(t);
  assert.deepEqual(h.calls, []);
  assert.equal(h.config.receiver.pool, h.pool); assert.equal(h.config.runtime.pool, h.pool);
  assert.equal(h.config.receiver.lockTimeoutMs, 200); assert.equal(h.config.runtime.statementTimeoutMs, 500);
  for (const key of ['scope', 'repository', 'auth']) assert.equal(h.config.access[key], h.options[key]);
  assert.equal(h.config.upgrade.origin, h.options.origin); assert.equal(h.config.upgrade.engineOrigin, h.options.engineOrigin);
  for (const walletMode of [undefined, 'external', '']) assert.throws(() => createSharedRoomService({ ...h.options, walletMode }, h.dependencies), { statusCode: 503 });
  assert.deepEqual(h.service.health(), { state: 'idle', ready: false, failed: false, inFlight: false, lastSuccessAt: null, lastErrorAt: null, rooms: [], outbox: [], contention: { count: 0, lastAt: null } });
});

test('receiver readiness precedes runtime start; admission stays shut until both finish', async t => {
  const installed = deferred(), running = deferred(); const h = setup(t, { installed: () => installed.promise, start: () => running.promise });
  const first = h.service.start(); assert.equal(h.service.start(), first);
  await turn(); assert.equal(count(h, 'receiver-installed'), 1); assert.equal(count(h, 'runtime-start'), 0);
  await assert.rejects(h.service.handleUpgrade(request()), { statusCode: 503 }); assert.equal(count(h, 'authorize'), 0);
  assert.equal(h.service.handleUpgrade({ url: '/unowned' }), false);
  installed.resolve(); await turn(); assert.equal(count(h, 'runtime-start'), 1);
  assert.equal(h.service.health().ready, false); await assert.rejects(h.service.handleUpgrade(request()), { statusCode: 503 });
  running.resolve(); await first; assert.equal(h.service.health().ready, true);
  const raw = {}, head = Buffer.alloc(0), req = request(); const admission = await h.service.handleUpgrade(req, raw, head);
  assert.equal(admission.attach(), h.binding); assert.equal(h.calls.at(-1)[0], 'authorize');
  const upgrade = h.calls.filter(call => call[0] === 'upgrade').at(-1); assert.equal(upgrade[1], req); assert.equal(upgrade[2], raw); assert.equal(upgrade[3], head);
  await h.service.start(); assert.equal(count(h, 'runtime-start'), 1);
});

test('receiver/schema and runtime startup failures retain the error, close admission and cannot restart', async t => {
  for (const failureAt of ['installed', 'start']) {
    const failure = new Error('private connection detail'); const h = setup(t, { [failureAt]: () => { throw failure; } });
    await assert.rejects(h.service.start(), error => error === failure);
    assert.equal(h.service.health().state, 'failed'); assert.equal(h.service.health().failed, true);
    assert.equal(h.service.health().ready, false); assert.equal(count(h, 'runtime-start'), failureAt === 'start' ? 1 : 0);
    assert.equal(count(h, 'runtime-stop'), 1); assert.equal(count(h, 'channel-close'), 1); assert.equal(count(h, 'upgrade-close'), 1);
    await assert.rejects(h.service.handleUpgrade(request()), { statusCode: 503 });
    await assert.rejects(h.service.start(), { statusCode: 503 });
    assert.doesNotMatch(JSON.stringify(h.service.health()), /private|connection/);
  }
});

test('stop during schema readiness drains it and never starts a late runtime', async t => {
  const hold = deferred(); const h = setup(t, { installed: () => hold.promise });
  const starting = h.service.start(), rejected = assert.rejects(starting, { name: 'AbortError' }); await turn();
  let closed = false; const closing = h.service.close().then(() => { closed = true; });
  assert.equal(h.service.health().ready, false); assert.equal(count(h, 'channel-close'), 1); assert.equal(count(h, 'runtime-stop'), 1);
  await turn(); assert.equal(closed, false); hold.resolve(); await rejected; await closing;
  assert.equal(count(h, 'runtime-start'), 0); assert.equal(h.service.health().state, 'stopped');
  await assert.rejects(h.service.start(), { statusCode: 503 });
});

test('stop during runtime startup drains start and stop before the application may close its pool', async t => {
  const starting = deferred(), stopping = deferred(); const h = setup(t, { start: () => starting.promise, stop: () => stopping.promise });
  const started = h.service.start(), rejected = assert.rejects(started, { name: 'AbortError' }); await turn();
  assert.equal(count(h, 'runtime-start'), 1);
  const closing = h.service.close(); assert.equal(h.service.stop(), closing); assert.equal(h.service.close(), closing);
  let closed = false; closing.then(() => { closed = true; }); starting.resolve(); await turn();
  assert.equal(closed, false); await assert.rejects(h.service.handleUpgrade(request()), { statusCode: 503 });
  stopping.resolve(); await rejected; await closing;
  assert.equal(count(h, 'runtime-stop'), 1); assert.equal(h.service.health().state, 'stopped');
});

test('persisted applied/replay alone emits a hint; stale, failure and malformed results never do', async t => {
  const commit = deferred(); let result = commit.promise; const h = setup(t, { sink: () => result }); await h.service.start();
  const row = Object.freeze({ roomId: 'room-a', ver: 7, talkId: 'talk-a', payload: Object.freeze({}) });
  const delivery = h.config.runtime.sink(row); await turn(); assert.equal(count(h, 'hint'), 0);
  commit.resolve('applied'); assert.equal(await delivery, 'applied'); assert.equal(count(h, 'hint'), 1);
  assert.equal(h.calls.find(call => call[0] === 'persist')[1], row); // exact row, no local conversion/ack
  result = 'applied'; await h.config.runtime.sink(row); assert.equal(count(h, 'hint'), 2);
  result = 'stale'; assert.equal(await h.config.runtime.sink(row), 'stale'); assert.equal(count(h, 'hint'), 2);
  const failure = new Error('SQL unavailable'); result = Promise.reject(failure); await assert.rejects(h.config.runtime.sink(row), error => error === failure);
  result = 'unknown'; await assert.rejects(h.config.runtime.sink(row), TypeError); assert.equal(count(h, 'hint'), 2);
  await h.service.close(); result = 'applied'; assert.equal(await h.config.runtime.sink(row), 'applied'); assert.equal(count(h, 'hint'), 2);
});

test('read ports retain server actor/room and binding, abort on stop and drain outstanding SQL reads', async t => {
  const delayed = deferred(); let held = false;
  const h = setup(t, { snapshot: async (room, actor) => { if (held) await delayed.promise; return { roomId: room, me: { id: actor } }; } });
  await h.service.start();
  const signal = new AbortController().signal;
  assert.deepEqual(await h.ports.channel.readSnapshot('room-a', 'actor-a', { signal }), { roomId: 'room-a', me: { id: 'actor-a' } });
  assert.deepEqual(await h.ports.channel.readPresentation('room-a', { signal }), { roomId: 'room-a', ver: 7 });
  assert.equal(await h.ports.channel.revalidate(h.binding, { signal }), h.binding);
  assert.equal(h.calls.find(call => call[0] === 'revalidate')[1], h.binding);
  // B4: presence is the bound actor in the bound room, through the same service lifetime.
  await h.ports.channel.touch(h.binding, { signal }); assert.deepEqual(h.calls.filter(call => call[0] === 'seen'), [['seen', 'room-a', 'actor-a']]);
  held = true; const reading = h.ports.channel.readSnapshot('room-a', 'actor-a', { signal }), aborted = assert.rejects(reading, { name: 'AbortError' });
  await turn(); assert.equal(h.service.health().inFlight, true);
  let closed = false; const closing = h.service.close().then(() => { closed = true; }); await turn(); assert.equal(closed, false);
  const before = count(h, 'current'); await assert.rejects(h.ports.channel.readPresentation('room-a', { signal }), { statusCode: 503 }); assert.equal(count(h, 'current'), before);
  await assert.rejects(h.ports.channel.touch(h.binding, { signal }), { statusCode: 503 }); assert.equal(count(h, 'seen'), 1);
  delayed.resolve(); await aborted; await closing; assert.equal(h.service.health().inFlight, false);
});

test('close aborts and drains authorization; no admission escapes after its late result', async t => {
  const delayed = deferred(); let activeSignal;
  const h = setup(t, { authorize: async (_req, { signal }) => { activeSignal = signal; return delayed.promise; } });
  await h.service.start(); const admission = h.service.handleUpgrade(request()), aborted = assert.rejects(admission, { name: 'AbortError' }); await turn();
  let closed = false; const closing = h.service.close().then(() => { closed = true; }); assert.equal(activeSignal.aborted, true);
  await turn(); assert.equal(closed, false); delayed.resolve(h.binding); await aborted; await closing;
});

test('current scoped material and the frozen dealer phrase prepare one exact style without spending it early',async t=>{
  const f=nativeRoomFilmedVariantPublicationFixture(),now=Date.now();
  const dealer=f.presentation.registeredDealers.find(row=>row.id===f.dealerId);
  dealer.personaProfile=dealerPersonaProfileView(dealer).profile;dealer.personaRevision=dealerPersonaRevision(dealer.label,dealer.personaProfile);
  f.presentation.lanes[0].openclaw.deal='rules';f.capture();
  const roomId=f.input.room.id,operatorId=f.input.package.operatorId,configVersion='room-config-11111111-1111-4111-8111-111111111111';
  const config={configVersion,operatorId,packageRevision:7,presentationLaneId:f.input.room.presentationLaneId,material:f.resolve()};
  const context={operatorSlug:'synthetic',roomId,packageRevision:7,dealerId:f.dealerId};
  let media=f.inventory().videos;
  const h=setup(t,{repository:{sharedTransaction:work=>work()},planContext:()=>({config,context,
    availability:{dealerAvailable:true,media},saved:{operator:{id:operatorId},package:f.input.package}})});
  await h.service.start();
  const value={roomId,configVersion,config,events:[{type:'deal',to:'box',box:3,shoeDraw:5,faceDown:false,
    card:{r:'7',s:'♠'},handIndex:0,clip:{action:'deal-centre',fallback:'slide'}}]};
  const scope={operatorId,...context,configVersion,personaRevision:dealer.personaRevision};
  const evidence={schemaVersion:1,source:'dealer-playback-ack',eventId:'synthetic-ack',scope,textSha256:'b'.repeat(64),
    triggerIds:['played.ulf'],issuedAt:now-1000,acknowledgedAt:now-500,expiresAt:now-1000+1800000};
  assert.equal(recordDealerPlaybackCondition(value,evidence,{scope,triggers:f.project.triggers,now}).accepted,true);
  const before=structuredClone(value);
  const result=await h.config.runtime.prepareDealerPlaybackChoice({},value);
  assert.equal(result?.choices[0].profileId,f.profile.id);assert.equal(result.choices[0].id,f.videoId);
  assert.deepEqual(result.evidence,evidence);assert.deepEqual(value,before,'coordinator alone consumes after a valid final plan');
  media=media.filter(row=>row.id!==f.videoId);
  assert.equal(await h.config.runtime.prepareDealerPlaybackChoice({},value),null);assert.deepEqual(value,before);
});

test('plan choice requires current availability, company and exact config; missing port leaves standard unchanged',async t=>{
  const absent=setup(t,{repository:{sharedTransaction:work=>work()}});
  assert.equal(absent.config.runtime.prepareDealerPlaybackChoice,undefined);
  assert.equal(absent.config.runtime.withTickTransaction,undefined);
  const value={roomId:'room-a',configVersion:'config-a',config:{operatorId:'operator-a',packageRevision:3,material:{revision:'material-a'}},
    presentationPlayback:{pending:{eventId:'preserve-me'}},events:[{type:'deal',to:'box',box:3,shoeDraw:5}]};
  const before=structuredClone(value),reads=[];let current=null,outer=false;
  const h=setup(t,{repository:{sharedTransaction:async(work,options)=>{
    assert.deepEqual(options,{serialize:true});outer=true;try{return await work();}finally{outer=false;}}},
    planContext:args=>{assert.equal(outer,true);reads.push(args);return current;}});
  await h.service.start();
  const read=()=>h.config.runtime.withTickTransaction(()=>h.config.runtime.prepareDealerPlaybackChoice({},value));
  for(const patch of [null,{}, {availability:{dealerAvailable:false,media:[]}},
    {availability:{dealerAvailable:true,media:[]},config:{...value.config,configVersion:'wrong-version'}},
    {availability:{dealerAvailable:true,media:[]},config:{...value.config,configVersion:value.configVersion,operatorId:'wrong-company'}}]) {
    current=patch;assert.equal(await read(),null);assert.deepEqual(value,before);
  }
  assert.equal(reads.length,5);assert.deepEqual(Object.keys(reads[0]).sort(),['configVersion','operatorId','roomId','signal']);
  assert.equal(reads[0].operatorId,value.config.operatorId);assert.equal(reads[0].configVersion,value.configVersion);
});

test('health excludes raw details and a failed scheduler closes readiness until recovery', async t => {
  const h = setup(t); await h.service.start();
  Object.assign(h.health, { failed: true, lastErrorAt: 1234, lastSuccessAt: 'private detail', error: 'secret', connection: 'private' });
  assert.deepEqual(h.service.health(), { state: 'running', ready: false, failed: true, inFlight: false, lastSuccessAt: null, lastErrorAt: 1234, rooms: [], outbox: [], contention: { count: 0, lastAt: null } });
  await assert.rejects(h.service.handleUpgrade(request()), { statusCode: 503 }); assert.equal(count(h, 'authorize'), 0);
  h.health.failed = false; assert.equal(h.service.health().ready, true);
});

test('cleanup failure still drains runtime, rejects shutdown and leaves admission closed', async t => {
  const failure = new Error('transport close failed'), drained = deferred();
  const h = setup(t, { upgradeClose: () => { throw failure; }, stop: () => drained.promise }); await h.service.start();
  const closing = h.service.close(), rejected = assert.rejects(closing, error => error instanceof AggregateError && error.errors.includes(failure));
  assert.equal(count(h, 'runtime-stop'), 1); drained.resolve(); await rejected;
  assert.equal(h.service.health().state, 'stopped'); assert.equal(h.service.health().failed, true);
  await assert.rejects(h.service.handleUpgrade(request()), { statusCode: 503 });
});

test('active presentation and committed receipts share the private media port and service lifetime',async t=>{
  const privateMedia=()=>{},seen=[];
  const h=setup(t,{privateMedia,presentation:async(method,args,work)=>{
    seen.push({method,args});args.signal.throwIfAborted();return work({roomId:'room-a'},{signal:args.signal});
  }});
  await assert.rejects(h.service.withActiveRoomPresentation({request:request()},()=>({})),{statusCode:503});assert.equal(seen.length,0);
  await h.service.start();
  assert.deepEqual(await h.service.withActiveRoomPresentation({request:request(),roomId:'room-a'},value=>value),{roomId:'room-a'});
  assert.deepEqual(await h.service.withSharedCommittedReceipt({request:request()},()=>({video:null})),{video:null});
  assert.equal(h.config.presentation.privateMedia,privateMedia);assert.deepEqual(seen.map(row=>row.method),['active','receipt']);
  assert.equal(seen[0].args.roomId,'room-a');assert.equal(h.service.health().inFlight,false);
});

test('service shutdown aborts active media and cancels a late response before releasing its read',async t=>{
  const delayed=deferred();let signal,cancelled=0;
  const h=setup(t,{presentation:async(_method,args)=>{signal=args.signal;await delayed.promise;return new Response(new ReadableStream({cancel(){cancelled++;}}));}});
  await h.service.start();
  const reading=h.service.withActiveRoomPresentation({request:request(),roomId:'room-a'},()=>{}),rejected=assert.rejects(reading,{name:'AbortError'});await turn();
  let closed=false;const closing=h.service.close().then(()=>{closed=true;});await turn();
  assert.equal(signal.aborted,true);assert.equal(closed,false);assert.equal(h.service.health().inFlight,true);
  delayed.resolve();await rejected;await closing;assert.equal(cancelled,1);assert.equal(h.service.health().inFlight,false);
});


test('chat context: socket authorization, the room dealer under the room lock and the projected client snapshot', async t => {
  const locks = [], configs = [];
  const full = hole => ({ contract: 'blackjack-table/1', roomId: 'room-a', version: 4, presentationVer: 2, configVersion: 'config-a', windowId: 'window-a',
    phase: 'decisions', roundId: 'round-a', shoeOrder: ['private'], round: { phase: 'decisions', holeDraw: 9, hands: [],
      dealer: [{ r: 'K', s: '♠', shoeDraw: 8 }, ...(hole ? [{ r: 'Q', s: '♥', shoeDraw: 9 }] : [])] },
    me: { id: 'actor-a', seats: [0], active: true } });
  let hole = false;
  const h = setup(t, { repository: { sharedTransaction: work => work() },
    lockedRead: (spec, work) => { locks.push(spec); return work({ room: async () => ({ configVersion: 'room-config-a' }) }); },
    presentationContext: (value, context) => { configs.push([value.actorId, context.configVersion]); return { context: { dealerId: 'paow' } }; },
    snapshot: () => full(hole) });
  await assert.rejects(h.service.chatContext(request(), { roomId: 'room-a' }), { statusCode: 503 });
  assert.throws(() => h.service.emitChat('room-a', {}), { statusCode: 503 });
  await h.service.start();
  const context = await h.service.chatContext(request(), { roomId: 'room-a' });
  assert.equal(context.dealerId, 'paow'); assert.equal(context.binding, h.binding);
  assert.deepEqual(locks, [{ rooms: ['room-a'], players: ['actor-a'] }]); assert.deepEqual(configs, [['actor-a', 'room-config-a']]);
  assert.equal(context.snapshot.shoeOrder, undefined); assert.equal(context.snapshot.roundId, 'round-a');
  // Review fix: chat admission reads authorization and the client snapshot without any lock.
  const member = await h.service.chatMember(request(), { roomId: 'room-a' });
  assert.equal(member.binding, h.binding); assert.equal(member.snapshot.roundId, 'round-a'); assert.equal(member.snapshot.shoeOrder, undefined);
  assert.equal(locks.length, 1, 'chatMember takes no locked read'); assert.equal(configs.length, 1);
  hole = true;
  await assert.rejects(h.service.chatMember(request(), { roomId: 'room-a' }), { statusCode: 503 });
  await assert.rejects(h.service.chatContext(request(), { roomId: 'room-a' }), { statusCode: 503 });
  h.service.emitChat('room-a', { requestId: 'chat-1' });
  assert.deepEqual(h.calls.filter(call => call[0] === 'chat'), [['chat', 'room-a', { requestId: 'chat-1' }]]);
});

test('room speech publication: the window config in one snapshot without a player, the head before the first round, one row read per chunk',async t=>{
  const cloud=cloudPresentationFixture({lanes:[defaultPresentationLane('paow')]}),lane=cloud.presentation.lanes[0];
  const room={schemaVersion:2,id:'room-a',name:'Bord A',operatorId:'operator-a',presentationLaneId:lane.id,gameLaneId:'portrait-paow',state:'live'};
  const pack={operatorId:'operator-a',revision:3,lanes:[lane.id],tables:['room-a'],games:['blackjack'],rooms:[room],branding:withPackagePresentation({},cloud.presentation)};
  const context={operatorSlug:'company-a',roomId:'room-a',packageRevision:3,dealerId:'paow'},locks=[],plans=[],head='room-config-00000000-0000-4000-8000-0000000000aa';
  let windowConfig='room-config-00000000-0000-4000-8000-000000000001',rowReads=0,headReads=0,blocked=false;
  const h=setup(t,{repository:{sharedTransaction:(work,options)=>{assert.deepEqual(options,{snapshot:true});return work();}},
    lockedRead:(spec,work)=>{locks.push(spec);return work({room:async()=>windowConfig===null?null:{configVersion:windowConfig}});},
    roomHealth:()=>blocked?{blocked:true}:null,
    windowContext:value=>{plans.push(value);return {config:{configVersion:value.configVersion??head},context:structuredClone(context),authority:{projectRevision:'project-7'},
      saved:{operator:{id:'operator-a',slug:'company-a',status:'active'},package:pack,roomAuthorityPackage:pack,
        administration:{rooms:[room],gameLanes:[{schemaVersion:1,id:'portrait-paow',label:'Paow',renderer:'portrait-video',dealer:'paow',mediaCollection:'paow-presentation'}]}}};},
    store:{read:{room:async()=>{rowReads++;return windowConfig===null?null:{configVersion:windowConfig};},configHead:async()=>{headReads++;return head;},
      config:async()=>assert.fail('a freshness check never reads a config body')}}});
  await h.service.start();
  const value=await h.service.speechPublication(structuredClone(context),{operatorId:'operator-a'});
  assert.equal(value.configVersion,windowConfig);assert.equal(value.projectRevision,'project-7');
  assert.equal(value.frozenContext.context.packageRevision,3);assert.equal(value.frozenContext.dealer.id,'paow');
  assert.match(value.publicVideo(value.frozenContext.records[0].id).src,/^\/api\/presentation\/room-video\/company-a\/room-a\/3\/paow\//);
  assert.deepEqual(locks,[{rooms:['room-a'],players:[]}]);
  assert.deepEqual(plans.map(({signal,...rest})=>rest),[{roomId:'room-a',operatorId:'operator-a',configVersion:windowConfig}]);
  assert.equal(await h.service.speechPublicationCurrent('room-a',windowConfig),true);assert.equal(rowReads,1);
  await assert.rejects(h.service.speechPublication({...context,dealerId:'linnea'},{operatorId:'operator-a'}),{code:'shared_room_presentation_stale'});
  // Before the table's first round there is no window: the head, exactly as chatContext.
  windowConfig=null;
  assert.equal((await h.service.speechPublication(structuredClone(context),{operatorId:'operator-a'})).configVersion,head);
  assert.equal(plans.at(-1).configVersion,null);
  assert.equal(await h.service.speechPublicationCurrent('room-a',head),true);assert.equal(headReads,1,'one heads query before the first round');
  windowConfig='room-config-00000000-0000-4000-8000-000000000002';assert.equal(await h.service.speechPublicationCurrent('room-a',head),false);
  // A blocked room stops talking: the freshness check refuses before any read.
  blocked=true;const reads=rowReads;
  await assert.rejects(h.service.speechPublicationCurrent('room-a',windowConfig));assert.equal(rowReads,reads);blocked=false;
  // An aborted answer releases its read before any snapshot.
  const controller=new AbortController();controller.abort(Error('answer_cancelled'));const before=locks.length;
  await assert.rejects(h.service.speechPublication(structuredClone(context),{operatorId:'operator-a',signal:controller.signal}));
  assert.equal(locks.length,before);
});
