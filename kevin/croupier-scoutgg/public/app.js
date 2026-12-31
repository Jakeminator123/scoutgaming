import { t as txt } from "./texter.js";   // SV2-885: first, so the page's texts are in its language before the dealer name swap
import { shownName } from "./texter.js";   // SV2-885 part 6: the server's default names ("Friend 3") in the page's language
import { pickWeighted, restingPool, bettingIdles } from "./idle-chain.js";
import { createVoicePool } from "./voice-pool.js";
import { clipFormatReady, formatUrl, clipFormatFailed } from "./clip-format.js";
import {initPresentation} from './game-presentation.js';
import {enqueueSynchronizedReply} from './chat-response-sync.js';
import {pickQueued,clipDuration} from './chat-priority.js';
import { tableChatTap, chatIconTap } from './chat-tabs.js';
// Astrid demo 2.0 - klient.
//
// Scenen: stillbild + två <video> som växlar. Alla klipp (idle, prat, utdelning) börjar och slutar i
// startbilden, så ett byte vid klippgräns syns inte. När inget annat spelas går idle-klippen i en viktad
// slumpföljd så att Astrid lever. Svar och spelhändelser köas och spelas vid nästa klippgräns.
// Medan Astrid "tänker" startas ingen ny idle efter det pågående - svaret ska inte behöva vänta på ett
// helt idle-klipp. Blir tänkandet långt (kallstart) går idle igång igen.

import { createGameAudio } from "./game-audio.js";
import { createTableBoxes } from "./table-boxes.js";
import { createSharedGameTable,tableSession } from "./shared-table.js";
import { startGpuGrind } from "./gpu-grind.js";
import { createConnectionNotice } from "./connection-notice.js";
import { createVideoBuffer, tableVideoSources } from "./video-buffer.js";
import { createMediaFetch } from "./media-fetch.js";
import { createLipTracks } from "./lip-layer.js";
import { createVideoPreloader, initialVideoOffset } from "./video-preloader.js";
import { createPlaybackRecovery } from "./playback-recovery.js";
import { dealer, isAlternative, dealerClipUrl, clipTiers, readyVariant, dealerLineUrl, dealerExtraLineUrl, unusedLine, chooseDealer, DEALERS, ROOMS, savedRoom, chooseRoom, tableDealer } from "./dealers.js";
import { ownTable } from "./own-table.js";
import { createDealerLayer } from "./dealer-layer.js";
import { greetingFor } from "./dealer-remarks.js";
import { faceAtTime, backAtTime } from "./card-face-projection.js";
// Emil 11 Nov: the game opens only with a warm, working lip-sync GPU (public/gpu-grind.js, like the roulette's loading screen)
// Emil 11 Nov: the clips are loaded while the screen waits for the GPU, and it waits for them too (at most 20 s more)
const grind = startGpuGrind({ dealerId: dealer.id, dealerName: dealer.name, session: tableSession, mediaKlar: () => tableMediaReady, mediaAndel: () => mediaShare(), tyst: () => videoBuffer.quiet() });
// Emil 27 Nov (4G): "Connection problem" at the top of the table while the line is gone (connection-notice.js); not behind
// the loading screen, which says its own
const connNotice = createConnectionNotice({ texts: { title: txt('connProblem'), sub: txt('connProblemSub') }, active: () => (grind?.oppet() ?? true) && !document.hidden });
// Kevin 23 Nov: the local game's live session log (session-log.js): what is on screen, said to the server as it happens
if (globalThis.SESSION_LOG) import("./session-log.js").then(m => m.startSessionLog({ session: tableSession, dealerId: dealer.id })).catch(() => {});
// Emil 13 Nov: the player is at the table for real: the loading screen gone, a seat, the clips of a round's first cards
// down, the sound allowed (a tap), the tab in front. The state question says so (shared-table.js), and the dealer's
// welcome waits for it (server/blackjack-prat.mjs vantaInne): before, she greeted behind the loading screen.
const playerInside = () => (grind?.oppet() ?? true) && tableMediaReady && unlocked && !document.hidden && Boolean(document.querySelector('.app')?.classList.contains('seated'));

const $ = (s) => document.querySelector(s);
const A = $("#va"), B = $("#vb");
// Emil 12 Nov ("a lot of stutter and lag" at Fast, Paow; Kevin's agent measured the same at Normal on a throttled phone):
// with two video elements the next deal take had one hidden element to be prepared in, and an idle about to start, or
// the chain after the plan, was prepared in that same element and threw the take out again: it was loaded once more
// at its switch (measured 12 Nov: a still of 90-280 ms at nearly every switch, the take then starting 3 frames in and
// running faster to catch up). Now a pool: the clip on screen, the next deal take, and her next idle each have their own
// element; a computer also holds the take after next (a phone decodes three 1080x1920 videos at most).
const POOL = (() => { try { return matchMedia('(pointer: coarse)').matches || (navigator.deviceMemory ?? 8) <= 4 ? 3 : 4; } catch { return 3; } })();
const VIDEOS = [A, B];
while (VIDEOS.length < POOL) { const v = B.cloneNode(false); v.id = `v${'abcd'[VIDEOS.length]}`; VIDEOS.at(-1).after(v); VIDEOS.push(v); }
if(new URLSearchParams(location.search).get("diagnostics")==="1")
  import("./playback-diagnostics.js").then(m=>m.installPlaybackDiagnostics());
initPresentation();
const logEl = $("#log"), caption = $("#caption"), statusEl = $("#status"), here = $("#here");
const thinkingEl = $("#thinking"), input = $("#input"), who = $("#who"), soundChip = $("#soundChip");

const esc = (s) => String(s ?? "").replace(/—/g, ", ").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
                set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

let manifest = { idle: [], repliker: [], deal: [] };
let me = "";
let unlocked = false;       // har besökaren rört sidan (ljud tillåtet)
let tableBoxes, gameTable;
let finishCurrent = null;
let pendingStep = null;   // a table step waiting for the idle on screen to reach VILA (playNow)
let playing = null;              // the clip play() is on, and whether it has started (chat answers yield to the table)
const voiceOvers = new Set();    // answers still talking as sound after the table took the screen
// A ready dealer speaking his lines over his clips (server/rorlig-lipsync.mjs): the mouth patches for the dealer layer.
const lips = dealer.ready ? createLipTracks({ settleMs: 10000 }) : null;
// Emil 28 Oct: a dealer with the table of his mouth places (lip-layer.js setPlaces) gets every patch drawn on his mouth
// Kevin 23 Nov: where this machine renders the mouth on its own bank, that bank's own table (LOCAL_LIP_PLACES, /local-dealers.js)
const lipPlacesUrl = globalThis.LOCAL_LIP_PLACES?.[dealer.id] ?? dealer.lipPlaces;
if (lips && lipPlacesUrl) fetch(lipPlacesUrl).then(r => r.ok ? r.json() : null).then(p => lips.setPlaces(p)).catch(() => {});
document.documentElement.dataset.dealer = dealer.id;   // the maintenance banner asks RunPod's state for this dealer (maintenance-notice.js)

// ------------------------------------------------------------------ spelaren ---
const queue = [];           // { url, sound, text, kind }
let cur = null;             // synlig video
let running = false;        // ett klipp spelas
let holdUntil = 0;          // ingen ny idle före denna tid (Astrid tänker)
let lastIdle = "", idleSinceHead = Infinity, idlePose = "vila";   // idlePose: the pose the last random idle left him in (clasped hands: knappt)   // Kevin 23 Oct: head takes at least HEAD_GAP apart (idle-chain.js)
let currentItem = null;
// Emil 27 Nov ("the notice at every stutter, the blackjack too", as the roulette's spel.mjs): a frame over 0.25 s, or the
// clip on screen seeking or waiting for data over 0.3 s, shows "Unstable connection" when the line has shown itself weak
// (her mouth on a lower level, the clips came down under 3 Mbit/s, or the notice already up); on a fast line a stutter is
// the computer's, not the connection's
let preloadKbps = null;
{
  let forra = performance.now(), vantar = 0;
  const svagLinje = () => (lips?.natet?.().q ?? 0) >= 1 || (preloadKbps != null && preloadKbps < 3000) || connNotice.visible;
  const hack = (nu) => {
    const dt = nu - forra; forra = nu;
    const v = cur, star = v && !v.paused && (v.seeking || v.readyState < 3);
    vantar = star ? vantar || nu : 0;
    if (((dt > 250 && dt <= 1500) || (vantar && nu - vantar > 300)) && svagLinje()) connNotice.stutter();
    requestAnimationFrame(hack);
  };
  requestAnimationFrame(hack);
}
let loading = false;
let playToken = 0;
// Use the native HTTP media path on iOS. Keep full-file preparation in the
// browser cache, but do not route its hardware decoder through Blob URLs.
// Emil 21 Nov: a prospect's iPhone on 4G showed the dealer as a still, the cards laid on the clock and her mouth patch
// beside her mouth: the takes never played. On this path a clip is fetched once into the browser's cache and then
// fetched again by the phone's own player at the moment it must start, over the mobile line and next to the clips still
// coming down. ?ios=blob plays the clips from memory on an iPhone too, as every other device does (the way to try it
// on a phone before it becomes the rule).
const iosDevice=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const nativeIOS=iosDevice&&new URLSearchParams(location.search).get('ios')!=='blob';
// Dealer clips can come from a cache in front of this host (Kevin 12 Oct: media.scoutgg.dev through Cloudflare). The
// server names it in /api/clips (MEDIA_BASE_URL, empty = this host). iOS plays the clip URL itself, so it stays here.
let mediaBase='';
const mediaUrl=u=>mediaBase&&/^\/media\/[^?]+\.mp4(\?|$)/.test(u)?mediaBase+u:u;
const mediaFetch=createMediaFetch(mediaUrl,()=>{if(mediaBase)console.warn('clip cache unavailable here, clips come from this host');mediaBase='';});
// Emil 28 Oct: a dealer with smaller formats (clip-format.js) is fetched and played in the visit's format; everything else
// in the game keeps the original URL (the buffer's key, the take name dealer-layer.js reads).
const videoBuffer=createVideoBuffer(nativeIOS?{fetchImpl:(u,o)=>clipFormatReady.then(()=>fetch(formatUrl(u),o)),createURL:(_blob,source)=>formatUrl(source),revokeURL:()=>{}}:{fetchImpl:(u,o)=>clipFormatReady.then(()=>mediaFetch(formatUrl(u),o))});
const videoPreloader=createVideoPreloader(videoBuffer);
// The hidden elements and what each is prepared with: a deal take ('deal') or an idle / chain clip ('idle'). A take's hold
// lapses after 4 s (its step went by). spare(): the element already holding this clip, else an empty one, else one of
// the other kind (a take may push out an idle, never the other way round; soft: only an empty one).
const held = new Map();
let loadingVideo = null;   // the element a clip is being started in (not yet the one on screen)
const holds = v => { const h = held.get(v); return h && (h.role === 'idle' || performance.now() - h.at < 4000) ? h : null; };
function spare(url, role, soft = false) {
  const free = VIDEOS.filter(v => v !== cur && v !== loadingVideo && !v.classList.contains("on"));   // never the one on screen (a clip just started is on screen before it is the current one)
  return free.find(v => holds(v)?.url === url) ?? free.find(v => !holds(v)) ?? (soft ? null : free.find(v => holds(v).role === 'idle')
    ?? (role === 'deal' ? free.sort((a, b) => holds(a).at - holds(b).at)[0] : null)) ?? null;
}
function prepareIn(url, role, soft = false) {
  const v = spare(url, role, soft);
  if (!v) return null;
  held.set(v, { url, role, at: performance.now() });
  return { video: v, ready: videoPreloader.prepare(v, url) };
}
let tableMediaReady=false;
// Emil 26 Nov: every seat's takes come down before the table opens (prepareMedia), whoever sits where
const ALL_SEATS=[0,1,2,3,4,5,6];
// the line's speed from the clips the page really fetched over the net (not from the cache), kbit/s (the stutter notice)
const measuredKbps=()=>{try{const e=performance.getEntriesByType('resource').filter(x=>x.transferSize>100_000&&/\.mp4(\?|$)/.test(x.name));if(!e.length)return null;const b=e.reduce((a,x)=>a+x.transferSize,0),t=Math.max(...e.map(x=>x.responseEnd))-Math.min(...e.map(x=>x.requestStart||x.startTime));return t>200?Math.round(b*8/t):null;}catch{return null;}};
// the loading screen's bar: how much of the table's media is down (gpu-grind.js), clips and voices together
const mediaProgress={clips:[0,0],voices:[0,0]};
// weighed by what they are in bytes (the clips ~3/4, the voices ~1/4 on 4G, measured): a count of files moved the bar back when
// the voices' list arrived after the clips' (1 %, then 0 %)
const mediaShare=()=>{const [c,ct]=mediaProgress.clips,[v,vt]=mediaProgress.voices,cs=ct?c/ct:0;return vt?.75*cs+.25*(v/vt):cs;};
// A clip a bad line dropped is asked for again (1, 2, 4, 8 s apart, then every 8 s); one that still fails after 8 tries
// (a file missing on the server) is let go, so a broken file cannot hold the table shut. Each counts once it is down.
async function loadSure(url){for(let n=0;n<8;n++){try{return await videoBuffer.load(url,1);}catch{await new Promise(ok=>setTimeout(ok,Math.min(8000,1000*2**n)));}}console.warn('clip not loaded',url);}
async function prepareAll(clips,onProgress=()=>{}){const unique=[...new Set(clips.filter(Boolean))];let done=0;mediaProgress.clips=[0,unique.length];onProgress(0,unique.length);await Promise.all(unique.map(url=>loadSure(url).then(()=>{mediaProgress.clips=[++done,unique.length];onProgress(done,unique.length);})));}
function warmIdle(){if(!tableMediaReady||gameTable?.playing||document.hidden)return;const unclasp=manifest.idle.filter(c=>c.from==='knappt'&&c.to==='vila'),next=unclasp.find(c=>!videoBuffer.has(c.url))??restingPool(manifest.idle).find(c=>!videoBuffer.has(c.url))??manifest.idle.find(c=>!videoBuffer.has(c.url));if(next)videoBuffer.load(next.url,10).catch(()=>{});}   // the way out of the clasped hands first (unclaspFor, before a card), then the calm ones: they are what he rests on

