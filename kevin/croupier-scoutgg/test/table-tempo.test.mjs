import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSharedTable,takeSlack} from '../server/shared-table.mjs';
import {kartaFor} from '../server/rorlig-lipsync.mjs';
import {formatUrl} from '../public/clip-format.js';

// Emil 28 Oct: a studio table's tempo (Slow 1, Normal 1.5, Fast 2, Turbo 2.5) runs a ready dealer's deal takes that much
// faster. Each take keeps its own frames (media time); only its wall-clock slot shrinks.
const manifest={deal:[1,2,3,4,5,6,7,'dealer'].map(i=>({id:`deal_pos${i}`,url:`/${i}.mp4`,dur:.1})).concat(['hole','flip'].map(i=>({id:`deal_${i}`,url:`/${i}.mp4`,dur:.1}))),repliker:[],idle:[]};
const take={'-':26,'-i':53,'-u':53,'-iu':80},frames=Object.fromEntries(['1','2','3','4','5','6','7','dealer','hole','flip'].map(k=>[k,take]));
function opening(tempo){
  const dir=mkdtempSync(join(tmpdir(),'tempo-')),time=100000;
  const s=createSharedTable(join(dir,'t.sqlite'),{manifest,now:()=>time,readyFor:()=>({frames}),tempoFor:()=>tempo});
  try{
    const st=()=>s.run('kevin',{session:'t',op:'state'});const send=(op,extra={})=>s.run('kevin',{session:'t',op,version:st().version,requestId:crypto.randomUUID(),...extra});
    send('join',{name:'Kevin',seats:[3]});send('bet',{seat:3,field:'main',chip:5});send('ready');
    const plan=st().plan;return{plan,run:plan.steps.filter(x=>x.clip&&(x.kind==='deal'||x.kind==='reveal'))};
  }finally{s.close();rmSync(dir,{recursive:true,force:true});}
}

test('a table at tempo T gives each deal take frames/(24*T) of wall time, says the rate on the step, and keeps its frames', () => {
  const slow=opening(1);
  assert.ok(slow.run.every(x=>x.rate===undefined),'Slow (1x) is exactly as before: no rate on any step');
  assert.equal(slow.plan.tempo,undefined);
  for(const T of [1.5,2,2.5]){
    const {plan,run}=opening(T);
    assert.equal(plan.tempo,T);
    for(const x of run){
      assert.equal(x.rate,T);
      assert.equal(x.frames,frames[x.track??x.seat][`-${x.variant}`]);
      assert.ok(Math.abs((x.endAt-x.startAt)-(x.frames/24/T*1000+takeSlack(T)*1000))<1e-6,'the slot is the take at T plus its slack (SV2-878 A)');
      assert.equal(x.slack,takeSlack(T));
      assert.equal(x.clip.dur,x.frames/24,'the clip keeps its own length (media time)');
    }
    for(let i=1;i<run.length;i++)assert.equal(run[i].startAt,run[i-1].endAt,'the cards still join with no gap');
    // the whole run is its takes at T, back to back
    assert.ok(Math.abs((run.at(-1).endAt-run[0].startAt)-run.reduce((n,x)=>n+x.frames/24/T*1000+takeSlack(T)*1000,0))<1,`the run at ${T}x (takes plus slack)`);
  }
});

// Emil 6 Nov: while a player decides, a dealer with 1 s wait takes (Astrid) plays only those, at every tempo, so a hit
// starts within a second; before, a table at a tempo waited on the still, and 1x on 3 s takes
test('while a player decides a dealer with short wait takes plays only those, at every tempo', () => {
  const idle=[{take:'fingrar',frames:73,vikt:1,calm:true},{take:'vantahuvudb',frames:25,vikt:3,calm:true,fas:'decide'},{take:'vantahuvud',frames:25,vikt:2,calm:true,fas:'decide'}];
  for(const tempo of [1,2]){
    let seen=0;
    for(let n=0;n<12&&!seen;n++){
      const dir=mkdtempSync(join(tmpdir(),'vanta-')),time=100000;
      const s=createSharedTable(join(dir,'t.sqlite'),{manifest,now:()=>time,readyFor:()=>({frames,idle}),tempoFor:()=>tempo});
      try{
        const st=()=>s.run('kevin',{session:'t',op:'state'});const send=(op,extra={})=>s.run('kevin',{session:'t',op,version:st().version,requestId:crypto.randomUUID(),...extra});
        send('join',{name:'Kevin',seats:[3]});send('bet',{seat:3,field:'main',chip:5});send('ready');
        const t=st();if(!['decisions','insurance'].includes(t.round?.phase))continue;
        seen++;
        assert.equal(t.waits.length,1,`a wait chain at ${tempo}x`);
        assert.deepEqual(t.waits[0].takes.map(k=>[k.take,k.frames]),[['vantahuvudb',25],['vantahuvud',25]],'only the 1 s takes');
      }finally{s.close();rmSync(dir,{recursive:true,force:true});}
    }
    assert.ok(seen,`a round that waits for the player at ${tempo}x`);
  }
});

