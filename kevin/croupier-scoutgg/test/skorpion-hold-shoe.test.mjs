import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createSharedTable} from '../server/shared-table.mjs';

// Kevin 20 Nov: Skorpion took too long on a single card (rest, shoe, card, rest = 4.9 s) and walked to the shoe for every hit.
// With meta.json holdShoe he reaches for the shoe once a round, keeps his hand there and walks back once, with the last card.
const take={'-':39,'-i':78,'-u':78,'-iu':117},frames=Object.fromEntries(['1','2','3','4','5','6','7','dealer','hole','flip'].map(k=>[k,take]));
const skorpion=(holdShoe)=>({frames,in:39,ut:39,restStart:[],restEnd:[],idle:[],...(holdShoe?{holdShoe:true}:{})});

function round(ready){
  const manifest={deal:[1,2,3,4,5,6,7,'dealer'].map(i=>({id:`deal_pos${i}`,url:`/media/deal/pos${i}.mp4`,dur:.1})).concat(['hole','flip'].map(i=>({id:`deal_${i}`,url:`/media/deal/${i}.mp4`,dur:.1}))),
    repliker:[],idle:[]};
  const dir=mkdtempSync(join(tmpdir(),'holdshoe-'));let time=100000;
  const s=createSharedTable(join(dir,'t.sqlite'),{manifest,now:()=>time,languageFor:()=>null,readyFor:()=>ready});
  const st=()=>s.run('kevin',{session:'v',op:'state'});
  const send=(op,extra={})=>s.run('kevin',{session:'v',op,version:st().version,requestId:crypto.randomUUID(),...extra});
  const step=()=>{time=st().plan.endAt+10;return st();};
  try{
    send('join',{name:'Kevin',seats:[3]});
    // box 3 gets 2 + 3, the dealer shows 6 with 10 in the hole; the hit is a 4 (9), the dealer draws a 10 and busts
    const ranks=['2','6','3','10','4','10','10','10'];
    const db=new DatabaseSync(join(dir,'t.sqlite')),row=JSON.parse(db.prepare('SELECT state FROM shared_rooms WHERE id=?').get('v').state);
    row.game.shoe.cards.splice(-ranks.length,ranks.length,...ranks.map((r,i)=>({r,s:['♠','♦','♥','♣'][i%4]})).reverse());
    db.prepare('UPDATE shared_rooms SET state=? WHERE id=?').run(JSON.stringify(row),'v');db.close();
    const deals=x=>x.plan.steps.filter(s=>s.clip&&(s.kind==='deal'||s.kind==='reveal'));
    send('bet',{seat:3,field:'main',chip:5});send('ready');
    const opening=deals(st());step();
    send('act',{action:'hit'});
    const hit=deals(st());step();
    send('act',{action:'stand'});
    const dealerTurn=deals(st());
    return{opening,hit,dealerTurn};
  }finally{s.close();rmSync(dir,{recursive:true,force:true});}
}

test('Skorpion (holdShoe) reaches for the shoe once a round, deals a hit as its bare take and walks back with the last card', () => {
  const {opening,hit,dealerTurn}=round(skorpion(true));
  assert.ok(opening.length>=3,'the opening deals');
  assert.deepEqual(opening.map(s=>s.variant),['i',...opening.slice(1).map(()=>'')],'to the shoe once, and he stays there');
  assert.equal(hit.length,1);assert.equal(hit[0].variant,'','a hit is the take alone');
  assert.equal(hit[0].endAt-hit[0].startAt,Math.round(39/24*1000*1000)/1000,'1.6 s, not 4.9 s');
  assert.ok(dealerTurn.length>=1);
  assert.deepEqual(dealerTurn.map(s=>s.variant),[...dealerTurn.slice(0,-1).map(()=>''),'u'],'back to rest once, with the round\'s last card');
});

test('without holdShoe a dealer keeps today\'s runs: a hit walks rest, shoe, card, rest', () => {
  const {opening,hit}=round(skorpion(false));
  assert.equal(opening[0].variant,'i');assert.equal(opening.at(-1).variant,'u');
  assert.equal(hit[0].variant,'iu');
});
