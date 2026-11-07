import test from 'node:test';
import assert from 'node:assert/strict';
import { createSharedTableProofReadout } from '../../lib/shared-table-proof-readout.mjs';
import { digest, openProof, replayShuffle, verifyShoe } from '../../../../services/game/games/blackjack/shoe-proof.mjs';
import { chainRow, GENESIS } from '../../../../services/game/games/blackjack/table/audit-chain.mjs';
import { createTableCoordinator } from '../../../../services/game/games/blackjack/table/coordinator.mjs';
import { createMemoryTableStore } from '../../../../test/fixtures/blackjack/table-memory-store.mjs';
import { capacityShoeFixture, deterministicRandom } from '../../../../test/fixtures/blackjack/deterministic-random.mjs';
import { SHOE_RESERVE_POLICY } from '../../../../packages/shared/blackjack-shoe-rules.mjs';

const scope = { environment: 'proof_fixture', workspaceId: 'croupier' };
const room = { schemaVersion: 2, id: 'room-test', name: 'Test', operatorId: 'op-test', presentationLaneId: 'lane-test', gameLaneId: 'game-test', state: 'live' };
function fixture({ policy = null, reserve = false } = {}) {
  const samples = Array(415).fill(0), cards = replayShuffle(samples);
  const proof = openProof('shoe-test', { decks:8, cutAfter:312, total:416, burn:1 }, samples, 'a'.repeat(64), policy);
  const count = reserve ? 198 : 313;
  proof.draws = cards.slice(0,count).map((card,i) => ({position:i+1,kind:i?'deal':'burn',card}));
  Object.assign(proof, { remaining:cards.slice(count), commandDraws:proof.draws.slice(1), closed:true, reason:reserve?'round-reserve':'cut-card',
    ...(reserve ? {reserve:{policy:SHOE_RESERVE_POLICY,boxes:7,minimum:219}} : {}) });
  const audit = [{ seq:1, ...chainRow(GENESIS,{room:room.id,at:1,type:'engine.start',payload:{shoeId:proof.shoeId,draws:proof.commandDraws}}) }];
  if(policy || reserve) {
    const boxes=reserve?7:1, bets=Array.from({length:7},(_,i)=>({main:i<boxes?5:0,pp:0,tp:0}));
    const append=(type,payload,parent=null,roundId=null)=>audit.push({seq:audit.length+1,
      ...chainRow(audit.at(-1).hash,{room:room.id,at:audit.length+1,type,payload,parent,roundId})});
    append('player.ready',{});
    append('round.started',{triggerEvent:2,configVersion:'v1',bets,owners:bets.map(b=>b.main?'fixture-player':null)});
    append('shoe.closed',{shoeId:proof.shoeId,closure:{proofDigest:digest(proof),reason:proof.reason,
      policy:SHOE_RESERVE_POLICY,boxes,nextShoeId:'shoe-next',nextRoundId:'round-next',triggerEvent:2}},2);
    append('shoe.opened',{shoeId:'shoe-next',policy:SHOE_RESERVE_POLICY});
    append('engine.start',{shoeId:'shoe-next',bets,draws:[],ledgerIds:['stake-receipt']},2,'round-next');
  }
  const shoe = { room:room.id, shoeId:proof.shoeId, commitment:proof.commitment, openedAt:1, closedAt:2, proof, verdict:'verified' };
  let reads = 0, queries = 0;
  const state = { room, shoe, audit, total:audit.length, operator:true, published:true };
  const client = { async query(sql, args) {
    queries++; assert.deepEqual(args.slice(0,2),[scope.environment,scope.workspaceId]);
    const ownership = { environment_id:scope.environment,workspace_id:scope.workspaceId,operator_id:room.operatorId };
    if (sql.includes('operator-by-id')) return { rows:state.operator ? [{...ownership,slug:'test',name:'Test',status:'active',created_at_ms:1}] : [] };
    if (sql.includes('current-package')) return { rows:[{...ownership,package_revision:1,lanes:JSON.stringify(['lane-test']),games:JSON.stringify(['blackjack']),
      tables:JSON.stringify(state.published?[room.id]:[]),branding:'{}',published_at_ms:1}] };
    assert.ok(sql.includes('studio:shared-table-proof'));
    assert.deepEqual(args,[scope.environment,scope.workspaceId,room.id,state.shoe.shoeId]);
    return { rows:[{shoes:[JSON.stringify(state.shoe)],selected:JSON.stringify(state.shoe),audit:state.audit.map(a=>JSON.stringify(a)),total:String(state.total)}] };
  } };
  const repository = { transaction: work=>work(), withTransactionClient: work=>work(client),
    async readDocument() { reads++; return {value:{rooms:[state.room]}}; } };
  const handler = createSharedTableProofReadout({repository,scope}).handlers.get('GET /admin-app/api/admin/shared-table-proof');
  const call = (change={}) => handler({scope,actor:{role:'admin',user:'fixture'},
    request:new Request('https://studio.example.invalid/admin-app/api/admin/shared-table-proof?roomId=room-test&shoeId='+state.shoe.shoeId),...change});
  return {state,call,counts:()=>({reads,queries})};
}
test('closed shoe reconciles with persisted global engine audit, preserving proof serialization',async()=>{
  const f=fixture(), result=await f.call();
  assert.equal(result.selected.verification.status,'verified');
  assert.equal(result.chain.ok,true); assert.equal(result.chain.complete,true);
  assert.equal(result.selected.rawProof,JSON.stringify(f.state.shoe.proof));
  assert.ok(!Object.hasOwn(result,'audit'));
  assert.equal(result.shoes[0].proof,undefined);
});
test('Admin verifies both v1 and v2 with cut and reserve closure, and rejects a falsified reserve reason',async()=>{
  for(const policy of [null,SHOE_RESERVE_POLICY]) for(const reserve of [false,true]) {
    const f=fixture({policy,reserve}), result=await f.call();
    assert.equal(result.selected.verification.status,'verified');
    assert.equal(result.selected.rawProof,JSON.stringify(f.state.shoe.proof));
    if(reserve) {
      f.state.shoe.proof.reason='cut-card';
      assert.equal((await f.call()).selected.verification.status,'failed');
    }
  }
});
test('open shoe never exposes nonce, samples, remaining cards or embedded proof',async()=>{
  const f=fixture(); delete f.state.shoe.closedAt;
  const result=await f.call(), text=JSON.stringify(result);
  for(const key of ['nonce','samples','commandDraws','rawProof','remaining']) assert.ok(!text.includes(key),key);
  assert.equal(result.selected.proof,undefined);
});
test('wrong role or scope is denied before any repository I/O',async()=>{
  for(const role of ['partner','staff','player',null]) {
    const f=fixture(); await assert.rejects(f.call({actor:{role,user:'x'}}),e=>e.statusCode===403);
    assert.deepEqual(f.counts(),{reads:0,queries:0});
  }
  const f=fixture(); await assert.rejects(f.call({scope:{...scope,workspaceId:'other'}}),e=>e.statusCode===403);
  assert.deepEqual(f.counts(),{reads:0,queries:0});
});
test('duplicate, unknown and invalid query inputs are denied before I/O',async()=>{
  for(const query of ['roomId=room-test&roomId=room-other','roomId=room-test&token=secret','roomId=../other']) {
    const f=fixture(); await assert.rejects(f.call({request:new Request('https://studio.example.invalid/?'+query)}),e=>e.statusCode===400);
    assert.deepEqual(f.counts(),{reads:0,queries:0});
  }
});
test('unknown room, inactive operator or no current package binding cannot read game data',async()=>{
  for(const change of [{room:{...room,id:'other'}},{operator:false},{published:false}]) {
    const f=fixture(); Object.assign(f.state,change);
    await assert.rejects(f.call(),e=>e.statusCode===404);
    assert.ok(f.counts().queries<=2);
  }
});
test('tampered or incomplete audit never yields verified proof',async()=>{
  for(const [mutate,status] of [[s=>s.audit[0].hash='b'.repeat(64),'failed'],[s=>s.total=10001,'incomplete'],[s=>s.audit[0].seq=2,'failed'],
    [s=>{s.shoe.proof.commandDraws=[];},'failed'],[s=>{s.total=10001;s.shoe={...s.shoe,proof:{...s.shoe.proof,shoeId:'other'}};},'failed']]) {
    const f=fixture(); mutate(f.state); const result=await f.call();
    assert.equal(result.selected.verification.status,status);
  }
});
test('shoe data from another room is rejected even after legitimate room authorization',async()=>{
  const f=fixture(); f.state.shoe.room='other';
  await assert.rejects(f.call(),e=>e.code==='studio_shared_proof_corrupt');
});