const audio = createGameAudio({onChange: settings => {
  for(const v of VIDEOS) {v.muted=!(v===cur && currentItem?.sound && unlocked && settings.enabled);v.volume=settings.voice;}
  $('#muteAudio').setAttribute('aria-pressed',String(!settings.enabled));
  $('#muteAudio').setAttribute('aria-label',settings.enabled?txt('muteAudio'):txt('unmuteAudio'));
  $('#muteAudio').textContent=settings.enabled?txt('soundOn'):txt('soundOff');
}});
for(const key of ['voice','ambience','effects']) {
  const slider=$(`#${key}Volume`);slider.value=audio.settings[key]*100;
  slider.addEventListener('input',()=>{unlock();audio.set(key,Number(slider.value)/100);});
}
$('#muteAudio').setAttribute('aria-pressed',String(!audio.settings.enabled));
$('#muteAudio').textContent=audio.settings.enabled?txt('soundOn'):txt('soundOff');
$('#muteAudio').addEventListener('click',()=>{unlock();audio.set('enabled',!audio.settings.enabled);});
const recoverPlayback = createPlaybackRecovery({
  getState: () => ({ video: cur, item: currentItem, running, loading, queued: queue.length }),
  isVisible: () => !document.hidden,
  advance: () => {
    if (finishCurrent) finishCurrent();
    else next();
  },
  onSoundBlocked: () => { soundChip.hidden = false; },
});

function playbackFeedback() {
  const label = (id) => ["deal_posdealer","deal_hole","deal_flip"].includes(id) ? dealer.name : txt("toBox", { box: id.replace("deal_pos", "") });
  const waiting = queue.filter((item) => item.id?.startsWith("deal_"));
  $("#playbackState").textContent = currentItem?.id?.startsWith("deal_")
    ? txt("dealingTo", { to: label(currentItem.id) }) + (waiting.length ? txt("queued", { n: waiting.length }) : "")
    : waiting.length ? txt("dealStartsAfter", { to: label(waiting[0].id) })
    : gameTable?.preview ? txt("previewChoose") : txt("tableConnected");
}

function pickIdle(pose = idlePose) {
  // Kevin 21 Oct: all waiting is calm (the betting countdown, between rounds, hit or stand): the random idles come from the
  // calm takes only; the lively ones play only in a chain under speech (restingPool)
  // Kevin 23 Oct: clasped hands while the table bets, in pose order (idle-chain.js bettingIdles)
  const pool = bettingIdles(manifest.idle, pose, gameTable?.quietMs ?? Infinity);
  // Emil 6 Nov (the roulette's variety memory, a dealer with the shared chat): the takes played just before the last one
  // weigh less too (a quarter, then a half), so her nine takes go round instead of the two heaviest taking turns
  const cached = pool.filter(c=>videoBuffer.has(c.url)).map(c => { const i = dealer.sharedChat ? recentIdles.indexOf(c.id) : -1; return i > 0 ? { ...c, vikt: (c.vikt ?? 1) * RECENT_WEIGHT[i] } : c; });
  // never the same gesture twice in a row, whatever its weight (Kevin 21 Oct; before, a heavy one could repeat)
  // Emil 12 Nov ("it must flow on a worse line too"): none of the takes this moment asks for is down yet (a slow line: they
  // queue behind the deal takes). Before, the first of them was started anyway and she stood on one picture until it had
  // come (24 s in the test, prova-sent-klipp.mjs). Now any calm take already down that starts and ends in this pose plays
  // meanwhile (the same one again if it is the only one), and the wanted one is fetched ahead of the other idles.
  const down = cached.length ? cached : restingPool(manifest.idle).filter(c => !c.fas && (c.from ?? 'vila') === pose && (c.to ?? 'vila') === pose && videoBuffer.has(c.url));
  if (!cached.length && pool.length) videoBuffer.load(pool[0].url, 4).catch(() => {});
  const c = pickWeighted(down.length ? down : pool.slice(0, 1), down.length === 1 ? null : lastIdle, Math.random, x => x.id, { sinceHead: idleSinceHead });
  lastIdle = c.id; idleSinceHead = c.head ? 0 : idleSinceHead + 1;
  recentIdles.unshift(c.id); recentIdles.length = Math.min(recentIdles.length, RECENT_WEIGHT.length);
  return c;
}
const recentIdles = [], RECENT_WEIGHT = [0, .25, .5];

// Kevin 23 Oct: a plan comes while his hands are clasped (a run of the betting idles, a player pressed ready): he unclasps
// them now (knapput, faster when the first take is near, at most 2.5x), so the first take starts on VILA instead of
// jumping out of the pose
function unclaspFor(plan) {
  const onItem = playing?.item ?? currentItem, first = plan?.steps?.find(s => s.clip)?.startAt;
  if (!(onItem?.kind === 'idle' && !onItem.chain && onItem.to === 'knappt') || !first || !gameTable) return;
  const outs = (dealer.idles ?? []).filter(i => i.from === 'knappt' && i.to === 'vila');
  if (!outs.length) return;
  const out = outs[Math.floor(Math.random() * outs.length)], lead = (first - gameTable.clock - 150) / 1000;
  const item = { ...idleItem(out), rate: Math.min(2.5, Math.max(1, out.dur / Math.max(.3, lead))) };
  // the clasped take stays on screen until knapput replaces it (play shows the new layer before it starts): no still between
  finishCurrent?.(true);
  nextIdle = null; running = true; play(item);
}
// Emil 6 Nov (a dealer with the shared chat: her nine idles and her own talk between rounds): a random idle gesture still
// playing when she is about to speak or to deal runs to its end a little faster (at most 2.5x, as Kevin's unclasp) and lands
// on VILA in time, instead of being cut mid-gesture (a jump in her face). Called on every tick while a talk or a plan is coming.
function settleIdleBy(startAt) {
  const onItem = playing?.item ?? currentItem, v = cur;
  if (!dealer.sharedChat || onItem?.kind !== 'idle' || onItem.chain || !v || v.paused || !Number.isFinite(v.duration) || !gameTable) return;
  const left = v.duration - v.currentTime, avail = (startAt - gameTable.clock - 120) / 1000;
  if (left <= 0 || avail <= .1) return;
  const need = left / avail;
  if (need > v.playbackRate) v.playbackRate = Math.min(2.5, need);
}
const idleItem = c => ({ url: c.url, sound: false, kind: "idle", from: c.from ?? 'vila', to: c.to ?? 'vila' });
// a chain clip is one of the dealer's own idles (dealers.js: Paow's in v2/, Astrid 2.0's in idle-v2/), by its take name
const chainItem = c => ({ url: dealer.idles?.find(i => i.id === c.take)?.url ?? dealerClipUrl(`/media/deal/${c.take}.mp4`), sound: false, kind: "idle", chain: c.talk, id: `idle_${c.take}`, startAt: c.startAt, dur: c.frames / 24, timelineTime: c.timelineTime, untilStart: c.untilStart });
// SV2-869 (Kevin 18 Nov: at a table's tempo only the dealing clips may run faster; the idles stay at their own pace): the wait
// chain while a player decides (idle-chain.js waitClipAt, talk id 'wait:<seed>') carries no speech, so its phase is loose. A
// piece of it that comes up late is neither glided (up to 1.6x), nor seeked (a jump, the mobile layout), nor cut by the clock:
// it plays through at 1.0x and the chain goes on with the piece the table names next (every piece starts and ends in VILA).
// A talk's chain keeps the glide/seek: the mouth map sits on tagged frames. Measured 18 Nov on five staging tables: every
// wait piece came up 0.15-0.3 s late at Normal as well as Fast (the handover below had missed), glided to 1.3-1.58x.
const waitChain = item => typeof item?.chain === 'string' && item.chain.startsWith('wait:');
let backInPhaseUntil = 0;   // until then a wait's piece also starts at its place on the clock (the table just came back into view, below)
// The idle to play after the one on screen, prepared in the hidden video while this one plays (e2e 20 Oct: setting src
// after 'ended' took 40–200 ms per switch, a stop in VILA of up to 5 frames, twice as often with 1.6 s takes). The next
// clip of a chain, else the next random idle. A deal or line that comes first simply takes the element instead.
let nextIdle = null;
function prepareNextIdle(item) {
  let n = null;
  if (item.chain) { const c = gameTable?.idleChain; if (c?.next && c.talk === item.chain) n = chainItem(c.next); }
  if (!n && manifest.idle.length && !(dealer.ready && midRound())) n = idleItem(pickIdle(item.chain ? 'vila' : (item.to ?? 'vila')));
  const at = n ? prepareIn(n.url, 'idle') : null;
  nextIdle = at ? { item: n, video: at.video } : null;
  at?.ready.catch(() => { if (nextIdle?.item === n) nextIdle = null; });
}

