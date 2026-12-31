import {catalogEventForStep,CATALOG_COMMIT} from '../public/runtime-event-links.js';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { command, gameView, newGame } from '../vendor/croupier/shoe-game.mjs';
import {createTransactions} from './transactions.mjs';
import {readOperations} from './operations.mjs';
import {readBackofficeWorkspace} from './bo-workspace.mjs';
import { createGameAudit } from './game-audit.mjs';
import { rulesFor, monotonic } from './jurisdiction-timing.mjs';
import { planDraws, outcomeSpeech, total } from '../public/game-events.js';
import {dealerLanguage,availableLanguages,speechForEvent,RETIRED_LINES} from '../public/dealer-language.js';
import {personalizedGreeting} from './dealer-responses-localized.mjs';
import {DEFAULT_LIMITS} from './studio-tables.mjs';
import {scheduleTalks,alignCall,LJUD_FORE,idleFrom,idleChain,takeOf,clearOf,priorityLine,PRIORITY_LINES} from './rorlig-lipsync.mjs';
import {waitClips,waitBoundary,phasePool} from '../public/idle-chain.js';

const emptyBets = () => Array.from({length:7},()=>({main:0,pp:0,tp:0}));
const sum = b => b.main+b.pp+b.tp;
const money = n => `$${n.toLocaleString('en-US')}`;
// The table's limits on every box: a main bet from min to max, side bets up to sideMax.
function checkLimits(bets,L) {
  for(const b of bets) {
    if(b.main>L.max)fail('max_bet',`Maximum ${money(L.max)} per bet`,{amount:money(L.max)});
    if(b.pp>L.sideMax||b.tp>L.sideMax)fail('side_max',`Side bets up to ${money(L.sideMax)}`,{amount:money(L.sideMax)});
    if(b.main>0&&b.main<L.min)fail('min_box',`Minimum ${money(L.min)} per box`,{amount:money(L.min)});
  }
}
// SV2-885 part 7: every message a player can see carries a fixed key (and its values) beside the English text;
// the page looks the key up in texter.js (srv_<key>), and shows the English when it does not know it.
export function fail(key,message,values){const e=new Error(message);e.key=key;if(values)e.values=values;throw e;}
export function sessionName(value='astrid') {
  if (typeof value!=='string' || !/^[a-zA-Z0-9_-]{1,40}$/.test(value)) fail('bad_link','Invalid table link');
  return value.toLowerCase();
}
// The audit room of an export (GET /api/internal/game-audit?room=): a table's session name, or roulette:<table> for the
// server-side roulette's chain (roulette-rounds.mjs, eCOGRA RO-031 export). Nothing else passes.
export function auditRoomName(value='astrid') {
  const m=typeof value==='string'&&/^roulette:([a-zA-Z0-9_-]{1,40})$/.exec(value);
  return m?`roulette:${m[1].toLowerCase()}`:sessionName(value);
}
export function cleanPlayerName(value) {
  const name=String(value??'').normalize('NFC').trim().replace(/\s+/g,' ');
  if (!/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} '.-]{0,17}$/u.test(name)) fail('bad_name','Enter a name using 1 to 18 letters or numbers');
  return name;
}
const keyFor=token=>createHash('sha256').update(token).digest('hex');

// limitsFor(room): the betting limits that room plays with (studio-tables.mjs); the default is the demo's original.
// languageFor(room): the dealer language a new room opens in (a studio table's choice); players can still change it.
// readyFor(room): a ready dealer's take lengths (meta.json frames) when the room is his studio table, else null.
// talk(room): {line(clip, language)} when the room's ready dealer can speak over his moving clips (rorlig-lipsync.mjs), else
// null; onPlan(room, plan, ready, {nya, omplanera, steg}) then hands the new lines to the lip-sync worker, and the lines still
// speaking when the new plan's cards come (their frames changed) for a new map; steg = the previous plan's steps + this one's.
// The talk track lives on the room (r.talk), so an answer or a line outlives the plan it started in.
const IDLE_SEAT_MS=90000;
// Kevin 24 Oct (full table): while someone waits for a place a player keeps at most this many boxes after a round
const MAX_BOXES_WHEN_WAITING=3,WAITING_MS=30000;
// A ready dealer's takes join (REDO to REDO): he reaches for the shoe once, deals the run of cards back to back
// and returns to rest after the last. Each card gets its own take length, not Astrid's filmed slot, and the
// step says which variant ('i' opens a run, 'u' closes it) so every viewer plays the same frames.
// tempo (Emil 28 Oct, a studio table's Slow 1 / Normal 1.5 / Fast 2 / Turbo 2.5): his deal takes play that much faster
// (the client's playbackRate = step.rate). A take's frames stay its own (clip.dur, card tracks, the lip-sync map count
// them in media time); only the wall-clock slot shrinks. Speech, idles and the waits for the other players do not.
// The takes of a dealer's wait for a player (Kevin 21-23 Oct, Emil 6 Nov; see sequence): announced = the idle takes the
// connected lip-sync worker can map (null/empty: all of his). → [{take, frames, vikt}], empty when he waits on his still.
export function waitTakesFor(ready,announced,tempo=1){
  const known=announced?.length?(ready?.idle??[]).filter(i=>announced.includes(i.take)):(ready?.idle??[]);
  // Emil 11 Nov (idle-v3): a head take never plays while the player decides, however short (huvud1 is 22 frames)
  const calm=known.filter(i=>i.calm&&!i.fas&&!i.head),decide=(ready?.idle??[]).filter(i=>i.fas==='decide');
  const pool=calm.length||decide.length?phasePool([...calm,...decide],'decide'):(ready?.idle??[]).filter(i=>i.take==='andas');
  const short=pool.filter(i=>i.frames<=26),waitPool=short.length?short:tempo===1?pool:[];
  return waitPool.map(({take,frames,vikt})=>({take,frames,vikt:vikt??1}));
}
// Emil 7 Nov ("Too many", then she stood as a still for 1.7 s, then the wait came up halfway into a clip): a recorded call
// said past the card into the wait for the next player runs over the wait's clips from the card's end, not on her still.
// The wait is then laid from a seed of the call and the take it follows, so the call's map is the same every time and its
// mouth is kept (lapp-lager.mjs) and warmed (lapp-forvarm.mjs) as before.
export const callWaitSeed=(tempo,take,line)=>`utrop:${tempo}:${take}:${line}`;
// The takes a talk at rest runs over (withIdle): the announced ones from VILA to VILA; Astrid's (calmTalk) none that turn
// her head or take a phase's pose (Emil 6 Nov).
export function restTakesFor(ready,announced){
  const a=(ready?.idle??[]).filter(i=>announced?.includes(i.take)&&!i.from&&!i.to);
  const still=ready?.calmTalk?a.filter(i=>!i.head&&!i.fas):[];
  return still.length?still:a;
}
/**
 * A call said into the wait: {talk, wait}. Over the wait's clips when the worker can map them. Else (Emil 7 Nov: the worker
 * on staging knows her calm idles but not her 1 s wait pieces, and she stood as a still for 1.7-2 s) over a chain of her
 * calm idles from the wait's start, seeded by the wait (the same map every time), and the wait then starts after it (rest:
 * a card asked for meanwhile starts at once).
 */
