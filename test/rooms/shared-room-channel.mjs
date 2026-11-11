import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setImmediate as turn, setTimeout as delay } from 'node:timers/promises';
import { createSharedRoomChannel, projectSharedRoomSnapshot } from '../../services/game/shared-room/shared-room-channel.mjs';
import { createTableCoordinator } from '../../services/game/games/blackjack/table/coordinator.mjs';
import { createMemoryTableStore } from '../fixtures/blackjack/table-memory-store.mjs';
import { deterministicRandom } from '../fixtures/blackjack/deterministic-random.mjs';

const origin='https://game.invalid';
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const request=(room='room-a')=>new Request(`${origin}/shared-room/${room}`,{headers:{origin}});
const binding=(room='room-a')=>({actorId:'player-a',sessionId:'session-a',operatorId:'operator-a',roomId:room,packageRevision:7,expiresAt:Date.now()+60000});
function snapshot(room='room-a',version=1,presentationVer=version) {
  return {contract:'blackjack-table/1',roomId:room,version,presentationVer,configVersion:'config-a',windowId:'window-a',phase:'betting',roundId:null,turnSeq:0,
    owners:['player-a',null,null,null,null,null,null],seatGen:[1,0,0,0,0,0,0],bets:Array.from({length:7},()=>({main:0,pp:0,tp:0})),
    deadline:20000,actionDeadline:null,plan:null,round:null,
    shoe:{id:'shoe-a',total:416,remaining:415,dealt:1,cutAfter:312,cutReached:false,commitment:'a'.repeat(64),shufflePending:false,decks:8,burn:1},
    players:[{id:'player-a',seats:[0],ready:false,leaving:false,online:true}],serverNow:1000,
    me:{id:'player-a',seats:[0],memberGen:1,active:true,available:100,pausedUntil:null,insuranceDue:false,lastSettlement:null}};
}
function presentation(room='room-a',ver=1) {
  return {roomId:room,ver,talkId:`talk-${ver}`,auditSeq:ver,kind:'window',status:'ready',windowId:'window-a',configVersion:'config-a',language:'en',startAt:1000,endAt:2000,
    events:[{type:'speak',line:'placebets',blocking:true,family:'placebets'}],lines:[{index:0,line:'placebets',lineId:'a'.repeat(32)}]};
}
class Socket extends EventEmitter {
  readyState=1;bufferedAmount=0;frames=[];closed=[];
  send(text,callback){this.frames.push(JSON.parse(text));callback?.();}
  close(code,reason){this.closed.push({code,reason});this.readyState=3;this.emit('close');}
}
async function until(check) {for(let n=0;n<100;n++){if(check())return;await turn();}assert.fail('Expected channel event did not arrive');}
function setup(t,options={}) {
  const calls=[],auth=new Map();
  const channel=createSharedRoomChannel({origin,
    authorize:async(_,{roomId})=>{calls.push(['authorize',roomId]);const b=binding(roomId);auth.set(roomId,b);return b;},
    revalidate:async b=>{calls.push(['revalidate',b.roomId]);return auth.get(b.roomId);},
    readSnapshot:async(room,actor)=>{calls.push(['snapshot',room,actor]);return snapshot(room);},
    readPresentation:async room=>{calls.push(['presentation',room]);return presentation(room);},...options});
  t.after(()=>channel.close());
  return {channel,calls,auth,async attach(room='room-a'){const prepared=await channel.prepare(request(room));const socket=new Socket();prepared.attach(socket);return socket;}};
}
const clean=socket=>{for(const event of ['message','error','close'])assert.equal(socket.listenerCount(event),0,event);};

test('reaction frames reach only opted-in sockets in the room and are never replayed on reconnect',async t=>{
  const h=setup(t),old=await h.attach(),other=await h.attach('room-b');
  const attach=async()=>{const socket=new Socket();(await h.channel.prepare(new Request(origin+'/shared-room/room-a?chat-reactions=1',{headers:{origin}}))).attach(socket);return socket;};
  const active=await attach();await until(()=>active.frames.length&&old.frames.length&&other.frames.length);
  const reaction={requestId:'q-'+'a'.repeat(24),videoId:'20000000-0000-4000-8000-000000000002',sha256:'2'.repeat(64),
    presentationContext:{operatorSlug:'north',roomId:'room-a',packageRevision:7,dealerId:'linnea'},configVersion:'config-a',windowId:'window-a',roundRevision:'window:window-a',expiresAt:Date.now()+20000};
  h.channel.emitReaction('room-a',reaction);
  assert.equal(active.frames.filter(row=>row.type==='shared-room-reaction').length,1);
  for(const socket of [old,other])assert.equal(socket.frames.some(row=>row.type==='shared-room-reaction'),false);
  const reconnected=await attach();await until(()=>reconnected.frames.length);assert.equal(reconnected.frames.some(row=>row.type==='shared-room-reaction'),false);
  assert.throws(()=>h.channel.emitReaction('room-b',reaction));
});

test('Smet slut: a recorded-line frame reaches only sockets that asked for it, is never replayed, and carries only a known line',async t=>{
  // One binding per room for all its sockets (setup's own authorize renews expiresAt per socket, which revokes the older ones).
  const fixed=new Map(),bound=roomId=>{if(!fixed.has(roomId))fixed.set(roomId,binding(roomId));return fixed.get(roomId);};
  const h=setup(t,{authorize:async(_,{roomId})=>bound(roomId),revalidate:async b=>bound(b.roomId)}),old=await h.attach(),other=await h.attach('room-b');
  const attach=async search=>{const socket=new Socket();(await h.channel.prepare(new Request(origin+'/shared-room/room-a'+search,{headers:{origin}}))).attach(socket);return socket;};
  const opening=await attach('?chat-reactions=1&opening-speech=1'),active=await attach('?chat-reactions=1&opening-speech=1&recorded-lines=1');
  for(const socket of [old,other,opening,active]){await until(()=>socket.frames.length||socket.closed.length);assert.deepEqual(socket.closed,[]);}
  const value={line:'nofunds',configVersion:'config-a',speechTake:{id:'20000000-0000-4000-8000-000000000003',sha256:'3'.repeat(64)}};
  assert.equal(h.channel.emitRecordedLine('room-a',value),1);
  assert.deepEqual(active.frames.filter(row=>row.type==='shared-room-recorded-line'),[{type:'shared-room-recorded-line',roomId:'room-a',...value}]);
  for(const socket of [old,other,opening])assert.equal(socket.frames.some(row=>row.type==='shared-room-recorded-line'),false);
  const reconnected=await attach('?chat-reactions=1&opening-speech=1&recorded-lines=1');await until(()=>reconnected.frames.length);
  assert.equal(reconnected.frames.some(row=>row.type==='shared-room-recorded-line'),false);
  for(const bad of [{...value,line:'win'},{...value,line:'greeting'},{...value,speechTake:{id:value.speechTake.id}},{...value,configVersion:'bad config'}])
    assert.throws(()=>h.channel.emitRecordedLine('room-a',bad),/shared_room_request_rejected/);
});

