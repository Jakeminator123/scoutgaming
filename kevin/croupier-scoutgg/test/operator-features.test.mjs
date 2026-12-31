// eCOGRA ON-032 (the rest after !44/!50/!53): every game off at once (game '*'), blackjack's features off (Perfect Pairs,
// 21+3, insurance) with the effect point "the next deal", and the state of each switch: the rounds that were in play
// at it and when the last of them settled (its effect complete).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createSharedTable} from '../server/shared-table.mjs';
import {createOperatorControls,MESSAGES,EFFECT_STARTED_SQL,EFFECT_STARTED_ROOM_SQL,EFFECT_SETTLED_SQL} from '../server/operator-controls.mjs';
import {readFileSync,existsSync} from 'node:fs';
import {rulesFor} from '../server/jurisdiction-timing.mjs';
import {createOperatorRoutes} from '../server/operator-routes.mjs';
import {createRouletteRounds} from '../server/roulette-rounds.mjs';
import {digest} from '../vendor/croupier/shoe-proof.mjs';
const manifest={deal:[1,2,3,4,5,6,7,'dealer'].map(i=>({id:`deal_pos${i}`,url:`/${i}.mp4`,dur:.1})).concat(['hole','flip'].map(i=>({id:`deal_${i}`,url:`/${i}.mp4`,dur:.1}))),repliker:['goodluck','insurance','bust','win','lose','push','blackjack','dealerbust','dealerblackjack','double','sidebet'].map(event=>({id:event,event,url:`/${event}.mp4`,dur:.1}))};
const key=token=>createHash('sha256').update(token).digest('hex');
const ADMIN={user:'ops@scout',role:'admin'};
const ropt={kast:1,balance:2500,limit:{min:1,maxPerBet:2000,maxTotal:10000}};
function setup(extra={}){
 const dir=mkdtempSync(join(tmpdir(),'astrid-operator-feat-')),file=join(dir,'table.sqlite');let time=100000;
 const controls=createOperatorControls(file,{now:()=>time,games:['blackjack','roulette']});
 const s=createSharedTable(file,{manifest,now:()=>time,operator:controls.check,operatorFeature:controls.checkFeature,...extra});
 const roulette=createRouletteRounds({db:file,now:()=>time,gate:({room,player})=>controls.check({game:'roulette',room,player})?.message??null});
 const state=(who='kevin',room='party')=>s.run(who,{session:room,op:'state'});
 const send=(who,op,extra={},room='party')=>s.run(who,{session:room,op,version:state(who,room).version,requestId:crypto.randomUUID(),...extra});
 const setShoe=ranks=>{const db=new DatabaseSync(file),r=JSON.parse(db.prepare('SELECT state FROM shared_rooms WHERE id=?').get('party').state);r.game.shoe.cards.splice(-ranks.length,ranks.length,...ranks.map((r,i)=>(typeof r==='object'?r:{r,s:['♠','♦','♥','♣'][i%4]})).reverse());db.prepare('UPDATE shared_rooms SET state=? WHERE id=?').run(JSON.stringify(r),'party');db.close();};
 const finish=(room='party')=>{time=state('kevin',room).plan.endAt+1;s.tick();};
 const tick=(ms=300)=>{time+=ms;s.tick();};
 const events=()=>{const db=new DatabaseSync(file);try{return db.prepare('SELECT * FROM audit_events ORDER BY seq').all();}finally{db.close();}};
 return{file,controls,roulette,state,send,setShoe,finish,tick,events,clock:{get t(){return time;},set t(v){time=v;}},close(){roulette.close();s.close();rmSync(dir,{recursive:true,force:true});}};
}
function verifyChain(rows){
 let previous='genesis';
 for(const e of rows){assert.equal(digest({room:e.room,roundId:e.round_id,at:e.at,parent:e.parent,type:e.type,payload:e.payload,previous}),e.hash,`seq ${e.seq}`);previous=e.hash;}
}
const operatorEvents=t=>t.events().filter(e=>e.room==='operator').map(e=>({type:e.type,...JSON.parse(e.payload)}));