const recordedShoes=new Map();
async function coordinatorShoe(capacity=false) {
  // Generate the real coordinator's audit shape, including round.started with
  // null round_id and its explicit triggerEvent shared with engine.start.parent.
  if(!recordedShoes.has(capacity))recordedShoes.set(capacity,(async()=>{
    const store=createMemoryTableStore(),player='proof-player';
    store.test.fund(player,100000);store.test.publish('proof-config-old',{});
    let time=100000,command=0;
    const table=createTableCoordinator({store,clock:{now:()=>time},random:capacity?capacityShoeFixture().random():deterministicRandom('j08-proof-references')});
    const send=(op,extra={})=>table.command({actorId:player},{roomId:room.id,commandId:'proof-'+(++command),op,...extra});
    await send('join',{seats:[0,1,2,3,4,5,6],seatGens:{0:0,1:0,2:0,3:0,4:0,5:0,6:0},memberGen:0});
    const shoeId=(await store.read.room(room.id)).game.shoe.id,references=[];
    for(let round=0;round<(capacity?79:40)&&!store.test.audit().some(row=>row.type==='shoe.closed');round++) {
      if(capacity&&round===77) {
        const s=await table.snapshot(room.id,player),old=(await store.read.room(room.id)).game.shoe;
        assert.equal(old.dealt,309);assert.equal(old.cards.length,107);assert.equal(old.cutReached,false);
        await send('join',{seats:[0,1,2,3,4,5,6],memberGen:s.me.memberGen,seatGens:s.seatGen});
      }
      const windowId=(await table.snapshot(room.id,player)).windowId;
      for(let seat=0;seat<(capacity&&round<77?1:7);seat++)await send('bet',{seat,field:'main',chip:5,windowId});
      if(round===1) {
        time=(await table.snapshot(room.id,player)).deadline;await table.seen(room.id,player);
        const close=(await table.dueTicks()).find(tick=>tick.roomId===room.id&&tick.kind==='window.close');
        assert.ok(close);await table.tick(close);
      }else await send('ready',{windowId});
      const started=await store.read.room(room.id);
      if(started.game.shoe.id===shoeId)references.push({roomId:room.id,shoeId,roundId:started.roundId,configVersion:started.configVersion});
      if(round===0)store.test.publish('proof-config-new',{language:'sv'});
      for(let step=0;step<60&&(await table.snapshot(room.id,player)).phase==='round';step++) {
        const state=await table.snapshot(room.id,player);
        time=Math.max(time,state.plan.endAt,state.actionDeadline??0);await table.seen(room.id,player);
        for(let ticks=0;ticks<100;ticks++) {
          const due=await table.dueTicks();if(!due.length)break;
          for(const tick of due)await table.tick(tick);
          assert.ok(ticks<99,'scheduler must settle');
        }
      }
      const settled=await table.snapshot(room.id,player);assert.equal(settled.phase,'settled');
      await send('next',{roundId:settled.roundId});
    }
    const shoe=await store.runLocked({rooms:[room.id],players:[]},tx=>tx.audit.shoe(shoeId));
    assert.ok(shoe?.closedAt!=null,'real cut card closes the first shoe');
    assert.equal(shoe.verdict,'verified');
    // A subsequent configuration is deliberately not represented in this proof.
    store.test.publish('proof-head-not-used',{});
    return {shoe,audit:store.test.audit(),references};
  })());
  return structuredClone(await recordedShoes.get(capacity));
}
async function tracedFixture(capacity=false) {
  const f=fixture(),evidence=await coordinatorShoe(capacity);
  Object.assign(f.state,{shoe:evidence.shoe,audit:evidence.audit,total:evidence.audit.length});
  return {...f,references:evidence.references};
}
function rechain(state) {
  let previous=GENESIS;
  state.audit=state.audit.map(row=>{
    const next={seq:row.seq,...chainRow(previous,{room:row.room,roundId:row.round_id,at:row.at,parent:row.parent,type:row.type,payload:JSON.parse(row.payload)})};
    previous=next.hash;return next;
  });
}

