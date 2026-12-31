// Operator controls (Kevin o1794936117430, eCOGRA ON-032/ON-033, audit ON-036/ON-060): a blocked player and a game switched
// off stop new bets while a hand in play finishes and settles; every change is in the hash-chained audit with who and what.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createSharedTable} from '../server/shared-table.mjs';
import {createOperatorControls,MESSAGES} from '../server/operator-controls.mjs';
import {createOperatorRoutes} from '../server/operator-routes.mjs';
import {digest} from '../vendor/croupier/shoe-proof.mjs';
const manifest={deal:[1,2,3,4,5,6,7,'dealer'].map(i=>({id:`deal_pos${i}`,url:`/${i}.mp4`,dur:.1})).concat(['hole','flip'].map(i=>({id:`deal_${i}`,url:`/${i}.mp4`,dur:.1}))),repliker:['goodluck','insurance','bust','win','lose','push','blackjack','dealerbust','dealerblackjack','double','sidebet'].map(event=>({id:event,event,url:`/${event}.mp4`,dur:.1}))};
const key=token=>createHash('sha256').update(token).digest('hex');
const ADMIN={user:'ops@scout',role:'admin'};
function setup(){
 const dir=mkdtempSync(join(tmpdir(),'astrid-operator-')),file=join(dir,'table.sqlite');let time=100000;
 const controls=createOperatorControls(file,{now:()=>time});
 let s=createSharedTable(file,{manifest,now:()=>time,operator:controls.check});
 const state=(who='kevin',room='party')=>s.run(who,{session:room,op:'state'});
 const send=(who,op,extra={},room='party')=>s.run(who,{session:room,op,version:state(who,room).version,requestId:crypto.randomUUID(),...extra});
 const setShoe=ranks=>{const db=new DatabaseSync(file),r=JSON.parse(db.prepare('SELECT state FROM shared_rooms WHERE id=?').get('party').state);r.game.shoe.cards.splice(-ranks.length,ranks.length,...ranks.map((r,i)=>(typeof r==='object'?r:{r,s:['♠','♦','♥','♣'][i%4]})).reverse());db.prepare('UPDATE shared_rooms SET state=? WHERE id=?').run(JSON.stringify(r),'party');db.close();};
 const finish=(room='party')=>{time=state('kevin',room).plan.endAt+1;s.tick();};
 const tick=(ms=300)=>{time+=ms;s.tick();};
 const events=()=>{const db=new DatabaseSync(file);try{return db.prepare('SELECT * FROM audit_events ORDER BY seq').all();}finally{db.close();}};
 return{controls,state,send,setShoe,finish,tick,events,file,close(){s.close();rmSync(dir,{recursive:true,force:true});}};
}
// the whole chain, recomputed: each row's hash covers its content and the previous row's hash
function verifyChain(rows){
 let previous='genesis';
 for(const e of rows){
  assert.equal(e.previous_hash,previous,`seq ${e.seq}: previous hash`);
  assert.equal(digest({room:e.room,roundId:e.round_id,at:e.at,parent:e.parent,type:e.type,payload:e.payload,previous}),e.hash,`seq ${e.seq}: hash`);
  previous=e.hash;
 }
}
const operatorEvents=t=>t.events().filter(e=>e.room==='operator').map(e=>({type:e.type,at:e.at,...JSON.parse(e.payload)}));

test('a blocked player cannot bet, join, refill or start a round; undealt bets are cleared; lifting restores play',()=>{
 const t=setup();try{
  t.send('kevin','join',{name:'Kevin',seats:[3]});t.send('kevin','bet',{seat:3,field:'main',chip:5});
  t.send('john','join',{name:'John',seats:[4]});t.send('john','bet',{seat:4,field:'main',chip:10});
  assert.deepEqual(t.controls.blockPlayer({player:key('kevin'),reason:'self-exclusion request'},ADMIN),{ok:true,event:t.events().at(-1).seq});
  t.tick();
  const v=t.state();
  assert.equal(v.bets[3].main,0,'the blocked player\'s undealt bet is cleared');assert.equal(v.bets[4].main,10,'other players keep theirs');
  assert.equal(v.me.balance,1000,'nothing was taken');
  assert.deepEqual(v.operator,{code:'player_blocked',key:'op_player',message:MESSAGES.player});assert.equal(t.state('john').operator,null);
  for(const [op,extra] of [['bet',{seat:3,field:'main',chip:5}],['refill',{}],['ready',{}],['repeat',{}],['doubleBets',{}],['allSeats',{chip:5}]])
   assert.throws(()=>t.send('kevin',op,extra),{message:MESSAGES.player},op);
  assert.throws(()=>t.send('kevin','join',{name:'Kevin',seats:[3]},'another'),{message:MESSAGES.player});
  t.controls.liftPlayer({player:key('kevin'),reason:'reviewed'},ADMIN);
  assert.equal(t.state().operator,null);
  assert.equal(t.send('kevin','bet',{seat:3,field:'main',chip:5}).bets[3].main,5);
  const ev=operatorEvents(t);
  assert.deepEqual(ev.map(e=>e.type),['operator.player.blocked','operator.player.lifted']);
  assert.equal(ev[0].player,key('kevin'));assert.equal(ev[0].name,'Kevin');assert.equal(ev[0].reason,'self-exclusion request');assert.deepEqual(ev[0].by,{user:'ops@scout',role:'admin'});
  assert.equal(ev[1].blockedBy,'ops@scout');assert.ok(ev[1].at>=ev[0].at);
  verifyChain(t.events());
 }finally{t.close();}
});