// Förbuffring (11 Nov 2026): the rendered opening line's ticket goes out before its start, only to sockets that asked.
test('an opening-buffer frame reaches only sockets that asked for it, each with its own ticket bound to its session, and is never kept',async t=>{
  const fixed=new Map(),bound=roomId=>{if(!fixed.has(roomId))fixed.set(roomId,binding(roomId));return fixed.get(roomId);};
  const h=setup(t,{authorize:async(_,{roomId})=>bound(roomId),revalidate:async b=>bound(b.roomId)}),old=await h.attach(),other=await h.attach('room-b');
  const attach=async search=>{const socket=new Socket();(await h.channel.prepare(new Request(origin+'/shared-room/room-a'+search,{headers:{origin}}))).attach(socket);return socket;};
  const recorded='?chat-reactions=1&opening-speech=1&recorded-lines=1',asked=recorded+'&opening-buffer=1';
  const opening=await attach('?chat-reactions=1&opening-speech=1'),lines=await attach(recorded),buffering=await attach(asked);
  for(const socket of [old,other,opening,lines,buffering]){await until(()=>socket.frames.length||socket.closed.length);assert.deepEqual(socket.closed,[]);}
  const speechId='b'.repeat(32),recipients=[];
  const issue=recipient=>{recipients.push(recipient);return {kind:'moving-speech-stream',id:speechId,ticket:'early-'+recipients.length};};
  assert.equal(h.channel.emitOpeningBuffer('room-a',{speechId},issue),1);
  assert.deepEqual(buffering.frames.filter(row=>row.type==='shared-room-opening-buffer'),
    [{type:'shared-room-opening-buffer',roomId:'room-a',speechId,speech:{kind:'moving-speech-stream',id:speechId,ticket:'early-1'}}]);
  assert.equal(recipients.length,1,'no ticket is made for a socket that did not ask');
  assert.equal(typeof recipients[0].owner,'string');assert.equal(recipients[0].playerId,bound('room-a').actorId);assert.equal(recipients[0].signal.aborted,false);
  for(const socket of [old,other,opening,lines])assert.equal(socket.frames.some(row=>row.type==='shared-room-opening-buffer'),false);
  // The socket that buffers still gets the start's ticket, recorded lines and reactions: the flag only adds.
  assert.equal(h.channel.emitOpeningSpeech('room-a',{ver:2,speechId},recipient=>({id:speechId,ticket:'start-'+recipient.playerId})),3);
  assert.equal(buffering.frames.at(-1).type,'shared-room-opening-speech');
  assert.equal(h.channel.emitRecordedLine('room-a',{line:'nofunds',configVersion:'config-a',speechTake:{id:'20000000-0000-4000-8000-000000000003',sha256:'3'.repeat(64)}}),2);
  assert.equal(h.channel.hearsOpening('room-a'),true);
  // Nothing is kept: a socket that attaches later gets no buffer frame (the start's own ticket reaches it).
  const later=await attach(asked);await until(()=>later.frames.length);
  assert.equal(later.frames.some(row=>row.type==='shared-room-opening-buffer'),false);
  assert.equal(h.channel.emitOpeningBuffer('room-a',{speechId},()=>null),0,'no ticket, no frame');
  assert.equal(h.channel.emitOpeningBuffer('room-c',{speechId},issue),0);
  for(const bad of [{speechId:'nope'},{},{speechId:'B'.repeat(32)}])assert.throws(()=>h.channel.emitOpeningBuffer('room-a',bad,issue),/shared_room_request_rejected/);
  assert.throws(()=>h.channel.emitOpeningBuffer('room-a',{speechId},null),/shared_room_request_rejected/);
  // A query that names the flag without the ones before it, or in another order, is refused like any other.
  for(const search of ['?chat-reactions=1&opening-speech=1&opening-buffer=1','?chat-reactions=1&opening-buffer=1','?opening-buffer=1',recorded+'&opening-buffer=0'])
    await assert.rejects(h.channel.prepare(new Request(origin+'/shared-room/room-a'+search,{headers:{origin}})),/shared_room_request_rejected/);
});

test('actor wallet hints cross rooms for inactive members without waking another actor or retaining closed sockets',async t=>{
  let available=100;const reads=[];
  const h=setup(t,{
    authorize:async(req,{roomId})=>({...binding(roomId),actorId:req.headers.get('x-fixture-actor')??'player-a'}),
    revalidate:async b=>b,
    readSnapshot:async(room,actor)=>{reads.push([room,actor]);const s=snapshot(room);s.me={...s.me,id:actor,available:actor==='player-a'?available:100};
      if(room==='room-b'){s.me.active=false;s.me.seats=[];s.players=[];s.owners=Array(7).fill(null);}return s;},
  });
  const a=await h.attach(),b=await h.attach('room-b');
  const other=new Socket();(await h.channel.prepare(new Request(`${origin}/shared-room/room-b`,{headers:{origin,'x-fixture-actor':'player-b'}}))).attach(other);
  await until(()=>a.frames.length===1&&b.frames.length===1&&other.frames.length===1);
  available=0;h.channel.emitCommitted('room-a');h.channel.emitActorsCommitted(['player-a','player-a'],{exceptRoom:'room-a'});
  await until(()=>a.frames.length===2&&b.frames.length===2);
  assert.equal(a.frames.at(-1).snapshot.me.available,0);assert.equal(b.frames.at(-1).snapshot.me.available,0);
  assert.equal(b.frames.at(-1).snapshot.me.active,false);assert.equal(other.frames.length,1);
  assert.ok(b.frames.every(f=>f.roomId==='room-b'&&f.snapshot.roomId==='room-b'));
  b.close(1000,'done');clean(b);const before=reads.filter(([,actor])=>actor==='player-a').length;
  available=25;h.channel.emitActorsCommitted(['player-a']);await until(()=>a.frames.length===3);
  assert.equal(reads.filter(([,actor])=>actor==='player-a').length,before+1);
  assert.equal(b.frames.length,2);assert.equal(other.frames.length,1);
  h.channel.close();clean(a);clean(other);h.channel.emitActorsCommitted(['player-a']);await turn();assert.equal(a.frames.length,3);
});

test('actor wallet hints revalidate each target room before reading and again before publishing',async t=>{
  for(const revokeAt of ['before-read','after-read']){
    let revoked=false,armed=false,reads=0;
    const h=setup(t,{revalidate:async b=>revoked?null:b,
      readSnapshot:async room=>{reads++;if(armed&&revokeAt==='after-read')revoked=true;return snapshot(room);}});
    const b=await h.attach('room-b');await until(()=>b.frames.length===1);
    const before=reads;armed=true;if(revokeAt==='before-read')revoked=true;
    h.channel.emitActorsCommitted(['player-a'],{exceptRoom:'room-a'});await until(()=>b.closed.length===1);
    assert.equal(b.closed[0].code,1008);assert.equal(b.frames.length,1);
    assert.equal(reads,before+(revokeAt==='after-read'?1:0));clean(b);
  }
});