test('107-card reserve is bound to the actual seven-box funded start, not a self-declared possible threshold',async()=>{
  const original=await tracedFixture(true),first=await original.call();
  assert.equal(original.state.shoe.proof.remaining.length,107);
  assert.equal(first.selected.verification.status,'verified');
  assert.equal(first.selected.traceability.status,'verified');
  assert.equal(verifyShoe(original.state.shoe.proof,original.state.shoe.commitment).status,'incomplete');
  const auditBytes=JSON.stringify(original.state.audit),commitment=original.state.shoe.commitment;
  for(const mutate of [
    proof=>{proof.reserve.boxes=6;proof.reserve.minimum=202;},
    proof=>{proof.reserve.minimum=202;},
    proof=>{proof.reserve.policy='unknown';},
    proof=>{proof.reason='cut-card';},
  ]) {
    const f=await tracedFixture(true);mutate(f.state.shoe.proof);
    assert.equal(JSON.stringify(f.state.audit),auditBytes);assert.equal(f.state.shoe.commitment,commitment);
    const result=await f.call();assert.equal(result.chain.ok,true);
    assert.equal(result.selected.verification.status,'failed');
    assert.equal(result.selected.traceability.status,'failed');
  }
  // Even changing the closing receipt consistently cannot turn seven funded
  // boxes into six: engine.start and round.started still authenticate seven.
  const changed=await tracedFixture(true),p=changed.state.shoe.proof;
  p.reserve.boxes=6;p.reserve.minimum=202;
  const row=changed.state.audit.find(row=>row.type==='shoe.closed'),value=JSON.parse(row.payload);
  value.closure.boxes=6;value.closure.proofDigest=digest(p);row.payload=JSON.stringify(value);rechain(changed.state);
  assert.equal((await changed.call()).selected.verification.status,'failed');
});