test('the lip-sync map follows the tempo: 24 map frames a second of audio sample his body frames T at a time', () => {
  const s={kind:'deal',seat:3,track:3,variant:'',clip:{url:'/media/deal/pos3.mp4'},startAt:1000,endAt:1000+26/24/2*1000,frames:26,rate:2};
  const map=kartaFor([s],1000,13,{});
  const shown=map.flatMap(([take,f,n])=>Array.from({length:n},(_,i)=>[take,f+i]));
  assert.ok(shown.every(x=>x[0]==='pos3'));
  assert.deepEqual(shown.map(x=>x[1]),[0,2,4,6,8,10,12,14,16,18,20,22,24],'every other body frame at 2x');
  // after the take (ends in REDO) the held frame is its last frame, not one derived from the shorter wall slot
  const after=kartaFor([s],s.endAt+50,2,{});
  assert.equal(after[0][1],25);
  // 1x unchanged
  const one={...s,endAt:1000+26/24*1000,rate:undefined};
  assert.deepEqual(kartaFor([one],1000,26,{}).map(x=>x.slice(1)),[[0,26]]);
});

test("Astrid 2.0's and Paow's clips are fetched in the visit's format folder; other files are untouched", () => {
  assert.equal(formatUrl('/media/dealers/astrid2/v2/pos3-iu.mp4?v=1','av1'),'/media/dealers/astrid2/v2-av1/pos3-iu.mp4?v=1');
  assert.equal(formatUrl('/media/dealers/astrid2/idle-v2/andas.mp4','hevc'),'/media/dealers/astrid2/idle-v2-hevc/andas.mp4');
  assert.equal(formatUrl('/media/dealers/astrid2/repliker/en/win_1.mp4','h264'),'/media/dealers/astrid2/repliker-h264/en/win_1.mp4');
  assert.equal(formatUrl('https://media.scoutgg.dev/media/dealers/astrid2/v2/pos1.mp4','av1'),'https://media.scoutgg.dev/media/dealers/astrid2/v2-av1/pos1.mp4');
  // Emil 10 Nov: Paow deals at the table's tempo too, from the same three formats
  assert.equal(formatUrl('/media/dealers/paow/v2/pos3.mp4','av1'),'/media/dealers/paow/v2-av1/pos3.mp4');
  assert.equal(formatUrl('/media/dealers/paow/repliker/sv/win_1.mp4','hevc'),'/media/dealers/paow/repliker-hevc/sv/win_1.mp4');
  assert.equal(formatUrl('/media/deal/pos3.mp4','av1'),'/media/deal/pos3.mp4');
  assert.equal(formatUrl('/media/dealers/astrid2/v2/vila.png','av1').includes('v2-av1'),true,'a still in the folder is in every format folder too');
  assert.equal(formatUrl('/media/dealers/astrid2/v2/pos3.mp4','orig'),'/media/dealers/astrid2/v2/pos3.mp4');
});