test('required ports, exact origin and strict route fail closed before authorization/data',async t=>{
  assert.throws(()=>createSharedRoomChannel({origin}),{code:'shared_room_unavailable'});
  const h=setup(t);
  for(const value of [
    new Request(`${origin}/shared-room/room-a`,{headers:{origin:'https://foreign.invalid'}}),
    new Request(`${origin}/shared-room/room-a`,{method:'POST',headers:{origin}}),
    ...['/shared-room/room-a?actorId=other','/shared-room/room-a/','/shared-room/%72oom-a','/shared-room/room-a#ignored','/other/room-a','/shared-room/../room-a']
      .map(path=>({method:'GET',url:origin+path,headers:new Headers({origin})}))
  ])await assert.rejects(h.channel.prepare(value),{code:'shared_room_request_rejected'});
  assert.deepEqual(h.calls,[]);
  const denied=setup(t,{authorize:async()=>null});
  await assert.rejects(denied.channel.prepare(request()),{code:'shared_room_unauthorized'});
  assert.deepEqual(denied.calls,[]);
});

test('prepare only authorizes; attach reads public state and hints stay within the authorized room',async t=>{
  const h=setup(t),prepared=await h.channel.prepare(request());
  assert.deepEqual(h.calls,[['authorize','room-a']]);
  const a=new Socket();prepared.attach(a);
  assert.throws(()=>prepared.attach(new Socket()));
  const enginePrepared=await h.channel.prepare(new Request('https://engine.invalid/shared-room/room-b',{headers:{origin}}));
  const b=new Socket();enginePrepared.attach(b);
  await until(()=>a.frames.length===1&&b.frames.length===1);
  assert.equal(a.frames[0].snapshot.me.id,'player-a');
  assert.equal(b.frames[0].roomId,'room-b');
  assert.equal(h.calls.filter(c=>c[0]==='revalidate').length,4);
  assert.deepEqual(h.calls.filter(c=>c[0]==='snapshot'),[['snapshot','room-a','player-a'],['snapshot','room-b','player-a']]);
  h.channel.emitCommitted('room-a');
  await until(()=>a.frames.length===2);
  assert.equal(b.frames.length,1);
  a.emit('message','{"actorId":"other","op":"bet"}');
  assert.deepEqual(a.closed,[{code:1008,reason:'shared_room_read_only'}]);clean(a);
  const before=h.calls.length;h.channel.emitCommitted('room-a');await turn();assert.equal(h.calls.length,before);
});

test('fixed server binding is rechecked after reads and before any send',async t=>{
  for(const key of ['actorId','sessionId','operatorId','roomId','packageRevision','expiresAt']) {
    let checks=0;
    const h=setup(t,{revalidate:async b=>++checks===1?b:{...b,[key]:typeof b[key]==='number'?b[key]+1:'changed'}});
    const s=await h.attach();await until(()=>s.closed.length);
    assert.equal(s.frames.length,0,key);assert.equal(s.closed[0].code,1008,key);clean(s);
  }
  const h=setup(t);const s=await h.attach();await until(()=>s.frames.length===1);
  h.auth.delete('room-a');const reads=h.calls.filter(c=>c[0]==='snapshot').length;h.channel.emitCommitted('room-a');
  await until(()=>s.closed.length);assert.equal(s.frames.length,1);
  assert.equal(h.calls.filter(c=>c[0]==='snapshot').length,reads);clean(s);
});

test('hints during a read are not lost; obsolete pair is discarded and refreshes stay serialized',async t=>{
  const hold=deferred(),started=deferred();let reads=0,active=0,maxActive=0;
  const h=setup(t,{readSnapshot:async room=>{const version=++reads;active++;maxActive=Math.max(active,maxActive);
    if(version===1){started.resolve();await hold.promise;}active--;return snapshot(room,version);},
    readPresentation:async room=>presentation(room,reads)});
  const s=await h.attach();await started.promise;
  h.channel.emitCommitted('room-a');h.channel.emitCommitted('room-a');h.channel.emitCommitted('room-a');hold.resolve();
  await until(()=>s.frames.length===1);
  assert.equal(reads,2);assert.equal(maxActive,1);assert.equal(s.frames[0].snapshot.version,2);assert.equal(s.frames[0].presentation.ver,2);
});

test('mismatched versions retry, persistent mismatch/missing K04 contract and regressions never send stale state',async t=>{
  let reads=0;
  const h=setup(t,{readSnapshot:async room=>snapshot(room,2),readPresentation:async room=>++reads===1?{...presentation(room,1),windowId:'previous-window',configVersion:'previous-config'}:presentation(room,2)});
  const s=await h.attach();await until(()=>s.frames.length===1);assert.equal(reads,2);assert.equal(s.frames[0].presentation.ver,2);
  let mismatchReads=0;
  const bad=setup(t,{consistencyTimeoutMs:15,readSnapshot:async room=>{mismatchReads++;return snapshot(room,2);},readPresentation:async room=>presentation(room,3)});
  const bs=await bad.attach();await delay(30);assert.equal(mismatchReads,3);assert.equal(bs.frames.length,0);
  const old=setup(t,{readSnapshot:async room=>{const value=snapshot(room);delete value.presentationVer;return value;}});
  const os=await old.attach();await until(()=>os.closed.length);assert.equal(os.frames.length,0);
  let version=2;
  const reg=setup(t,{readSnapshot:async room=>snapshot(room,version),readPresentation:async room=>presentation(room,version)});
  const rs=await reg.attach();await until(()=>rs.frames.length===1);version=1;reg.channel.emitCommitted('room-a');
  await until(()=>rs.closed.length);assert.equal(rs.frames.length,1);assert.equal(rs.frames[0].snapshot.version,2);
});

test('reconnect rereads the current matching presentation, including empty and legacy states',async t=>{
  let version=1;
  const h=setup(t,{readSnapshot:async room=>snapshot(room,version),readPresentation:async room=>presentation(room,version)});
  const first=await h.attach();await until(()=>first.frames.length);first.close(1000,'client');clean(first);
  version=5;const second=await h.attach();await until(()=>second.frames.length);
  assert.equal(second.frames[0].snapshot.presentationVer,5);assert.equal(second.frames[0].presentation.talkId,'talk-5');
  const empty=setup(t,{readSnapshot:async room=>snapshot(room,0),readPresentation:async()=>null});
  const es=await empty.attach();await until(()=>es.frames.length);assert.equal(es.frames[0].presentation,null);
  const legacy=setup(t,{readPresentation:async room=>({roomId:room,ver:1,talkId:'legacy-1',auditSeq:1,kind:null,status:'legacy',events:[],lines:[]})});
  const ls=await legacy.attach();await until(()=>ls.frames.length);assert.equal(ls.frames[0].presentation.status,'legacy');
});