test('all games off at once: blackjack and roulette refuse new play with the all-games text, the roulette table pauses; on again restores both',()=>{
 const t=setup();try{
  t.send('kevin','join',{name:'Kevin',seats:[3]});
  t.controls.setGame({game:'*',on:false,reason:'incident'},ADMIN);
  assert.deepEqual(t.state().operator,{code:'game_off',key:'op_all',message:MESSAGES.all});
  assert.throws(()=>t.send('kevin','bet',{seat:3,field:'main',chip:5}),{message:MESSAGES.all});
  assert.equal(t.roulette.lage('demo','ann',ropt).stopp,MESSAGES.all,'the roulette page says all games are closed');
  assert.deepEqual(t.roulette.lage('demo',null,ropt).rundor,[],'a roulette table first visited while all games are off opens no round');
  t.controls.setGame({game:'*',on:true},ADMIN);
  assert.equal(t.state().operator,null);
  assert.equal(t.send('kevin','bet',{seat:3,field:'main',chip:5}).bets[3].main,5);
  assert.equal(t.roulette.lage('demo','ann',ropt).stopp,null);
  assert.equal(t.roulette.lage('demo',null,ropt).rundor.length,1,'the roulette opens again');
  assert.deepEqual(operatorEvents(t).map(e=>[e.type,e.game,e.scope]),[['operator.game.off','*','*'],['operator.game.on','*','*']]);
  // one table, every game: only that table
  t.controls.setGame({game:'*',scope:'party',on:false},ADMIN);
  assert.equal(t.state().operator.message,MESSAGES.all);assert.equal(t.state('john','other').operator,null);
  verifyChain(t.events());
 }finally{t.close();}
});

test('a side bet switched off: new ones are refused, one placed before the switch is taken off at the deal (never staked), the main bet plays',()=>{
 const t=setup();try{
  t.send('kevin','join',{name:'Kevin',seats:[3]});
  t.send('kevin','bet',{seat:3,field:'main',chip:5});t.send('kevin','bet',{seat:3,field:'pp',chip:5});t.send('kevin','bet',{seat:3,field:'tp',chip:5});
  t.controls.setFeature({feature:'perfect-pairs',on:false,reason:'feature review'},ADMIN);
  assert.throws(()=>t.send('kevin','bet',{seat:3,field:'pp',chip:5}),{message:MESSAGES.feature('perfect-pairs')});
  assert.equal(t.send('kevin','bet',{seat:3,field:'tp',chip:5}).bets[3].tp,10,'21+3 is still on');
  assert.equal(t.send('kevin','doubleBets').bets[3].pp,5,'doubling does not grow a switched-off side bet');
  t.setShoe(['10','8','7','10']);t.send('kevin','ready');
  const v=t.state();
  assert.equal(v.phase,'round');
  const started=t.events().find(e=>e.type==='round.started'),p=JSON.parse(started.payload);
  assert.equal(p.bets[3].pp,0,'the switched-off side bet is not in the dealt round');
  assert.deepEqual(p.featureOff,[{box:3,field:'pp',amount:5}],'and the audit says it was taken off');
  assert.equal(v.me.balance,1000-10-20,'only main (10) and 21+3 (20) were staked');
  t.controls.setFeature({feature:'perfect-pairs',on:true},ADMIN);
  assert.deepEqual(operatorEvents(t).map(e=>[e.type,e.feature,e.scope]),[['operator.feature.off','perfect-pairs','*'],['operator.feature.on','perfect-pairs','*']]);
  verifyChain(t.events());
 }finally{t.close();}
});

test('insurance switched off for one table is refused there with the reason; other tables and other features are untouched',()=>{
 const t=setup();try{
  t.send('kevin','join',{name:'Kevin',seats:[3]});t.send('john','join',{name:'John',seats:[2]},'other');
  t.controls.setFeature({feature:'insurance',scope:'party',on:false},ADMIN);
  assert.throws(()=>t.send('kevin','insurance',{take:true}),{message:MESSAGES.feature('insurance')});
  assert.throws(()=>t.send('john','insurance',{take:true},'other'),e=>e.message!==MESSAGES.feature('insurance'),'another table is not refused for insurance');
  assert.equal(t.send('kevin','bet',{seat:3,field:'main',chip:5}).bets[3].main,5);
  assert.equal(t.controls.checkFeature({feature:'insurance',room:'other'}),null);
  assert.throws(()=>t.controls.setFeature({feature:'surrender',on:false},ADMIN),/Unknown feature/);
  assert.throws(()=>t.controls.setFeature({feature:'insurance',on:false},null),/Operator required/);
 }finally{t.close();}
});