function next() {
  if (loading) return;
  // Emil 7 Nov: the chain that follows the plan's last take may go up while the plan still counts as busy (until its end):
  // it waits on its first frame for its time (upcomingChain never names one with a take of the plan still to come)
  // The wait chain also plays on while a plan's first take is still to come (a hit: up to a second, it ends on that take's
  // boundary): before, a busy plan left him on the last wait clip's frame until the card (staging, 1.0 s after the button).
  if(gameTable?.busy&&!(dealer.ready&&(gameTable?.idleChain||soonChain()))) { running=false; return; }
  // Mid-round only the dealer's own remarks may play, and only between deals (the plan has ended
  // while the player decides); everything else waits for the round to finish. A chat answer starts only when it
  // can end before the table may need the screen (Emil: answers were cut by the next deal), else it waits.
  const at = pickQueued(queue, { playing: Boolean(gameTable?.playing), quietMs: gameTable?.quietMs ?? Infinity });
  let item = at >= 0 ? queue.splice(at, 1)[0] : null;
  // a remark of his (the greeting) must not start while a line or answer with a mouth map is on or about to start: the
  // map runs over the chain or the takes, and the remark's clip would sit on screen with no patch for it (20 Oct)
  if (item?.kind === 'remark' && gameTable?.talking) { item.complete?.(false); item = null; }
  // Emil 12 Nov: a take of the plan is about to start (the one on screen ended a few frames before the next step): she stays
  // on the frame on screen for those frames. Before, an idle or a chain clip was started for them: loaded, shown for a
  // moment or not at all, and cut by the take (a jump in her pose, and a switch more to pay for).
  if (!item && dealer.ready && (gameTable?.clipIn ?? Infinity) < CLIP_SOON_MS) { running = false; return; }
  if (!item) {
    // A ready dealer waits on his rest pose between deals in a round: the next card (a hit, his turn) cut into an idle
    // loop mid-way and his face snapped back to rest (Kevin 11 Oct: "an idle position between, looks weird"). Every take
    // starts from that pose, so it joins cleanly. His idles play while the table bets and after the round.
    // (Emil 12 Oct tried idles mid-round with a cross-fade: two keyed poses blended read as a ghost. The way forward is
    // short idles from rest to rest that may finish before a card, the take then catching up.)
    // Kevin 20 Oct: while he speaks at rest the table names the idle take on screen (gameTable.idleChain, the same for
    // every viewer and the lip-sync worker): that take plays on the table clock instead of a random idle or his still.
    const c = dealer.ready ? gameTable?.idleChain ?? soonChain() : null;
    // the idle prepared in the hidden video while the last one played (prepareNextIdle): used when it is still the right one
    const prepared = nextIdle && nextIdle.video !== cur && holds(nextIdle.video)?.url === nextIdle.item.url && nextIdle.video.dataset.source === nextIdle.item.url ? nextIdle.item : null;
    nextIdle = null;
    // Emil 7 Nov ("the clip starts, a still in the middle, then its last part"): the chain clip the table names may be the one
    // still on screen (handed over a frame or two before its end): it plays out here and the next one follows on its end,
    // instead of starting it again on the other video with a seek to its last frames
    if (c && smooth() && currentItem?.chain === c.talk && currentItem.startAt === c.startAt && cur && gameTable) {
      running = false; setTimeout(() => { if (!running && !loading) next(); }, Math.max(15, c.endAt + 45 - gameTable.clock)); return;
    }
    if (c) item = prepared?.chain === c.talk && prepared.startAt === c.startAt ? prepared : chainItem(c);
    // Emil 12 Nov: a take the table names for this moment (a wait piece while the player decides, a take under her talk)
    // that is not down yet is not waited for on a still picture: she stays at rest (her mouth goes on there, dealer-layer.js),
    // it is fetched, and the chain is asked again shortly (its next take, or this one once it has come)
    if (c && item !== prepared && !videoBuffer.has(item.url)) {
      videoBuffer.load(item.url, 1).catch(() => {});
      running = false; setTimeout(() => { if (!running && !loading) next(); }, 250); return;
    }
    if (!c) {
      if (!manifest.idle.length || Date.now() < holdUntil || (dealer.ready && midRound())) { running = false; return; }   // står på stillbilden
      item = prepared && !prepared.chain && (prepared.from ?? 'vila') === idlePose ? prepared : idleItem(pickIdle());
    }
  }
  running = true;
  play(item);
}

const CLIP_SOON_MS = 180;
// SV2-869: a chain piece hands over to its prepared successor this many ms before its slot ends, on the table clock (play, below),
// besides the frame handover in tick. Under LEAD (idle-chain.js, 100 ms): at that moment the chain already names the successor.
const HANDOVER_MS = 80;
function showOnly(v) {
  v.classList.add("on");
  for (const o of VIDEOS) if (o !== v && o.classList.contains("on")) { o.classList.remove("on"); o.pause(); }
}
// Klippstudio (Kevin 22 Nov: "jag vill klicka på spelet i Klippstudio så visar den markerat klipp så jag kan ta bort det ur
// spelet"): inside Klippstudio's game pane the table says which clip it starts and when it is clicked, so Klippstudio can mark
// that clip, label its lip sync and tracking, and remove it. A player's own page is not inside a frame: nothing is sent.
const inKlippstudio = (() => { try { return window.parent !== window; } catch { return true; } })();
function reportClip(item) {
  if (!inKlippstudio) return;
  try {
    window.parent.postMessage({ type: 'ks-clip', dealer: dealer.id, url: String(item.url ?? ''), kind: item.kind ?? '', id: item.id ?? item.clipId ?? '',
      text: item.text ?? '', sound: Boolean(item.sound), talk: item.chain ?? null, track: item.track ?? null, engine: item.engine ?? null,
      cardTrack: Boolean(item.track != null && dealer.faceTracks?.[String(item.track)]), at: Date.now() }, '*');
  } catch {}
}
if (inKlippstudio) addEventListener('pointerdown', () => { try { window.parent.postMessage({ type: 'ks-click', dealer: dealer.id, at: Date.now() }, '*'); } catch {} }, { capture: true, passive: true });