test('explicit public projection preserves public shoe counters but strips private nested data',async t=>{
  const h=setup(t,{readSnapshot:async room=>{
    const s=snapshot(room);s.game={private:'secret'};s.audit={nonce:'secret'};
    Object.assign(s.shoe,{cards:['secret'],proof:{nonce:'secret'},nonce:'secret',samples:[999]});
    const hand={box:0,splitFrom:null,stake:10,pp:0,tp:0,cards:[{r:'10',s:'S',shoeDraw:2,serial:99,private:'secret'}],done:false,doubled:false,insured:0,result:null,sideReturn:0,sideLabels:[]};
    s.round={boxes:[hand],hands:[hand],dealer:[{r:'9',s:'H',shoeDraw:3}],phase:'decisions',active:0,holeDraw:5,legalActions:['hit','stand'],holeCard:{r:'A',s:'S',shoeDraw:5},events:['secret']};
    s.me.secret='secret';s.me.lastSettlement={roundId:'round-before',settledAt:1,returned:20,staked:10,net:10,hands:[hand],ledgerId:'secret'};
    return s;
  },readPresentation:async room=>{const p=presentation(room);p.audit={secret:true};p.events[0].private='secret';p.lines[0].rawAudio='secret';return p;}});
  const s=await h.attach();await until(()=>s.frames.length);
  assert.deepEqual(s.frames[0].snapshot.shoe,snapshot().shoe);
  assert.equal(s.frames[0].snapshot.round.hands[0].cards[0].shoeDraw,2);
  assert.equal(s.frames[0].snapshot.me.lastSettlement.net,10);
  assert.equal(JSON.stringify(s.frames).includes('secret'),false);
  assert.equal(Object.hasOwn(s.frames[0].snapshot.round,'holeCard'),false);
  for(const invalid of [
    s=>({...s,roomId:'other-room'}),s=>({...s,me:{...s.me,id:'other-player'}}),
    s=>({...s,round:{phase:'decisions',holeDraw:5,dealer:[{r:'A',s:'S',shoeDraw:5}]}})
  ]){const bad=setup(t,{readSnapshot:async room=>invalid(snapshot(room))});const socket=await bad.attach();await until(()=>socket.closed.length);assert.equal(socket.frames.length,0);}
  const faceDown=setup(t,{readPresentation:async room=>({...presentation(room),lines:[],events:[{type:'deal',faceDown:true,card:{r:'A',s:'S'}}]})});
  const fs=await faceDown.attach();await until(()=>fs.closed.length);assert.equal(fs.frames.length,0);
});

test('expiry, capacity, buffer bounds and socket errors close and remove subscriptions',async t=>{
  let clock=Date.now();const h=setup(t,{now:()=>clock,maxConnections:1});const s=await h.attach();await until(()=>s.frames.length);
  const extra=await h.channel.prepare(request());const extraSocket=new Socket();assert.throws(()=>extra.attach(extraSocket));assert.equal(extraSocket.closed[0].code,1013);
  clock=h.auth.get('room-a').expiresAt;h.channel.emitCommitted('room-a');await until(()=>s.closed.length);assert.equal(s.closed[0].code,1008);clean(s);
  const buffered=setup(t);const prepared=await buffered.channel.prepare(request());const bs=new Socket();bs.bufferedAmount=256*1024;prepared.attach(bs);
  await until(()=>bs.closed.length);assert.equal(bs.closed[0].code,1013);assert.equal(bs.frames.length,0);clean(bs);
  const small=setup(t,{maxBufferedBytes:256});const ss=await small.attach();await until(()=>ss.closed.length);assert.equal(ss.closed[0].code,1013);assert.equal(ss.frames.length,0);
  const broken=setup(t);const es=await broken.attach();es.emit('error',new Error('private error'));assert.deepEqual(es.closed,[{code:1011,reason:'shared_room_unavailable'}]);clean(es);
  const exp=setup(t,{authorize:async(_,{roomId})=>({...binding(roomId),expiresAt:Date.now()+20}),revalidate:async b=>b});
  const xs=await exp.attach();await delay(40);assert.equal(xs.closed[0].code,1008);clean(xs);
});

async function waitFor(check) {for(let n=0;n<200;n++){if(check())return;await delay(2);}assert.fail('Expected channel event did not arrive');}

test('read timeout and cancellation release listeners; late auth/read completion cannot send or start more reads',async t=>{
  // 11 Nov 2026: a slow pair is read once more before the socket closes; both reads are bounded and cancelled.
  const never=deferred(),signals=[];
  const h=setup(t,{refreshTimeoutMs:15,readRetryMs:0,readSnapshot:async(_room,_actor,options)=>{signals.push(options.signal);return never.promise;}});
  const s=await h.attach();await waitFor(()=>s.closed.length);
  assert.deepEqual(s.closed,[{code:1011,reason:'shared_room_unavailable'}]);assert.equal(signals.length,2,'one retry, never a loop');
  assert.ok(signals.every(signal=>signal.aborted));clean(s);
  never.resolve(snapshot());await turn();assert.equal(s.frames.length,0);
  const held=deferred(),started=deferred();let reads=0;
  const cancel=setup(t,{revalidate:async b=>{started.resolve();await held.promise;return b;},readSnapshot:async room=>{reads++;return snapshot(room);}});
  const cs=await cancel.attach();await started.promise;cancel.channel.close();held.resolve();await turn();await turn();
  assert.equal(reads,0);assert.equal(cs.frames.length,0);clean(cs);
  let failures=0;
  const throwing=setup(t,{readRetryMs:0,readPresentation:async()=>{failures++;throw new Error('database password private');}});
  const ts=await throwing.attach();await waitFor(()=>ts.closed.length);assert.deepEqual(ts.closed,[{code:1011,reason:'shared_room_unavailable'}]);
  assert.equal(ts.frames.length,0);assert.equal(failures,2);
});

test('a slow or failed read is read once more: the socket stays open and gets its frame when the second read answers',async t=>{
  const traces=[];let reads=0;
  const h=setup(t,{refreshTimeoutMs:20,readRetryMs:1,onTrace:entry=>traces.push(entry),
    readSnapshot:async(room,_actor,{signal})=>++reads===1?new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason))):snapshot(room)});
  const socket=new Socket(),nonce='62fe0cc0-912f-4a4d-8a56-819794c8b2c1';
  (await h.channel.prepare(request())).attach(socket,{socketNonce:nonce});
  await waitFor(()=>socket.frames.length);assert.deepEqual(socket.closed,[]);assert.equal(reads,2);
  const timings=traces.filter(row=>row.event==='shared_room_read_timing');
  assert.equal(timings[0].outcome,'retry');assert.equal(timings[0].cause,'read_timeout');assert.equal(timings[0].pending,'read');
  assert.equal(timings[0].retry,false);assert.equal(timings[0].timeoutMs,20);assert.ok(timings[0].totalMs>=15);
  assert.equal(typeof timings[0].checkMs,'number');assert.equal(timings[0].socketNonce,nonce);
  // The next read failure after a frame gets its own single retry; a second failure in a row closes.
  let failing=0;const failed=setup(t,{readRetryMs:1,onTrace:entry=>traces.push(entry),
    readPresentation:async room=>{if(failing>0){failing--;throw Object.assign(Error('pool timeout'),{statusCode:503});}return presentation(room);}});
  const again=await failed.attach();await waitFor(()=>again.frames.length===1);
  failing=1;failed.channel.emitCommitted('room-a');await waitFor(()=>again.frames.length===2);assert.deepEqual(again.closed,[]);
  failing=2;failed.channel.emitCommitted('room-a');await waitFor(()=>again.closed.length);
  assert.deepEqual(again.closed,[{code:1011,reason:'shared_room_unavailable'}]);assert.equal(again.frames.length,2);
  // A refusal is never retried.
  let checks=0;const refused=setup(t,{readRetryMs:1,revalidate:async b=>{checks++;return null;}});
  const rs=await refused.attach();await waitFor(()=>rs.closed.length);
  assert.deepEqual(rs.closed,[{code:1008,reason:'shared_room_unauthorized'}]);assert.equal(checks,1);
});

