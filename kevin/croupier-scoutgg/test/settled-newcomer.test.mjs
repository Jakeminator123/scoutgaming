// QA 27 Nov 2026: a visitor seated after a round whose player had gone (closed the tab) stood at "Round complete" for good
// on a phone. The round now moves on by itself once its own players are all gone and a newcomer is there; and the phone
// shows Next round to a player without a result.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {classifyManifest} from '../server/media-registry.mjs';
import {createSharedTable} from '../server/shared-table.mjs';
const {manifest}=classifyManifest(JSON.parse(readFileSync(new URL('../public/media/manifest.json',import.meta.url),'utf8')));

function table(){
  const dir=mkdtempSync(join(tmpdir(),'settled-')),clock={t:100000};
  const t=createSharedTable(join(dir,'t.sqlite'),{manifest,now:()=>clock.t});
  const st=who=>t.run(who,{session:'room',op:'state'});
  const send=(who,op,args={})=>t.run(who,{session:'room',op,requestId:crypto.randomUUID(),version:st(who).version,...args});
  return {t,st,send,clock,close:()=>{t.close?.();rmSync(dir,{recursive:true,force:true});}};
}
function playOut(x,who){
  for(let i=0;i<60;i++){
    let s=x.st(who);
    if(s.phase==='settled')return s;
    if(s.plan?.endAt)x.clock.t=Math.max(x.clock.t,s.plan.endAt+1);
    x.t.tick();s=x.st(who);
    if(s.phase==='round'&&s.round?.phase==='insurance')try{x.send(who,'insurance',{take:false});}catch{}
    if(s.phase==='round'&&s.round?.phase==='decisions'){const h=s.round.hands[s.round.active];
      try{x.t.run(who,{session:'room',op:'act',action:'stand',roundId:s.roundId,turnSeq:s.turnSeq,box:h.box,handIndex:s.round.active,version:s.version,requestId:crypto.randomUUID()});}catch{}}
  }
  return x.st(who);
}

test('a newcomer seated after a finished round whose player is gone: the table moves on by itself, nobody loses a box', () => {
  const x=table();
  try{
    x.send('anna','join',{name:'Anna',seats:[3]});x.send('anna','bet',{seat:3,field:'main',chip:5});x.send('anna','ready');
    assert.equal(playOut(x,'anna').phase,'settled');
    // Anna closes the tab; Bo arrives and is seated (a studio table seats a new visitor at once)
    x.send('bo','join',{name:'Bo',seats:[2]});
    x.clock.t+=5000;x.st('bo');x.t.tick();
    assert.equal(x.st('bo').phase,'settled','5 s: Anna may only be looking at her result');
    x.clock.t+=11000;x.st('bo');x.t.tick();
    const s=x.st('bo');
    assert.equal(s.phase,'bets','16 s without Anna: the next round is open for Bo');
    assert.ok(s.owners[2],'Bo keeps the box he took after the round');
    assert.ok(s.owners[3],'Anna keeps the box she played (released only by the 60 s rule)');
  }finally{x.close();}
});

test('the round\'s own player still there: her result stays until she moves on; nobody there at all: as before', () => {
  const x=table();
  try{
    x.send('anna','join',{name:'Anna',seats:[3]});x.send('anna','bet',{seat:3,field:'main',chip:5});x.send('anna','ready');
    assert.equal(playOut(x,'anna').phase,'settled');
    x.send('bo','join',{name:'Bo',seats:[2]});
    for(let i=0;i<6;i++){x.clock.t+=10000;x.st('anna');x.st('bo');x.t.tick();}
    assert.equal(x.st('bo').phase,'settled','Anna is still reading her result: Bo waits for her (or presses Next round himself)');
    x.send('bo','next');
    assert.equal(x.st('bo').phase,'bets','Next round from the newcomer works as before');
  }finally{x.close();}
  const y=table();
  try{   // nobody new: the round's player gone, the old 60 s rule releases her and the table resets as before
    y.send('anna','join',{name:'Anna',seats:[3]});y.send('anna','bet',{seat:3,field:'main',chip:5});y.send('anna','ready');
    assert.equal(playOut(y,'anna').phase,'settled');
    y.clock.t+=20000;y.t.tick();
    assert.equal(y.st('kevin').phase,'settled','no newcomer: nothing changes at 20 s');
    y.clock.t+=45000;y.t.tick();
    assert.equal(y.st('kevin').phase,'bets','61 s: Anna released, the table resets (unchanged rule)');
  }finally{y.close();}
});

test('the phone shows Next round to a player without a result, never last round\'s numbers', () => {
  const css=readFileSync(new URL('../public/redesign.css',import.meta.url),'utf8');
  assert.doesNotMatch(css,/html\.rd \.game-dock:not\(\.rd-has-result\) \.settled-actions \{ display: none !important; \}/,'the whole row is no longer hidden');
  assert.match(css,/html\.rd \.game-dock:not\(\.rd-has-result\) \.settled-actions > :not\(#nextRound\) \{ display: none !important; \}/);
  assert.match(css,/html\.rd \.game-dock:not\(\.rd-has-result\) \.settled-actions:not\(:has\(> #nextRound:not\(\[hidden\]\)\)\) \{ display: none !important; \}/);
});
