import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createTableCoordinator } from '../../services/game/games/blackjack/table/coordinator.mjs';
import { createMemoryTableStore } from '../fixtures/blackjack/table-memory-store.mjs';
import { deterministicRandom } from '../fixtures/blackjack/deterministic-random.mjs';
import { nativeRoomFilmedVariantsFixture } from '../fixtures/native-room-filmed-variants.mjs';
import { nativeRoomFilmedPlanning } from '../../packages/presentation/contracts/native-room-filmed-planning.mjs';
import { planFilmedDealSequence, orderFilmedPresentationEvents } from '../../packages/presentation/runtime/filmed-deal-sequence.mjs';
import { createPostgresTableStore } from '../../services/game/games/blackjack/table/postgres-store.mjs';
import { createPglitePool } from '../fixtures/pglite-pool.mjs';
import { createStudioRepository } from '../../packages/studio-registry/server/document-repository.mjs';

const configVersion='room-config-11111111-1111-4111-8111-111111111111',roomId='variant-room';
const scope={operatorId:'company-a',operatorSlug:'company-a',roomId,dealerId:'test-dealer',packageRevision:7,
  configVersion,personaRevision:'a'.repeat(64)};
const evidence={schemaVersion:1,source:'dealer-playback-ack',eventId:'played-a',scope,textSha256:'b'.repeat(64),
  triggerIds:['played-ulf'],issuedAt:1000,acknowledgedAt:1500,expiresAt:1801000};
const triggers=[{id:'played-ulf',path:'context.chat.playedDealerPhrases',op:'includes',value:'Ulf Lundell'}];

async function fixture({selection='valid',enabled=true,providedStore,prepareHook,noVariants=false}={}) {
  const {material}=nativeRoomFilmedVariantsFixture(),variant=material.film.variants[0];
  // Synthetic complete pose bank lets an actual core-generated opening hand
  // exercise the transaction boundary, independently of the selector tests.
  for(const [key,base] of Object.entries(material.film.profile.takes).filter(([key])=>key.startsWith('4:'))) {
    const sha256=createHash('sha256').update(`variant-${key}`).digest('hex');
    variant.profile.takes[key]={...base,sha256,frames:84,contactFrame:52,landFrame:55,clearFrame:60};
    material.media.push({id:`alternate-${key}`,sha256});
  }
  if(noVariants){material.film.schemaVersion=2;delete material.film.variants;}
  const store=providedStore??createMemoryTableStore();await store.test.fund('alice',1000);
  await store.test.publish(configVersion,{material,leadMs:material.leadMs,cardMs:material.cardMs,language:'sv',operatorId:scope.operatorId});
  let now=2000,calls=0,activeTx=null;
  const locked={...store,runLocked:(plan,work)=>store.runLocked(plan,async tx=>{
    activeTx=tx;try{return await work(tx);}finally{activeTx=null;}
  })};
  const create=()=>createTableCoordinator({store:locked,clock:{now:()=>now},random:deterministicRandom('playback-variant'),
    authorizeDealerPlayback:async tx=>{assert.equal(tx,activeTx);return {scope,triggers,now};},
    ...(enabled?{prepareDealerPlaybackChoice:async(tx,value)=>{
      assert.equal(tx,activeTx);calls++;
      await prepareHook?.(value);
      assert.equal(value.game,undefined);assert.equal(value.events.some(event=>event.faceDown&&event.card),false);
      if(selection==='missing')return null;
      const planning=nativeRoomFilmedPlanning(value.config.material);
      const plan=planFilmedDealSequence({...planning,events:orderFilmedPresentationEvents(value.events)});
      assert.equal(plan.complete,true);
      const step=plan.steps.find(row=>row.type==='deal'&&row.to==='box'&&row.box===3);
      const take=variant.profile.takes[step.takeKey];
      const choice={eventIndex:value.events.findIndex(event=>event.type==='deal'&&event.shoeDraw===step.shoeDraw),
        type:'deal',shoeDraw:step.shoeDraw,box:3,variantId:variant.id,profileId:variant.profile.id,takeKey:step.takeKey,
        id:`alternate-${step.takeKey}`,sha256:selection==='invalid'?'f'.repeat(64):take.sha256};
      return {choices:[choice],evidence:selection==='wrong-event'?{...evidence,eventId:'different'}:evidence};
    }}:{})});
  let table=create();
  await table.command({actorId:'alice'},{roomId,op:'join',commandId:'join',seats:[3],seatGens:{3:0},memberGen:0});
  const windowId=(await table.snapshot(roomId,'alice')).windowId;
  await table.command({actorId:'alice'},{roomId,op:'bet',commandId:'bet',seat:3,field:'main',chip:5,windowId});
  await table.acknowledgeDealerPlayback({actorId:'alice',roomId},structuredClone(evidence));
  const ready={roomId,op:'ready',commandId:'ready',windowId};
  return {store,get table(){return table;},ready:()=>table.command({actorId:'alice'},ready),setNow:value=>{now=value;},
    get calls(){return calls;},reload:()=>{table=create();},room:()=>store.read.room(roomId),
    durable:async()=>({room:await store.read.room(roomId),ledger:store.test.ledger(),reservations:store.test.reservations(),
      audit:store.test.audit(),outbox:store.test.outbox(),receipts:store.test.receipts(),ticks:store.test.ticks()})};
}