test('every close says who closed the socket and why; a timing line names slow reads only; never an actor, session or cookie',async t=>{
  const traces=[],nonce='62fe0cc0-912f-4a4d-8a56-819794c8b2c1';let slow=false,waiting=0;
  const pool={open:()=>{waiting=3;return ()=>waiting;}};
  const h=setup(t,{slowReadMs:10,onTrace:entry=>traces.push(entry),poolPressure:pool,
    readSnapshot:async room=>{if(slow)await delay(20);return snapshot(room);}});
  const attach=async()=>{const socket=new Socket();(await h.channel.prepare(request())).attach(socket,{socketNonce:nonce});await until(()=>socket.frames.length);return socket;};
  const quick=await attach();
  assert.equal(traces.filter(row=>row.event==='shared_room_read_timing').length,0,'a quick read is not logged');
  slow=true;h.channel.emitCommitted('room-a');await waitFor(()=>quick.frames.length===2);
  const [timing]=traces.filter(row=>row.event==='shared_room_read_timing');slow=false;
  assert.equal(timing.outcome,'sent');assert.ok(timing.snapshotMs>=10);assert.equal(timing.poolWaitingMax,3);assert.equal(timing.socketNonce,nonce);
  // The browser or the proxy closes: by peer, its code and a known reason only.
  quick.emit('close',1001,Buffer.from('Transport closed'));
  const peer=traces.find(row=>row.event==='shared_room_socket_closed');
  assert.deepEqual(Object.keys(peer).sort(),['ageMs','by','code','frames','lastReadMs','reason','socketNonce','event'].sort());
  assert.equal(peer.by,'peer');assert.equal(peer.code,1001);assert.equal(peer.reason,'transport_closed');assert.equal(peer.frames,2);
  assert.ok(Number.isSafeInteger(peer.ageMs)&&Number.isSafeInteger(peer.lastReadMs));clean(quick);
  const other=await attach();other.emit('close',1000,Buffer.from('Jakob <private>'));
  assert.equal(Object.hasOwn(traces.filter(row=>row.event==='shared_room_socket_closed').at(-1),'reason'),false,'an unknown peer reason is left out');
  // Review 11 Nov 2026: the browser chooses its close reason, so an identifier of our own shape is no proof it is ours.
  const chosen=await attach();chosen.emit('close',4000,Buffer.from('jakob_eberg_private'));
  assert.equal(Object.hasOwn(traces.filter(row=>row.event==='shared_room_socket_closed').at(-1),'reason'),false,'a browser-chosen identifier is left out');
  const own=await attach();own.emit('close',1000,Buffer.from('shared_room_closed'));
  assert.equal(traces.filter(row=>row.event==='shared_room_socket_closed').at(-1).reason,'shared_room_closed','the browser client\'s own close');
  // The engine closes: its code, reason and cause.
  const engine=await attach();engine.emit('message','{}');
  assert.deepEqual(traces.filter(row=>row.event==='shared_room_socket_closed').at(-1),{event:'shared_room_socket_closed',socketNonce:nonce,by:'engine',
    code:1008,reason:'shared_room_read_only',cause:'read_only',ageMs:traces.at(-1).ageMs,lastReadMs:traces.at(-1).lastReadMs,frames:1});
  const restarted=await attach();h.channel.close();
  assert.equal(traces.at(-1).cause,'restart');assert.equal(traces.at(-1).code,1012);clean(restarted);
  // No socket nonce from the upgrade: the line has none. A thrown observer never changes the socket.
  const bare=setup(t,{onTrace:()=>{throw Error('broken log');}}),plain=await bare.attach();await until(()=>plain.frames.length);plain.emit('message','{}');
  assert.deepEqual(plain.closed,[{code:1008,reason:'shared_room_read_only'}]);
  const text=JSON.stringify(traces);
  for(const secret of ['player-a','session-a','operator-a','room-a','private'])assert.equal(text.includes(secret),false,secret);
});

// Review 11 Nov 2026: a socket closed while its read hung (by the browser, the proxy or a restart) cancels that read, which
// then writes no timing line; the close line itself says a read was in flight, in which step and for how long.
test('a close during a hung read or its retry wait names the step and how long it ran; an idle socket has neither',async t=>{
  const traces=[],closes=()=>traces.filter(row=>row.event==='shared_room_socket_closed');let hang=false,fail=false;
  const h=setup(t,{refreshTimeoutMs:1000,readRetryMs:1000,onTrace:entry=>traces.push(entry),
    readSnapshot:async(room,_actor,{signal})=>{
      if(fail)throw Object.assign(Error('pool timeout'),{statusCode:503});
      if(hang)return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason)));
      return snapshot(room);}});
  const idle=await h.attach();await until(()=>idle.frames.length);idle.emit('close',1001,Buffer.from('Transport closed'));
  assert.equal(Object.hasOwn(closes().at(-1),'readingMs'),false);assert.equal(Object.hasOwn(closes().at(-1),'readingStep'),false);
  const hung=await h.attach();await until(()=>hung.frames.length);
  hang=true;h.channel.emitCommitted('room-a');await delay(15);hung.emit('close',1000,Buffer.from('shared_room_closed'));
  const during=closes().at(-1);
  assert.equal(during.by,'peer');assert.equal(during.readingStep,'read');assert.ok(Number.isSafeInteger(during.readingMs)&&during.readingMs>=10,String(during.readingMs));
  assert.equal(traces.filter(row=>row.event==='shared_room_read_timing').length,0,'the cancelled read has no timing line');
  hang=false;const waiting=await h.attach();await until(()=>waiting.frames.length);
  fail=true;h.channel.emitCommitted('room-a');await waitFor(()=>traces.some(row=>row.event==='shared_room_read_timing'&&row.outcome==='retry'));
  h.channel.close();
  const restarted=closes().at(-1);
  assert.equal(restarted.cause,'restart');assert.equal(restarted.readingStep,'retry_wait');assert.ok(Number.isSafeInteger(restarted.readingMs));
  assert.deepEqual(waiting.closed,[{code:1012,reason:'shared_room_restart'}]);clean(hung);clean(waiting);
});

test('committed game state waits for delayed receiver without sending mixed versions or closing a healthy channel',async t=>{
  let ver=1,reads=0;
  const h=setup(t,{maxReadAttempts:2,consistencyTimeoutMs:500,
    readSnapshot:async room=>{reads++;return snapshot(room,2,2);},
    readPresentation:async room=>presentation(room,ver)});
  const socket=await h.attach();
  await until(()=>reads===2);await turn();
  assert.equal(socket.frames.length,0);assert.deepEqual(socket.closed,[]);
  ver=2;h.channel.emitCommitted('room-a');
  await until(()=>socket.frames.length===1);
  assert.equal(socket.frames[0].snapshot.presentationVer,2);
  assert.equal(socket.frames[0].presentation.ver,2);assert.deepEqual(socket.closed,[]);
  h.channel.close();clean(socket);
});