test('a player blocked mid-hand plays the hand out (hit and stand, no double or split), is settled and paid, then cannot bet again',()=>{
 const t=setup();try{
  t.send('kevin','join',{name:'Kevin',seats:[3]});t.setShoe(['8','6','9','10','2','3']);t.send('kevin','bet',{seat:3,field:'main',chip:5});t.send('kevin','ready');t.finish();
  assert.equal(t.state().round.phase,'decisions');
  t.controls.blockPlayer({player:key('kevin')},ADMIN);
  assert.throws(()=>t.send('kevin','act',{action:'double'}),{message:MESSAGES.player});
  const hit=t.send('kevin','act',{action:'hit'});assert.ok(hit.round.hands[0].cards.length>=3,'the hit was dealt: the hand plays on');
  // the dealt card finishes on screen, then the hand stands (or has busted) and the dealer plays it out
  for(let i=0;i<10&&t.state().phase==='round';i++){t.finish();const r=t.state();if(r.phase==='round'&&r.round.phase==='decisions'&&r.activeBox!==null)try{t.send('kevin','act',{action:'stand'});}catch(e){if(!/turn/.test(e.message))throw e;}}
  const v=t.state();
  assert.equal(v.phase,'settled');
  const s=v.me.lastSettlement;assert.ok(s,'the hand was settled');assert.equal(s.staked,5);
  assert.equal(v.me.balance,1000-5+s.returned,'paid exactly what the settlement says');
  assert.throws(()=>t.send('kevin','bet',{seat:3,field:'main',chip:5}),{message:MESSAGES.player});
  verifyChain(t.events());
 }finally{t.close();}
});

test('blackjack switched off for one table: the round in play settles, no new round starts, other tables play on; on again reopens',()=>{
 const t=setup();try{
  t.send('kevin','join',{name:'Kevin',seats:[3]});t.setShoe(['10','8','7','10']);t.send('kevin','bet',{seat:3,field:'main',chip:5});t.send('kevin','ready');t.finish();
  t.send('john','join',{name:'John',seats:[2]},'other');t.send('john','bet',{seat:2,field:'main',chip:5},'other');
  t.controls.setGame({game:'blackjack',scope:'party',on:false,reason:'maintenance'},ADMIN);
  for(let i=0;i<8&&t.state().phase==='round';i++){if(t.state().round?.phase==='decisions')t.send('kevin','act',{action:'stand'});else t.finish();}
  const v=t.state();assert.equal(v.phase,'settled');assert.ok(v.me.lastSettlement,'accepted round settled');
  assert.deepEqual(v.operator,{code:'game_off',key:'op_game',values:{game:'Blackjack'},message:MESSAGES.game('blackjack')});
  t.send('kevin','next');
  assert.throws(()=>t.send('kevin','bet',{seat:3,field:'main',chip:5}),{message:MESSAGES.game('blackjack')});
  assert.throws(()=>t.send('anna','join',{name:'Anna',seats:[1]}),{message:MESSAGES.game('blackjack')});
  assert.equal(t.state('john','other').operator,null);assert.equal(t.state('john','other').bets[2].main,5,'another table is not touched');
  t.controls.setGame({game:'blackjack',scope:'party',on:true},ADMIN);
  assert.equal(t.send('kevin','bet',{seat:3,field:'main',chip:5}).bets[3].main,5);
  assert.deepEqual(operatorEvents(t).map(e=>[e.type,e.game,e.scope]),[['operator.game.off','blackjack','party'],['operator.game.on','blackjack','party']]);
  verifyChain(t.events());
 }finally{t.close();}
});