test('one actual deal choice, its timing and pending consumption commit together without changing cards or money',async()=>{
  const chosen=await fixture(),standard=await fixture({enabled:false});
  const receipt=await chosen.ready();await standard.ready();
  const selected=await chosen.room(),base=await standard.room();
  assert.deepEqual(selected.game,base.game);assert.deepEqual(chosen.store.test.ledger(),standard.store.test.ledger());
  assert.deepEqual(chosen.store.test.reservations(),standard.store.test.reservations());
  assert.equal(selected.presentationPlayback.pending,null);assert.ok(base.presentationPlayback.pending);
  assert.equal(selected.plan.endAt-base.plan.endAt,1500);
  assert.equal(selected.actionDeadline-base.actionDeadline,1500);
  const row=chosen.store.test.outbox().at(-1),choice=row.payload.presentation.filmedChoices;
  assert.equal(choice.length,1);assert.equal(choice[0].box,3);
  assert.equal(row.payload.endAt,selected.plan.endAt);
  const committed=await chosen.durable();chosen.reload();
  assert.deepEqual(await chosen.ready(),{...receipt,replay:true});assert.deepEqual(await chosen.durable(),committed);
  assert.equal(chosen.calls,1,'replayed command and new coordinator never choose or consume again');
  assert.deepEqual((await chosen.table.snapshot(roomId,'alice')).plan,selected.plan);
  assert.equal(JSON.stringify(await chosen.table.snapshot(roomId,'alice')).includes('played-a'),false);
});

test('outbox or final room write failure rolls back the choice, debit and consumption; retry succeeds once',async()=>{
  for(const failure of ['outbox.put','rooms.write']) {
    const h=await fixture(),before=await h.durable();h.store.test.failOnce(failure);
    await assert.rejects(h.ready(),/injected failure/);
    assert.deepEqual(await h.durable(),before,failure);
    await h.ready();assert.equal((await h.room()).presentationPlayback.pending,null);
    assert.equal(h.store.test.outbox().filter(row=>row.payload.presentation.filmedChoices).length,1);
    assert.equal(h.store.test.ledger().filter(row=>row.kind==='consume:stake').length,1);
  }
});

test('missing, incompatible, expired or mismatched optional choice preserves the standard and pending receipt',async()=>{
  for(const selection of ['missing','invalid','wrong-event','expired']) {
    const h=await fixture({selection});if(selection==='expired')h.setNow(evidence.expiresAt);
    if(selection==='expired')await h.table.tick((await h.table.dueTicks()).find(row=>row.kind==='window.close'));
    else await h.ready();
    assert.equal((await h.room()).presentationPlayback.pending.eventId,evidence.eventId,selection);
    assert.equal(h.store.test.outbox().at(-1).payload.presentation.filmedChoices,undefined,selection);
    assert.equal(h.store.test.ledger().filter(row=>row.kind==='consume:stake').length,1);
  }
});