export function callOverWait(t,wait,announced,ready=null){
  const idle=waitClips(wait,t.kartaStart,t.endAt+600);
  if(idle.length&&idle.every(c=>announced?.includes(c.take)))return {talk:{...t,idle},wait};
  const own=ready?idleChain(restTakesFor(ready,announced),wait.from,t.endAt+600,wait.seed):[];
  return own.length?{talk:{...t,idle:own},wait:{...wait,from:own.at(-1).endAt,rest:true}}:{talk:t,wait};
}
/** Slack after a dealing take at a table's tempo (s): a late take plays through before the next card (SV2-878 A). */
export const TAKE_SLACK_S={fast:.24,quick:.16};
export function takeSlack(tempo=1){return tempo>=2?TAKE_SLACK_S.fast:tempo>1?TAKE_SLACK_S.quick:0;}
export function readyTimeline(steps,ready,tempo=1,r=null) {
  const dealing=s=>s?.clip&&(s.kind==='deal'||s.kind==='reveal');
  // Some takes start or end at REST instead of REDO (Paow's hole card ends at rest, her filmed turn goes rest to
  // rest): meta lists them, so a take after one reaches for the shoe again and none jumps between the two poses.
  const take=s=>s.track??s.seat,restEnd=s=>(ready.restEnd??[]).includes(take(s)),restStart=s=>(ready.restStart??[]).includes(take(s));
  const joined=(a,b)=>dealing(a)&&dealing(b)&&!restEnd(a)&&!restStart(b);
  // Kevin 20 Nov (Skorpion, meta.json holdShoe): he reaches for the shoe once a round and keeps his hand there until the
  // round is settled. A single card (a hit, the third card) is then just its take (1.6 s) instead of rest, shoe, card,
  // rest (4.9 s), and he walks back to rest once, with the round's last card. Other dealers (and r = null): unchanged.
  const hold=Boolean(ready.holdShoe&&r),settled=r?.round?.phase==='settled';
  const lastDeal=hold?steps.reduce((k,s,i)=>dealing(s)?i:k,-1):-1;
  let atShoe=hold&&Boolean(r.atShoe);
  let at=steps[0].startAt;
  steps.forEach((s,i)=>{
    const length=s.endAt-s.startAt;s.startAt=at;
    if(dealing(s)){
      if(hold){
        const back=settled&&i===lastDeal&&!restEnd(s);
        s.variant=(!atShoe&&!restStart(s)?'i':'')+(back?'u':'');
        atShoe=!(back||restEnd(s));
      }else s.variant=(joined(steps[i-1],s)||restStart(s)?'':'i')+(joined(s,steps[i+1])||restEnd(s)?'':'u');
      // Emil's rest takes (deal_pos<p>vila): a card that ends the run (a hit, the last card) lets go of the shoe on
      // film and lands at rest, instead of the REDO take plus the walk back. Its own card track is '<take>v'.
      const t=take(s),rest=s.variant.endsWith('u')&&ready.frames[t]?.[`-${s.variant.slice(0,-1)}v`];
      if(rest){s.variant=s.variant.slice(0,-1)+'v';s.track=`${t}v`;}
      const frames=ready.frames[t]?.[`-${s.variant}`];
      // SV2-878 A (Kevin 18 Nov, Betsson): at a table's tempo the slot was exactly frames/(24*tempo), so a take that came up
      // a little late could not end before the next one started and was cut mid-motion (measured 18 Nov: 3 of 5 takes at
      // Fast, 16-21 frames of the hand lost). Each take now gets slack after it (TAKE_SLACK_S): the take still plays at
      // the tempo (the client fits it to slot - slack), a late one plays through, and the next card starts after it.
      if(frames){const slack=takeSlack(tempo);s.endAt=at+frames/24/tempo*1000+slack*1000;s.clip={...s.clip,dur:frames/24};s.frames=frames;if(tempo!==1)s.rate=tempo;if(slack)s.slack=slack;}else s.endAt=at+length;
    }else if(s.kind==='peek'&&s.frames){s.endAt=at+s.frames/24/tempo*1000;if(tempo!==1)s.rate=tempo;}   // SV2-950: her check of the hole card, rest to rest, at the table's tempo
    else s.endAt=at+length;
    at=s.endAt+(s.clip&&!joined(s,steps[i+1])?80:0);
  });
  if(hold)r.atShoe=atShoe;
  return at;
}
// callsLate(room) (Emil 6 Nov, Astrid with the roulette's chat): {ms, events}: her talk may go first, but a call of these
// events (bust, blackjack) is said at most ms after its card, else not at all (rorlig-lipsync.mjs scheduleTalks); null:
// a call waits for the talk, however long (the other dealers, as before)
export function createSharedTable(filename,{manifest,now=Date.now,onWelcome=()=>{},betMs=20000,actionMs=15000,limitsFor=()=>DEFAULT_LIMITS,languageFor=()=>null,languagesFor=()=>null,readyFor=()=>null,talk=()=>null,onPlan=()=>{},winners=()=>null,tempoFor=()=>1,callsLate=()=>null,operator=()=>null,operatorFeature=()=>null,timingFor=()=>rulesFor(null),mono=null}={}) {
  mono??=now===Date.now?monotonic:now;   // an injected clock (tests, tools) is its own steady clock
  // timingFor(room): the table's jurisdiction rules (jurisdiction-timing.mjs, eCOGRA ON-042). minCycleStartMs: a deal never
  // starts sooner than that after the table's previous deal, also when everyone is ready (GR 2 s); minRoundMs: a round is
  // never settled sooner than that after its deal started (SE 3 s), on the wall clock and, in this process, the monotonic one
  const INSTANCE=randomUUID();
  // operator({game,room,player}) → null, or {code,message} when the operator has blocked this player or switched blackjack off
  // for this table (operator-controls.mjs, ON-032/ON-033): like the break, new bets stop and a dealt hand finishes
  const closedFor=(id,key)=>operator({game:'blackjack',room:id,player:key??null});
  // operatorFeature({feature,room}) → null, or {code,message} when the operator has switched a side bet or insurance off
  // for this table (ON-032): a side bet not yet in a dealt round is taken off at the deal, new ones and insurance are refused
  const SIDE_FEATURE={pp:'perfect-pairs',tp:'21+3'};
  const fieldOff=(id,field)=>SIDE_FEATURE[field]?operatorFeature({feature:SIDE_FEATURE[field],room:id}):null;
  const talkFor=talk;
  const db=new DatabaseSync(filename);db.exec('PRAGMA journal_mode=WAL;PRAGMA synchronous=NORMAL');   // WAL + NORMAL: a bet's COMMIT no longer waits on a full fsync (Kevin 22 Oct)
  db.exec(`CREATE TABLE IF NOT EXISTS shared_rooms (id TEXT PRIMARY KEY, state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS shared_players (room TEXT NOT NULL, token TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, balance REAL NOT NULL, seen REAL NOT NULL, last_return REAL, PRIMARY KEY(room,token));
    CREATE TABLE IF NOT EXISTS shared_settlements (room TEXT NOT NULL, round_id TEXT NOT NULL, player_id TEXT NOT NULL, receipt TEXT NOT NULL, PRIMARY KEY(room,round_id,player_id));
    CREATE INDEX IF NOT EXISTS shared_settlement_player ON shared_settlements(room,player_id);
    CREATE TABLE IF NOT EXISTS demo_breaks (token TEXT PRIMARY KEY, until_ms INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS shared_requests (room TEXT NOT NULL, token TEXT NOT NULL, id TEXT NOT NULL, input TEXT NOT NULL, PRIMARY KEY(room,token,id));`);
  const audit=createGameAudit(db,now),transactions=createTransactions(db,now),contexts=new WeakMap();
  const languages=availableLanguages(manifest);
  // Kevin 24 Nov ("no swedish on these dealers english and spanish"): a room whose dealer has table calls of his own (languagesFor: the live dealers' repliker/<lang>/, server/local-dealers.mjs lines) speaks exactly those languages, Spanish among them; every other room the game's own (dealerLanguage: Swedish and English) as before.
  const roomLanguages=id=>{const own=languagesFor(id);return own?.length?own:languages;};
  const spokenIn=(id,r)=>{const l=roomLanguages(id);return l.includes(r?.language)?r.language:l.includes('en')?'en':l[0];};
  const clipByEvent=(event,language)=>speechForEvent(manifest,event,language);
  // a line of a ready dealer's own (twentyone) has no clip of Astrid's: its first variant stands in until variantOf picks
  const ownLine=event=>({id:`${event}_1`,event,url:`/media/repliker/${event}_1.mp4`,text:'',dur:2});
  // Kevin 20 Oct: a ready dealer with moving idles (readyFor().idle, v2/idle1.mp4 …) keeps moving while he speaks at rest,
  // instead of freezing on his still: the talk carries the chain of idle takes every viewer and the worker's map follow
  // (rorlig-lipsync.mjs idleChain). Only when no card can come and cut it: between rounds, or once the round is settled
  // (his last take ends at rest and he talks about the result). Mid-round he waits in his pose as before (11 Oct).
  // Only the idle takes a connected lip-sync worker announced (talker.idle, rorlig-lipsync.mjs idleTakes) go into the
  // chain: with a worker that has the deals only (ko2) he rests on his still with the mouth on it, as before.
  // Kevin 23 Oct (dealerblackjack, mouth still): a line at rest that starts while an earlier line's chain is on screen (the
  // side-bet line, then the result) goes on with that chain: same start and seed, so the same clips (layChain only extends
  // it), instead of a chain of its own from its first frame. Viewers keep showing the first chain; the mouth was mapped on
  // the second, so not one patch landed. prior: the talks before it (the room's, and this plan's earlier lines).
  function withIdle(r,ready,t,steg,talker,prior=r.talk??[]) {
    // a talk's own chain: takes from VILA to VILA the worker announced (a take into or out of the clasped hands, dealers.js
    // from/to, never joins a chain laid at rest)
    const announced=(ready?.idle??[]).filter(i=>talker?.idle?.includes(i.take)&&!i.from&&!i.to);
    // Emil 6 Nov (calmTalk, Astrid): while she talks only takes that keep her head still, no turn or glance under her mouth
    const still=ready?.calmTalk?announced.filter(i=>!i.head&&!i.fas):[],takes=still.length?still:announced;
    if(!takes.length)return t;
    // Kevin 20 Oct: during a wait for a player the talk runs over the wait's own chain, the body every viewer shows anyway.
    // Kevin 23 Oct: not over a wait clip the worker has not announced (the new idles): the talk then rests on his still
    const w=(r.waits??[]).find(w=>w.from<t.endAt+600&&(!w.until||w.until>t.kartaStart));
    if(w){const idle=waitClips(w,t.kartaStart,t.endAt+600);if(idle.length&&idle.every(c=>talker.idle.includes(c.take)))return {...t,idle};
      // Emil 7 Nov (Astrid, calmTalk): a worker without her wait pieces left her on her still for a whole answer while a
      // player decided (4.6 s on staging). Her own chain of calm idles takes over from the wait's next clip boundary (the
      // wait ends there), and the wait goes on after it from its first clip (rest: a card asked for meanwhile starts at once)
      if(ready?.calmTalk&&!w.until){
        const at=waitBoundary(w,Math.max(w.from,t.kartaStart,now()+400)),own=idleChain(takes,at,t.endAt+600,t.id);
        if(own.length){const end=own.at(-1).endAt;w.until=at;r.waits=[...(r.waits??[]),{from:end,until:null,rest:true,seed:`${w.seed}:${Math.round(end)}`,takes:w.takes}];return {...t,idle:own};}
      }
      return t;}
    if(r.phase==='round'&&r.round?.phase!=='settled')return t;
    let from=idleFrom(steg,t,{restEnd:ready.restEnd??[]});
    if(from===null)return t;
    // Emil 7 Nov (calmTalk, Astrid): "Too many", then she stood as a still for 1.3 s (Fast, Turbo: the dealer's flip ends
    // before the round's result is said): mid-round no idle of the page's own may play, so her chain is all that moves her.
    // It starts where the cards end at rest instead of where she starts speaking, unless a line of hers is said then.
    if(ready?.calmTalk&&from>now()+500){
      const early=idleFrom(steg,{...t,kartaStart:now()+300},{restEnd:ready.restEnd??[]});
      if(early!==null&&early<from){
        const free=prior.filter(o=>o.id!==t.id&&o.kartaStart<from).reduce((m,o)=>Math.max(m,(o.idle?.at(-1)?.endAt??o.endAt)+100),early);
        if(free<from-300)from=free;
      }
    }
    const on=prior.find(o=>o.id!==t.id&&o.chain&&o.idle?.length&&o.kartaStart<t.kartaStart&&o.idle[0].startAt<=from&&o.idle.at(-1).endAt>from);
    const chain=on?on.chain:{from,seed:t.id};
    const idle=idleChain(takes,chain.from,t.endAt+600,chain.seed);
    return idle.length?{...t,idle,chain}:t;
  }
  function variantOf(r,clip,ready){
    const n=ready.variants[clip.event],last=r.lastVariant?.[clip.event];
    const pick=[...Array(n).keys()].map(i=>i+1).filter(i=>!RETIRED_LINES.has(`${clip.event}_${i}`)&&(n<2||i!==last));
    if(!pick.length)return clip;   // every variant retired: the event's active line (dealer-language.js activeLine)
    const k=pick[Math.floor(Math.random()*pick.length)];
    r.lastVariant={...(r.lastVariant??{}),[clip.event]:k};
    const id=`${clip.event}_${k}`;
    return{...clip,id,url:`/media/repliker/${id}.mp4`,dur:ready.durs?.[id]??clip.dur};
  }
  // players up on the round: what came back (main, side bets) over what they staked (main, doubles, side bets, insurance),
  // the same sums the settlement pays out
  function netWinners(id,r){
    return players(id).filter(p=>{const hands=r.round.hands.filter(h=>r.owners[h.box]===p.id);if(!hands.length)return false;
      return hands.reduce((n,h)=>n+h.result+h.sideReturn,0)>hands.reduce((n,h)=>n+h.stake+h.pp+h.tp+(h.insured||0),0);});
  }
  // a name the dealer can say: a guest's "Guest 826" is not one
  const spokenName=name=>{const s=String(name??'').replace(/[^\p{L}\p{N} .'-]/gu,'').trim().slice(0,24);return !s||/^guest\s*\d*$/i.test(s)?null:s;};
  const load=id=>{const row=db.prepare('SELECT state FROM shared_rooms WHERE id=?').get(id);const r=row?JSON.parse(row.state):{language:roomLanguages(id).includes(languageFor(id))?languageFor(id):undefined,game:newGame(),version:0,owners:Array(7).fill(null),bets:emptyBets(),history:{},ready:[],phase:'bets',deadline:null,actionDeadline:null,insurance:{},plan:null,round:null};contexts.set(r,{id,parent:null,engine:null});return r;};
  // Kevin 24 Oct, prod at 100 % CPU: tick loaded and saved every room 4 times a second (740 rooms, most of them old Table
  // Studio tables nobody sits at). A room saved with nothing that advance() acts on (no round, deadline, seat, bet, ready
  // or leaver) is quiet: tick skips it until something saves it again (every write goes through save)
  const quiet=new Set();
  const isQuiet=r=>r.phase==='bets'&&!r.deadline&&!(r.leaving?.length)&&!(r.ready?.length)&&!(r.owners??[]).some(Boolean)&&!(r.bets??[]).some(b=>b&&(b.main||b.pp||b.tp));
  const save=(id,r)=>{audit.sync(id,r.game);if(isQuiet(r))quiet.add(id);else quiet.delete(id);return db.prepare('INSERT INTO shared_rooms VALUES (?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state').run(id,JSON.stringify(r));};
  const players=id=>db.prepare('SELECT * FROM shared_players WHERE room=?').all(id);
  const pausedUntil=token=>db.prepare('SELECT until_ms FROM demo_breaks WHERE token=?').get(token)?.until_ms??0;
  const player=(id,token)=>db.prepare('SELECT * FROM shared_players WHERE room=? AND token=?').get(id,token);
  const amount=(id,p,delta,kind,roundId=null)=>{
    const before=db.prepare('SELECT id,name,balance FROM shared_players WHERE room=? AND id=?').get(id,p);
    db.prepare('UPDATE shared_players SET balance=ROUND(balance+?,2) WHERE room=? AND id=?').run(delta,id,p);
    const after=db.prepare('SELECT balance FROM shared_players WHERE room=? AND id=?').get(id,p).balance;
    transactions.record(id,before,roundId,kind,before.balance,after);
  };
  const owned=(r,p)=>r.owners.flatMap((owner,i)=>owner===p?[i]:[]);
  const move=(r,op,extra={})=>{
    const context=contexts.get(r),prior=r.game.shoe?.id,drawn=r.game.shoe?.dealt??1;
    audit.sync(context.id,r.game);
    const result=command(r.game,{op,version:r.game.version,requestId:randomUUID(),...extra},Number.MAX_SAFE_INTEGER).view;
    audit.sync(context.id,r.game);
    context.engine=audit.event(context.id,r.roundId,`engine.${op}`,{...extra,cause:context.parent?{eventId:context.parent,source:'player request'}:{source:'automatic table progression'},shoeId:r.game.shoe.id,version:r.game.version,draws:r.game.shoe.proof?.draws.filter(d=>d.position>(prior===r.game.shoe.id?drawn:1))??[],phase:result.round?.phase??'collected'},context.parent);
    return result;
  };
  function sequence(r,before,{opening=false,prefix=[]}={}) {
    // The dealer's turn opens on the hole-card flip with nothing before it. The other players learn of a plan on
    // their next poll (700 ms), so a 700 ms lead would start the flip before they have it and they would join it
    // halfway. Give that plan time for one more poll; a player's own move keeps the short lead.
    // Emil 14 Oct: a ready dealer with the new lines (variants, see readyFor) calls a blackjack or a 21 as it lands
    const calls=Boolean(readyFor(contexts.get(r).id)?.variants?.twentyone);
    const draws=planDraws(before,r.round,opening,{calls});
    // Emil 12 Oct: the next player may act once the last card has landed (turnAt below), while the dealer still brings her
    // hand back to rest and talks about the bust. A card asked for then starts when that take has ended, never cutting it.
    const roomId=contexts.get(r).id,ready=readyFor(roomId),talker=ready?talk(roomId):null,talks=[],tempo=ready?tempoFor(roomId):1;
    const clipFor=event=>clipByEvent(event,r.language)??(ready?.variants?.[event]?ownLine(event):null);
    // Emil 13 Oct: while the dealer speaks, a card asked for gives the lip-sync worker 1 s (not 0.7) to remake the mouth
    // over the new take; without speech the pace is as before
    const speaking=Boolean(talker)&&(r.talk??[]).some(t=>t.startAt<=now()&&t.endAt>now()+300);
    // Kevin 23 Oct: a dealer with the clasped-hands idles may be in that pose on any viewer's screen when the round starts
    // (each viewer's betting idles are his own): the first card comes 1.4 s after ready, time to unclasp (app.js unclaspFor)
    // Emil 6 Nov: Astrid's nine idles between rounds (dealers.js calmTalk): the gesture on screen gets the same time to land
    // on VILA (app.js settleIdleBy, at most 2.5x) instead of being cut by the first card
    const unclasp=opening&&((ready?.idle??[]).some(i=>i.from==='knappt')||ready?.calmTalk)?1400:0;
    // SV2-950: American rules: with an ace up she checks her hole card for blackjack once every insurance decision is
    // in, with a ten up right after it is dealt. A dealer with that take (meta.json kik = its frames) does it on film,
    // from rest to rest; a blackjack is then turned (the reveal below), else the round goes on. The others learn of the
    // plan on their next poll, as with the flip.
    const tenUp=['10','J','Q','K'].includes(r.round.dealer[0]?.r);
    const peek=Boolean(ready?.kik&&r.round.phase!=='insurance'&&(before?.phase==='insurance'||(opening&&tenUp)));
    const steps=[];let at=Math.max(now()+Math.max(unclasp,!prefix.length&&(draws[0]?.kind==='reveal'||(peek&&!opening)||(opening&&ready?.holdShoe))?1500:speaking?1000:700),r.plan?.endAt??0);
    // Kevin 20 Oct: a wait's idle chain is running: the next take starts on its next clip boundary (at most one short take
    // later), from VILA, so there is no jump in his face; the wait then ends there (until)
    const open=(r.waits??[]).find(w=>!w.until);
    if(open){at=waitBoundary(open,at);open.until=at;}
    const addClip=(clip,meta={})=>{if(!clip)return;
      // Emil 14 Oct: a ready dealer says one of his variants of a line, never the same one twice in a row (always the
      // first one sounded like a robot); a line only he has (twentyone) comes from his variants too
      if(ready?.variants?.[clip.event]&&(meta.kind??'speech')==='speech')clip=variantOf(r,clip,ready);
      // the caption is what this dealer says in that line, in the language he says it (Emil 14 Oct: it showed Astrid's English)
      if(ready?.texts&&(meta.kind??'speech')==='speech'){const lang=ready.texts[spokenIn(roomId,r)]?spokenIn(roomId,r):'en',said=ready.texts[lang]?.[clip.id];if(said)clip={...clip,text:said};}
      // Emil 12 Oct: a ready dealer with a warm lip-sync worker says the line WHILE he deals. It leaves the timeline and is
      // timed after readyTimeline (scheduleTalks); no line of his own in that language -> it stays a step as before.
      if(talker&&(meta.kind??'speech')==='speech'){const line=talker.line(clip,spokenIn(roomId,r));if(line){talks.push({after:steps.length,event:clip.event,clip:{id:clip.id,url:clip.url,text:clip.text},line:line.url,lang:line.lang,dur:line.dur});return;}}
      const duration=Math.max(.1,Number(clip.dur)||3)*1000;steps.push({...meta,kind:meta.kind??'speech',clip:{id:clip.id,event:clip.event,url:clip.url,dur:duration/1000,text:clip.text,sound:!['deal','reveal','hands','peek'].includes(meta.kind)},startAt:at,endAt:at+duration});at+=duration+80;};
    prefix.forEach(e=>addClip(clipFor(e)));
    // Before the first card a ready dealer shows both hands empty (Serhiy): his take goes rest to rest.
    const hands=ready?.hands;
    if(opening&&hands&&ready.dir)addClip({id:'hands',event:'hands',url:`${ready.dir}hands.mp4`,dur:hands/24},{kind:'hands'});
    let peeked=!peek;
    const addPeek=()=>{peeked=true;addClip({id:'deal_kik',event:'peek',url:'/media/deal/kik.mp4',dur:ready.kik/24},{kind:'peek',seat:'dealer',track:'kik',shoeDraw:r.round.holeDraw,frames:ready.kik});};
    for(const s of draws) {
      if(s.kind==='reveal'&&!peeked)addPeek();
      if(s.kind==='deal')addClip(manifest.deal.find(c=>c.id===s.clipId),{kind:'deal',seat:s.seat,track:s.track,shoeDraw:s.shoeDraw});
      else if(s.kind==='speech')addClip(clipFor(s.event));
      else {const flip=manifest.deal.find(c=>c.id==='deal_flip');if(flip)addClip(flip,{kind:'reveal',seat:'dealer',track:'flip',shoeDraw:r.round.holeDraw});else steps.push({kind:'reveal',startAt:at,endAt:at});}
    }
    if(!peeked)addPeek();
    // SV2-950: what her check gave, said once it has ended (a blackjack is said with the result). After the insurance
    // question: 'insurance loses' when someone at the table took it, else 'no blackjack'.
    if(peek&&r.round.dealer.length<2)addClip(clipFor(before?.phase==='insurance'&&r.round.hands.some(h=>h.insured>0)?'insuranceloses':'peekclear'));
    if(opening&&r.round.hands.some(h=>h.sideReturn>0))addClip(clipByEvent('sidebet',r.language));
    if(r.round.phase==='insurance')addClip(clipByEvent('insurance',r.language));
    // Emil 14 Oct: with calls the table's result congratulates only players who won money this round (net, over all
    // their boxes), by name when the dealer can say it live (winners hook), else the recorded "congratulations to the
    // winners". A player who won one box but lost more hears no congratulations; nobody up: no line.
    let cheer=null;
    if(r.round.phase==='settled'){
      const ev=outcomeSpeech(r.round);
      if(calls&&['win','blackjack','dealerbust'].includes(ev)){
        const up=netWinners(contexts.get(r).id,r),named=up.map(p=>spokenName(p.name)).filter(Boolean);
        const say=up.length&&named.length===up.length&&named.length<=4?winners(contexts.get(r).id):null;
        if(say)cheer={say,names:named};else if(up.length)addClip(clipFor('win'));
      }else addClip(clipFor(ev==='dealerblackjack'&&r.round.hands.some(h=>h.insured>0)&&clipFor('insurancepays')?'insurancepays':ev));   // SV2-950: and the insurance pays
    }
    if(r.round.phase==='decisions')steps.push({kind:'turn',seat:r.round.hands[r.round.active].box+1,startAt:at,endAt:at});
    for(const step of steps){step.catalogEventId=catalogEventForStep(step);step.catalogCommit=CATALOG_COMMIT;}
    if(ready&&steps.length)at=readyTimeline(steps,ready,tempo,r);
    // due: when a call was meant to start (its card landed), so a talk that pushes it later can tell how late it is (addTalk)
    // Emil 6 Nov: a call the table keeps the mouth of (callsLate's events) starts on its take's frame grid and rests on his
    // still after the take, no idle chain: the same map every time, so its mouth comes from the cache (rorlig-lipsync.mjs)
    const late=callsLate(roomId),spoken=[];
    // SV2-950: her check of the hole card is filmed silent. A talk already speaking when it would start (an answer, her
    // show) holds it, and the rest of the plan, until the talk has ended; no talk is laid over it.
    const pk=steps.findIndex(x=>x.kind==='peek'),liveTalk=(r.talk??[]).filter(t=>t.endAt>now());
    if(pk>=0){const p=steps[pk],hold=Math.max(0,...liveTalk.filter(t=>t.startAt<=p.startAt&&t.endAt+150>p.startAt).map(t=>t.endAt+150))-p.startAt;
      if(hold>0){for(const s of steps.slice(pk)){s.startAt+=hold;s.endAt+=hold;}at+=hold;}}
    const blocks=steps.filter(x=>x.kind==='peek').map(x=>[x.startAt,x.endAt]);
    // SV2-950 (Emil 25 Nov): the insurance question and what the check gave are always said, clearly: they go before an
    // answer or a line of her show that is queued and not yet speaking (it is moved after them, below)
    const priority=talks.some(t=>PRIORITY_LINES.includes(t.event)),speakingNow=liveTalk.filter(t=>t.startAt<=now()+300||priorityLine(t));
    const free=priority?Math.max(now()+1200,...speakingNow.map(t=>t.endAt+250)):Math.max(r.talkUntil??0,now()+1200);
    const laid=(talks.length?scheduleTalks(talks,steps,{free,end:at,late,blocks}):[]).map(s=>{const fixed=Boolean(late?.events.includes(s.event));return {fixed,s,t:fixed?alignCall(s,steps[s.after-1]):s};});
    // Kevin 20 Oct: the table waits for a player after this plan (hit or stand, insurance): from its end, back at VILA,
    // his idle takes run as a chain on the table clock (public/idle-chain.js waitClips) instead of him standing still,
    // the same for every viewer and the worker's map, until the next take. The wait before it stays until its take.
    // Only takes the connected worker announced (Kevin 21 Oct), the calm ones and the decide pose (waitTakesFor).
    const planId=randomUUID(),waitTakes=ready?waitTakesFor(ready,talker?.idle,tempo):[];
    const waiting=Boolean(r.round&&['decisions','insurance'].includes(r.round.phase)&&waitTakes.length&&!(ready?.holdShoe&&r.atShoe));   // Skorpion keeps his hand on the shoe (Kevin 20 Nov)
    // Emil 7 Nov (calmTalk, Astrid): a talk said past the plan's end runs over the wait's clips (callWaitSeed above); the
    // wait is known before the talks are laid
    const into=ready?.calmTalk&&waiting?laid.find(x=>x.fixed&&x.t.endAt+300>at):null;
    const wait=waiting?{from:at,until:null,seed:into?callWaitSeed(tempo,takeOf(steps[into.s.after-1])??'',into.t.line):planId,takes:waitTakes}:null;
    const kept=(r.waits??[]).filter(w=>w.until&&w.until>now()-2000);
    if(ready?.calmTalk)r.waits=[...kept,...(wait?[wait]:[])];
    for(const {fixed,t} of laid){
      const talk={id:randomUUID(),kind:'line',...t,due:t.startAt};
      if(fixed&&ready?.calmTalk&&wait&&!wait.until&&talk.endAt+300>wait.from){const o=callOverWait(talk,wait,talker?.idle,ready);Object.assign(wait,o.wait);spoken.push(o.talk);continue;}
      // Emil 7 Nov: a call that outlasts the round's last take (the last box busts, the dealer's flip ends first) went on on
      // her still, 0.5 s before the result's chain moved her: it gets that chain itself, from the take's end, seeded by the
      // call and the take (the same map each time the same plan is dealt), and the result's line goes on with it (withIdle)
      if(fixed&&ready?.calmTalk&&!waiting){
        const all=[...(r.plan?.steps??[]),...steps],from=idleFrom(all,talk,{restEnd:ready.restEnd??[]}),lastTake=[...steps].reverse().find(x=>takeOf(x));
        const takes=restTakesFor(ready,talker?.idle);
        if(from!==null&&from>talk.kartaStart&&from<talk.endAt&&takes.length&&lastTake){
          const seed=callWaitSeed(tempo,takeOf(lastTake),talk.line),idle=idleChain(takes,from,talk.endAt+600,seed);
          if(idle.length){spoken.push({...talk,idle,chain:{from,seed}});continue;}
        }
      }
      spoken.push(fixed?talk:withIdle(r,ready,talk,[...(r.plan?.steps??[]),...steps],talker,[...(r.talk??[]),...spoken]));
    }
    if(spoken.length)r.talkUntil=spoken.at(-1).endAt+250;
    const firstFrame=steps.find(x=>x.clip)?.startAt??Infinity;
    let live=(r.talk??[]).filter(t=>t.endAt>now());
    // SV2-950: a queued talk (not yet speaking, not itself a line with right of way) that now lies over her check or over
    // this plan's lines moves after them, as an answer moves recorded lines (addTalk); the worker gets its new map
    const moved=[];
    if(blocks.length||priority){
      const fixed=[...blocks,...spoken.map(t=>[t.startAt,t.endAt])];
      live=live.sort((a,b)=>a.startAt-b.startAt).map(x=>{
        if(x.startAt<=now()+300||priorityLine(x)){fixed.push([x.startAt,x.endAt]);return x;}
        const d=x.endAt-x.startAt,s=Math.round(clearOf(x.startAt,d,fixed));
        if(s===x.startAt){fixed.push([x.startAt,x.endAt]);return x;}
        const {idle:_,chain:__,...rest}=x,y=withIdle(r,ready,{...rest,startAt:s,endAt:s+d,kartaStart:s-LJUD_FORE*1000},[...(r.plan?.steps??[]),...steps],talker,[...spoken]);
        fixed.push([y.startAt,y.endAt]);moved.push(y);return y;
      });
      if(moved.length)r.talkUntil=Math.max(r.talkUntil??0,...moved.map(t=>t.endAt+250));
    }
    const omplanera=[...live.filter(t=>t.endAt+600>firstFrame&&!moved.includes(t)),...moved];
    r.talk=[...live,...spoken].sort((a,b)=>a.startAt-b.startAt);r.prevSteps=r.plan?.steps??[];
    // turnAt: when the table's next decision may be taken — the last card landed (~62 % into its take) when the plan hands
    // the turn on, else the plan's end
    const lastDeal=[...steps].reverse().find(x=>x.clip&&(x.kind==='deal'||x.kind==='reveal'));
    const handsOn=steps.some(x=>x.kind==='turn')&&ready&&lastDeal&&!steps.some(x=>(x.kind==='speech'||x.kind==='peek')&&x.startAt>lastDeal.startAt);
    const turnAt=handsOn?Math.round(lastDeal.startAt+.62*(lastDeal.endAt-lastDeal.startAt)):at;
    r.plan={id:planId,language:spokenIn(roomId,r),before,steps,startAt:now(),endAt:at,turnAt,...(tempo!==1?{tempo}:{})};
    // Kevin 21-23 Oct, Emil 28 Oct / 6 Nov: the wait's takes (waitTakesFor): the calm ones the worker announced and the
    // decide pose; at a table's tempo only short pieces (Astrid's 1 s takes), else he waits on his still
    // Emil 7 Nov: a talk said on her still past the plan's end (no chain: the worker cannot map a wait clip) held the wait
    // chain off until it ended (public/idle-chain.js restingTalk), and the chain then came up halfway into a clip. Her wait
    // then starts when that talk has ended, from its first clip; a card asked for before then starts at once (waitBoundary)
    const restUntil=ready?.calmTalk?Math.max(0,...r.talk.filter(t=>!t.idle?.length&&t.endAt>at).map(t=>Math.round(t.endAt+300))):0;
    if(!ready?.calmTalk)r.waits=[...kept,...(wait?[wait]:[])];
    const last=(r.waits??[]).find(w=>!w.until);   // (calmTalk: laid before the talks, maybe split by one of them, withIdle)
    if(last&&restUntil>last.from&&!spoken.some(t=>t.idle?.length&&t.idle.at(-1).endAt>at)){last.from=restUntil;last.rest=true;}   // never under a talk laid on this wait
    const context=contexts.get(r);audit.event(context.id,r.roundId,'presentation.plan',{planId:r.plan.id,language:r.plan.language,steps,status:'scheduled; not a playback acknowledgement'},context.engine);
    r.actionDeadline=at+actionMs;
    r.version++;
    // talks, waits (Kevin 23 Nov): the room's talk track and waits as the pages get them now. A line's mouth is mapped on the
    // body the pages show (public/idle-chain.js bodyClipAt), and a plan can change that body under any line still to be heard
    if(spoken.length||live.length)onPlan(roomId,r.plan,ready,{nya:spoken,omplanera,steg:[...r.prevSteps,...steps],talks:r.talk,waits:r.waits??[]});
    // the names are said once the last card has landed (the hook voices them and adds them to the talk track itself)
    if(cheer){const last=[...steps].reverse().find(x=>x.clip&&(x.kind==='deal'||x.kind==='reveal'));cheer.say(cheer.names,spokenIn(roomId,r),last?Math.round(last.startAt+.62*(last.endAt-last.startAt)):at);}
  }
  // ON-042 (SE): has the round lasted its minimum? The wall clock, and in this process also the monotonic clock
  function tooShort(id,r,time){
    const min=timingFor(id).minRoundMs;if(!min||r.startedAt==null)return false;
    const wall=time-r.startedAt,steady=r.startedIn===INSTANCE?mono()-r.startedMono:wall;
    return Math.min(wall,steady)<min;
  }
  function start(id,r) {
    if(r.phase!=='bets'||!r.bets.some(b=>b.main))fail('place_bets','Place your bets please');
    for(const p of players(id))if(owned(r,p.id).reduce((n,i)=>n+sum(r.bets[i]),0)>p.balance)fail('insufficient','Insufficient demo balance');
    // ON-042 (GR): too soon after the previous deal: the deal waits for its earliest time (advance() starts it then)
    const T=timingFor(id),earliest=(r.lastStartAt??-Infinity)+T.minCycleStartMs;
    if(T.minCycleStartMs&&now()<earliest){r.deadline=earliest;return false;}
    // ON-032: a side bet the operator switched off after it was placed is taken off now, before anything is staked (after the
    // ON-042 wait, so a deal that waits keeps them until it really starts, and the round.started event lists them)
    const featureOff=[];for(let i=0;i<r.bets.length;i++)for(const f of ['pp','tp'])if(r.bets[i][f]&&fieldOff(id,f)){featureOff.push({box:i,field:f,amount:r.bets[i][f]});r.bets[i][f]=0;}
    r.roundId=randomUUID();r.lastStartAt=r.startedAt=now();r.startedMono=mono();r.startedIn=INSTANCE;
    const rules=T.codes.length?{jurisdiction:T.codes,minCycleStartMs:T.minCycleStartMs,minRoundMs:T.minRoundMs}:{};
    audit.event(id,r.roundId,'round.started',{owners:[...r.owners],bets:structuredClone(r.bets),triggerEvent:contexts.get(r).parent,...rules,...(featureOff.length?{featureOff}:{})});
    // SV2-904: each player whose side bet was taken off is told so, in this round's view (not staked, nothing to return)
    r.featureNotice={};for(const x of featureOff){const owner=r.owners[x.box];if(!owner)continue;const n=(r.featureNotice[owner]??={roundId:r.roundId,items:[]});n.items.push(x);}
    for(const n of Object.values(r.featureNotice)){const names=[...new Set(n.items.map(x=>({pp:'Perfect Pairs',tp:'21+3'})[x.field]))],amt=n.items.reduce((a,x)=>a+x.amount,0);n.key=names.length>1?'side_off_two':'side_off_one';n.values=names.length>1?{a:names[0],b:names[1],amount:amt}:{feature:names[0],amount:amt};}
    for(const n of Object.values(r.featureNotice))n.message=`${[...new Set(n.items.map(x=>({pp:'Perfect Pairs',tp:'21+3'})[x.field]))].join(' and ')} ${n.items.length>1?'are':'is'} switched off by the operator: your side bet of ${n.items.reduce((a,x)=>a+x.amount,0)} was not placed.`;
    const L=limitsFor(id);checkLimits(r.bets,L);
    r.round=move(r,'start',{bets:r.bets,limits:{min:L.min,max:L.max,sideMax:L.sideMax}}).round;
    r.lastBets??={};for(const p of players(id)){const mine=Object.fromEntries(owned(r,p.id).filter(i=>r.bets[i].main).map(i=>[i,{...r.bets[i]}]));if(Object.keys(mine).length)r.lastBets[p.id]=mine;}
    for(const p of players(id)){const stake=owned(r,p.id).reduce((n,i)=>n+sum(r.bets[i]),0);if(stake)amount(id,p.id,-stake,'stake',r.roundId);}
    r.phase='round';r.deadline=null;r.insurance={};r.history={};r.ready=[];
    sequence(r,null,{opening:true,prefix:['goodluck']});
  }
  function insurance(id,r) {
    const pending=new Set(r.round.hands.map(h=>r.owners[h.box]));
    if([...pending].some(p=>!Object.hasOwn(r.insurance,p)))return;
    const before=structuredClone(r.round),takeBoxes=[];
    for(const h of r.round.hands)if(r.insurance[r.owners[h.box]])takeBoxes.push(h.box);
    r.round=move(r,'insurance',{takeBoxes}).round;
    for(const h of before.hands)if(takeBoxes.includes(h.box))amount(id,r.owners[h.box],-h.stake/2,'insurance',r.roundId);
    sequence(r,before);
  }
  function action(id,r,act) {
    const before=structuredClone(r.round),stake=r.round.hands[r.round.active].stake;
    r.round=move(r,'act',{action:act}).round;
    if(['double','split'].includes(act))amount(id,r.owners[before.hands[before.active].box],-stake,act,r.roundId);
    sequence(r,before,{prefix:act==='double'?['double']:[]});
  }
  function resetRound(r) {
    for(const [pid,keep] of Object.entries(r.boxesAfterRound??{}))for(const i of owned(r,pid))if(!keep.includes(i))r.owners[i]=null;
    r.boxesAfterRound={};
    // Kevin 24 Oct, "Table is full": (a) a box without a bet in the round that just ended is released (one taken during
    // the round stays); (b) while someone waits for a place (a viewer without a box at a full table, within WAITING_MS) a
    // player keeps at most MAX_BOXES_WHEN_WAITING boxes, the ones he played first. Nothing is taken from a round in play.
    if(r.round){const played=new Set(r.round.hands.map(h=>h.box));
      for(let i=0;i<7;i++)if(r.owners[i]&&!played.has(i)&&!(r.chosenInRound??[]).includes(i))r.owners[i]=null;
      if(Object.values(r.waiting??{}).some(t=>now()-t<WAITING_MS))for(const pid of new Set(r.owners.filter(Boolean))){
        const mine=owned(r,pid).sort((a,b)=>played.has(b)-played.has(a)||a-b);
        for(const i of mine.slice(MAX_BOXES_WHEN_WAITING))r.owners[i]=null;
      }}
    r.waiting={};r.chosenInRound=[];
    r.phase='bets';r.round=null;r.plan=null;r.waits=[];r.bets=emptyBets();r.ready=[];r.history={};r.deadline=null;r.insurance={};r.leaving=[];r.actionDeadline=null;
  }
  function releaseSeats(r,playerId) {
    for(const i of owned(r,playerId)){r.owners[i]=null;r.bets[i]={main:0,pp:0,tp:0};}
    r.ready=r.ready.filter(x=>x!==playerId);delete r.history[playerId];
    r.leaving=(r.leaving??[]).filter(x=>x!==playerId);r.version++;
    if(r.phase==='settled'&&!r.owners.some(Boolean))resetRound(r);
    if(r.phase==='bets'&&!r.bets.some(b=>b.main))r.deadline=null;
  }
  function advance(id,r) {
    const time=now();r.leaving??=[];
    // Kevin 24 Oct: "Table is full bugg a player is finished but reserverad all the table". Between rounds a player gone
    // 60 s (no page asking) gives up his boxes (a round still lets him go after 120 s, standing his hands); one whose page
    // is still open but who has neither bet nor acted for 90 s while the table bets gives them up too
    for(const p of players(id))if(time-p.seen>(r.phase==='round'?120000:60000)&&owned(r,p.id).length){
      if(r.phase==='round'){if(!r.leaving.includes(p.id)){r.leaving.push(p.id);r.version++;}}
      else releaseSeats(r,p.id);
    }
    // QA 27 Nov (a visitor seated after a round whose player had gone stood at "Round complete" for good on a phone: the
    // round moved on only when nobody was seated or a seated player pressed Next round): a finished round whose own players
    // are all gone (no page asking for 15 s) moves on by itself once someone who did not play in it is seated and there.
    // Nobody loses a box: the boxes played and the ones taken after the round stay (resetRound, chosenInRound).
    if(r.phase==='settled'&&r.round){
      const late=new Set(r.chosenInRound??[]),here=new Set(players(id).filter(p=>time-p.seen<15000).map(p=>p.id));
      const played=new Set(r.round.hands.map(h=>h.box).filter(b=>r.owners[b]&&!late.has(b)).map(b=>r.owners[b]));
      const newcomers=r.owners.filter((o,i)=>o&&late.has(i));
      if(newcomers.some(o=>here.has(o))&&![...played].some(o=>here.has(o))){resetRound(r);r.version++;}
    }
    if(r.phase==='bets'){r.lastAct??={};for(const pid of new Set(r.owners.filter(Boolean))){
      if(owned(r,pid).some(i=>r.bets[i]?.main))continue;
      r.lastAct[pid]??=time;if(time-r.lastAct[pid]>IDLE_SEAT_MS)releaseSeats(r,pid);
    }}
    if(r.phase==='bets')for(const p of players(id))if(pausedUntil(p.token)>time||closedFor(id,p.token)){
      for(const i of owned(r,p.id))r.bets[i]={main:0,pp:0,tp:0};
      r.ready=r.ready.filter(x=>x!==p.id);delete r.history[p.id];
    }
    if(r.phase==='bets'&&!r.bets.some(b=>b.main))r.deadline=null;
    if(r.phase==='bets'&&r.deadline&&time>=r.deadline)start(id,r);
    if(r.phase==='round'&&time>=r.plan.endAt) {
      if(r.round.phase==='settled'&&tooShort(id,r,time)){}   // ON-042 (SE): the settlement waits for the round's minimum
      else if(r.round.phase==='settled') {
        for(const p of players(id)) {
          const hands=r.round.hands.filter(h=>r.owners[h.box]===p.id);
          if(!hands.length)continue;
          const returned=hands.reduce((n,h)=>n+h.result+h.sideReturn,0);
          const staked=hands.reduce((n,h)=>n+h.stake+h.pp+h.tp+(h.insured||0),0);
          const receipt={roundId:r.roundId??r.plan.id,settledAt:time,returned,staked,net:returned-staked,hands};
          db.prepare('INSERT INTO shared_settlements VALUES (?,?,?,?)').run(id,receipt.roundId,p.id,JSON.stringify(receipt));
          audit.event(id,r.roundId,'wallet.settlement',{playerId:p.id,name:p.name,...receipt});
          amount(id,p.id,returned,'payout',receipt.roundId);db.prepare('UPDATE shared_players SET last_return=? WHERE room=? AND id=?').run(returned,id,p.id);
        }
        move(r,'collect');r.phase='settled';r.version++;r.actionDeadline=null;
      } else if(r.round.phase==='insurance') {
        let changed=false;
        for(const owner of r.owners)if(owner&&!Object.hasOwn(r.insurance,owner)&&(time>=r.actionDeadline||r.leaving.includes(owner))){r.insurance[owner]=false;changed=true;}
        if(changed)insurance(id,r);
      } else if(time>=r.actionDeadline||r.leaving.includes(r.owners[r.round.hands[r.round.active]?.box]))action(id,r,'stand');
    }
    if(r.phase!=='round')for(const playerId of [...r.leaving])releaseSeats(r,playerId);
  }
  function view(id,r,token) {
    const L=limitsFor(id);
    const all=players(id),me=all.find(p=>p.token===token);
    const roster=all.filter(p=>owned(r,p.id).length).map(p=>({id:p.id,name:p.name,seats:owned(r,p.id),online:now()-p.seen<15000,ready:r.ready.includes(p.id)}));
    const insuranceDue=r.phase==='round'&&r.round?.phase==='insurance'&&me&&r.round.hands.some(h=>r.owners[h.box]===me.id)&&!Object.hasOwn(r.insurance,me.id);
    return {limits:{name:L.name,tableName:L.tableName??null,min:L.min,max:L.max,sideMax:L.sideMax,chips:L.chips,refill:L.balance},session:id,language:spokenIn(id,r),availableLanguages:roomLanguages(id),pausedUntil:pausedUntil(token),featureNotice:me&&r.featureNotice?.[me.id]?.roundId===r.roundId&&r.phase!=='bets'?{key:r.featureNotice[me.id].key,values:r.featureNotice[me.id].values,message:r.featureNotice[me.id].message,items:r.featureNotice[me.id].items}:null,operator:closedFor(id,token),roundId:r.roundId??null,actionMs,version:r.version,serverNow:now(),demo:true,phase:r.phase,players:roster,owners:r.owners,bets:r.bets,round:r.round,shoe:gameView(r.game).shoe,plan:r.plan,waits:(r.waits??[]).filter(w=>!w.until||w.until>now()-2000),talk:(r.talk??[]).filter(t=>t.endAt>now()-2000),deadline:r.deadline,actionDeadline:r.actionDeadline,insuranceDue:Boolean(insuranceDue),insuranceTaken:r.phase==='round'&&r.round?.phase==='insurance'?[...new Set(r.round.hands.filter(h=>r.insurance[r.owners[h.box]]===true).map(h=>h.box))]:[],me:me?{id:me.id,name:me.name,leaving:(r.leaving??[]).includes(me.id),balance:me.balance,seats:owned(r,me.id),boxesAfterRound:r.boxesAfterRound?.[me.id]??null,repeatable:Object.keys(r.lastBets?.[me.id]??{}).some(i=>owned(r,me.id).includes(Number(i))),lastReturn:me.last_return,lastSettlement:JSON.parse(db.prepare('SELECT receipt FROM shared_settlements WHERE room=? AND player_id=? ORDER BY rowid DESC LIMIT 1').get(id,me.id)?.receipt??'null')}:null};
  }
  function readGameState(room='astrid',token=null,displayName=null) {
    const id=sessionName(room),row=db.prepare('SELECT state FROM shared_rooms WHERE id=?').get(id);
    if(!row)return null;
    const r=JSON.parse(row.state);
    const cleanName=String(displayName??'').normalize('NFC').trim().replace(/\s+/g,' ').slice(0,18);
    const me=(token?player(id,keyFor(token)):null)??(cleanName?db.prepare('SELECT * FROM shared_players WHERE room=? AND name=? COLLATE NOCASE').get(id,cleanName):null);
    const dealing=Boolean(r.plan&&r.plan.endAt>now());
    const current=dealing?r.plan.before:r.round;
    const boxes=me?r.owners.flatMap((owner,i)=>owner===me.id?[i]:[]):[];
    const hands=(current?.hands??[]).filter(hand=>boxes.includes(hand.box)).map(hand=>({
      box:7-hand.box,   // shown box number, first base = 1 (public/box-label.js)
      cards:hand.cards.map(card=>String(card.r)),
      total:total(hand.cards),
    }));
    const phase=dealing?'dealing':current?.phase??(r.phase==='bets'?'betting':r.phase);
    const settled=!dealing&&phase==='settled';
    const dealerCards=(settled?current?.dealer??[]:(current?.dealer??[]).slice(0,1)).map(card=>String(card.r));
    const activeHand=phase==='decisions'?current?.hands?.[current.active]:null;
    return Object.freeze({
      phase,
      playerName:me?.name??null,
      boxes:boxes.map(box=>7-box),
      hands,
      dealerCards,
      dealerTotal:settled?total(current.dealer):null,
      activeBox:activeHand?7-activeHand.box:null,
      roundId:r.roundId??null,
    });
  }
  function run(token,input) {
    const id=sessionName(input.session),key=keyFor(token);let welcome;
    db.exec('BEGIN IMMEDIATE');
    try {
      const r=load(id);command(r.game,{op:'state'},0);
      let p=player(id,key);
      if(p)db.prepare('UPDATE shared_players SET seen=? WHERE room=? AND token=?').run(now(),id,key);
      advance(id,r);
      const op=input.op??'state';
      if(op!=='state') {
        if(typeof input.requestId!=='string'||!input.requestId||input.requestId.length>100)fail('request_id','Request ID required');
        const previous=db.prepare('SELECT input FROM shared_requests WHERE room=? AND token=? AND id=?').get(id,key,input.requestId);
        if(previous){if(previous.input!==JSON.stringify(input))fail('request_reused','Request ID reused with different input');}
        else {
          const context=contexts.get(r);context.parent=audit.event(id,r.phase==='bets'?null:r.roundId,'player.'+op,{playerId:p?.id??null,name:p?.name??null,requestId:input.requestId,action:input.action??null,seat:input.seat??null,field:input.field??null,chip:input.chip??null,take:input.take??null});
          // Betting on separate owned boxes commutes. Only a hand decision needs
          // the exact snapshot; otherwise one guest could block another's chip.
          if(op==='act'&&input.version!==r.version)fail('table_changed','Table changed. Please try again');
          const paused=pausedUntil(key)>now();
          if(paused&&(['join','refill','bet','undo','doubleBets','allSeats','repeat','ready'].includes(op)||(op==='act'&&input.action!=='stand')||(op==='insurance'&&input.take)))fail('break_active','Your demo break is active for 24 hours');
          // operator block or blackjack off (ON-032/ON-033): no new bets and no new money in the hand; a dealt hand plays on
          const closed=closedFor(id,key);
          if(closed&&(['join','refill','bet','undo','doubleBets','allSeats','repeat','ready'].includes(op)||(op==='act'&&['double','split'].includes(input.action))||(op==='insurance'&&input.take)))fail(closed.key??closed.code,closed.message,closed.values);
          if(op==='insurance'&&input.take){const off=operatorFeature({feature:'insurance',room:id});if(off)fail(off.key??off.code,off.message,off.values);}
          if(op==='pause'){
            db.prepare('INSERT INTO demo_breaks VALUES (?,?) ON CONFLICT(token) DO UPDATE SET until_ms=MAX(until_ms,excluded.until_ms)').run(key,now()+86400000);
            for(const {id:other} of db.prepare('SELECT id FROM shared_rooms').all()){
              const room=other===id?r:load(other);advance(other,room);save(other,room);
            }
          } else if(op==='join') {
            if(p&&(r.leaving??[]).includes(p.id))fail('leaving','Your current hand is finishing before you leave');
            const name=cleanPlayerName(input.name),seats=input.seats;
            if(!Array.isArray(seats)||!seats.length||seats.length>7||new Set(seats).size!==seats.length||seats.some(i=>!Number.isInteger(i)||i<0||i>6))fail('choose_boxes','Choose one or more boxes');
            if(seats.some(i=>r.owners[i]&&r.owners[i]!==p?.id))fail('box_taken','That box was just taken. Choose another');
            if(players(id).some(x=>x.id!==p?.id&&owned(r,x.id).length&&x.name.toLowerCase()===name.toLowerCase()))fail('name_taken','That name is already at this table');
            if(!p) {
              const previousWallet=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='demo_tables'").get();
              // A studio table opens with its preset's balance; only the original demo room carries a solo-wallet balance over.
              const L=limitsFor(id),balance=previousWallet&&!L.preset?db.prepare('SELECT balance FROM demo_tables WHERE session=?').get(key)?.balance??L.balance:L.balance;
              const uid=randomUUID();db.prepare('INSERT INTO shared_players VALUES (?,?,?,?,?,?,NULL)').run(id,key,uid,name,balance,now());p=player(id,key);transactions.record(id,p,null,'opening_credit',0,balance);welcome={session:id,name,text:personalizedGreeting(name,'en')};
            } else db.prepare('UPDATE shared_players SET name=? WHERE room=? AND token=?').run(name,id,key);
            // feedback #7: mid-round, a box that still holds a hand is released after the round, never refused
            const inPlay=new Set(r.phase==='bets'?[]:(r.round?.hands??[]).map(h=>h.box));
            const later=[];
            for(const i of owned(r,p.id))if(!seats.includes(i)){if(inPlay.has(i)){later.push(i);continue;}if(sum(r.bets[i]))fail('clear_before_boxes','Clear your bets before changing boxes');r.owners[i]=null;}
            r.boxesAfterRound??={};if(later.length)r.boxesAfterRound[p.id]=[...seats].sort();else delete r.boxesAfterRound[p.id];
            for(const i of seats)r.owners[i]=p.id;
            if(r.phase!=='bets')r.chosenInRound=[...new Set([...(r.chosenInRound??[]),...seats])];   // kept after the round (resetRound)
          } else {
            if(!p||!owned(r,p.id).length)fail('boxes_name_first','Choose your boxes and enter your name first');
            if(r.leaving.includes(p.id)&&op!=='leave')fail('leaving','Your current hand is finishing before you leave');
            // decisions open once the last card has landed (plan.turnAt); the next round waits for the whole plan
            const own=owned(r,p.id),busy=r.plan&&now()<r.plan.endAt,turnBusy=r.plan&&now()<(r.plan.turnAt??r.plan.endAt);
            if(op==='language') {
              if(!roomLanguages(id).includes(input.language))fail('bad_language','Choose an available dealer language');
              if(r.phase!=='bets'||r.bets.some(b=>sum(b)>0))fail('language_before_bets','Change dealer language before placing bets');
              r.language=input.language;
              audit.event(id,null,'presentation.language',{language:r.language,playerId:p.id},context.parent);
            }
            else if(op==='refill')amount(id,p.id,limitsFor(id).balance,'demo_refill');
            else if(op==='leave') {
              if(r.phase==='round'){if(!r.leaving.includes(p.id))r.leaving.push(p.id);advance(id,r);}
              else releaseSeats(r,p.id);
            } else if(['bet','undo','clear','doubleBets','allSeats','repeat'].includes(op)) {
              if(r.phase!=='bets')fail('betting_closed','Betting is closed');
              if(r.ready.includes(p.id))fail('already_ready','You are ready for this round');
              const prior=structuredClone(r.bets),next=structuredClone(r.bets);
              if(op==='bet') {
                // CH: a seated player opens a free box by putting a main bet on it, as at a real table
                if(own.length&&!own.includes(input.seat)&&input.field==='main'&&Number.isInteger(input.seat)&&input.seat>=0&&input.seat<7&&!r.owners[input.seat]){r.owners[input.seat]=p.id;own.push(input.seat);}
                if(!own.includes(input.seat)||!['main','pp','tp'].includes(input.field))fail('choose_own_box','Choose one of your boxes');
                {const off=fieldOff(id,input.field);if(off)fail(off.key??off.code,off.message,off.values);}
                if(!limitsFor(id).chips.includes(input.chip))fail('bad_chip','Choose a chip from this table');
                if(input.field!=='main'&&!next[input.seat].main)fail('place_bets','Place your bets please');
                next[input.seat][input.field]+=input.chip;
              } else if(op==='repeat') {
                // Repeat bet: last round's stakes back on the boxes this player still owns
                const last=Object.entries(r.lastBets?.[p.id]??{}).filter(([i])=>own.includes(Number(i)));
                if(!last.length)fail('no_repeat','No previous bet to repeat');
                for(const [i,b] of last)next[i]={...b};
              } else if(op==='undo') {
                const old=r.history[p.id]?.pop();if(old)for(const i of own)next[i]=old[i];
              } else for(const i of own)for(const f of ['main','pp','tp']) {
                if(op==='clear')next[i][f]=0;
                if(op==='doubleBets')next[i][f]*=2;
                if(op==='allSeats'&&f==='main'){if(!limitsFor(id).chips.includes(input.chip))fail('bad_chip','Choose a chip from this table');next[i].main+=input.chip;}
              }
              for(const i of own)for(const f of ['pp','tp'])if(next[i][f]>prior[i][f]&&fieldOff(id,f))next[i][f]=prior[i][f];   // ON-032: a switched-off side bet does not grow (repeat, double)
              checkLimits(next,limitsFor(id));
              if(own.reduce((n,i)=>n+sum(next[i]),0)>p.balance)fail('insufficient','Insufficient demo balance');
              if(op!=='undo'){(r.history[p.id]??=[]).push(prior);r.history[p.id]=r.history[p.id].slice(-100);}
              r.bets=next;if(!r.deadline&&next.some(b=>b.main))r.deadline=now()+betMs;
              if(!next.some(b=>b.main))r.deadline=null;
            } else if(op==='ready') {
              if(r.phase!=='bets'||!own.some(i=>r.bets[i].main))fail('place_bets','Place your bets please');
              if(!r.ready.includes(p.id))r.ready.push(p.id);
              const seated=players(id).filter(x=>owned(r,x.id).length&&now()-x.seen<15000);
              if(seated.every(x=>r.ready.includes(x.id)))start(id,r);
            } else if(op==='act') {
              if(turnBusy||r.phase!=='round'||r.round.phase!=='decisions')fail('wait_turn','Wait for your turn');
              const h=r.round.hands[r.round.active];if(r.owners[h.box]!==p.id)fail('other_turn','It is another player’s turn');
              if(['double','split'].includes(input.action)&&h.stake>p.balance)fail('insufficient','Insufficient demo balance');
              action(id,r,input.action);
            } else if(op==='insurance') {
              if(turnBusy||r.phase!=='round'||r.round.phase!=='insurance'||typeof input.take!=='boolean'||Object.hasOwn(r.insurance,p.id)||!r.round.hands.some(h=>own.includes(h.box)))fail('no_insurance','Insurance is not available');
              const cost=r.round.hands.filter(h=>own.includes(h.box)).reduce((n,h)=>n+h.stake/2,0);
              if(input.take&&cost>p.balance)fail('insufficient','Insufficient demo balance');
              r.insurance[p.id]=input.take;insurance(id,r);
            } else if(op==='next') {
              if(r.phase!=='settled'||busy)fail('round_in_progress','The round is still in progress');
              resetRound(r);
            } else fail('unknown_command','Unknown table command');
          }
          r.version++;db.prepare('INSERT INTO shared_requests VALUES (?,?,?,?)').run(id,key,input.requestId,JSON.stringify(input));
        }
      }
      if(op!=='state'){const me=player(id,key);if(me){r.lastAct??={};r.lastAct[me.id]=now();}}   // idle seats: advance()
      else{const me=player(id,key);if(!(me&&owned(r,me.id).length)&&r.owners.every(Boolean))(r.waiting??={})[key.slice(0,16)]=now();}   // waits for a place (resetRound)
      save(id,r);const snapshot=view(id,r,key);db.exec('COMMIT');
      if(welcome)Promise.resolve().then(()=>onWelcome(welcome)).catch(()=>{});
      return snapshot;
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function tick(){for(const {id} of db.prepare('SELECT id FROM shared_rooms').all()){if(quiet.has(id))continue;
    db.exec('BEGIN IMMEDIATE');try{const r=load(id);advance(id,r);save(id,r);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');}
  }}
  // snapshot: a visitor without a guest cookie (not seated yet) sees the table as a guest.
  /**
   * An answer spoken over whatever the dealer shows (rorlig-lipsync.mjs), at once, on the table clock (Emil 12 Oct: she
   * answers mid-deal, not after the last card). Only a line already speaking goes first; a recorded line still to come
   * moves after the answer (a late good luck is dropped). → {talk, moved (lines with a new time), steg, ready}.
   */
  // an answer starts this long after it is made: Dragan's first lip-synced patch takes 1.15–1.3 s (staging 13 Oct)
  const ANSWER_LEAD=1600;
  function addTalk(session,input) {
    const id=sessionName(session);
    db.exec('BEGIN IMMEDIATE');
    try{
      const r=load(id),t=now(),live=(r.talk??[]).filter(x=>x.endAt>t),tid=randomUUID();
      // lead (Emil 6 Nov, slow internet): more time for the slowest page at the table to have the mouth before the voice
      const lead=Math.max(ANSWER_LEAD,Number(input.lead)||0),speaking=live.filter(x=>x.startAt<=t+lead);
      // SV2-950: never over her check of the hole card (filmed silent), never over a line with right of way still to come
      const steg0=[...(r.prevSteps??[]),...(r.plan?.steps??[])],blocks=[...steg0.filter(x=>x.kind==='peek'&&x.endAt>t).map(x=>[x.startAt,x.endAt]),
        ...live.filter(x=>!speaking.includes(x)&&priorityLine(x)).map(x=>[x.startAt,x.endAt])];
      const start=Math.round(clearOf(Math.max(t+lead,input.notBefore??0,...speaking.map(x=>x.endAt+250)),input.dur*1000,blocks));
      const {notBefore,lead:_lead,...said}=input;
      const ready=readyFor(id),steg=[...(r.prevSteps??[]),...(r.plan?.steps??[])],talker=ready?talkFor(id):null;   // talkFor: the hook (talk below is the answer)
      const talk=withIdle(r,ready,{id:tid,kind:'answer',...said,startAt:start,endAt:Math.round(start+input.dur*1000),kartaStart:start-LJUD_FORE*1000,flex:false,...(said.kind==='line'?{}:{ljud:`/api/lip/${tid}/ljud`})},steg,talker);   // a recorded line (kind line) is fetched by its clip, an answer's voice from /api/lip
      let free=talk.endAt+250;const later=[],moved=[],late=callsLate(id);
      for(const x of live.filter(x=>!speaking.includes(x)).sort((a,b)=>a.startAt-b.startAt)){
        if(x.startAt>=free||priorityLine(x)){later.push(x);continue;}   // a line with right of way keeps its time
        if(x.kind==='line'&&x.event==='goodluck')continue;
        // Emil 6 Nov: a call pushed more than late.ms past its card is dropped (it would comment on a card long gone)
        if(late&&x.kind==='line'&&late.events.includes(x.event)&&free-(x.due??x.startAt)>late.ms)continue;
        const d=x.endAt-x.startAt,at=Math.round(clearOf(free,d,blocks)),{idle:_,chain:__,...rest}=x,y=withIdle(r,ready,{...rest,startAt:at,endAt:at+d,kartaStart:at-LJUD_FORE*1000},steg,talker,[...speaking,talk,...later]);
        later.push(y);moved.push(y);free=y.endAt+250;
      }
      r.talk=[...speaking,talk,...later].sort((a,b)=>a.startAt-b.startAt);r.talkUntil=Math.max(r.talkUntil??0,...r.talk.map(x=>x.endAt+250));
      save(id,r);db.exec('COMMIT');
      return{talk,moved,steg,ready,talks:r.talk,waits:r.waits??[]};
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  // when the table's talk track is free again (the roulette's shared chat asks, roulette-bordchatt.mjs ledig)
  const talkUntil=session=>{const r=load(sessionName(session));return Math.max(0,...(r.talk??[]).map(x=>x.endAt));};
  // Emil 13 Nov: a player who talks with the dealer is at the table. Only a bet or a move counted, so someone who chatted
  // for 90 s while the table bet lost the seat ("You left the table"), and her answers after that were neither shown nor
  // said to them. A chat message now counts as something done (the idle-seat rule in advance(), IDLE_SEAT_MS).
  function active(session,token){
    if(!token)return false;
    const id=sessionName(session),key=keyFor(token);
    db.exec('BEGIN IMMEDIATE');
    try{
      const me=db.prepare('SELECT 1 FROM shared_rooms WHERE id=?').get(id)?player(id,key):null;
      if(!me){db.exec('COMMIT');return false;}
      const r=load(id);(r.lastAct??={})[me.id]=now();save(id,r);db.exec('COMMIT');return true;
    }catch(e){db.exec('ROLLBACK');return false;}
  }
  // SV2-878 B: the rooms with someone seated (a restart orders their dealers' lip-sync at once, server.mjs)
  const activeRooms=()=>{try{return db.prepare('SELECT id, state FROM shared_rooms').all().filter(r=>{try{return (JSON.parse(r.state).owners??[]).some(Boolean);}catch{return false;}}).map(r=>r.id);}catch{return [];}};
  const recentRoulettePlayerAt=()=>{try{return Number(db.prepare('SELECT max(seen) AS s FROM roulette_players').get()?.s)||0;}catch{return 0;}};
  return{run,tick,readGameState,addTalk,talkUntil,active,activeRooms,recentRoulettePlayerAt,hasRoom:room=>Boolean(db.prepare('SELECT 1 FROM shared_rooms WHERE id=?').get(String(room).toLowerCase())),language:session=>load(sessionName(session)).language,snapshot:(session,token)=>{const id=sessionName(session);return view(id,load(id),token?keyFor(token):null);},presentationContext:(room='astrid')=>{
    const row=db.prepare('SELECT state FROM shared_rooms WHERE id=?').get(sessionName(room));
    const r=row?JSON.parse(row.state):null;
    return {room,language:spokenIn(sessionName(room),r),roundId:r?.roundId??null,parent:db.prepare('SELECT seq FROM audit_events WHERE room=? ORDER BY seq DESC LIMIT 1').get(room)?.seq??null,sessionRevision:String(r?.version??0),roundRevision:`${r?.roundId??'none'}:${r?.version??0}`,phase:r?.plan&&r.plan.endAt>now()?'dealing':r?.round?.phase??r?.phase??'idle'};
  },recordSpeechDecision:record=>{
    if(!record.room)return;
    const payload=Object.fromEntries(['requestId','decision','responseId','sessionRevision','roundRevision'].map(k=>[k,String(record[k]??'').slice(0,128)]));
    audit.event(sessionName(record.room),record.roundId??null,'presentation.speech_choice',payload,record.parent??null);
  },backoffice:(input={})=>input.view==='workspace'?{...readBackofficeWorkspace(db,now),manifest}:input.view==='operations'?readOperations(db,now):input.view==='transactions'?transactions.read(input):audit.read(input),paused:token=>pausedUntil(keyFor(token))>now(),close:()=>db.close()};
}