async function play(item) {
  if (isAlternative) {
    // His recorded lines play in the table's language (Swedish or English); anything else he has no take for is skipped.
    const line = item.kind === 'remark' || item.own ? item.url : dealerLineUrl(item.url, document.querySelector('#dealerLanguage')?.value);
    // Not played (no take of it): the caller shows a chat reply as plain text instead. A dealer with no recorded lines
    // at all shows a game line's words as the caption for as long as the line would have run.
    if (!line && (item.kind === 'answer' || item.sound)) {
      if (!dealer.lines && item.text && item.kind !== 'answer') { const ms = Math.max(2500, (Number(item.dur) || 3) * 1000); showCaption(item.text); captionUntil = Date.now() + ms; setTimeout(() => { if (Date.now() >= captionUntil) showCaption(null); }, ms + 50); }
      item.complete?.(false); setTimeout(() => { if (!running && !loading) next(); }, 0); running = false; return; }
    // A manual deal event stands alone: from rest, the card, back to rest.
    item = { ...item, url: line ?? dealerClipUrl(item.url, item.variant ?? (item.kind === 'event' ? 'iu' : '')) };
  }
  // Emil 12 Nov ("it must flow on a worse line too"): a remark of hers between the game's own lines (place your bets, her
  // table talk) whose take is not down yet is left unsaid, and fetched for the next time. Before, it was waited for: she
  // stood on one picture until it had come (16 s in the test with a slow line, prova-sent-klipp.mjs), her idles held back.
  if (item.kind === 'remark' && !videoBuffer.has(item.url)) {
    videoBuffer.load(item.url, 3).catch(() => {});
    item.complete?.(false); running = false; setTimeout(() => { if (!running && !loading) next(); }, 0); return;
  }
  loading = true;
  playing = { item, started: false };
  const token = ++playToken;
  // the element this clip was prepared in, else a free one (a clip still loading in another was overtaken: its token)
  loadingVideo = null;
  const v = spare(item.url, item.kind === 'idle' ? 'idle' : 'deal') ?? VIDEOS.find(x => x !== cur);
  held.delete(v); loadingVideo = v;
  v.onended = v.oncanplay = v.onerror = v.ontimeupdate = null;
  v.playbackRate = 1;
  v.muted = !(item.sound && unlocked && audio.settings.enabled);
  v.volume=audio.settings.voice;
  let started = false, done = false, frameId, handoverTimer = 0;
  const tick = (_now, frame) => {
    if (done || token !== playToken) return;
    if(item.timelineTime){
      const target=item.timelineTime();
      // SV2-878 A: a fitted deal take is cut at the end of its SLOT (slack included, shared-table.mjs takeSlack), not at
      // its nominal end: one that came up late plays through and ends on 'ended'. A wait piece plays through (SV2-869).
      const over=item.fit&&item.slot&&item.wallTime?item.wallTime()>=item.slot:target>=item.dur;
      if(over&&!waitChain(item)){finish(true);return;}
      // Catch up after buffering/backgrounding; never replay the beginning of an expired turn.
      // A take at a table's tempo (Emil 28 Oct) that came up a little late catches up by running a little faster instead of
      // seeking (a seek skipped his reach for the card, and at 2.5x 60 ms late was a seek). The rate is set ONCE, on its
      // first frame, so that it ends with its slot (and once more halfway if it is still off by two frames): a rate changed on
      // every frame made Chrome drop ~40 % of the frames at 2x (measured, prova-jamnhet.mjs).
      const far=.4*(item.tempo??1);
      // a chain clip catching up (start, above) runs at its own pace again once in phase; one drifting a little glides back
      // (6-8 %, unseen) instead of waiting to be seeked; the rate is set only when it changes (a rate set every frame drops frames)
      if(item.chain&&smooth()&&!waitChain(item)&&!v.seeking){const d=target-v.currentTime;
        if(item.catchUp){if(d<=.02){item.catchUp=false;v.playbackRate=1;}}
        else{const want=d>.06?1.08:d<-.06?.93:1;if(Math.abs(v.playbackRate-want)>.001)v.playbackRate=want;}}
      if(!v.seeking&&!waitChain(item)&&Math.abs(v.currentTime-target)>far){v.currentTime=target;}
      else if(item.tempo&&item.baseRate&&(item.retimed??0)<2&&(!item.retimed||(v.currentTime>item.dur/2&&Math.abs(target-v.currentTime)>2/24))){
        // (Emil 12 Nov / Kevin: at most 1.15x at Fast, 1.25x else; was 1.4x on top of the tempo, 2.8x at Fast: more to decode, later still)
        const left=item.dur-target;
        if(left>.1){item.retimed=(item.retimed??0)+1;v.playbackRate=item.baseRate*Math.min(item.tempo>=2?1.15:1.25,Math.max(.85,(item.dur-v.currentTime)/left));}
      }
    }
    if(!v.seeking)item.onFrame?.(frame?.mediaTime ?? v.currentTime, Number.isFinite(v.duration) ? v.duration : item.dur);
    // An idle with its successor prepared hands over on its last frame (VILA, the successor's first frame too), not on
    // 'ended': the event and the timeout after it left a window with no playing video on a busy main thread (e2e 20 Oct).
    // (Emil 7 Nov: only while the hidden video still holds that successor: a deal take fetched into it since (preloadNext)
    // handed over too, and next() then started the clip on screen again on the other video, near its end, after a seek)
    if (item.kind === 'idle' && nextIdle && nextIdle.video !== v && holds(nextIdle.video)?.url === nextIdle.item.url && nextIdle.video.dataset.source === nextIdle.item.url && nextIdle.video.readyState >= 3 && frame && Number.isFinite(v.duration) && frame.mediaTime >= v.duration - 1.5 / 24) { finish(true, { handover: true }); return; }   // the successor then waits for its own time (start)
    if (v.requestVideoFrameCallback) frameId = v.requestVideoFrameCallback(tick);
  };
  const finish = (ok = true, { handover = false } = {}) => {
    if (done || token !== playToken) return;
    done = true; loading = false; running = false;
    if (loadingVideo === v) loadingVideo = null;
    clearTimeout(loadTimeout); clearInterval(lateTimer); clearTimeout(handoverTimer);
    if (frameId != null) v.cancelVideoFrameCallback?.(frameId);
    v.onended = v.oncanplay = v.onerror = v.ontimeupdate = null;
    finishCurrent = null;
    // the pose he is left in: a random idle played to its end leaves him in its end pose, anything else (cut, a deal, a
    // chain, a line) on VILA
    idlePose = item.kind === 'idle' && !item.chain && (v.ended || (Number.isFinite(v.duration) && v.currentTime >= v.duration - 2 / 24)) ? (item.to ?? 'vila') : 'vila';
    if (Date.now() >= captionUntil) showCaption(null); audio.speech(false);
    item.complete?.(ok);
    // An idle handing over to its prepared successor starts it in this same task (before its own 'ended', while its last
    // frame is on screen): a timeout here waited behind the next draw on a busy main thread, a window with no playing video.
    // a table step that waited for this idle's last frame (playNow) goes first, before any next idle
    if (pendingStep) { const s = pendingStep; pendingStep = null; holdUntil = 0; running = true; play(s); return; }
    if (handover) { next(); return; }
    // Give the game sequencer a microtask to queue the next draw before idle.
    setTimeout(() => { if (!running && !loading) next(); }, 0);
  };
  finishCurrent = finish;
  // Emil 12 Nov ("it must flow on a worse line too"): a clip of the plan still being fetched when its step is over (slot:
  // the step's length, shared-table.js) is given up, quietly. Before, she stood on the last picture until it was down,
  // then it was skipped anyway; after a minute the table said "The clip could not load", though the game had long gone on
  // (the card lies on its place by the table's clock, shared-table.js drawCards). She goes back to her rest or her idles.
  const lateTimer = item.slot && item.timelineTime ? setInterval(() => {
    if (started || done || token !== playToken) { clearInterval(lateTimer); return; }
    if (item.timelineTime() >= item.slot) { clearInterval(lateTimer); finish(true); }
  }, 100) : 0;
  const loadTimeout = setTimeout(() => {
    if (!started) { sys(txt("clipFailed"), "err"); finish(false); }
  }, 60000);
  const start = () => {
    if (started || done || token !== playToken) return;
    // a chain clip handed over before its time waits for its time (its predecessor's last frame, VILA, stays up): started
    // early, every clip led the server's chain a little more, until the mouth sat on the wrong clip (20 Oct)
    const early = item.untilStart?.() ?? 0;
    if (early > 8 && early < 600) { setTimeout(start, early); return; }
    started = true;
    reportClip(item);
    const wallClock = item.timelineTime;   // the step's wall clock, before the fit block below rebinds timelineTime to media time (SV2-878 A)
    if (item.rate) v.playbackRate = item.rate;   // a quick unclasp before a card (unclaspFor)
    // A ready dealer's take runs a little slower so it ends with its slot: no frozen gap before the next card.
    // Card faces follow the clip's own time (onFrame), so they stay with his hand.
    if (item.fit && Number.isFinite(v.duration) && Math.abs(v.duration - item.fit) > 0.02) {
      // Shorter clip: stretch it to the slot. Longer (Emil's takes at their own pace, slotted on Astrid's): speed it up.
      const rate = Math.min(2.6, Math.max(.6, v.duration / item.fit)), wall = item.timelineTime;   // up to Turbo (2.5x, a studio table's tempo)
      v.playbackRate = rate; item.dur = v.duration; item.baseRate = rate;
      if (wall) item.timelineTime = () => wall() * rate;
    }
    // SV2-878 A, corrected 19 Nov (Antonio/Kevin on the demo: the dealer ahead of the cards): the wall clock must be the
    // step's own clock, taken BEFORE the fit block above rebinds timelineTime to media time (wall()*rate). Bound after it,
    // wallTime counted media seconds and a take at rate>1 was cut when its media position reached the slot length - for
    // Paow's long takes at 60 % of the hand's motion. The cards follow the table clock, so the hand jumped ahead of them.
    if(item.timelineTime&&!item.wallTime)item.wallTime=wallClock??item.timelineTime;   // wall seconds since the step's startAt
    const offset=item.timelineTime?.()??item.startOffset;
    if(item.timelineTime&&offset>=item.dur){finish(true);return;}
    // a chain clip that comes up late (the switch took a few frames) joins the chain in phase, from the frame the table
    // clock names: played from its first frame it ran behind the server's chain, was cut by the clock before its last
    // frame, never handed over, and the next clip came up late in turn (20 Oct, 3–12 frames behind on staging)
    // Emil 7 Nov (the roulette's way, js/vila.mjs): a little late (below) it starts on its first frame (VILA, where the clip
    // before it ended) and runs faster until it is in phase, instead of seeking: every seek decoded from the clip's one key
    // frame, 40-160 ms of a held picture, then a jump in her pose
    // (a 3 s idle up to 0.7 s late at most 1.3x: her answers' chains came up 0.45-0.6 s late on staging)
    const glide=item.chain&&smooth()&&!waitChain(item)&&offset>1/24&&offset<=Math.max(.35,.23*(v.duration||item.dur))&&(v.duration||item.dur)-offset>.3;
    if(glide){item.catchUp=true;v.playbackRate=Math.min(1.6,(v.duration||item.dur)/((v.duration||item.dur)-offset));}
    const seek=glide||(waitChain(item)&&performance.now()>backInPhaseUntil)?0:item.chain?(offset>1/24?Math.min(offset,Math.max(0,(v.duration||item.dur)-.04)):0):item.tempo?(offset>.4*item.tempo?Math.min(offset,Math.max(0,(v.duration||item.dur)-.04)):0):initialVideoOffset(offset,v.duration||item.dur);
    if(seek) v.currentTime=seek;
    // Show the prepared layer BEFORE play(), so mobile WebKit does not start
    // decoding into an invisible layer and retain its first displayed frame.
    // Emil 12 Nov: exactly one element is the one on screen. With the pool (above) a clip overtaken between its start and
    // its first frame (a second clip started within a few ms: a tap, a remark skipped) stayed marked as on screen, never
    // the current one, so nothing took the mark off again: the dealer layer drew that element, paused on its first
    // frame, while her clips played unseen in another (a still of 12-20 s, prova-sent-klipp.mjs). Every other element
    // loses the mark, not only the current one.
    showOnly(v);
    // the stage's labels follow what is on screen from this moment (QA reads them): play() resolves 0.3–0.5 s later in headless
    { const stage = document.querySelector('#stage'); stage.dataset.clip = item.id ?? item.kind; stage.dataset.chain = item.chain ?? ''; }
    v.play().then(() => {
      if (done || token !== playToken) return;
      clearTimeout(loadTimeout);
      showOnly(v);
      cur = v; currentItem = item; loading = false; if (loadingVideo === v) loadingVideo = null; audio.speech(Boolean(item.sound) || voiceOvers.size > 0); if (playing?.item === item) playing.started = true;
      if(item.kind==='idle'){warmIdle();prepareNextIdle(item);
        // SV2-869: a chain piece also hands over on the table clock, HANDOVER_MS before its slot ends (inside LEAD, so the
        // chain names the successor): measured 18 Nov, the last 2-4 frames of a 22-frame piece are never presented (rVFC) on a
        // loaded machine, the frame handover above missed, the piece ran to 'ended' and every successor came up 0.1-0.3 s late
        // (glided to 1.6x). Same conditions as the frame handover; the successor then waits for its own time (start: untilStart).
        if(item.chain&&nextIdle&&gameTable&&item.startAt!=null&&item.dur){const at=item.startAt+item.dur*1000-HANDOVER_MS-gameTable.clock;
          // a piece more than its own length behind the clock is not cut at once: it plays through and next() takes the piece the table names
          if(at>0)handoverTimer=setTimeout(()=>{if(done||token!==playToken||!nextIdle||nextIdle.video===v||holds(nextIdle.video)?.url!==nextIdle.item.url||nextIdle.video.dataset.source!==nextIdle.item.url||nextIdle.video.readyState<3)return;finish(true,{handover:true});},at);}}
      // A dealer with a voice is heard, not captioned over the table (Kevin 10 Oct); one without a voice keeps his words.
      playbackFeedback(); tableBoxes?.setActive(item.id); if (item.text || Date.now() >= captionUntil) showCaption(isAlternative && !dealer.lines ? item.text : null);
      gameTable?.sourceStarted(item.id);
      item.onStart?.();
      if (v.requestVideoFrameCallback) frameId = v.requestVideoFrameCallback(tick);
      else v.ontimeupdate = tick;
      if (item.sound && !unlocked) soundChip.hidden = false;
    }).catch(() => {
      if (done || token !== playToken) return;
      if (!v.muted) { v.muted = true; started = false; start(); soundChip.hidden = false; }
      else { sys(txt("clipUnplayable"), "err"); finish(false); }
    });
  };
  v.oncanplay = start;
  v.onended = () => finish(true);
  v.onerror = () => {
    // a clip in a smaller format this device could not decode after all: the visit goes over to H.264 (clip-format.js)
    if (formatUrl(item.url) !== item.url && clipFormatFailed()) { location.reload(); return; }
    if (item.kind !== "idle") sys(txt("clipUnplayable"), "err"); finish(false);
  };
  try {
    const ready=await videoPreloader.consume(v,item.url);
    if(!ready||done||token!==playToken)return;
    if(v.readyState>=3)start();
  } catch {if(!done&&token===playToken){sys(txt("videoLoadFailed"),"err");finish(false);}}
}

// The alternative dealer's own lines (greeting, remarks, banter) in the table's language.
let greeted = false;   // Kevin 23 Oct: a dealer the server greets by name (dealers.js serverGreets) plays no recorded greeting too
const pendingRemarks = new Set();
function remarkNow(id) {
  if (gameTable?.talking) return;   // he is already speaking over his clips (state.talk): no second voice on top
  // Kevin 23 Oct: a dealer on the moving clips says his remarks over his idles (the server's talk track, server.mjs
  // speakRemark); the recorded clip on his still plays only when the server answers that his lip-sync worker is not warm
  if (dealer.keyed && ws?.readyState === 1) { pendingRemarks.add(id); ws.send(JSON.stringify({ t: 'remark', id })); return; }
  playRemark(id);
}
function playRemark(id) {
  const url = id && dealerExtraLineUrl(id, $('#dealerLanguage').value);
  if (url) enqueue({ url, sound: true, kind: 'remark', text: null });
}