test('a receiver that never catches up closes once within its explicit consistency deadline',async t=>{
  const h=setup(t,{maxReadAttempts:1,consistencyTimeoutMs:15,
    readSnapshot:async room=>snapshot(room,2,2),readPresentation:async room=>presentation(room,1)});
  const socket=await h.attach();await delay(30);
  assert.deepEqual(socket.closed,[{code:1011,reason:'shared_room_unavailable'}]);
  assert.equal(socket.frames.length,0);clean(socket);
});

test('client settings reject malformed money, timing, language and bootstrap values before exposure',()=>{
  const cfg={configVersion:'config-a',language:'en',betMs:20000,actionMs:15000,
    limits:{min:0.5,max:2000,sideMax:0},chips:[0.5,1,5],refill:1000};
  const state={...snapshot(),unopened:false,settings:cfg};
  assert.deepEqual(projectSharedRoomSnapshot(state,binding()).settings,cfg);
  for(const change of [
    {configVersion:'other'},{language:'de'},{betMs:0},{betMs:1.5},{actionMs:-1},{refill:-1},{refill:null},
    {limits:null},{limits:{min:0,max:10,sideMax:5}},{limits:{min:10,max:5,sideMax:5}},
    {limits:{min:1,max:10,sideMax:-1}},{chips:[]},{chips:[null]},{chips:[1,-1]},{chips:[1,1]},
  ])assert.throws(()=>projectSharedRoomSnapshot({...state,settings:{...cfg,...change}},binding()),{code:'shared_room_unavailable'});
  assert.throws(()=>projectSharedRoomSnapshot({...state,settings:null},binding()),{code:'shared_room_unavailable'});
  assert.throws(()=>projectSharedRoomSnapshot({...state,unopened:'false'},binding()),{code:'shared_room_unavailable'});
});

// B4: presence follows the open socket, not only commands. A touch is revalidated,
// bound to the socket's own room and actor, rate-limited and stops on close.
test('an open socket touches presence on attach and per interval; close stops it and revocation closes the socket',async t=>{
  const touches=[];let mode='ok';
  const h=setup(t,{presenceIntervalMs:5,touch:async(b,{signal})=>{assert.equal(signal.aborted,false);touches.push([b.roomId,b.actorId]);
    if(mode==='fail')throw Object.assign(Error('presence write failed'),{statusCode:503});}});
  const socket=await h.attach();
  await until(()=>touches.length===1);assert.deepEqual(touches[0],['room-a','player-a']);
  assert.ok(h.calls.filter(([kind])=>kind==='revalidate').length>=1,'a touch is revalidated like a read');
  await delay(30);assert.ok(touches.length>=2&&touches.length<=8,`rate-limited touches: ${touches.length}`);
  mode='fail';const failedAt=touches.length;await delay(20);
  assert.ok(touches.length>failedAt,'a failed touch does not stop presence');assert.deepEqual(socket.closed,[]);
  socket.close(1000,'done');const closedAt=touches.length;await delay(30);
  assert.equal(touches.length,closedAt,'no presence after close');clean(socket);
  // Revocation during a touch closes the socket like an unauthorized read.
  mode='ok';const revoked=await h.attach('room-b');for(let n=0;n<200&&!touches.some(([room])=>room==='room-b');n++)await delay(2);
  h.auth.set('room-b',{...h.auth.get('room-b'),sessionId:'session-other'});
  for(let n=0;n<200&&!revoked.closed.length;n++)await delay(2);assert.deepEqual(revoked.closed,[{code:1008,reason:'shared_room_unauthorized'}]);
});

// B4 with the real coordinator (memory store): only the channel's presence keeps the
// seat of a connected player who sends no command for longer than absentMs (120 s).
test('a player with an open socket and no commands keeps the seat past 121 s; after close it is released as before',async t=>{
  const store=createMemoryTableStore();store.test.fund('player-a',1000);let at=100000;
  const table=createTableCoordinator({store,clock:{now:()=>at},random:deterministicRandom('presence')});
  const touches=[];
  const h=setup(t,{presenceIntervalMs:1,touch:async(b)=>{touches.push(at);await table.seen(b.roomId,b.actorId);}});
  const send=(op,extra)=>table.command({actorId:'player-a'},{roomId:'room-a',op,commandId:`${op}-${at}`,...extra});
  await send('join',{seats:[0],seatGens:{0:0},memberGen:0});
  const {windowId}=await table.snapshot('room-a','player-a');
  await send('bet',{seat:0,field:'main',chip:5,windowId});await send('ready',{windowId});
  const socket=await h.attach();const applied=[];
  const advance=async ms=>{
    at+=ms;const seen=touches.length;
    for(let n=0;n<500&&!socket.closed.length&&touches.length===seen;n++)await delay(1);
    for(const due of await table.dueTicks(at))if((await table.tick(due)).outcome==='applied')applied.push(due.kind);
  };
  // 122 s, no command. The round is over by then and the window it opened has not yet reached FULL_TABLE.idleSeatMs.
  for(let step=0;step<12;step++)await advance(10000);
  await advance(2000);
  assert.deepEqual(socket.closed,[]);assert.ok(touches.length>=13);
  assert.equal(applied.some(kind=>kind.startsWith('seat.')),false,applied.join());
  const kept=await table.snapshot('room-a','player-a');
  assert.equal(kept.phase,'bets');assert.deepEqual(kept.me.seats,[0]);assert.equal(kept.me.active,true);
  socket.close(1000,'done');clean(socket);const last=touches.length;
  at+=121000;for(const due of await table.dueTicks(at))if((await table.tick(due)).outcome==='applied')applied.push(due.kind);
  assert.equal(touches.length,last);assert.ok(applied.includes('seat.release'),applied.join());
  assert.deepEqual((await table.snapshot('room-a','player-a')).me.seats,[]);
});