test('a system closing tick uses the same atomic choice and duplicate tick cannot consume twice',async()=>{
  const h=await fixture();h.setNow(22000);
  const descriptor=(await h.table.dueTicks()).find(row=>row.kind==='window.close');assert.ok(descriptor);
  assert.equal((await h.table.tick(descriptor)).outcome,'applied');
  assert.equal((await h.room()).presentationPlayback.pending,null);
  const committed=await h.durable();assert.equal((await h.table.tick(descriptor)).replay,true);
  assert.deepEqual(await h.durable(),committed);assert.equal(h.calls,1);
});

test('an ordinary frozen film never calls the optional material reader even with a pending chat condition',async()=>{
  const h=await fixture({noVariants:true,prepareHook:()=>{throw Error('ordinary deal must not wait for optional material');}});
  await h.ready();assert.equal(h.calls,0);assert.equal((await h.room()).presentationPlayback.pending.eventId,evidence.eventId);
  assert.equal(h.store.test.outbox().at(-1).payload.presentation.filmedChoices,undefined);
});

test('shared scoped PostgreSQL transaction reads the frozen config and atomically commits or restores receipt, wallet and outbox',async t=>{
  const pool=await createPglitePool();t.after(()=>pool.end());
  const studioScope={environment:'variant-test',workspaceId:'atomic'},repository=createStudioRepository({pool,scope:studioScope});
  const store=createPostgresTableStore({pool,walletMode:'demo'});
  store.test={fund:(id,balance)=>pool.query('INSERT INTO croupier_game.players(id,name,balance,created_at) VALUES($1,$1,$2,$3)',
    [id,balance,'2026-11-03T00:00:00.000Z']),publish:(version,config)=>store.config.publish(roomId,version,
      {limits:{min:5,max:2000,sideMax:2000},chips:[1,5,10,25,100,200,500],refill:1000,betMs:20000,actionMs:15000,...config})};
  let rejectOutbox=false;const runLocked=store.runLocked;
  store.runLocked=(plan,work)=>runLocked(plan,tx=>{
    const put=tx.outbox.put;tx.outbox.put=async row=>{if(rejectOutbox)throw Error('outbox unavailable');return put(row);};
    return work(tx);
  });
  let scopedReads=0;
  const h=await fixture({providedStore:store,prepareHook:()=>repository.withTransactionClient(async client=>{
    const result=await client.query('SELECT body FROM croupier_game.shared_table_configs WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND room_id=$3 AND version=$4',
      [studioScope.environment,studioScope.workspaceId,roomId,configVersion]);
    assert.equal(result.rows.length,1);assert.equal(JSON.parse(result.rows[0].body).operatorId,scope.operatorId);scopedReads++;
  })});
  const ready=()=>repository.sharedTransaction(()=>h.ready(),{serialize:true});
  const read=async()=>({room:await h.room(),player:(await pool.query('SELECT balance,wallet_gen FROM croupier_game.players WHERE id=$1',['alice'])).rows,
    outbox:(await pool.query('SELECT body FROM croupier_game.shared_table_outbox WHERE room_id=$1 ORDER BY ver',[roomId])).rows,
    audit:(await pool.query('SELECT body FROM croupier_game.shared_table_audit WHERE room_id=$1 ORDER BY seq',[roomId])).rows,
    reservations:(await pool.query('SELECT * FROM croupier_game.shared_wallet_reservations WHERE player_id=$1',['alice'])).rows});
  const before=await read();assert.equal(before.room.presentationPlayback.pending.eventId,evidence.eventId);
  rejectOutbox=true;await assert.rejects(ready(),/outbox unavailable/);assert.deepEqual(await read(),before);
  rejectOutbox=false;await ready();const committed=await read();
  assert.equal(committed.room.presentationPlayback.pending,null);assert.equal(Number(committed.player[0].balance),995);
  assert.equal(JSON.parse(committed.outbox.at(-1).body).payload.presentation.filmedChoices.length,1);
  h.reload();assert.equal((await ready()).replay,true);assert.deepEqual(await read(),committed);assert.equal(scopedReads,2);
});