test('the state of a switch shows the rounds in play at it and when the last one settled (effect complete)',()=>{
 const t=setup();try{
  // nothing in play: complete at once
  t.controls.setGame({game:'blackjack',scope:'quiet',on:false},ADMIN);
  let g=t.controls.state().games.find(x=>x.scope==='quiet');
  assert.deepEqual([g.effect.stillPlaying,g.effect.completeAt,g.effect.inPlay.length],[0,g.at,0]);
  // a roulette round with a bet in play when the table is switched off: still playing until its close, then complete
  t.roulette.satsa('demo','ann',{insatser:[{id:'red',amount:5}]},ropt);
  const open=t.roulette.lage('demo',null,ropt).rundor.at(-1);
  t.controls.setGame({game:'roulette',scope:'demo',on:false},ADMIN);
  g=t.controls.state().games.find(x=>x.game==='roulette');
  assert.equal(g.effect.stillPlaying,1);assert.equal(g.effect.completeAt,null);assert.equal(g.effect.inPlay[0].bets,1);
  t.clock.t=open.stangerAt;t.roulette.tick();
  g=t.controls.state().games.find(x=>x.game==='roulette');
  assert.equal(g.effect.stillPlaying,0);assert.equal(g.effect.completeAt,open.stangerAt,'complete when the last round in play settled');
  // a blackjack round in play: still playing, then complete at its settlement
  t.send('kevin','join',{name:'Kevin',seats:[3]});t.setShoe(['10','8','7','10']);t.send('kevin','bet',{seat:3,field:'main',chip:5});t.send('kevin','ready');t.finish();
  t.controls.setGame({game:'blackjack',scope:'party',on:false},ADMIN);
  g=t.controls.state().games.find(x=>x.scope==='party');
  assert.equal(g.effect.stillPlaying,1);
  for(let i=0;i<8&&t.state().phase==='round';i++){if(t.state().round?.phase==='decisions')t.send('kevin','act',{action:'stand'});else t.finish();}
  g=t.controls.state().games.find(x=>x.scope==='party');
  assert.equal(g.effect.stillPlaying,0);assert.ok(g.effect.completeAt>=g.at);assert.equal(g.effect.inPlay[0].game,'blackjack');
 }finally{t.close();}
});

test('BO routes: POST operator/features changes a feature (admin only); the state lists features and the feature names',async()=>{
 const t=setup();try{
  const replies=[];
  const json=(res,status,body)=>{replies.push({status,body});return true;};
  const bo={user:async h=>h.role?{user:'ops@scout',role:h.role}:null};
  const handle=createOperatorRoutes({controls:t.controls,bo,body:async req=>req.body,json});
  const req=(method,url,role,body)=>({method,url,headers:{role,host:'x',origin:'http://x'},body});
  await handle(req('POST','/api/operator/features','viewer',{feature:'21+3',on:false}),{},'operator/features');
  assert.equal(replies.at(-1).status,403);
  await handle(req('POST','/api/operator/features','admin',{feature:'21+3',on:false,reason:'review'}),{},'operator/features');
  assert.equal(replies.at(-1).status,200);assert.ok(replies.at(-1).body.event);
  await handle(req('GET','/api/operator/state','viewer'),{},'operator/state');
  const st=replies.at(-1).body;
  assert.deepEqual(st.featureList,['perfect-pairs','21+3','insurance']);
  assert.equal(st.features[0].feature,'21+3');assert.equal(st.features[0].effect.stillPlaying,0);
 }finally{t.close();}
});

// Ian's review of !56 (SV2-904): each finding with its test
test('SV2-904: a roulette round with no bets is not "still playing" (an unvisited table no longer keeps the effect open)',()=>{
 const t=setup();try{
  const open=t.roulette.lage('quiet-wheel',null,ropt).rundor.at(-1);   // a round opens, nobody bets, nobody comes back
  t.controls.setGame({game:'roulette',scope:'quiet-wheel',on:false},ADMIN);
  const g=t.controls.state().games.find(x=>x.scope==='quiet-wheel');
  assert.equal(g.effect.stillPlaying,0);assert.equal(g.effect.completeAt,g.at,'complete at once: nothing was staked');
  assert.ok(open.nr>=1);
 }finally{t.close();}
});