// F11: during a Render overlap another engine instance commits; no hint reaches this channel.
// The runtime's pass reports the committed room versions (observeRoom) instead.
test('F11: room observations reread only sockets that are behind, never during a pending read, and retry an unchanged one once per observeRetryMs',async t=>{
  let version=1,presentationVer=1,receiverVer=1,at=Date.now(),reads=0,gate=null;
  const h=setup(t,{now:()=>at,observeRetryMs:1000,consistencyTimeoutMs:1000,
    readSnapshot:async room=>{reads++;await gate;return snapshot(room,room==='room-a'?version:1,room==='room-a'?presentationVer:1);},
    readPresentation:async room=>presentation(room,room==='room-a'?receiverVer:1)});
  const a=await h.attach(),other=await h.attach('room-b');
  await until(()=>a.frames.length===1&&other.frames.length===1);
  let base=reads;
  h.channel.observeRoom('room-a',{version:1,presentationVer:1});h.channel.observeRoom('room-c',{version:5,presentationVer:5});
  await turn();assert.equal(reads,base,'up to date, or a room without sockets: no read');
  for(const bad of [['room-a',{version:-1,presentationVer:1}],['room a',{version:1,presentationVer:1}],['room-a',{version:1}]])
    assert.throws(()=>h.channel.observeRoom(...bad),{statusCode:400});
  version=2;h.channel.observeRoom('room-a',{version:2,presentationVer:1});
  await until(()=>a.frames.length===2);assert.equal(a.frames[1].snapshot.version,2);
  assert.equal(reads,base+1);assert.equal(other.frames.length,1,'another room is not read');
  // A read already pending (own hint) is not restarted by an observation of the same commit.
  let release;gate=new Promise(resolve=>{release=resolve;});
  version=3;h.channel.emitCommitted('room-a');await until(()=>reads===base+2);
  h.channel.observeRoom('room-a',{version:3,presentationVer:1});release();gate=null;
  await until(()=>a.frames.length===3);await turn();await turn();assert.equal(reads,base+2);
  // The room's presentation is ahead of the receiver (its row commits a moment later on the other instance).
  version=4;presentationVer=2;base=reads;
  h.channel.observeRoom('room-a',{version:4,presentationVer:2});
  await until(()=>reads===base+3);await turn();assert.equal(a.frames.length,3,'never a mixed-version frame');
  h.channel.observeRoom('room-a',{version:4,presentationVer:2});await turn();assert.equal(reads,base+3,'same observation inside observeRetryMs');
  at+=1000;h.channel.observeRoom('room-a',{version:4,presentationVer:2});await until(()=>reads===base+6);
  receiverVer=2;at+=1000;h.channel.observeRoom('room-a',{version:4,presentationVer:2});
  await until(()=>a.frames.length===4);assert.equal(a.frames[3].presentation.ver,2);assert.equal(a.frames[3].snapshot.version,4);
  await delay(1100);assert.deepEqual(a.closed,[],'the consistent frame cleared the consistency timer');
  assert.throws(()=>createSharedRoomChannel({origin,authorize(){},revalidate(){},readSnapshot(){},readPresentation(){},observeRetryMs:30001}),{statusCode:503});
  h.channel.close();assert.deepEqual(a.closed,[{code:1012,reason:'shared_room_restart'}]);
  h.channel.observeRoom('room-a',{version:9,presentationVer:9});await turn();assert.equal(a.frames.length,4);
});

test('chat lines fan out per socket as you/player/dealer, replay the last chatLimit on attach and inbound stays closed',async t=>{
  const h=setup(t,{chatLimit:2,authorize:async(req,{roomId})=>({...binding(roomId),actorId:req.headers.get('x-fixture-actor')??'player-a'}),revalidate:async b=>b,
    readSnapshot:async(room,actor)=>{const s=snapshot(room);s.me={...s.me,id:actor};return s;}});
  const a=await h.attach(),b=new Socket();
  (await h.channel.prepare(new Request(`${origin}/shared-room/room-a`,{headers:{origin,'x-fixture-actor':'player-b'}}))).attach(b);
  const elsewhere=await h.attach('room-b');
  await until(()=>a.frames.length===1&&b.frames.length===1&&elsewhere.frames.length===1);
  h.channel.emitChat('room-a',{lineId:'q-'+'1'.repeat(24),requestId:'chat-1',actorId:'player-a',seat:1,text:'Hej',at:5});
  h.channel.emitChat('room-a',{lineId:'a-'+'1'.repeat(24),requestId:'chat-1',actorId:null,seat:null,text:'Hej själv',at:6});
  const chat=socket=>socket.frames.filter(f=>f.type==='shared-room-chat');
  assert.deepEqual(chat(a),[{type:'shared-room-chat',roomId:'room-a',lineId:'q-'+'1'.repeat(24),requestId:'chat-1',who:'you',seat:1,text:'Hej',at:5},
    {type:'shared-room-chat',roomId:'room-a',lineId:'a-'+'1'.repeat(24),requestId:'chat-1',who:'dealer',seat:null,text:'Hej själv',at:6}]);
  assert.deepEqual(chat(b).map(f=>f.who),['player','dealer']);assert.equal(chat(elsewhere).length,0);
  assert.ok(!JSON.stringify(chat(b)).includes('player-'),'no actor id in a chat frame');
  h.channel.emitChat('room-a',{lineId:'q-'+'2'.repeat(24),requestId:'chat-2',actorId:'player-b',seat:3,text:'Tredje',at:7});
  const late=await h.attach();
  assert.deepEqual(chat(late).map(f=>[f.who,f.text]),[['dealer','Hej själv'],['player','Tredje']]);
  const line={lineId:'q-'+'3'.repeat(24),requestId:'chat-3',actorId:null,seat:null,text:'x',at:1};
  for(const bad of [{...line,actorId:'player-a',seat:8},{...line,text:' '},{...line,text:'x'.repeat(1001)},{...line,lineId:undefined},{...line,lineId:'chat-3'},
    {...line,text:'a\u202eb'},{...line,text:'a\u200bb'},{...line,text:'a\u0007b'}])assert.throws(()=>h.channel.emitChat('room-a',bad),/shared_room_request_rejected/);
  a.emit('message','{"type":"shared-room-chat"}');assert.deepEqual(a.closed,[{code:1008,reason:'shared_room_read_only'}]);clean(a);
});

test('chat review fixes: the last socket out clears the room log, a room without sockets keeps none',async t=>{
  const h=setup(t,{revalidate:async b=>b});
  const line=n=>({lineId:'q-'+String(n).repeat(24),requestId:'chat-'+n,actorId:'player-a',seat:1,text:'Rad '+n,at:n});
  h.channel.emitChat('room-a',line(1));
  const a=await h.attach();await until(()=>a.frames.length===1);
  assert.equal(a.frames.filter(f=>f.type==='shared-room-chat').length,0,'a line sent to an empty room is never stored');
  h.channel.emitChat('room-a',line(2));
  a.emit('close');
  const next=await h.attach();await until(()=>next.frames.length===1);
  assert.deepEqual(next.frames.filter(f=>f.type==='shared-room-chat'),[],'the next company never sees the previous lines');
  h.channel.emitChat('room-a',line(3));
  const joined=await h.attach();await until(()=>joined.frames.length>=2);
  assert.deepEqual(joined.frames.filter(f=>f.type==='shared-room-chat').map(f=>f.text),['Rad 3']);
});