// The table's next step takes the screen now (shared timeline, it never waits). An answer already speaking talks on as
// Kevin 20 Oct: no sound on his phone when the dealer spoke: every line and answer was a new Audio() started by a timer,
// outside the player's gesture, which Safari on iPhone/iPad refuses. The pool (voice-pool.js) is unlocked in the gesture
// and reused, and the next line's sound is loaded ahead so it starts on its first frame.
const voicePool = createVoicePool({ busy: a => voiceOvers.has(a), size: 5 });   // (was 3: a call, a result and place-your-bets known at once left none for an answer)
// a recorded line's sound: the H.264 copy of a dealer with smaller formats (its own audio, untouched; any element plays it)
const voices = { ...voicePool, warm: (u, o) => voicePool.warm(formatUrl(u, 'h264'), o), take: u => voicePool.take(formatUrl(u, 'h264')), release: u => voicePool.release(formatUrl(u, 'h264')) };
// until when a talk's sound may still be needed (ms, this device's clock): its end on the table clock, a flexible answer up
// to 6 s later. After that the pool element holding it is free for another line (voice-pool.js warm).
const voiceUntil = t => Date.now() + Math.max(0, t.endAt - (gameTable?.clock ?? Date.now())) + (t.flex ? 6500 : 1500);

// sound only while the dealer's film goes on; one that had not started yet goes back to the front of the queue.
function yieldAnswer() {
  const p = playing;
  if (!p || p.item.kind !== 'answer' || !finishCurrent) return;
  if (!p.started) { queue.unshift({ ...p.item }); return; }
  const v = cur;
  if (!v || v.paused || v.ended || v.muted) return;
  const a = voices.take(p.item.url), from = v.currentTime, at = performance.now();
  a.volume = v.volume; a.muted = false;
  voices.seek(a, () => from + (performance.now() - at) / 1000);
  const end = () => { voiceOvers.delete(a); if (!voiceOvers.size && !currentItem?.sound) audio.speech(false); };
  a.onended = a.onerror = end;
  voiceOvers.add(a);
  a.play().then(() => audio.speech(true)).catch(end);
}

function enqueue(item) {
  return new Promise(resolve => {
    queue.push({ ...item, complete: resolve });
    playbackFeedback();
    if (!running && !loading) next();
    else recoverPlayback();
  });
}

// Återuppta även när webbläsaren har pausat videon utan att skicka ended.
setInterval(() => {
  const chain = dealer.ready && gameTable?.idleChain;
  // his moving idle under a talk starts now: a random idle playing gives way (it starts and ends on the same VILA)
  // (playing.item, not currentItem: the clip on its way in counts too, else a chain clip loading would be cut here)
  const onItem = playing?.item ?? currentItem;
  if (chain && running && onItem?.kind === 'idle' && !onItem.chain && finishCurrent) { if (!landIdle(onItem)) finishCurrent(true); return; }
  // a chain about to start (a wait after the plan's last take, a talk's chain): its first clip goes into the hidden video
  // now, so the switch into the chain has no moment without a picture (a random idle prepared there gives way)
  if (dealer.ready && !chain && !loading && (!nextIdle || !nextIdle.item.chain)) {
    const u = gameTable?.upcomingChain;
    if (u && !(nextIdle && nextIdle.item.startAt === u.startAt)) { const n = chainItem(u), at = prepareIn(n.url, 'idle'); nextIdle = at ? { item: n, video: at.video } : null; at?.ready.catch(() => { if (nextIdle?.item === n) nextIdle = null; }); }
  }
  if (!running && (chain || (dealer.ready && soonChain()) || Date.now() >= holdUntil)) next();
  else recoverPlayback();
}, 400);
// Emil 7 Nov ("Too many", then a still for over a second): a chain due within SOON_MS goes up now, waiting on its first
// frame (VILA, the end of the take before it) until its time (play: untilStart). Before, the take ending a few ms ahead of
// its chain found none yet, left him on his still until the next 400 ms tick, and the chain then came up late and had to
// seek into its clip (AV1: over a second at readyState 1 on staging, desktop).
const SOON_MS = 600;
// Emil 7 Nov ("never cut oddly, never unnatural"): the smoother switching of Astrid's clips (the shared chat's dealer) on the
// desktop table; mobile and the other dealers as before.
// Emil 7 Nov ("better that she holds still a moment than cuts to the start pose and back"): a random idle still playing when
// her chain or her talk starts is run onto VILA fast (2.5x, at most 0.8 s more) instead of being cut there mid-gesture.
// True when it is landing so (the caller then lets it end; the chain follows it).
function landIdle(item) {
  const v = cur;
  if (!smooth() || item !== currentItem || !v || v.paused || v.ended || !Number.isFinite(v.duration)) return false;
  const left = v.duration - v.currentTime;
  if (left / 2.5 > .8) return false;
  if (v.playbackRate < 2.5) v.playbackRate = 2.5;
  return true;
}
function smooth() { return Boolean(dealer.sharedChat) && document.documentElement.classList.contains('desk'); }
// Emil 7 Nov (sharedChat, Astrid): a round paid out has no card left to come: her idles play again (3-6 s stills on staging
// between her line on the result and the next bets); the next round's first card waits for the one on screen (settleIdleBy)
function midRound() { return Boolean(gameTable?.playing) && !(dealer.sharedChat && gameTable?.settled); }
function soonChain() { const u = gameTable?.upcomingChain; return u && u.untilStart() < SOON_MS ? u : null; }
// Kevin 23 Nov ("hon slutade prata"): a table that was hidden (he had another window in front, 157 times in 75 minutes of
// testing) came back on the clip it was paused on, seconds behind the table, and played it through. When she then spoke,
// her talk's chain went on from the middle of ANOTHER clip: the page had to load and seek that one (1.7 s on its old
// clip's last frame, WebKit) and her mouth, made for the chain's takes and frames, was missing meanwhile (26 frames at
// 13:07:39). Back in view after more than a second, an idle that is not the clip the table names now (her talk's chain,
// or the wait's) gives way to it at once, at its place on the table's clock: also a wait's piece, which otherwise plays
// from its first frame (SV2-869), so the page is in phase again before she speaks.
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { hiddenAt = performance.now(); return; }
  const away = hiddenAt ? performance.now() - hiddenAt : 0;
  hiddenAt = 0;
  const chain = away > 1000 && dealer.ready ? gameTable?.idleChain : null, on = playing?.item ?? currentItem;
  if (chain && running && on?.kind === 'idle' && finishCurrent && !(on.chain === chain.talk && on.startAt === chain.startAt)) {
    if (globalThis.__lip) globalThis.__lip.ikapp = (globalThis.__lip.ikapp ?? 0) + 1;
    globalThis.__logEv?.('ikapp', { borta: Math.round(away), fran: on.id ?? '', till: `idle_${chain.take}` });   // (the session log)
    backInPhaseUntil = performance.now() + 1500;
    finishCurrent(true);
  }
  recoverPlayback();
});

let captionUntil = 0;   // a text-only line's caption stays this long (dealer without recorded lines)
let talkCaption = null, talkCaptionUntil = 0;   // a line spoken over the clips keeps its caption while the clips change under it
// Emil 14 Oct (Svenska Spel demo): the dealer's words are heard, not written on her: captions are off. Everything that
// chooses them stays, so they come back by setting SHOW_CAPTIONS to true (or for one viewer: ?captions=1 in the address).
const SHOW_CAPTIONS = false || new URLSearchParams(location.search).get("captions") === "1";
function showCaption(text) {
  if (!text && Date.now() < talkCaptionUntil) text = talkCaption;
  caption.textContent = (text ?? "").replace(/—/g, ", ");
  caption.classList.toggle("on", SHOW_CAPTIONS && Boolean(text));
}

// ------------------------------------------------------------------ ljud och grind ---
/** iOS knyter ljudrätten till element som spelats under en riktig gest - båda videorna låses upp här. */
function unlock() {
  audio.unlock();
  voices.unlock();
  if (unlocked) return;
  unlocked = true;
  soundChip.hidden = true;   // the sound is on from this gesture: the pill was only hidden by a tap on itself before (solvifyab 20 Oct)
  for (const v of VIDEOS) {
    v.muted = !(v===cur && currentItem?.sound && audio.settings.enabled);
    if (v.paused && v.src) v.play().then(() => { if (v !== cur) v.pause(); }).catch(() => {});
  }
}

soundChip.addEventListener("click", () => {
  unlock();
  soundChip.hidden = true;
  audio.set('enabled',true);
  if (cur) { cur.muted = !currentItem?.sound; cur.play().catch(() => {}); }
});
for (const ev of ["pointerdown", "keydown"]) document.addEventListener(ev, () => { if (!$("#gate").classList.contains("off")) return; unlock(); retrySound(); recoverPlayback(); }, { passive: true });
// WebKit refused the greeting's unmuted play() although the sound was unlocked (solvifyab 20 Oct), so the clip went on
// muted with the pill up, and nothing tried again. Every later gesture is a chance: the clip on screen gets its sound
// back, and the pill goes when it does.
function retrySound() {
  if (soundChip.hidden || !cur || !cur.muted || !currentItem?.sound || !audio.settings.enabled) return;
  cur.muted = false;
  cur.play().then(() => { soundChip.hidden = true; }).catch(() => { cur.muted = true; });
}

// ------------------------------------------------------------------ chatten ---
const pending = new Map();   // svar-id → text som väntar på att matchande klipp ska börja

function bubble(cls, html) {
  const near = logEl.scrollTop + logEl.clientHeight > logEl.scrollHeight - 80;
  const d = document.createElement("div");
  d.className = "msg " + cls;
  d.innerHTML = html;
  logEl.append(d);
  // A reply taller than the log (a phone with the chat docked) shows from its first line, not cut off at the top.
  if (near) logEl.scrollTop = d.offsetHeight > logEl.clientHeight ? d.offsetTop - logEl.offsetTop : logEl.scrollHeight;
  return d;
}
function sys(t, cls = "sys") { const d = document.createElement("div"); d.className = cls; d.textContent = t; logEl.append(d); logEl.scrollTop = logEl.scrollHeight; }

const secs = (ms) => ms == null ? "–" : (ms / 1000).toFixed(1) + " s";
// Kevin 12 Oct: players never see the timings under a dealer reply ("hide"); ?timing shows them for us.
const SHOW_TIMING = new URLSearchParams(location.search).has("timing");
function metaLine(ms) {
  if (!ms || !SHOW_TIMING) return "";
  const parts = ms.llm != null ? [`text ${secs(ms.llm)}`] : [];
  parts.push(`voice ${secs(ms.tts)}`, `lip sync ${secs(ms.lipsync)}`, `total ${secs(ms.total)}`);
  return `<div class="meta">${parts.join(" · ")}</div>`;
}

function render(m) {
  if (m.who !== me) noteUnread();
  if (m.who === "astrid") return bubble("her", `<span class="name">${esc(dealer.name)}</span>${esc(m.text)}${metaLine(m.ms)}`);
  const mine = m.who === me;
  return bubble(mine ? "me" : "them", (mine ? "" : `<span class="name">${esc(shownName(m.who))}</span>`) + esc(m.text));
}

function setThinking(on, queued) {
  thinkingEl.textContent = on ? (queued ? txt("thinkingQueued", { n: queued }) : txt("thinking")) : (queued ? txt("queuedOnly", { n: queued }) : "");
  // Emil 7 Nov (sharedChat, Astrid): her answer holds her idles itself, from 1.3 s before her body is needed (shared-table.js
  // syncTalk); a hold here left her a still while she thought and after she spoke
  if (dealer.sharedChat) return;
  if (on) holdUntil = Math.max(holdUntil, Date.now() + 8000);   // max 8 s stillbild, sedan idle igen
  else holdUntil = Date.now() + 600;                             // svaret är på väg (kommer strax efter)
}