test('missing closing evidence is incomplete; conflicting command, room, shoe, funding or causal evidence fails',async()=>{
  const closing=state=>state.audit.find(row=>row.type==='shoe.closed');
  const next=state=>{const c=JSON.parse(closing(state).payload).closure;return state.audit.find(row=>row.type==='engine.start'&&row.round_id===c.nextRoundId);};
  const changePayload=(row,work)=>{const value=JSON.parse(row.payload);work(value);row.payload=JSON.stringify(value);};
  for(const [status,mutate] of [
    ['incomplete',s=>changePayload(closing(s),v=>delete v.closure)],
    ['incomplete',s=>{const row=next(s);row.type='historical.start';}],
    ['failed',s=>{next(s).type='engine.hit';}],
    ['failed',s=>{next(s).room='foreign-room';}],
    ['failed',s=>changePayload(next(s),v=>v.shoeId='foreign-shoe')],
    ['failed',s=>{next(s).parent++;}],
    ['failed',s=>changePayload(next(s),v=>v.ledgerIds=[])],
    ['failed',s=>changePayload(next(s),v=>v.bets[6].main=0)],
    ['failed',s=>changePayload(closing(s),v=>v.closure.policy='unknown')],
  ]) {
    const f=fixture({policy:SHOE_RESERVE_POLICY,reserve:true});mutate(f.state);rechain(f.state);
    const result=await f.call();assert.equal(result.chain.ok,true);
    assert.equal(result.selected.verification.status,status);
    assert.deepEqual(result.selected.traceability,status==='incomplete'
      ? {status:'unavailable',reason:'closing_binding_missing'} : {status:'failed',reason:'proof_unverified'});
  }
  const later=fixture({policy:SHOE_RESERVE_POLICY,reserve:true}),row=structuredClone(next(later.state));
  row.round_id='later-round';row.parent=2;row.seq=later.state.audit.length+1;
  later.state.audit.push(row);later.state.total++;rechain(later.state);
  assert.equal((await later.call()).selected.verification.status,'verified','future starts in the new shoe cannot replace or confuse the linked start');
  // Existing authenticated metadata cannot be bypassed by relabeling a new
  // cut proof as historical v1 and replacing the unauthenticated receipt hash.
  const downgraded=fixture({policy:SHOE_RESERVE_POLICY}),p=downgraded.state.shoe.proof;
  p.version=1;delete p.policy;p.commitment=openProof(p.shoeId,p.rules,p.samples,p.nonce).commitment;
  downgraded.state.shoe.commitment=p.commitment;
  assert.equal((await downgraded.call()).selected.verification.status,'failed');
});