test('SV2-904: the effect lookups use indexes, not a scan of the audit chain',()=>{
 const t=setup();try{
  t.state();   // the table creates audit_events; the controls create their index on it
  const db=new DatabaseSync(t.file);
  try{
   createOperatorControls(db,{games:['blackjack','roulette']});
   for(const [sql,args,index] of [[EFFECT_STARTED_SQL,[1,0],'USING INDEX audit_events_type_at'],[EFFECT_STARTED_ROOM_SQL,[1,0,'party'],'USING INDEX audit_events_'],[EFFECT_SETTLED_SQL,['party','r'],'USING INDEX audit_events_']]){
    const plan=db.prepare('EXPLAIN QUERY PLAN '+sql).all(...args).map(p=>p.detail).join(' | ');
    assert.match(plan,new RegExp(index),plan);assert.doesNotMatch(plan,/^SCAN audit_events$/m,plan);
   }
  }finally{db.close();}
 }finally{t.close();}
});

test('SV2-904: a player whose side bet is taken off at the deal is told so in that round, others are not',()=>{
 const t=setup();try{
  t.send('kevin','join',{name:'Kevin',seats:[3]});t.send('john','join',{name:'John',seats:[4]});
  t.send('kevin','bet',{seat:3,field:'main',chip:5});t.send('kevin','bet',{seat:3,field:'pp',chip:5});
  t.send('john','bet',{seat:4,field:'main',chip:5});
  t.controls.setFeature({feature:'perfect-pairs',on:false},ADMIN);
  t.setShoe(['10','8','7','10','9','6']);t.send('kevin','ready');t.send('john','ready');
  const v=t.state('kevin');assert.equal(v.phase,'round');
  assert.match(v.featureNotice.message,/Perfect Pairs is switched off by the operator: your side bet of 5 was not placed/);
  assert.deepEqual(v.featureNotice.items,[{box:3,field:'pp',amount:5}]);
  assert.equal(t.state('john').featureNotice,null,'a player without a side bet is not told');
  const page=readFileSync(new URL('../public/shared-table.js',import.meta.url),'utf8');
  assert.match(page,/state\.featureNotice&&!notice\)\?serverText\(state\.featureNotice\)/,'the page shows it in the game status line (in its language, SV2-885 part 7)');
 }finally{t.close();}
});

test('SV2-904: the BO shows a game as off while ALL GAMES is off',t=>{
 // The BO lives in croupier's layout (web/ next to game/). The GitHub tree has no web/, so the test is skipped there.
 const boUrl=new URL('../../web/public/bo/bo.mjs',import.meta.url);
 if(!existsSync(boUrl)){t.skip('web/public/bo/bo.mjs is only in the croupier tree');return;}
 const bo=readFileSync(boUrl,'utf8');
 assert.match(bo,/byAll=offOf\('\*','\*'\)/);
 assert.match(bo,/all\?pill\('OFF EVERYWHERE','pending'\):byAll\?pill\('OFF · ALL GAMES','pending'\):pill\('ON','live'\)/);
});

test('with ON-042 (GR) a deal that has to wait keeps a switched-off side bet until it really starts, then takes it off and audits it',()=>{
 const t=setup({timingFor:()=>rulesFor('GR')});try{
  t.send('kevin','join',{name:'Kevin',seats:[3]});
  t.setShoe(['10','8','7','10']);t.send('kevin','bet',{seat:3,field:'main',chip:5});t.send('kevin','ready');t.finish();
  for(let i=0;i<8&&t.state().phase==='round';i++){if(t.state().round?.phase==='decisions')t.send('kevin','act',{action:'stand'});else t.finish();}
  t.send('kevin','next');
  // the next round, at once: GR holds the deal until 2 s after the previous one started
  t.send('kevin','bet',{seat:3,field:'main',chip:5});t.send('kevin','bet',{seat:3,field:'pp',chip:5});
  t.controls.setFeature({feature:'perfect-pairs',on:false},ADMIN);
  const lastStart=t.events().filter(e=>e.type==='round.started').at(-1).at;
  t.clock.t=lastStart+500;t.send('kevin','ready');
  if(t.state().phase==='bets'){
   assert.equal(t.state().bets[3].pp,5,'while the deal waits the side bet is still on the table');
   t.clock.t=lastStart+2100;t.tick(0);
  }
  const started=t.events().filter(e=>e.type==='round.started').at(-1),p=JSON.parse(started.payload);
  assert.ok(started.at>=lastStart+2000,'the deal waited for GR');
  assert.equal(p.bets[3].pp,0);assert.deepEqual(p.featureOff,[{box:3,field:'pp',amount:5}],'and the audit lists the side bet it took off');
 }finally{t.close();}
});