// ------------------------------------------------------------------ rummet ---
let ws, tries = 0;
// While Dragge is chosen, keep his lip-sync GPU awake (it sleeps after 5 quiet minutes); the server
// sends at most one tiny warm-up job per 4 minutes.
const MOVING = ["paow", "astrid2", ...(globalThis.LOCAL_DEALERS ?? [])];   // the dealers with a moving lip sync to keep warm (+ this machine's local dealers)
// Emil 6 Nov (the roulette's cost rule, a dealer with the shared chat): the GPU only for active players. An open page no
// longer keeps her worker warm; a move at the table does (the server), and so does the chat box: its focus wakes her before
// the first question (at most once a minute). Sitting down wakes her too (her welcome, the server's join).
const warmsOnOpen = () => MOVING.includes(dealer.id) && !dealer.sharedChat;
setInterval(()=>{ if (warmsOnOpen() && ws?.readyState === 1 && !document.hidden) ws.send(JSON.stringify({ t: "warm", dealer: dealer.id })); }, 120000);
let warmedAt = 0;
input?.addEventListener("focus", () => { if (dealer.sharedChat && ws?.readyState === 1 && Date.now() - warmedAt > 60000) { warmedAt = Date.now(); ws.send(JSON.stringify({ t: "warm", dealer: dealer.id })); } });
// Emil 6 Nov (slow internet): this page's measure of her mouth pieces goes to the server, which codes them smaller for it
// and starts her voice late enough for it (lip-layer.js measure); sent when it changes and every 20 s while it matters
const sendNat = () => { const n = lips?.natet(); if (dealer.sharedChat && n && ws?.readyState === 1) ws.send(JSON.stringify({ t: "nat", q: n.q, styck: n.styck })); };
lips?.onNat(sendNat);
setInterval(() => { if (lips?.natet().styck) sendNat(); }, 20000);
// an answer's voice in the quality this page's level asks for (the server's AAC; ?q=2 the smallest)
// Emil 13 Nov ("she never said 21: her mouth moved a little, no sound came"): a line's voice is its clip's sound, and the
// clip was fetched in the original (crf 16, ~280 kB for a 1.5 s call) at the moment the table named the line, 1-2 s
// before it is said: on a line that did not bring it down in that time the sound started late, past its opening, or not
// at all, while her mouth said it. Every line's sound now lies beside the clips as a small audio-only file with the very
// same audio stream (repliker-ljud/<lang>/<line>.m4a, ~25 kB a call, tools/line-audio.sh), and the calls said as a card
// lands are fetched ahead (warmCalls).
const lineVoiceUrl = u => (u ? u.replace(/\/repliker\/([a-z-]+)\/([a-z0-9_]+)\.mp4/, '/repliker-ljud/$1/$2.m4a') : u);
// Emil 26 Nov (4G): the quality is chosen once per answer, when the page first asks for its voice. It followed the level
// at each call, so a level change between the warm-up and the start fetched the voice a second time (48 + 32 kB on a
// slow line, measured) into a second pool element, and the first one was never ready for the check at its start.
const voiceChosen = new Map();
const answerVoice = t => { let u = voiceChosen.get(t.ljud); if (!u) { u = t.ljud + (dealer.sharedChat && lips?.natet().q >= 2 ? '?q=2' : ''); voiceChosen.set(t.ljud, u); if (voiceChosen.size > 60) voiceChosen.delete(voiceChosen.keys().next().value); } return u; };
const voiceUrl = (t, lang) => t.ljud ? answerVoice(t) : lineVoiceUrl(dealerLineUrl(t.clip?.url, lang));
// The calls she says as a card lands (the table names one of the variants 1-2 s ahead): their sound into the browser's
// cache, one at a time, once a round's first clips are down. ~0.5 MB; the voice-over then starts from disk.
const CALL_LINES = ['twentyone', 'bust', 'blackjack'];
// SV2-950: and the insurance question and what her check of the hole card gave (three takes each)
const INSURANCE_LINES = ['insurance', 'peekclear', 'insuranceloses', 'insurancepays'];
let callsWarmed = '';
// Emil 26 Nov: every line's voice in the table's language (texter.json names them all: the calls, the insurance takes and
// each variant of every line, ~3.3 MB for 86 lines) is in the browser's cache before the table opens, four at a time and
// asked again if the line dropped one, as the clips (prepareAll); the voice-over then never waits on the line.
let voicesWarmed = '';
async function warmVoices(lang) {
  if (!dealer.sharedChat || !dealer.linesDir) return;
  const l = dealer.lines?.includes(lang) ? lang : 'en';
  if (voicesWarmed === l) return;
  voicesWarmed = l;
  mediaProgress.voices = [0, 1];   // counted from the start, before the list of them is here
  let ids = [];
  for (let n = 0; n < 8 && !ids.length; n++) { try { const r = await fetch(`${dealer.linesDir}${l}/texter.json${dealer.linesV ?? ''}`, { cache: 'force-cache' }); if (r.ok) ids = Object.keys(await r.json()); } catch {} if (!ids.length) await new Promise(ok => setTimeout(ok, Math.min(8000, 1000 * 2 ** n))); }
  const urls = ids.map(id => lineVoiceUrl(`${dealer.linesDir}${l}/${id}.mp4${dealer.linesV ?? ''}`));
  let done = 0; mediaProgress.voices = [0, urls.length];
  const one = async u => { for (let n = 0; n < 8; n++) { try { const r = await fetch(u, { cache: 'force-cache' }); if (r.ok) { await r.arrayBuffer(); break; } } catch {} await new Promise(ok => setTimeout(ok, Math.min(8000, 1000 * 2 ** n))); } mediaProgress.voices = [++done, urls.length]; };
  const queue = [...urls];
  await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length) await one(queue.shift()); }));
  callsWarmed = l;   // the calls are among them
}
async function warmCalls(lang) {
  if (!dealer.sharedChat || !dealer.linesDir) return;
  const l = dealer.lines?.includes(lang) ? lang : 'en';
  if (callsWarmed === l) return;
  callsWarmed = l;
  for (let n = 1; n <= 7 && callsWarmed === l; n++) for (const ev of [...CALL_LINES, ...(n <= 3 ? INSURANCE_LINES : [])]) {
    try { const r = await fetch(lineVoiceUrl(`${dealer.linesDir}${l}/${ev}_${n}.mp4${dealer.linesV ?? ''}`), { cache: 'force-cache' }); if (r.ok) await r.arrayBuffer(); } catch {}
  }
}
function connect() {
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + `/?session=${encodeURIComponent(tableSession)}`);
  ws.onopen = () => { tries = 0; const n = store.get("astrid.name"); if (n) ws.send(JSON.stringify({ t: "name", name: n }));
    sendNat();
    if (warmsOnOpen()) ws.send(JSON.stringify({ t: "warm", dealer: dealer.id })); };   // wakes his lip-sync GPU before the first question
  ws.binaryType = "arraybuffer";
  let lipMeta = null;   // a {t:'lip'} piece whose bytes come in the next binary frame
  ws.onmessage = (ev) => {
    if (ev.data instanceof ArrayBuffer) { if (lipMeta) lips?.push(lipMeta, new Uint8Array(ev.data)); lipMeta = null; return; }
    const j = JSON.parse(ev.data);
    if (j.t === "lip" && j.bytes) { lipMeta = j; return; }
    switch (j.t) {
      case "hello":
        me = j.name; if (!who.value) who.value = shownName(me);
        logEl.innerHTML = ""; j.log.forEach(render);
        // No "Everyone at the table shares this chat." line: the panel stays quiet until someone speaks (John, 9 Oct).
        setThinking(j.thinking, j.queued);
        break;
      case "notice": sys(j.text); break;
      case "lip": lips?.push(j); break;
      case "named": me=j.name;who.value=shownName(me);break;
      case "said": render(j); break;
      case "reply":   // håll texten tills den färdiga röst/läppsynken kan börja spelas
        pending.set(j.id, j.text);
        break;
      case "remark":
        if (pendingRemarks.delete(j.id) && !j.talk) playRemark(j.id);
        break;
      case "answer": {
        pending.delete(j.id);
        // A dealer's own clip (Dragge) only plays for viewers who chose that dealer; others just read the text.
        if ((j.dealer ?? 'astrid') !== dealer.id) { render({ who: "astrid", text: j.text, ms: j.ms }); break; }
        // Spoken over his clips (state.talk): the words appear when he starts saying them (speak above); no idle starts first.
        if (j.talk) { if (!dealer.sharedChat) holdUntil = Math.max(holdUntil, Date.now() + 15000); break; }   // Astrid: her talk holds itself (15 s outlived it by ~6 s)
        // No clip (Paow, or his voice was not ready in time): show the words now, never behind a deal.
        if (isAlternative && !j.url) { render({ who: "astrid", text: j.text, ms: j.ms }); break; }
        // Its length decides when it may start (chat-priority.js); Astrid's answers carry it, the others' clips are read.
        // Kevin 22 Nov ("fick inget svar"): a spoken answer waits for a calm moment at the table (chat-priority.js); when it
        // cannot start within 3 s its words are shown at once, and she says them at the next pause
        { let shown = false; const reveal = () => { if (shown) return; shown = true; render({ who: "astrid", text: j.text, ms: j.ms }); };
          const late = setTimeout(reveal, 3000);
          (Number(j.dur) > 0 ? Promise.resolve(Number(j.dur)) : clipDuration(j.url)).then(dur =>
            enqueueSynchronizedReply(enqueue, { url: j.url, sound: true, text: j.text, kind: "answer", own: Boolean(j.dealer), dur, engine: j.engine ?? null }, () => {
              clearTimeout(late); reveal();
            })); }
        break;
      }
      case "play":    // Shared manual review must not interrupt a private game round.
        if (gameTable?.playing || gameTable?.busy) break;
        enqueue({ id: j.id, url: j.url, sound: j.sound, text: j.text, kind: "event" });
        if (!j.text) sys(`deal: ${j.id.replace("deal_", "")}`);
        break;
      case "thinking": setThinking(j.on, j.queued); break;
      case "here": break;
      case "status": statusEl.textContent = ""; statusEl.classList.remove("on"); break;
      case "greeting-unavailable": { if(pending.delete(j.id))sys(j.text,"err");break; }
      case "error": if(j.id)pending.delete(j.id);sys(txt("voiceUnavailable"), "err"); break;
    }
  };
  ws.onclose = () => { setThinking(false, 0); sys(txt("connectionLostChat")); setTimeout(connect, Math.min(800 * ++tries, 5000)); };
  ws.onerror = () => { try { ws.close(); } catch {} };
}

// Emil 11 Oct (#9): the name box looked editable but was read-only. Enter or leaving the box renames you at the table
// (shared-table.js rename); the chat name follows. Escape keeps the old name.
who.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); who.blur(); }   // commits the name, never sends the chat line
  else if (e.key === "Escape") { who.value = shownName(me); who.blur(); }
});
who.addEventListener("change", async () => {
  const n = who.value.trim().replace(/\s+/g, " ");
  if (!n || n === me || n === shownName(me)) { who.value = shownName(me); return; }
  const name = await gameTable?.rename(n);
  if (!name) { who.value = shownName(me); return; }   // taken or invalid: the server's reason is in the game status
  me = name; who.value = name; store.set("astrid.name", name);
  if (ws?.readyState === 1) ws.send(JSON.stringify({ t: "name", name }));
});
$("#form").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text || ws?.readyState !== 1) return;
  unlock();
  input.value = "";
  ws.send(JSON.stringify({ t: "say", text, dealer: dealer.id }));   // the reply comes in this viewer's dealer's voice
});