test('blackjack switched off everywhere clears undealt bets on every table and blocks new rounds; roulette is a separate switch',()=>{
 const t=setup();try{
  t.send('kevin','join',{name:'Kevin',seats:[3]});t.send('kevin','bet',{seat:3,field:'main',chip:5});
  t.send('john','join',{name:'John',seats:[2]},'other');t.send('john','bet',{seat:2,field:'main',chip:5},'other');
  t.controls.setGame({game:'blackjack',on:false},ADMIN);t.tick();
  assert.equal(t.state().bets[3].main,0);assert.equal(t.state('john','other').bets[2].main,0);assert.equal(t.state().deadline,null,'no round is scheduled');
  assert.throws(()=>t.send('john','ready',{},'other'),{message:MESSAGES.game('blackjack')});
  assert.equal(t.controls.check({game:'roulette',room:'demo',player:key('kevin')}),null,'roulette stays open');
  // roulette is not wired in this build (its bets do not go through check() until the server-side roulette is merged):
  // switching it off must be refused, not recorded as if it were enforced (review finding 1)
  assert.throws(()=>t.controls.setGame({game:'roulette',scope:'demo',on:false},ADMIN),/Roulette controls arrive with the server-side roulette/);
  assert.equal(operatorEvents(t).filter(e=>e.game==='roulette').length,0,'nothing about roulette in the audit');
  assert.deepEqual(t.controls.games,['blackjack']);
 }finally{t.close();}
});

test('changes need an operator; repeated changes write no extra events; input is validated; the audit is append-only',()=>{
 const t=setup();try{
  assert.throws(()=>t.controls.blockPlayer({player:key('kevin')},null),/Operator required/);
  assert.throws(()=>t.controls.blockPlayer({player:'not-a-player'},ADMIN),/Unknown player/);
  assert.throws(()=>t.controls.setGame({game:'poker',on:false},ADMIN),/Unknown game/);
  assert.throws(()=>t.controls.setGame({game:'blackjack',scope:'../x',on:false},ADMIN),/Unknown table/);
  assert.throws(()=>t.controls.setGame({game:'blackjack',on:'off'},ADMIN),/on or off/);
  assert.throws(()=>t.controls.record({type:'anything.goes'},ADMIN),/Unknown event/);
  t.controls.blockPlayer({player:key('kevin')},ADMIN);assert.equal(t.controls.blockPlayer({player:key('kevin')},ADMIN).already,true);
  t.controls.liftPlayer({player:key('kevin')},ADMIN);assert.equal(t.controls.liftPlayer({player:key('kevin')},ADMIN).already,true);
  assert.equal(operatorEvents(t).length,2);
  const db=new DatabaseSync(t.file);try{
   assert.throws(()=>db.prepare("UPDATE audit_events SET payload='{}' WHERE room='operator'").run(),/append-only/);
   assert.throws(()=>db.prepare("DELETE FROM audit_events WHERE room='operator'").run(),/append-only/);
  }finally{db.close();}
 }finally{t.close();}
});