test('PR 4: a spoken dealer line goes to each socket with its own ticket, bound to its session and its place at the table; never logged',async t=>{
  const h=setup(t,{listenerGraceMs:20,authorize:async(req,{roomId})=>({...binding(roomId),actorId:req.headers.get('x-fixture-actor')??'player-a',
    sessionId:'session-'+(req.headers.get('x-fixture-actor')??'player-a')}),revalidate:async b=>b,
    readSnapshot:async(room,actor)=>{const s=snapshot(room);s.me={...s.me,id:actor};return s;}});
  const a=await h.attach(),b=new Socket();
  (await h.channel.prepare(new Request(`${origin}/shared-room/room-a`,{headers:{origin,'x-fixture-actor':'player-b'}}))).attach(b);
  const elsewhere=await h.attach('room-b');
  await until(()=>a.frames.length===1&&b.frames.length===1&&elsewhere.frames.length===1);
  const recipients=[],line={lineId:'a-'+'4'.repeat(24),requestId:'chat-4',text:'Sexton, stanna.',at:9};
  h.channel.emitSpeech('room-a',line,recipient=>{recipients.push(recipient);return {kind:'moving-speech-stream',ticket:'ticket-'+recipients.length};});
  const spoken=socket=>socket.frames.filter(f=>f.type==='shared-room-chat'&&f.speech);
  assert.deepEqual(recipients.map(r=>[r.owner,r.playerId,r.signal.aborted]),[['session-player-a','player-a',false],['session-player-b','player-b',false]]);
  assert.deepEqual(spoken(a),[{type:'shared-room-chat',roomId:'room-a',...line,who:'dealer',seat:null,speech:{kind:'moving-speech-stream',ticket:'ticket-1'}}]);
  assert.deepEqual(spoken(b).map(f=>f.speech.ticket),['ticket-2']);assert.equal(spoken(elsewhere).length,0);
  b.emit('close');assert.equal(recipients[1].signal.aborted,false,'a closed socket alone does not take its ticket');
  await delay(60);assert.equal(recipients[1].signal.aborted,true,'a session that did not come back within the grace takes its ticket with it');
  assert.equal(recipients[0].signal.aborted,false,'another session at the table keeps its own');
  h.channel.emitSpeech('room-a',{...line,lineId:'a-'+'5'.repeat(24)},()=>null);
  assert.equal(spoken(a).length,1,'no ticket (answer gone): the socket keeps the text');
  const late=await h.attach();await until(()=>late.frames.length>=1);
  assert.equal(late.frames.some(f=>f.speech),false,'a socket that attaches later gets no speech');
  assert.throws(()=>h.channel.emitSpeech('room-a',{...line,lineId:'q-'+'4'.repeat(24)},()=>null),/shared_room_request_rejected/);
});

// 11 Nov 2026 (production): the public proxy ended every room socket after 290 s and the browser opened the next one
// within a second. The closed socket's signal stopped the speech stream of the answer or opening line that was said.
test('speech outlives an exchanged socket of the same session; a refused session, the grace and a stopped service end it',async t=>{
  let valid=true;
  const fixed=new Map(),bound=(roomId,actor)=>{const key=roomId+' '+actor;if(!fixed.has(key))fixed.set(key,{...binding(roomId),actorId:actor,sessionId:'session-'+actor});return fixed.get(key);};
  const h=setup(t,{listenerGraceMs:40,authorize:async(req,{roomId})=>bound(roomId,req.headers.get('x-fixture-actor')??'player-a'),
    revalidate:async b=>valid?b:{...b,sessionId:'session-other'},
    readSnapshot:async(room,actor)=>{const s=snapshot(room);s.me={...s.me,id:actor};return s;}});
  const attach=async(actor='player-a',room='room-a')=>{const socket=new Socket();
    (await h.channel.prepare(new Request(`${origin}/shared-room/${room}?chat-reactions=1&opening-speech=1`,{headers:{origin,'x-fixture-actor':actor}}))).attach(socket);
    await until(()=>socket.frames.length>=1);return socket;};
  const line=n=>({lineId:'a-'+String(n).repeat(24),requestId:'chat-'+n,text:'Sexton, stanna.',at:9});
  const speak=n=>{const got=[];h.channel.emitSpeech('room-a',line(n),recipient=>{got.push(recipient);return {kind:'moving-speech-stream',ticket:'ticket-'+n};});return got;};
  const first=await attach(),[ticket]=speak(1);
  // The proxy's lifetime: the socket closes and the same session attaches the next one within the grace.
  first.emit('close');assert.equal(ticket.signal.aborted,false);
  const second=await attach();await delay(80);
  assert.equal(ticket.signal.aborted,false,'the ticket and its stream survive the exchange');
  const [again]=speak(2);assert.equal(again.signal,ticket.signal,'one listener per session and room');
  // An opening line's ticket carries the same listener.
  const opening=[];assert.equal(h.channel.emitOpeningSpeech('room-a',{ver:2,speechId:'a'.repeat(32)},recipient=>{opening.push(recipient);return {id:'a'.repeat(32)};}),1);
  assert.equal(opening[0].signal,ticket.signal);
  // Two sockets of the session: the listener lives while either is open, and its grace starts when the last one closed.
  const third=await attach();second.emit('close');await delay(80);assert.equal(ticket.signal.aborted,false);
  third.emit('close');await delay(10);assert.equal(ticket.signal.aborted,false);
  await delay(80);assert.equal(ticket.signal.aborted,true,'nobody came back: the listener ends after the grace');
  // A session that comes back later gets a new listener; the old tickets stay ended.
  const fourth=await attach(),[fresh]=speak(3);
  assert.equal(fresh.signal.aborted,false);assert.notEqual(fresh.signal,ticket.signal);
  // Another room and another session have their own.
  const elsewhere=await attach('player-a','room-b'),other=await attach('player-b');
  const mixed=speak(4);assert.deepEqual(mixed.map(r=>r.playerId).sort(),['player-a','player-b']);
  assert.notEqual(mixed[0].signal,mixed[1].signal);
  // A refused session ends at once, without the grace.
  valid=false;h.channel.emitCommitted('room-a');
  await until(()=>fourth.closed.length===1&&other.closed.length===1);
  assert.deepEqual(fourth.closed,[{code:1008,reason:'shared_room_unauthorized'}]);
  assert.equal(fresh.signal.aborted,true,'a refused session takes its speech with it at once');
  assert.ok(mixed.every(r=>r.signal.aborted));
  // A stopped service ends every listener, also one that waits for its session's next socket.
  valid=true;
  const fifth=await attach('player-c'),[last]=speak(5);
  const sixth=await attach('player-d'),waitingFor=speak(6).find(r=>r.playerId==='player-d');
  sixth.emit('close');assert.equal(waitingFor.signal.aborted,false);
  h.channel.close();
  assert.deepEqual(fifth.closed,[{code:1012,reason:'shared_room_restart'}]);
  assert.equal(last.signal.aborted,true);assert.equal(waitingFor.signal.aborted,true);
  assert.equal(elsewhere.closed.length,1);
});

test('public snapshots preserve only the bound player and settlement currency, with no guessed legacy unit', () => {
  for (const currency of ['USD', 'EUR', 'SEK']) {
    const value = snapshot(); value.me.currency = currency;
    value.me.lastSettlement = { returned: 25, currency: 'EUR', private: 'hidden' };
    value.players[0].currency = 'SEK';
    const result = projectSharedRoomSnapshot(value, binding());
    assert.equal(result.me.currency, currency); assert.equal(result.me.lastSettlement.currency, 'EUR');
    assert.equal(Object.hasOwn(result.players[0], 'currency'), false);
    assert.equal(Object.hasOwn(result.me.lastSettlement, 'private'), false);
    assert.throws(() => projectSharedRoomSnapshot(value, { ...binding(), actorId: 'other-player' }));
  }
  assert.equal(Object.hasOwn(projectSharedRoomSnapshot(snapshot(), binding()).me, 'currency'), false);
  for (const currency of ['usd', 'SE', '<script>', '', null, 123]) {
    const value = snapshot(); value.me.currency = currency;
    assert.throws(() => projectSharedRoomSnapshot(value, binding()));
    delete value.me.currency; value.me.lastSettlement = { currency };
    assert.throws(() => projectSharedRoomSnapshot(value, binding()));
  }
});