// Serhiy: after a round where this viewer's boxes ended differently, ask the dealer they watch for
// the box-by-box result (the server builds it from their own settlement and voices it lip-synced).
// John 12 Oct: the dealer no longer reads out the box-by-box summary after each round ("Förra rundan: Box 4: 25,
// tjock…"); the win/lose lines and the receipt on the table stay. Flip to true to bring the summary back.
const SPEAK_ROUND_SUMMARY = false;
window.addEventListener("dealer:round-result", (e) => {
  if (SPEAK_ROUND_SUMMARY && ws?.readyState === 1) ws.send(JSON.stringify({ t: "roundResult", roundId: e.detail?.roundId, dealer: dealer.id }));
});

// ------------------------------------------------------------------ spelhändelser ---
$("#toggleEvents").addEventListener("click", (e) => {
  const open = $("#events").hidden;
  $("#events").hidden = !open;
  e.currentTarget.setAttribute("aria-expanded", String(open));
});

function requestEvent(id) {
  if (gameTable?.busy || gameTable?.playing) { sys(txt("finishRoundFirst")); return; }
  unlock();
  if (ws?.readyState === 1) ws.send(JSON.stringify({ t: "event", id }));
  else sys(txt("reconnectingTryAgain"));
}

function eventButtons() {
  // en knapp per spelhändelse - servern slumpar bland variantsna (aldrig samma två gånger i rad)
  const ev = manifest.handelser ?? Object.fromEntries(manifest.repliker.map((l) => [l.id, { handelse: l.handelse, varianter: [l.id] }]));
  $("#lines").innerHTML = Object.entries(ev).map(([id, e]) =>
    `<button data-id="${esc(id)}" title="${esc(txt("variants", { n: e.varianter.length }))}">${esc(id)}<small>${esc(id.replaceAll("_"," "))}</small></button>`).join("");
  $("#deals").innerHTML = manifest.deal.map((d) =>
    `<button data-id="${esc(d.id)}">${esc(d.id.replace("deal_", ""))}<small>${esc(d.id==='deal_hole'?txt('faceDown'):d.id==='deal_flip'?txt('flip'):d.id==='deal_posdealer'?txt('dealer'):txt('boxAria',{box:d.id.replace('deal_pos','')}))}</small></button>`).join("");
  for (const b of document.querySelectorAll(".grid button")) {
    b.addEventListener("click", () => requestEvent(b.dataset.id));
  }
}

// ------------------------------------------------------------------ start ---
fetch("/api/clips").then((r) => r.json()).then((m) => {
  // https://host or https://host/prefix (the GitLab publish puts the clips under gitlab-<tag>), never a trailing slash
  if (typeof m.mediaBase === 'string' && /^https:\/\/[a-z0-9.-]+(\/[A-Za-z0-9._~-]+)*$/.test(m.mediaBase)) mediaBase = m.mediaBase;
  if (isAlternative) m = { ...m, idle: dealer.idles || [], deal: m.deal.map(d => ({ ...d, url: dealerClipUrl(d.url) })),
    // A ready dealer's prop card is bigger than Emil's: the game's card takes its size so the handoff does not jump.
    ...(dealer.ready?.card ? { kort_storlek: { bredd: dealer.ready.card[0], hojd: dealer.ready.card[1] } } : {}) };
  manifest = m;
  tableBoxes = createTableBoxes($("#tableBoxes"), m, (id,field) => {
    if (gameTable?.preview) requestEvent(id); else gameTable?.select(id,field);
  });
  const tableClipTiers=(seats,language)=>tableVideoSources(m,seats,language).filter(url=>!unusedLine(url)).map(url=>dealerLineUrl(url,language)??url).map(url=>clipTiers(url));
  gameTable = createSharedGameTable({ manifest: m, boxes: tableBoxes, unlock, audio, inside: playerInside, connection: connNotice,
    // A ready dealer's takes come in four run variants (dealers.js); all are fetched before the table opens,
    // with the dealer's own lines (not Astrid's) so none has to download mid-round.
    // Emil 12 Nov: only what a round's first cards can use is waited for (clipTiers, dealers.js); the takes of a hit and of
    // his turn, and the lines after goodluck, follow at once in the background, in the order a round needs them (a plan
    // that names one moves it to the front, warmPlan); the variants the table can never name are not fetched.
    // Emil 26 Nov ("the table must not start before every clip is down", 4G: croupier-consult/natsim/RAPPORT.md): what was
    // fetched after the table opened (his hits and turn, the other seats, the idles, the lines' voices: 10-13 MB) filled a
    // bad line's modem queue while the rounds played, so the table's state, its plans and her mouth came seconds late and
    // the clips jumped. Now everything this table can play is down before the loading screen lets the player in (every
    // seat, his turn, his idles, the lines and their voices), and nothing is fetched while it plays. Seats are not
    // asked: another player's seat needs its takes as much as one's own. The line is measured before any of it (gpu-grind.js).
    prepareMedia:async(seats,onProgress,language)=>{await grind?.linje;const tiers=tableClipTiers(ALL_SEATS,language),clips=[...tiers.flatMap(t=>[...t.first,...t.next]),...manifest.idle.map(c=>c.url)];await Promise.all([prepareAll(clips,onProgress),warmVoices(language)]);tableMediaReady=true;preloadKbps=measuredKbps();warmIdle();},
    // Emil 7 Nov: a wait clip still to come before this take keeps the hidden video (it goes up there first); the take is
    // fetched into it once the last wait clip plays (up to a second ahead). Before, the take took it and the wait clip came
    // up 0.7 s late.
    // Emil 12 Nov: the next take of the plan goes into its own hidden element (the pool above), and on a computer the one
    // after it too (second: only into an empty element), so a take is decoded to its first frame well before its step
    preloadNext:(clip,second=false)=>{if(!cur||unusedLine(clip.url)||(second&&POOL<4))return;prepareIn(dealerLineUrl(clip.url,$('#dealerLanguage').value)??dealerClipUrl(clip.url,clip.variant),'deal',second)?.ready.catch(()=>{});},
    // the takes of seats other players sit at (shared-table.js: the owners changed), in the background
    warmSeats:(seats,language)=>{if(!tableMediaReady)return;for(const t of tableClipTiers(seats,language))for(const url of [...t.first,...t.next])videoBuffer.load(url,5).catch(()=>{});},
    warmPlan:plan=>{unclaspFor(plan);const first=plan?.steps?.find(s=>s.clip)?.startAt;if(first)settleIdleBy(first);for(const step of plan?.steps??[])if(step.clip&&!unusedLine(step.clip.url))videoBuffer.load(dealerLineUrl(step.clip.url,$('#dealerLanguage').value)??dealerClipUrl(step.clip.url,readyVariant(plan,step)),0).catch(()=>{});},
    // Kevin 27 Oct ("hon måste gå tillbaka till startpositionen innan ny utdelning"): a table step that arrives while a
    // random idle is mid-take waits for that take's last frame (VILA, at most ~1.6 s) instead of cutting it; the step
    // then starts from its timeline offset (play: timelineTime), so the cards land when they would have anyway.
    // Kevin 23 Nov ("när Paow delar ut första kortet så stelnar det"): only an idle still PLAYING is waited for. One that has
    // already reached its last frame (settleIdleBy lands it ~120 ms before the round's first take) has no end left to wait
    // for: finish() had run, the step was parked for good and the first card's take never showed. She stood on the idle's
    // last frame for 2.5 s, the card appeared by itself, and the next take cut in.
    playNow:item=>{yieldAnswer();
      const on=playing?.item??currentItem,v=cur;
      if(on?.kind==='idle'&&!on.chain&&finishCurrent&&v&&!v.ended&&Number.isFinite(v.duration)&&v.duration-v.currentTime>1/24&&v.duration-v.currentTime<=1.8&&item.kind==='shared-game'&&!pendingStep){pendingStep=item;return;}
      pendingStep=null;if(finishCurrent)finishCurrent(true);holdUntil=0;running=true;play(item);},
    // A line over the clips: its sound plays on top of the deal, no idle starts until it ends. True when this viewer hears
    // the language the mouth was synced to (else the line plays without the mouth).
    lips,
    atRest:()=>!running&&!loading,
    hold:ms=>{holdUntil=Math.max(holdUntil,Date.now()+ms);},
    // tyst (Emil 6 Nov, mouthFirst): her mouth is not here in time, so the words are shown and the voice is never played
    speak:(t,offsetMs,remainMs,{tyst=false}={})=>{
      const lang=$('#dealerLanguage').value,url=voiceUrl(t,lang);
      if(!url)return false;
      if(t.kind==='answer')render({who:'astrid',text:t.text});   // the answer's words appear as he starts saying them (a cheer for the winners is said and captioned, never written in the chat: Emil 14 Oct)
      if(tyst){voices.release(url);   // its sound will not be played: the pool element is free again (Kevin 23 Nov, voice-pool.js)
        const words=t.clip?.text??t.text;if(words){talkCaption=words;talkCaptionUntil=Date.now()+remainMs;showCaption(words);setTimeout(()=>{if(Date.now()>=talkCaptionUntil&&caption.textContent===talkCaption.replace(/—/g,', '))showCaption(null);},remainMs+50);}return false;}
      // his mouth is synced to him resting, dealing or on the talk's own idle chain, never to a random idle gesture: a random
      // idle playing now gives way (to his still, or to the chain the table names)
      const onItem=playing?.item??currentItem;
      if(onItem?.kind==='idle'&&!onItem.chain&&finishCurrent&&!landIdle(onItem)){const v=cur;finishCurrent(true);v?.classList.remove('on');v?.pause();}
      // one voice at a time: a remark of his still waiting or playing gives way to the talk track
      for(let i=queue.length-1;i>=0;i--)if(queue[i].kind==='remark')queue.splice(i,1);
      if(onItem?.kind==='remark'&&finishCurrent){const v=cur;finishCurrent(true);v?.classList.remove('on');v?.pause();}
      const a=voices.take(url),at=performance.now();a.volume=audio.settings.voice;a.muted=!(unlocked&&audio.settings.enabled);
      voices.seek(a,()=>(offsetMs+performance.now()-at)/1000);
      const end=()=>{voiceOvers.delete(a);if(!voiceOvers.size&&!currentItem?.sound)audio.speech(false);};
      a.onended=a.onerror=end;voiceOvers.add(a);a.play().then(()=>audio.speech(true)).catch(end);
      holdUntil=Math.max(holdUntil,Date.now()+remainMs+300);
      const words=t.clip?.text??t.text;
      if(words){talkCaption=words;talkCaptionUntil=Date.now()+remainMs;showCaption(words);setTimeout(()=>{if(Date.now()>=talkCaptionUntil&&caption.textContent===talkCaption.replace(/—/g,', '))showCaption(null);},remainMs+50);}
      return t.kind==='answer'||t.kind==='cheer'||(dealer.lines?.includes(lang)?lang:'en')===t.lang;
    },
    // a line's sound, loaded into a pool element as soon as the table knows the line (speak() then starts it at once)
    warmVoice:t=>{const url=voiceUrl(t,$('#dealerLanguage').value);if(url)voices.warm(url,{until:voiceUntil(t)});},
    // Emil 13 Nov (her voice and her mouth together or neither, shared-table.js syncTalk): is this line's sound down, in a
    // pool element, ready to start at once? Asked every tick before a talk starts; a sound no element holds yet (all were
    // taken when the table named the line) is put into one as soon as one is free.
    voiceReady:t=>{const url=voiceUrl(t,$('#dealerLanguage').value);if(!url)return false;const src=formatUrl(url,'h264'),a=voicePool.pool.find(x=>x.dataset.src===src);if(!a){voices.warm(url,{until:voiceUntil(t)});return false;}return a.readyState>=3&&!a.error;},
    // Emil 6 Nov (a dealer with the shared chat): her voice only with her mouth, and a gesture lands on VILA before she talks
    mouthFirst:Boolean(dealer.sharedChat),
    settle:settleIdleBy,
    // the idle takes a talk at rest runs over (gameTable.idleChain): fetched when the talk is known, before it starts
    warmTakes:takes=>{for(const t of takes)videoBuffer.load(dealer.idles?.find(i=>i.id===t)?.url??dealerClipUrl(`/media/deal/${t}.mp4`),0).catch(()=>{});},
    // The alternative dealer's own remarks wait in the queue, so they never cut into a deal.
    remark:id=>remarkNow(id),
    onEnter:name=>{me=name;who.value=name;store.set('astrid.name',name);if(ws?.readyState===1)ws.send(JSON.stringify({t:'name',name}));if(!greeted){greeted=true;if(!dealer.serverGreets)remarkNow(greetingFor(name));}},
    isReady:()=>$("#gate").classList.contains("off") && !loading && (!running || currentItem?.kind==='idle'),
    onBusy: busy => {
      for (const button of document.querySelectorAll('.grid button')) button.disabled = busy;
    },
  });
  $("#playerName").value=store.get("astrid.name")||"";
  // Manual event broadcasting is disabled on public tables.
  // Start one full-quality idle. Never flood the connection with decorative clips.
  next();
}).catch(() => sys(txt("clipLibraryFailed"), "err"));
connect();