// 2077 4 Dec (Kevin: "paulina är på snabb läge även på normal"; Birger: a rest gesture of Paow's at 2.14x before the deal):
// at Normal (1x) her idles land at most 1.25x (Fast as before, 2.5x), the first card waits 2.4 s, and while someone sits at
// the table no gesture longer than 2.85 s starts (her 4.5 s ones only at an empty table); the page knows the table's tempo
test('Normal: idles land at most 1.25x, the first card waits 2.4 s, no gesture over 2.85 s while someone is seated', async () => {
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), st = readFileSync(new URL('../public/shared-table.js', import.meta.url), 'utf8'), srv = readFileSync(new URL('../server/shared-table.mjs', import.meta.url), 'utf8');
  assert.match(app, /const NORMAL_MAX_RATE = 1\.25, NORMAL_GESTURE_S = 2\.85;/);
  assert.match(app, /const hurryCap = \(\) => normalPace\(\) \? NORMAL_MAX_RATE : 2\.5;/);
  assert.match(app, /const normalPace = \(\) => Boolean\(dealer\.ready && gameTable && gameTable\.tempo === 1\);/);
  assert.match(app, /const r = Math\.min\(hurryCap\(\), need\);/, 'settleIdleBy');
  assert.match(app, /const cap = hurryCap\(\);\n  if \(left \/ cap > \.8\) return false;/, 'landIdle');
  assert.match(app, /longOut = normalPace\(\) && gameTable\.seated, pool = longOut \? all\.filter\(c => !\(c\.dur > NORMAL_GESTURE_S\)\) : all;\n  if \(!pool\.length\) return null;/);
  assert.doesNotMatch(app.replace(/\/\/[^\n]*/g, ''), /Math\.min\(2\.5, need\)|Math\.min\(2\.5, Math\.max\(1, out/, 'no 2.5x hurry left outside hurryCap');
  assert.match(st, /get tempo\(\)\{return state\?\.tempo\?\?state\?\.plan\?\.tempo\?\?1;\}/);
  assert.match(srv, /\?\(tempo===1\?NORMAL_LEAD_MS:1400\):0;/);
  assert.match(srv, /session:id,\.\.\.\(readyFor\(id\)\?\{tempo:tempoFor\(id\)\}:\{\}\),/);
  assert.match(srv, /export const NORMAL_LEAD_MS=2400;/);
  assert.ok(2.85 / 1.25 + .12 <= 2.4 + 1e-9, 'a 2.85 s gesture lands at 1.25x within the lead');
});

// Isak 4 Dec (FAIL hf64): the rule must hold through pickIdle's fallbacks too. Run on the page's own pickIdle: at Normal with
// someone seated, only a 4.46 s gesture down (no short one down) gives the short one (fetched; she waits at rest for it), never
// the long one, and with no short gesture in the pose at all none (null: she stays at rest); with a short one down, that one; at an empty table or at Fast the long one may play.
test('pickIdle at Normal with someone seated never starts a gesture over 2.85 s, also when only a long one is down', async () => {
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const src = app.slice(app.indexOf('function pickIdle('), app.indexOf('\n}\n', app.indexOf('function pickIdle(')) + 3);
  const LONG = { id: 'lugn4', url: '/l4.mp4', dur: 107 / 24, from: 'vila', to: 'vila' }, SHORT = { id: 'lugn1', url: '/l1.mp4', dur: 22 / 24, from: 'vila', to: 'vila' };
  const run = ({ tempo, seated, down, noShort = false }) => {
    const loads = [];
    const env = {
      manifest: { idle: noShort ? [LONG] : [LONG, SHORT] }, gameTable: { tempo, seated, quietMs: Infinity }, dealer: { ready: true, sharedChat: true },
      videoBuffer: { has: (u) => down.includes(u), load: (u) => { loads.push(u); return Promise.resolve(); } },
      bettingIdles: (idle) => idle, restingPool: (idle) => idle, pickWeighted: (list) => list[0],
      liveFlow: () => false, SHORT_IDLE_S: 1.7, NORMAL_GESTURE_S: 2.85, RECENT_WEIGHT: [0, .25, .5], recentIdles: [],
      lastIdle: '', idleSinceHead: Infinity, idlePose: 'vila',
    };
    env.normalPace = () => Boolean(env.dealer.ready && env.gameTable && env.gameTable.tempo === 1);
    const names = Object.keys(env);
    const pick = new Function(...names, `${src}; return pickIdle;`)(...names.map((k) => env[k]));
    return { c: pick('vila'), loads };
  };
  const onlyLong = run({ tempo: 1, seated: true, down: ['/l4.mp4'] });
  assert.equal(onlyLong.c?.id, 'lugn1', 'only the long one down: the short one (fetched, she waits on rest for it), never the long one');
  assert.ok(onlyLong.loads.includes('/l1.mp4'), 'the short one is fetched');
  assert.equal(run({ tempo: 1, seated: true, down: ['/l4.mp4'], noShort: true }).c, null, 'no short gesture at all in the pose: none (she stays at rest)');
  assert.equal(run({ tempo: 1, seated: true, down: ['/l4.mp4', '/l1.mp4'] }).c?.id, 'lugn1');
  assert.equal(run({ tempo: 1, seated: true, down: [] }).c?.id, 'lugn1', 'nothing down: the short one, fetched (never the long one)');
  assert.equal(run({ tempo: 1, seated: false, down: ['/l4.mp4'] }).c?.id, 'lugn4', 'an empty table: the long one may play');
  assert.equal(run({ tempo: 2, seated: true, down: ['/l4.mp4'] }).c?.id, 'lugn4', 'Fast: unchanged');
  assert.match(app, /const picked = [^\n]*&& !tooLongNow\(prepared\) \? prepared : pickIdle\(\);/, 'a long one prepared before someone sat down is not started');
  assert.match(app, /n = c \? idleItem\(c\) : null;/);
});