test('once the roulette is wired (games includes it), its switch works per table and a block covers it',()=>{
 const dir=mkdtempSync(join(tmpdir(),'astrid-operator-r-')),c=createOperatorControls(join(dir,'t.sqlite'),{games:['blackjack','roulette']});
 try{
  c.setGame({game:'roulette',scope:'demo',on:false},ADMIN);
  assert.equal(c.check({game:'roulette',room:'demo'}).code,'game_off');assert.equal(c.check({game:'roulette',room:'other-wheel'}),null);
  c.blockPlayer({player:key('kevin')},ADMIN);
  assert.equal(c.check({game:'roulette',room:'other-wheel',player:key('kevin')}).code,'player_blocked','a player block covers roulette too');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('a partner key event delivered twice (the answer was lost) is recorded once',()=>{
 const t=setup();try{
  const first=t.controls.record({type:'partner.key.revoked',payload:{keyId:'k_1',outboxId:'0b9c1f5e-0000-4000-8000-000000000001'}},ADMIN);
  const again=t.controls.record({type:'partner.key.revoked',payload:{keyId:'k_1',outboxId:'0b9c1f5e-0000-4000-8000-000000000001'}},ADMIN);
  assert.equal(again.already,true);assert.equal(again.event,first.event);
  assert.equal(operatorEvents(t).length,1);
 }finally{t.close();}
});
test('a partner key event from web lands in the same chain with who did it',()=>{
 const t=setup();try{
  t.controls.record({type:'partner.key.revoked',payload:{keyId:'k_1',name:'Acme',extra:{a:1}}},{user:'boss@scout',role:'superadmin'});
  const [e]=operatorEvents(t);
  assert.equal(e.type,'partner.key.revoked');assert.equal(e.keyId,'k_1');assert.equal(e.name,'Acme');assert.equal(e.extra,'{"a":1}');assert.deepEqual(e.by,{user:'boss@scout',role:'superadmin'});
  verifyChain(t.events());
 }finally{t.close();}
});

test('the internal event route: a validation error is 400, a server error (SQLite busy, disk, I/O) is 500 with no detail',async()=>{
 const logged=[],out=[];
 const busy=Object.assign(new Error('database is locked'),{code:'ERR_SQLITE_ERROR'});
 const handle=createOperatorRoutes({controls:{record:({type})=>{if(type==='bad.type'){const e=new Error('Unknown event');e.status=400;throw e;}throw busy;}},bo:{user:async()=>null},auditToken:'tok',
  json:(res,code,o)=>out.push({code,o}),body:async req=>req.body,log:{error:m=>logged.push(m)}});
 const call=async body=>{out.length=0;await handle({method:'POST',url:'/api/internal/game-audit/operator-event',body,headers:{authorization:'Bearer tok'},socket:{remoteAddress:'127.0.0.1'}},{},'internal/game-audit/operator-event');return out[0];};
 assert.deepEqual(await call({type:'bad.type',by:ADMIN}),{code:400,o:{error:'Unknown event'}});
 const r=await call({type:'partner.key.revoked',by:ADMIN});
 assert.equal(r.code,500,'not 400: web must retry it');assert.equal(r.o.error,'Internal error, try again');assert.ok(!JSON.stringify(r.o).includes('locked'),'no SQLite detail out');
 assert.equal(logged.length,1);assert.match(logged[0],/ERR_SQLITE_ERROR: database is locked/);
});
// ---- the BO routes ----
function routes(t,{who,origin='https://bo.example',host='bo.example',remote='203.0.113.9',auth}={}){
 const out=[];
 const handle=createOperatorRoutes({controls:t.controls,bo:{user:async()=>who??null},auditToken:'tok',
  json:(res,code,o)=>out.push({code,o}),body:async req=>req.body});
 const call=async(method,route,body)=>{out.length=0;const req={method,url:`/api/${route}`,body,headers:{...(origin?{origin}:{}),host,...(auth?{authorization:auth}:{})},socket:{remoteAddress:remote}};
  const handled=await handle(req,{},route);return {handled,...out[0]};};
 return call;
}
test('BO routes: any BO role can read; only admin or superadmin can change; same origin only; internal events need the token on localhost',async()=>{
 const t=setup();try{
  t.send('kevin','join',{name:'Kevin',seats:[3]});
  assert.equal((await routes(t)('GET','operator/state')).code,401);
  const reader=routes(t,{who:{user:'r@scout',role:'reader'}});
  const s=await reader('GET','operator/state');assert.equal(s.code,200);assert.equal(s.o.players[0].name,'Kevin');assert.equal(s.o.you.canChange,false);
  assert.equal(s.o.players[0].player,key('kevin').slice(0,12)+'…','a read-only role sees no block-capable key');assert.ok(!('balance' in s.o.players[0]),'no balances');
  assert.equal((await reader('POST','operator/players',{player:key('kevin'),action:'block'})).code,403);
  const admin=routes(t,{who:ADMIN});
  assert.equal((await routes(t,{who:ADMIN,origin:'https://evil.example'})('POST','operator/players',{player:key('kevin'),action:'block'})).code,403);
  const b=await admin('POST','operator/players',{player:key('kevin'),action:'block',reason:'test'});assert.equal(b.code,200);assert.equal(b.o.ok,true);
  assert.equal((await admin('POST','operator/players',{player:key('kevin'),action:'maybe'})).code,400);
  assert.equal((await admin('POST','operator/games',{game:'roulette',scope:'*',on:false})).code,400,'roulette is not switchable in this build');
  assert.equal((await admin('POST','operator/games',{game:'blackjack',scope:'*',on:false})).code,200);
  const st=await admin('GET','operator/state');assert.equal(st.o.players[0].blocked,true);assert.equal(st.o.players[0].player,key('kevin'));
  assert.deepEqual(st.o.games.map(g=>[g.game,g.scope,g.by]),[['blackjack','*','ops@scout']]);assert.deepEqual(st.o.controllable,['blackjack']);assert.deepEqual(st.o.blocked.map(b=>[b.player,b.name,b.by,b.reason]),[[key('kevin'),'Kevin','ops@scout','test']]);
  assert.equal((await routes(t,{origin:null,remote:'10.0.0.5',auth:'Bearer tok'})('POST','internal/game-audit/operator-event',{type:'partner.key.revoked',by:ADMIN})).code,401,'not from localhost');
  assert.equal((await routes(t,{origin:null,remote:'127.0.0.1',auth:'Bearer nope'})('POST','internal/game-audit/operator-event',{type:'partner.key.revoked',by:ADMIN})).code,401,'wrong token');
  const ok=await routes(t,{origin:null,remote:'127.0.0.1',auth:'Bearer tok'})('POST','internal/game-audit/operator-event',{type:'partner.key.revoked',payload:{keyId:'k_9'},by:ADMIN});
  assert.equal(ok.code,200);assert.equal(operatorEvents(t).at(-1).keyId,'k_9');
  assert.equal((await admin('GET','something/else')).handled,false,'other routes are not taken');
 }finally{t.close();}
});