// SV2-838 (Oleh): Table chat is the chat's tab (chat-tabs.js): it shows the chat on every layout, closing Demo
// information when that is open; on a phone a second tap on the open drawer folds it. Its lit state follows the chat's
// real visibility (syncChatIcon), so on a wide window - where the chat column always shows - it is lit from the start.
const demoInfoOpen = () => { const d = $("#demoInfo"); return Boolean(d && !d.hidden); };
const closeDemoInfo = () => document.dispatchEvent(new Event('demoinfo:close'));   // demo-info-panel.js listens
$("#toggleChat").addEventListener("click", () => {
  const side = document.querySelector('.side');
  const r = tableChatTap({ phone: phone(), demoOpen: demoInfoOpen(), chatOpen: side.classList.contains('chat-open') });
  if (r.closeDemo) closeDemoInfo();
  side.classList.toggle('chat-open', r.chatOpen);
  syncChatIcon();
  if (r.chatOpen && !phone()) $("#input")?.focus({ preventScroll: true });
});
document.addEventListener('demoinfo', () => syncChatIcon());   // Back to chat / Escape / the link: the tabs follow

// Kevin 20 Oct: the chat icon in the header is always there (as at Evolution). It opens the chat where it lives on
// this screen: the phone's dock (chat-open) or the desktop's panel, reopening a panel closed with "Close chat"
// (panel-toggle.js), and puts the cursor in the message field. On a phone a second tap folds the dock again.
const phone = () => matchMedia('(max-width: 820px)').matches;
const chatVisible = () => { const log = $("#log"); return Boolean(log && log.offsetParent !== null && !document.querySelector('.app')?.classList.contains('panel-closed')); };
function syncChatIcon() { const b = $("#chatIcon"), on = chatVisible(); $("#toggleChat")?.setAttribute('aria-expanded', String(on)); if (!b) return; b.setAttribute('aria-expanded', String(on)); b.setAttribute('aria-label', on ? txt('closeChat') : txt('openChat')); if (on) { unread = 0; $("#chatBadge").hidden = true; } }
let unread = 0;
function noteUnread() { if (chatVisible() || document.hidden === false && chatVisible()) return; unread++; const b = $("#chatBadge"); if (b) { b.textContent = unread > 9 ? '9+' : String(unread); b.hidden = false; } }
$("#chatIcon")?.addEventListener("click", () => {
  const app = document.querySelector('.app'), side = document.querySelector('.side');
  if (window.deskMode?.on && chatVisible()) { $("#hidePanel")?.click(); return; }   // the desktop table: a second tap folds the see-through chat away (Emil 27 Oct)
  // SV2-838: a closed panel comes back first, Demo information gives way to the chat, then a phone folds/opens the drawer (chat-tabs.js)
  const r = chatIconTap({ phone: phone(), panelClosed: app.classList.contains('panel-closed'), demoOpen: demoInfoOpen(), chatOpen: side.classList.contains('chat-open') });
  if (r.showPanel) $("#showPanel")?.click();
  if (r.closeDemo) closeDemoInfo();
  side.classList.toggle('chat-open', r.chatOpen);
  syncChatIcon();
  if (!r.focus) return;
  const input = $("#input");
  if (input) { input.focus({ preventScroll: phone() }); if (!phone()) input.scrollIntoView({ block: 'nearest' }); }
});
$("#showPanel")?.addEventListener("click", syncChatIcon);
$("#hidePanel")?.addEventListener("click", syncChatIcon);
addEventListener('resize', syncChatIcon);
syncChatIcon();

// ------------------------------------------------------------------ dealer ---
// Per-viewer dealer picker: swaps the filmed dealer, never the round or the shoe.
{
  if (isAlternative) {
    // Static copy names the dealer; show the one this viewer picked.
    document.title = document.title.replaceAll("Astrid", dealer.name);
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.nodeValue.includes("Astrid") && !n.parentElement.closest("#log")) n.nodeValue = n.nodeValue.replaceAll("Astrid", dealer.name);
    for (const el of document.querySelectorAll("[aria-label*=Astrid],[placeholder*=Astrid]")) {
      for (const a of ["aria-label", "placeholder"]) if (el.getAttribute(a)) el.setAttribute(a, el.getAttribute(a).replaceAll("Astrid", dealer.name));
    }
  }
  const still = document.querySelector("#stage .still");
  // A phone taller than 9:16 leaves a band under the plate: fill it with a blurred copy of the room, not black.
  if (still) still.addEventListener("load", () => document.documentElement.style.setProperty("--plate-bg", `url("${still.currentSrc}")`));   // on <html>: the stage band and the desktop page both use it
  // a keyed dealer stands in the chosen room; one built with a table picture of his own (dealers.js plate) stands at that
  if (still) { still.src = dealer.keyed ? dealer.plate ?? savedRoom().still : dealer.still; still.alt = `${dealer.name} at the blackjack table`; }
  // The desktop table (desk-mode.js, desk.css) is for a green-screen dealer only, in the room widened behind the frame.
  window.deskMode?.setKeyed(!!dealer.keyed);
  // his own table has its own widened picture for the desktop table, or none: then the frame lies over a blurred copy of it
  if (dealer.keyed) window.deskMode?.setRoom(dealer.plate ? { id: dealer.id, wide: dealer.plateWide } : savedRoom());
  // Kevin 23 Nov: his own table comes in layers when his build has them: the room behind it and the felt's colour are the
  // table's choices (own-table.js). The flat picture above shows until the layers are put together.
  const own = dealer.keyed ? ownTable(dealer, { still, stage: document.querySelector("#stage") }) : null;
  if (dealer.keyed) fetch("/api/clips").then(r => r.json()).then(m => {
    const at = Object.fromEntries(m.deal.map(d => [d.id.replace("deal_pos", "").replace("deal_", ""), [d.kort.cx, d.kort.cy]]));
    at.dealer = at.dealer ?? [540, 895]; at.hole = [540, 895];
    createDealerLayer({ stage: document.querySelector("#stage"), still: dealer.keyed.still, land: dealer.land, cardAt: t => at[t], faceAt: (track, t) => faceAtTime(track, t) ?? backAtTime(track, t), scale: dealer.layerScale ?? .8, inFrames: dealer.ready?.in ?? 0, finished: !!dealer.ready,
      keyHalf: dealer.ready?.card ? [Math.ceil(dealer.ready.card[0] / 2) + 4, Math.ceil(dealer.ready.card[1] / 2) + 4] : [38, 48], lips, mint: dealer.keyed?.mint, bodyCut: dealer.keyed?.bodyCut, shade: dealer.keyed?.shade, despill: dealer.keyed?.despill, packed: !!dealer.keyed?.packed, jersey: dealer.keyed?.jersey,
      cardOut: track => Boolean(dealer.keyed?.packed && dealer.faceTracks?.[track]?.out) });   // his filmed card is out of these clips already (tracks.json out)
  }).catch(() => {});
  // A studio table keeps the dealer it was built with (its deals are timed on his takes).
  const dealerChoices = tableDealer ? [DEALERS[tableDealer]] : Object.values(DEALERS);
  const picker = document.querySelector("#dealerPick");
  if (picker) {
    picker.innerHTML = dealerChoices.map(d => `<option value="${d.id}">${d.label ?? d.name}</option>`).join("");
    picker.value = dealer.id;
    picker.addEventListener("change", () => {
      if (gameTable?.playing) { picker.value = dealer.id; sys(txt("changeDealerBetween")); return; }
      chooseDealer(picker.value);
    });
  }
  // Left panel: pick the dealer by face, and the room behind a keyed dealer.
  const faces = document.querySelector("#studioDealers"), rooms = document.querySelector("#studioRooms"), note = document.querySelector("#studioNote");
  if (faces && rooms) {
    faces.innerHTML = dealerChoices.map(d => `<button type="button" class="studio-face" data-dealer="${d.id}" aria-pressed="${d.id === dealer.id}"><img src="${d.face}" alt=""><span>${d.label ?? d.name}</span></button>`).join("");
    faces.addEventListener("click", e => {
      const b = e.target.closest("[data-dealer]");
      if (!b || b.dataset.dealer === dealer.id) return;
      if (gameTable?.playing) { note.textContent = txt("changeDealerBetween"); return; }
      chooseDealer(b.dataset.dealer);
    });
    // a dealer at a table of his own chooses among HIS rooms (the walls behind his table); every other green-screen dealer
    // among the game's four
    const mine = own ? dealer.ownTable.rooms.map(r => ({ id: r.id, name: r.name, thumb: `${dealer.ownTable.dir}rooms/${r.id}-thumb.jpg?v=${dealer.ownTable.v}` })) : null;
    const room = own ? own.room() : savedRoom(), pick = own || (dealer.keyed && !dealer.plate);
    rooms.innerHTML = (mine ?? ROOMS).map(r => `<button type="button" class="studio-room" data-room="${r.id}" aria-pressed="${!!pick && r.id === room.id}" ${pick ? "" : "disabled"}><img src="${r.thumb}" alt=""><span>${r.name}</span></button>`).join("");
    note.textContent = own ? "" : dealer.plate ? txt("ownTableNote", { dealer: dealer.name }) : dealer.keyed ? "" : txt("ownRoomNote", { dealer: dealer.name });
    rooms.addEventListener("click", e => {
      const b = e.target.closest("[data-room]");
      if (!b || b.disabled) return;
      if (own) own.setRoom(b.dataset.room);
      else { const r = ROOMS.find(x => x.id === b.dataset.room); chooseRoom(r.id); if (still) still.src = r.still; window.deskMode?.setRoom(r); }
      for (const x of rooms.children) x.setAttribute("aria-pressed", String(x === b));
    });
  }
}