test('closed proof references follow real coordinator rounds and their frozen versions, never the current head',async()=>{
  const f=await tracedFixture(),result=await f.call();
  assert.equal(result.selected.verification.status,'verified');
  assert.deepEqual(result.selected.traceability,{status:'verified',references:f.references});
  assert.deepEqual([...new Set(f.references.map(row=>row.configVersion))],['proof-config-old','proof-config-new']);
  assert.ok(f.state.audit.some(row=>row.type==='round.started'&&row.round_id===null));
  assert.ok(f.state.audit.some(row=>row.type==='engine.start'&&f.state.audit[row.parent-1].type==='table.tick'));
  assert.ok(!JSON.stringify(result).includes('proof-head-not-used'));
});
test('legacy proof integrity remains readable when historical round binding is missing',async()=>{
  const f=fixture(),result=await f.call();
  assert.equal(result.selected.verification.status,'verified');
  assert.deepEqual(result.selected.traceability,{status:'unavailable',reason:'round_binding_missing'});
  assert.equal(result.selected.rawProof,JSON.stringify(f.state.shoe.proof));
  const partial=await tracedFixture();
  const started=partial.state.audit.find(row=>row.type==='round.started'),payload=JSON.parse(started.payload);
  delete payload.configVersion;started.payload=JSON.stringify(payload);rechain(partial.state);
  const value=await partial.call();
  assert.equal(value.selected.verification.status,'verified');
  assert.deepEqual(value.selected.traceability,{status:'unavailable',reason:'round_binding_missing'});
});
test('valid audit hashes cannot turn cross-room, ambiguous or causally invalid round bindings into verified references',async()=>{
  for(const mutate of [
    s=>{const start=s.audit.find(row=>row.type==='engine.start');s.audit[start.parent-1].room='foreign-room';},
    s=>{const start=s.audit.find(row=>row.type==='engine.start');s.audit[start.parent-1].type='player.bet';},
    s=>{const started=s.audit.find(row=>row.type==='round.started'),payload=JSON.parse(started.payload);payload.configVersion='../forged';started.payload=JSON.stringify(payload);},
    s=>{const started=s.audit.find(row=>row.type==='round.started'),duplicate=s.audit.find(row=>row.type==='presentation.plan');duplicate.type='round.started';duplicate.round_id=null;duplicate.payload=started.payload;},
    s=>{const start=s.audit.find(row=>row.type==='engine.start');start.parent=start.seq+1;},
    s=>{const first=s.audit.find(row=>row.type==='engine.start'),draw=s.audit.find(row=>row.type.startsWith('engine.')&&row.type!=='engine.start'&&row.round_id!==first.round_id&&JSON.parse(row.payload).draws?.length);assert.ok(draw);draw.round_id=first.round_id;},
    s=>{const start=s.audit.find(row=>row.type==='engine.start'),payload=JSON.parse(start.payload);payload.cause.eventId++;start.payload=JSON.stringify(payload);},
  ]) {
    const f=await tracedFixture();mutate(f.state);rechain(f.state);
    const result=await f.call();assert.equal(result.chain.ok,true);assert.equal(result.selected.verification.status,'verified');
    assert.deepEqual(result.selected.traceability,{status:'failed',reason:'round_binding_invalid'});
  }
});
test('missing matching start never borrows a foreign round or a later config record',async()=>{
  for(const mutate of [
    s=>{s.audit.find(row=>row.type==='round.started').type='historical.start';},
    s=>{s.audit.find(row=>row.type==='round.started').room='foreign-room';},
  ]) {
    const f=await tracedFixture();mutate(f.state);rechain(f.state);
    const result=await f.call();
    assert.deepEqual(result.selected.traceability,{status:'unavailable',reason:'round_binding_missing'});
  }
});
test('incomplete or unverified proof never releases even otherwise valid round references',async()=>{
  for(const [mutate,traceability]of [
    [s=>{s.total++;},{status:'unavailable',reason:'audit_incomplete'}],
    [s=>{s.audit[0].hash='b'.repeat(64);},{status:'failed',reason:'audit_invalid'}],
    [s=>{s.shoe.proof.commandDraws=[];},{status:'failed',reason:'proof_unverified'}],
  ]) {
    const f=await tracedFixture();mutate(f.state);const result=await f.call();
    assert.deepEqual(result.selected.traceability,traceability);
  }
  const open=await tracedFixture();delete open.state.shoe.closedAt;
  const result=await open.call();assert.equal(result.selected.traceability,undefined);
  for(const key of ['roundId','configVersion','nonce','samples','commandDraws','rawProof','remaining'])assert.ok(!JSON.stringify(result).includes(key));
});
