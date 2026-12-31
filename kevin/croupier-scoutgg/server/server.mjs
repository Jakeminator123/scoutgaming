import { errors, reasonOf, whereOf } from './errors.mjs';   // Kevin o1795173774199: nothing fails silently
import {createPresentationReader} from './presentation.mjs';
// Astrid lipsync-demo 2.0 — delat bord där flera chattar med dealern samtidigt, plus ett API som kundens
// riktiga spel kan koppla in (se INTEGRATION.md).
//
//   webbsidan        public/ (startbild, idle-loop, svarsklipp, spelhändelser)
//   rummet           WebSocket på /            — chatt, svar och spelhändelser till alla vid bordet
//   API              /api/*                     — chat, speak, event, clips, health
//   GPU-arbetaren    WebSocket /lipsync-worker  — RunPod-arbetaren ringer upp hit (sessionsläge)
//
// Nycklarna i .env lämnar aldrig servern.

import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { createErrlog, createErrorAlerts } from "./errlog.mjs";
import { createSessionLog } from "./session-log.mjs";
import { createLipMiss } from "./lip-miss.mjs";
// Kevin 19 Nov: one error logger behind every route, WebSocket message, game action, job and worker event (errlog.mjs):
// JSON lines to stderr (journald / Cloud Logging), the Slack webhook grouped and rate-limited, global catchers installed.
const errlog = createErrlog({ alerts: createErrorAlerts() });
errlog.installGlobal();
import { createReadStream, statSync, readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { pipeline } from "node:stream";
import path from "node:path";
import { WebSocketServer, WebSocket } from "ws";
import { ROOT, loadEnv, need, MISSING_PROVIDERS, providersDegraded } from "./env.mjs";
import { createTableService } from "./table-service.mjs";
import { encodingFor, compressedFile } from "./compress-static.mjs";
import { createSafetyAudit } from './safety-audit.mjs';
import { authorized,sameOrigin,createRateLimit,guestToken,clientAddress } from './request-safety.mjs';
import { RESPONSES,approvedSpeech,localResponse } from './dealer-policy.mjs';
import {localizeResponse,personalizedGreeting} from './dealer-responses-localized.mjs';
import {speechBank} from '../public/dealer-language.js';
import { factId, tableFact, roundResult } from './table-facts.mjs';
import { dealerTalk } from './dealer-chat.mjs';
import { createDealerMemory } from './dealer-memory.mjs';
import { draggeSay, draggeVoice, draggeVoiceReady, draggeWarm, hasVoice, podServes, runpodKey, useCartesia, useLipsyncPod } from './dragge-voice.mjs';
import { createSharedTable, sessionName, auditRoomName } from "./shared-table.mjs";
import { createStudioTables, sweepPlayTables, playDealers, playLangs, LOGO_MAX, DEALER_LANGS, TEMPOS as TABLE_TEMPOS } from "./studio-tables.mjs";
import { createRouletteRoutes } from "./roulette-routes.mjs";
import { createRouletteRounds } from "./roulette-rounds.mjs";
import { jurisdictionTiming } from "./jurisdiction-timing.mjs";
import { createRouletteChat } from "./roulette-chat.mjs";
import { createBlackjackChatt, tableNow, CHAT_DEALERS, CALLS_LATE, chatDealersFromEnv } from "./blackjack-bordchatt.mjs";
import { createBlackjackPrat } from "./blackjack-prat.mjs";
import { createBoSession } from "./bo-session.mjs";
import { createOperatorControls } from "./operator-controls.mjs";
import { createOperatorRoutes } from "./operator-routes.mjs";
import { createDemoGate } from "./demo-gate.mjs";
import { createStudioActivity, sidOf } from "./studio-activity.mjs";
import {createDealerGameTools,gameStateIntent,tableFactForVoice} from './dealer-game-tools.mjs';

import { auditAuthorized } from './audit-access.mjs';
import {OpenClaw} from './openclaw.mjs';
import {integrationIndex,eventEvidence} from './integration-index.mjs';
import { classifyManifest, mediaInventory } from './media-registry.mjs';
import { RorligLipsync, kartaFor, mp4Duration } from './rorlig-lipsync.mjs';
import { bodyClipAt } from '../public/idle-chain.js';   // the idle clip the pages show at a moment (the mouth is mapped on it)
import { createLappLager } from './lapp-lager.mjs';
import { createForvarm } from './lapp-forvarm.mjs';
import { _aac as aac, _koda as koda, NIVAER, forsprang } from './roulette-lipsync.mjs';   // slow internet (Emil 6 Nov): the roulette's voice and levels
import { createAlerts } from './alerts.mjs';
import { createRunpodNotice } from './runpod-notice.mjs';
import { noStoreFor } from '../vendor/croupier/no-store.mjs';   // 368e 20 Nov: no CDN may keep an /api/ or /bo/ answer
// Kevin 23 Oct: lip-sync and callback failures to the webhook in ALERT_WEBHOOK_URL (server/alerts.mjs), else to the log
const alerts = createAlerts();
import { liveDealers } from './local-dealers.mjs';   // sets globalThis.LOCAL_DEALERS (and LOCAL_LIVE) before dealers.js adds the local-only dealers
import { DEALERS } from '../public/dealers.js';   // the dealers' idle lists (which takes a chain at rest is laid from)

loadEnv();
chatDealersFromEnv();   // a BJ_CHAT_DEALERS in .env (the chat dealers' module was loaded before it was read)
const { ServerlessLipsync, sessionUrlFrom } = await import("./serverless.mjs");
const { PodLipsyncPool } = await import("./pod-lipsync.mjs");
const { Gemini } = await import("./llm.mjs");
const { CartesiaTTS, FREJA } = await import("./cartesia.mjs");
const { Astrid } = await import("./astrid.mjs");

const PORT = Number(process.env.PORT ?? 8600);
const PUBLIC = path.join(ROOT, "public");
const ANSWERS = path.join(ROOT, "answers");
const {manifest:MANIFEST,registry:MEDIA_REGISTRY} = classifyManifest(JSON.parse(readFileSync(path.join(PUBLIC, "media", "manifest.json"), "utf8")));
const AUDIT_TOKEN=process.env.GAME_AUDIT_TOKEN??'';
const mediaRegister=mediaInventory(PUBLIC,MEDIA_REGISTRY);
const readPresentation=createPresentationReader();
// Table Studio signs in with the back office accounts; only a signed-in BO user may create tables.
const bo=createBoSession();
const LOG_MAX = 40;
const NAMES = ["Guest", "Visitor", "Player", "Friend", "Newcomer", "Regular"];
const API_TOKEN = process.env.API_TOKEN ?? "";   // satt → POST /api/* kräver "Authorization: Bearer <token>"

mkdirSync(ANSWERS, { recursive: true });
mkdirSync(path.join(ROOT, "data"), { recursive: true });
const tableDb = process.env.TABLE_DB ?? path.join(ROOT, "data", "demo.sqlite");
// Kevin 23 Nov ("du måste ha koll på sessionloggen live och så ser du vad jag ser medans jag testar"): the local game's
// live session log (session-log.mjs; the page reports through POST /api/sessionlog, public/sessionlog.html shows it). Only
// where SESSION_LOG=1 (a local .env): never on staging or production. The server's own lip-sync lines join it.
const sessionLog = process.env.SESSION_LOG === "1" ? createSessionLog({ file: path.join(ROOT, "data", "session-log.jsonl") }) : null;
// Kevin 27 Nov ("error logging so ... we catch the mouth missed"): every stretch of a spoken line that a page drew with a
// missing, far-borrowed or off-box mouth (public/lip-miss.js), kept beside the table database and in the error log
// (lip-miss.mjs). Always on, everywhere; the page sends nothing when nothing was wrong.
const lipMiss = createLipMiss({ file: path.join(path.dirname(tableDb), "lip-miss.jsonl"), errlog });
// the newest change time among the page's own code files (public/*.js, *.css, *.html), read at most every two seconds
let pageCodeRead = 0, pageCodeV = 0;
function pageCodeVersion() {
  if (Date.now() - pageCodeRead > 2000) {
    pageCodeRead = Date.now(); let v = 0;
    try { for (const f of readdirSync(PUBLIC)) if (/\.(js|css|html)$/.test(f)) v = Math.max(v, statSync(path.join(PUBLIC, f)).mtimeMs); } catch {}
    pageCodeV = Math.round(v);
  }
  return pageCodeV;
}
sessionLog?.teeErrors();              // the error logs' lines (stderr)
sessionLog?.followAudit(tableDb);     // the table database's audit trail: bets, moves, plans, settlements
sessionLog?.teeConsole(/arbetare uppkopplad|kopplade ner|podden |: fel |för långsam|för sent|samma karta|refused|^larm|Error/);   // not its line per rendered call, nor the warm-up
// the open table an anonymous visitor of /studio/ is sent to (Kevin 18 Nov, o1794996051945): Paow, English, desktop
const STUDIO_ANON_TABLE = process.env.STUDIO_ANON_TABLE || "prive-blackjack-161";
const MAINTENANCE_DEFAULT = "We are currently doing maintenance work. The dealer may not speak for a while.";
// The dealers' memory of each visitor lives next to the table database.
// A studio slug never takes over a room people already play at (the public "astrid" room included).
const activity = createStudioActivity(path.join(path.dirname(tableDb), "studio-activity.sqlite"), tableDb);   // per sign-in: studio-activity.mjs
const studioTables = createStudioTables(path.join(path.dirname(tableDb), "studio-tables.json"), { reserved: slug => slug === "astrid" || shared.hasRoom(slug) || Boolean(roulette.tables.get(slug)) });
const dealerMemory = createDealerMemory(path.join(path.dirname(tableDb), "dealer-memory.sqlite"));
const safetyAudit=createSafetyAudit(tableDb);
const chatLimit=createRateLimit();
const apiLimit=createRateLimit({limit:20});
const demoGate=createDemoGate(), demoLimit=createRateLimit({limit:10});   // Play demo password: see demo-gate.mjs
const playLimit=createRateLimit({limit:20});   // GET /play: 20 new tables a minute per address (Kevin/Support 24 Nov)
const localQA=process.env.RUNPOD_API_KEY==='local-qa-disabled';
// Emil 10 Nov: the game's dealers, Paow and Astrid 2.0 (studio-tables.mjs DEALER_LANGS); the others are in the git tag
// arkiv/blackjack-alla-dealers-2026-11-10 (docs/FORENKLING-2026-11-10.md).
const GAME_DEALERS=Object.keys(DEALER_LANGS);
// Kevin 28 Oct: dealers that exist only on this machine (LOCAL_DEALERS=adebayor in the local .env, never prod or staging):
// the page learns them from /local-dealers.js and dealers.js adds them; their takes are built by verktyg/adebayor-live.mjs
const LOCAL_DEALERS=(process.env.LOCAL_DEALERS??'').split(',').map(s=>s.trim()).filter(Boolean);
// Take lengths of the ready dealers (built by croupier-dealer-dragge/build_ready_dealer.py); a studio table with one of them deals on his own timing.
// His moving idles (Kevin 20 Oct): the dealer's H3 idles in dealers.js (takes from VILA to VILA, like the deals: Dragan's
// in his take folder v2/, Astrid 2.0's in idle-v2/) are takes the lip-sync worker can map, so a line or answer said at
// rest runs over a chain of them instead of the still (shared-table.mjs withIdle, rorlig-lipsync.mjs idleChain). Frames
// are read from each file; a dealer with Kling loops (dur 5.04, not rest-to-rest takes) or missing files rests on the
// still as before. The worker image must carry these takes under the same names.
// Kevin 22 Nov: a dealer built live in Klippstudio keeps his idles in his build folder (live-<stamp>/, local-dealers.mjs)
// Kevin 24 Nov 09:15 ("why is he stale freeze"): a build keyed by CorridorKey plays its idles from ck/ (dealers.js); without
// (?:ck/)? none of them matched, the server laid no idle chain under his talk and the page held a still while he spoke.
const idleTakes=id=>(DEALERS[id]?.idles??[]).flatMap(i=>{const m=new RegExp(`^/media/dealers/${id}/(v2|idle-v2|live-[0-9-]+)/(?:ck/)?([a-z0-9]+)\\.mp4`).exec(i.url);if(!m||!(i.dur<5))return [];try{const frames=Math.round((mp4Duration(readFileSync(path.join(PUBLIC,'media','dealers',id,m[1],m[2]+'.mp4')))??0)*24);return frames>0?[{take:m[2],frames,vikt:i.vikt??1,calm:Boolean(i.calm),head:Boolean(i.head),once:Boolean(i.once),...(i.fas?{fas:i.fas}:{}),...(i.from&&i.from!=='vila'?{from:i.from}:{}),...(i.to&&i.to!=='vila'?{to:i.to}:{})}]:[];}catch{return [];}});
// Emil 28 Oct / 10 Nov: the dealers whose deal takes run at a table's tempo (studio-tables.mjs TEMPOS): both of them.
const TEMPO_DEALERS=GAME_DEALERS;
const READY_TAKES=Object.fromEntries([...GAME_DEALERS,...LOCAL_DEALERS].map(id=>{try{const dir=path.join(PUBLIC,'media','dealers',id,'v2');return [id,{...JSON.parse(readFileSync(path.join(dir,'meta.json'),'utf8')),dir:`/media/dealers/${id}/v2/`,idle:idleTakes(id),calmTalk:Boolean(DEALERS[id]?.calmTalk)}];}catch{return [id,null];}}));
// Lip sync on the moving clips (rorlig-lipsync.mjs, Emil 12 Oct): a ready dealer speaks his lines while he deals. On only
// on staging (its host), or where RORLIG_ENDPOINT_ID / RORLIG=1 says so: production keeps today's speech steps.
let publicOrigin = process.env.RORLIG_PUBLIC_URL ?? "";
const dealerOf = room => studioTables.get(room)?.dealer ?? room;
// Emil 14 Oct: a ready dealer's variants of the lines that repeat most (bust_1 … bust_7, blackjack and twentyone called as the
// card lands, win = "congratulations to the winners"): one at random each time (shared-table.mjs variantOf). Counted over
// all the languages he has, with their length in his first language (the step's length when no lip-sync worker is warm).
// dealerbust (Axelio fdec6f40): its variants 2 and 3 alternate, the retired dealerbust_1 never (shared-table.mjs variantOf)
const VARIED = ['bust', 'blackjack', 'twentyone', 'win', 'dealerbust'];
for (const [id, t] of Object.entries(READY_TAKES)) {
  if (!t) continue;
  const dir = path.join(PUBLIC, 'media', 'dealers', id, 'repliker');
  // a language is a folder with his takes in it: a release built over the previous one keeps the folders of deleted takes,
  // empty (Kevin's deploy 10 Nov: the Portuguese and Korean folders), and an empty one would make every line count as missing
  let langs = []; try { langs = readdirSync(dir).filter(l => /^[a-z]{2}$/.test(l) && readdirSync(path.join(dir, l)).some(f => f.endsWith('.mp4'))).sort(); } catch {}
  const has = x => langs.length > 0 && langs.every(l => existsSync(path.join(dir, l, `${x}.mp4`)));
  // what he actually says in each line, per language (repliker/<lang>/texter.json): the table's caption, never Astrid's text
  t.texts = {}; for (const l of langs) { try { t.texts[l] = JSON.parse(readFileSync(path.join(dir, l, 'texter.json'), 'utf8')); } catch {} }
  t.variants = {}; t.durs = {};
  for (const ev of VARIED) {
    let n = 0; while (has(`${ev}_${n + 1}`)) n++;
    if (n < (ev === 'win' ? 1 : 4)) continue;   // only the new sets (Astrid 2.0 keeps her three settle lines)
    t.variants[ev] = n;
    for (let k = 1; k <= n; k++) { try { t.durs[`${ev}_${k}`] = mp4Duration(readFileSync(path.join(dir, langs.includes('en') ? 'en' : langs[0], `${ev}_${k}.mp4`))) ?? 2; } catch {} }
  }
  if (!t.variants.twentyone) t.variants = {};   // all or nothing: the calls and the cheer come together
  // SV2-950: what her check of the hole card gave (no blackjack; insurance loses; insurance pays), one of her takes at random
  for (const ev of ['peekclear', 'insuranceloses', 'insurancepays']) {
    let n = 0; while (has(`${ev}_${n + 1}`)) n++;
    if (!n) continue;
    t.variants[ev] = n;
    for (let k = 1; k <= n; k++) { try { t.durs[`${ev}_${k}`] = mp4Duration(readFileSync(path.join(dir, langs.includes('en') ? 'en' : langs[0], `${ev}_${k}.mp4`))) ?? 2; } catch {} }
  }
}
// Emil 12 Oct: on staging a signed-in back office user can give the voice and lip-sync keys once (/studio/lipsync.html),
// instead of the server's env file. They live next to the table database (0600), never in git; env always wins.
const RORLIG_KEYS = path.join(path.dirname(tableDb), "rorlig-keys.json");
const SPEED_BYTES = randomBytes(2_000_000);   // the line's speed probe (GET /api/speed, public/net-probe.js)
// SV2-898: the line check's say per environment, without a code change. NETCHECK_BLOCK=0: a notice only, the table is
// never closed to a visitor. NETCHECK_LIMITS: other limits than net-probe.js GRANS, as JSON
// ({"block":{"mbit":1.5,"rtt":600,"loss":8},"warn":{"mbit":4,"rtt":250,"loss":2}}, any part of it).
const NETCHECK = (() => { let grans = null; try { grans = JSON.parse(process.env.NETCHECK_LIMITS ?? "null"); } catch {} return { blockera: process.env.NETCHECK_BLOCK !== "0", ...(grans && typeof grans === "object" ? { grans } : {}) }; })();
const KEY_ENV = { runpod: "DRAGGE_RUNPOD_API_KEY", elevenlabs: "ELEVENLABS_VIDEO_KEY" };
const savedKeys = () => { try { return existsSync(RORLIG_KEYS) ? JSON.parse(readFileSync(RORLIG_KEYS, "utf8")) : {}; } catch { return {}; } };
for (const [k, name] of Object.entries(KEY_ENV)) { const v = savedKeys()[k]; if (v && !process.env[name]) process.env[name] = v; }
const rorligOn = () => process.env.RORLIG !== "0" && Boolean(process.env.RORLIG_ENDPOINT_ID || process.env.RORLIG === "1" || /(^|\/\/|\.)staging\./.test(publicOrigin));
// Emil 6 Nov: the mouths of Astrid's recorded calls kept and sent again at once (lapp-lager.mjs), and made ahead for every
// hit at every seat, language and tempo while her tables are quiet (lapp-forvarm.mjs)
const lappLager = createLappLager(path.join(path.dirname(tableDb), "lapp-lager"), { wants: (dealer, talk) => CHAT_DEALERS.includes(dealer) && talk.kind === "line" && CALLS_LATE.events.includes(talk.event) });
const lastLive = new Map(), live = dealer => lastLive.set(dealer, Date.now());   // a table of his played (the warm-up waits)
const makeRorlig = apiKey => new RorligLipsync({
  cache: lappLager,
  onLine: r => lipMiss.line(r),   // how every lip-synced line went: a line without a mouth or with a late one is kept (lip-miss.mjs)
  alert: alerts,
  endpointId: process.env.RORLIG_ENDPOINT_ID ?? "mq7eiwanda72fg",
  // Emil 7 Nov (kevin-staging): Astrid on the roulette's serverless endpoint (4090/5090, the GPUs the game will run on),
  // workers shared with the roulette (its template carries both her avatars): one session per table in play, three per
  // worker. Kevin's pod still dials for her; it is kept connected and not used (noPods).
  // Emil 11 Nov (idle-v3): Paow on the same endpoint and workers: her new idles and their mouths are only in the avatar
  // the endpoint's image carries (Kevin's pod e2e has her old takes), so his pod is kept connected and not used for her either.
  endpoints: { astrid2: process.env.RORLIG_ASTRID_ENDPOINT_ID ?? "h3f2ss0wdbu7wp", paow: process.env.RORLIG_PAOW_ENDPOINT_ID ?? "h3f2ss0wdbu7wp" },
  noPods: (process.env.RORLIG_NO_PODS ?? "astrid2,paow").split(",").map(s => s.trim()).filter(Boolean),
  apiKey,
  publicBase: () => publicOrigin,
  publicDir: PUBLIC,
  dealers: (process.env.RORLIG_DEALERS ?? GAME_DEALERS.join(",")).split(",").map(s => s.trim()).filter(Boolean),
  log: s => console.log(s),
  // each piece goes out with its bytes right behind it on the room socket: no request of its own, which at the start of a
  // round queued behind the clip downloads and came too late for the first frames
  // Emil 6 Nov (slow internet, the roulette's levels): at a chat dealer's table a page that asked for a lower quality (its
  // own measure, {t:'nat'}) gets the piece coded again (NIVAER, once per piece and level); sent: when it left, so the page
  // can measure how long a piece takes to reach it and be decoded
  onPiece: (room, talk, meta, bytes) => { const m = { t: "lip", talk, ...meta, bytes: true, sent: Date.now() };
    for (const c of clients) if (c.session === room && c.readyState === WebSocket.OPEN) {
      if (!c.niva) { c.send(JSON.stringify(m)); c.send(bytes); continue; }
      // Emil 12 Nov ("very low quality lip sync", on a fast line): sent is when THIS page's piece leaves. It was stamped
      // before the piece was coded again for a lower level (~140 ms), so a page on level 1 or 2 measured the server's own
      // work as its line (213 ms a piece where level 0 took 65), counted 2.7x / 7.5x as a full piece, and never climbed back.
      pieceAt(talk, meta, bytes, c.niva).then(b => { if (c.readyState === WebSocket.OPEN) { c.send(JSON.stringify({ ...m, sent: Date.now(), q: b ? c.niva : 0 })); c.send(b ?? bytes); } });
    } },
});
// the key Paow's voice already uses (local QA disables only Astrid's); given later on /studio/lipsync.html it starts then
let rorlig = runpodKey() ? makeRorlig(runpodKey()) : null;
// The warm-up of the dealers' calls (Emil 6 Nov Astrid, 11 Nov Paow too: her "Too many" and "21" came without her mouth
// while Astrid's were kept): every chat dealer's calls after a hit made ahead, only in the languages she has in the game
// (DEALER_LANGS: Astrid English, Paow Swedish and English) and at the tempos a table can have (Normal 1.5x, Fast 2x).
// It starts once the lip sync is on (a key given later on /studio/lipsync.html too) and works only while no table of a
// chat dealer has played for 20 s (they share the GPU), one call at a time per dealer.
const forvarm = new Map();
setInterval(errlog.guard(() => {
  if (!rorlig || !rorligOn()) return;
  for (const d of CHAT_DEALERS) {
    if (forvarm.has(d) || !READY_TAKES[d] || !rorlig.dealers.includes(d)) continue;
    forvarm.set(d, createForvarm({ rorlig, lager: lappLager, dealer: d, ready: READY_TAKES[d], langs: DEALER_LANGS[d] ?? ["en"], tempos: TABLE_TEMPOS,
      quiet: () => CHAT_DEALERS.every(x => Date.now() - (lastLive.get(x) ?? 0) > 20_000) }));
  }
}, 'job:forvarm'), 30_000).unref?.();
// operator controls (Kevin o1794936117430, ON-032/ON-033): player blocks and games switched off, from the BO, in the audit chain
// SV2-901: a roulette switch names a known table - the default room 'demo' (roulette-routes.mjs) or a roulette Table Studio table
const operatorControls = createOperatorControls(tableDb, { games: ['blackjack', 'roulette'], tables: (game) => (game === 'roulette' ? ['demo', ...(roulette?.tables?.list?.() ?? [])] : null) });   // roulette: its bets go through the server-side roulette (roulette-rounds.mjs)
const operatorRoutes = createOperatorRoutes({ controls: operatorControls, bo, body: (...a) => body(...a), json: (...a) => json(...a),
  limit: a => apiLimit(a), address: req => clientAddress(req), auditToken: AUDIT_TOKEN });
// eCOGRA ON-042: each table's jurisdiction timing (JURISDICTION, JURISDICTION_TABLES; jurisdiction-timing.mjs), checked here at start
const timingFor = jurisdictionTiming(process.env);
// Kevin 28 Oct: the maintenance banner follows RunPod (server/runpod-notice.mjs): open lip-sync alerts, no worker ready
// for the dealer, a low balance, or MAINTENANCE_NOTICE=1 by hand; tracked in the log and /api/lipsync-status
// Kevin 23 Nov (a new GPU box whose boot was cut short: only the moving lip sync came up, not the answers' pod): Paow spoke
// with her mouth from our own worker while her table said "We are currently doing maintenance work. The dealer may not
// speak for a while" (RunPod's balance under 10 $ and a reserve order RunPod refused). A dealer was counted as served by a
// dial-in worker only when the answers' pod was ready (podServes). A ready dial-in pod of the moving lip sync serves him
// just as well: the players' banner is about whether he speaks. RunPod's alerts themselves, the lobby and
// /api/lipsync-status are unchanged, and so is a dealer on a serverless session.
const servedByPod = dealer => podServes(dealer) || Boolean(rorlig && rorligOn() && rorlig.podReady?.(dealer));
const runpodNotice = createRunpodNotice({ alerts, rorlig: () => rorlig, rorligOn, servedElsewhere: servedByPod, apiKey: runpodKey() || (localQA ? null : process.env.RUNPOD_API_KEY) || null });
const shared = createSharedTable(tableDb, {manifest:MANIFEST,operator:operatorControls.check,operatorFeature:operatorControls.checkFeature,timingFor,onWelcome:welcomeGuest,callsLate:room=>CHAT_DEALERS.includes(dealerOf(room))?CALLS_LATE:null,limitsFor:room=>studioTables.limitsFor(room),languageFor:room=>studioTables.get(room)?.lang,languagesFor:room=>globalThis.LOCAL_LIVE?.[dealerOf(room)]?.lines??null,readyFor:room=>READY_TAKES[studioTables.get(room)?.dealer??room]??null,tempoFor:room=>TEMPO_DEALERS.includes(dealerOf(room))?studioTables.tempoFor(room):1,
  talk:room=>{const d=dealerOf(room);stillCheck(d);return rorlig&&rorligOn()&&rorlig.ready(d)?{line:(clip,language)=>rorlig.line(d,clip.url,language),idle:rorlig.idleTakes(d)}:null;},   // idle: the idle takes a connected worker can map (the chain at rest is laid from these)
  // the winners of a round by name, live in his voice over whatever he shows (Emil 14 Oct); without a warm worker the table
  // plays his recorded "congratulations to the winners" instead
  winners:room=>{const d=dealerOf(room);return rorlig&&rorligOn()&&rorlig.ready(d)&&hasVoice(d)&&draggeVoiceReady(d)?(names,language,notBefore)=>{cheerWinners(room,d,names,language,notBefore).catch(e=>console.log(`vinnarna: ${e.message}`));}:null;},
  onPlan:(room,plan,ready,{nya,omplanera,steg,talks,waits})=>{if(!rorlig)return;const d=dealerOf(room);rorlig.activity(d,room);live(d);
    const karta=kartaOf(steg,ready,talks,waits);
    // a line or answer still speaking when this plan's cards come: its frames changed, so it gets a map over the new takes,
    // FIRST (it is on screen now) and only from the frame where the new cards start (the frames before are with the viewers)
    const first=plan.steps.find(x=>x.clip)?.startAt??Date.now();
    for(const t of omplanera)if(rorlig.index(t.id))rorlig.speak(d,room,t,karta(t),{fran:Math.max(0,Math.floor((first-t.kartaStart)*24/1000)-6)});
    for(const t of nya)rorlig.speak(d,room,t,karta(t));
    respeakOthers(room,d,karta,talks,[...omplanera,...nya]);}});
const dealerGameTools=createDealerGameTools(shared);
// errlog (codex2, Kevin 19 Nov): the table's game actions (join/bet/ready/act hit-stand-double-split/insurance/leave …) at one
// boundary, run(token, input): logged with the action, table, seat and the hashed player. rule: a plain Error ('Betting is
// closed', 'Wait for your turn' …) is a WARNING, a TypeError or SQLite error an ERROR with an alarm. table-service still
// answers 400 with the error's text, as before. The table's own functions are unchanged.
const table = createTableService(tableDb, { shared: { ...shared, run: errlog.wrap(shared.run, { fn: "table:run", rule: true,
  ctx: (token, input) => ({ action: input?.op ?? "state", session: input?.session, seat: input?.seat ?? input?.seats?.[0], player: token, requestId: input?.requestId }) }) } });
const tableTick = setInterval(errlog.guard(()=>shared.tick(), 'tick:shared'),250);
// /play tables (Kevin/Support 24 Nov): every minute, one older than 15 min with nobody seated is forgotten (studio-tables.mjs).
setInterval(()=>{try{sweepPlayTables(studioTables,shared.activeRooms?.()??[]);}catch(e){console.error("play sweep:",e.message);}},60000).unref();
// Emil's dedicated pod: one engine per dealer, each dials /lipsync-worker?avatar=<id>. Astrid always uses it when the
// token is set; Paow only when listed in LIPSYNC_POD_DEALERS (e.g. "paow"), else her RunPod endpoint.
const pod = process.env.LIPSYNC_POD_TOKEN ? new PodLipsyncPool({
  token: process.env.LIPSYNC_POD_TOKEN,
  name: process.env.LIPSYNC_POD_NAME ?? "mässpodden",
  log: (s) => console.log(s),
  onStatus: (text) => broadcast({ t: "status", text },null),
}) : null;
if (pod) useLipsyncPod(pod, (process.env.LIPSYNC_POD_DEALERS ?? "").split(",").map(s => s.trim()).filter(Boolean));
const lip = pod ? pod.for(process.env.LIPSYNC_POD_AVATAR ?? "astrid_spel2x") : new ServerlessLipsync({
  endpointId: need("RUNPOD_ENDPOINT_ID"),
  apiKey: need("RUNPOD_API_KEY"),
  sessionUrl: sessionUrlFrom(path.join(ROOT, "public-url.txt")),
  log: (s) => console.log(s),
  onStatus: (text) => broadcast({ t: "status", text },null),
  ordersFile: path.join(ANSWERS, ".sessioner.json"),
});
const tts = new CartesiaTTS({ key: need("CARTESIA_API_KEY"), voiceId: process.env.CARTESIA_VOICE ?? FREJA, log: (s) => console.log(s) });
useCartesia((text, language) => tts.say(text, language));   // Astrid 2.0 answers in Astrid's own voice (Emil 14 Oct)
const astrid = new Astrid({
  llm: process.env.DEALER_LLM_PROVIDER==='openclaw' ? new OpenClaw({url:need('OPENCLAW_PRODUCT_SPEECH_URL'),token:need('OPENCLAW_PRODUCT_SPEECH_TOKEN'),audit:r=>{safetyAudit.write(r);shared.recordSpeechDecision(r);}}) : new Gemini({ key: need("GEMINI_API_KEY"), model: process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite", audit:r=>safetyAudit.write(r) }),
  tts,
  lipsync: (pcm, rate) => lip.lipsync(pcm, rate),
  answersDir: ANSWERS,
});
astrid.onBusy = (on, queued) => broadcast({ t: "thinking", on, queued },null);

// ------------------------------------------------------------------ rummet ---
const clients = new Set();
const logs = new Map();
const roomAccess=new Map();
const roomLog=id=>{const time=Date.now();for(const [key,at] of roomAccess)if(time-at>1800000){logs.delete(key);roomAccess.delete(key);}if(!logs.has(id)){if(logs.size>=1000){const oldest=roomAccess.keys().next().value;logs.delete(oldest);roomAccess.delete(oldest);}logs.set(id,[]);}roomAccess.set(id,time);return logs.get(id);};
let seq = 0;

const send = (ws, o) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o)); };
function broadcast(o, session = "astrid", except = null) { for (const c of clients) if(c!==except&&(session == null || c.session===session))send(c, o); }
function remember(e,session="astrid") { const log=roomLog(session);log.push(e); while (log.length > LOG_MAX) log.shift(); }

/** Shared chat reply; clients reveal its text when the matching voice clip starts. */
function chat(who, text, session="astrid", guestToken=null) {
  const lang=shared.presentationContext(session).language;
  const policy=localResponse(text);
  if(policy==='privacy'){
    const reply=localizeResponse(RESPONSES.privacy,lang);
    broadcast({t:'notice',text:reply},session);
    safetyAudit.write({event:'chat_blocked',decision:'personal_data'});
    return Promise.resolve({text:reply,lang});
  }
  remember({ who, text },session);
  broadcast({ t: "said", who, text },session);
  // Kevin 24 Oct: only a chat to the first Astrid starts her lip-sync GPU (the others speak through their own paths)
  if(!localQA&&!hasVoice(dealerOf(session)))lip.notifyActivity("chattmeddelande");
  const id = `r${randomId()}`;
  const intent=policy==='support'?null:gameStateIntent(text);
  let job;
  if(intent) {
    const context=shared.presentationContext(session);
    const game=dealerGameTools.read_public_game_state({session,guestToken,playerName:who});
    shared.recordSpeechDecision({...context,decision:'tool_call',responseId:'read_public_game_state',requestId:id});
    job={kind:'game-fact',lang,gameFact:dealerGameTools.makeReply(intent,game,lang)};
  } else {
    job={kind:'chat',text,lang,getContext:()=>shared.presentationContext(session)};
  }
  return astrid.enqueue({
    ...job,
    onText: (reply) => broadcast({ t: "reply", id, to: who, text: reply },session),
  }).then((r) => {
    if(r.silent)return r;
    remember({ who: "astrid", text: r.text, url: r.url, ms: r.ms },session);
    broadcast({ t: "answer", id, to: who, ...r },session);
    return r;
  }, (e) => { broadcast({ t: "error", id, text: "The voice connection is unavailable. Please try again." },session); throw e; });
}

/** Dragge or Paow, a viewer's alternative dealer: exact table facts (hand, last round, turn, shoe,
 *  balance) or an in-character reply through the Scout subscription agent, guarded, with his memory
 *  of the visitor. Text and his lip-synced voice arrive together; the clip only plays for viewers
 *  who chose him. Anything about the asker's own game goes to the asker only (it can hold a balance). */
// how long a chat answer waits for the dealer's lip-synced voice before it goes out as text; local tests of a slow engine
// (LatentSync on our own GPU, Kevin 22 Nov) raise it in .env
const VOICE_WAIT_MS = Number(process.env.VOICE_WAIT_MS) || 12000;
// Klippstudio's off-list (Kevin 22 Nov: "kan ta bort och lägga till", "motion tracking av/på"): idle clips taken out of play and
// card tracks switched off per dealer, read on every page load (/local-dealers.js) so a change shows on the next reload
const ksOff = () => { try { return JSON.stringify(JSON.parse(readFileSync(path.join(PUBLIC, "media", "dealers", "klippstudio-av.json"), "utf8"))); } catch { return "{}"; } };
// Emil 12 Oct: a dealer with a warm lip-sync worker on the moving clips speaks over whatever he shows (between rounds
// over the chain of his idle takes, shared-table.mjs withIdle): the voice joins the table's talk track and the worker
// syncs his mouth to those very frames (rorlig-lipsync.mjs). Recorded lines pushed back by it are re-sent.
const canTalkMoving = dealer => Boolean(rorlig && rorligOn() && rorlig.ready(dealer) && hasVoice(dealer) && draggeVoiceReady(dealer));
// Kevin 23 Nov (16:06 ks-paow: the "21" nobody saw her say, 38 and 51 frames with no mouth; 16:19 my own room, 153 frames):
// a line's mouth was mapped on the line's OWN idle chain, but the pages show ONE body: the chain of the first talk in the
// room's list that has a clip at that moment, also one that was laid earlier and has ended (its last clip plays out), then
// the wait's (shared-table.js idleChain). A call said after a card was mapped on the new wait's clips while every page still
// showed the clips of her table talk laid over the wait BEFORE the card: not one patch fitted. The map is now laid with the
// pages' own rule over the room's whole talk track (public/idle-chain.js bodyClipAt); a flexible talk keeps its own chain.
function kartaOf(steg, ready, talks, waits) {
  return t => kartaFor(steg, t.kartaStart, Math.ceil((t.endAt - t.kartaStart) * 24 / 1000) + 20, { restEnd: ready?.restEnd ?? [], idle: t.idle ?? [],
    ...(talks && !t.flex ? { body: at => bodyClipAt(talks, waits, at) } : {}) });
}
// ... and whatever changes the talk track or the waits (a plan, an answer) may change the body under every OTHER line still
// to be heard: each gets its map again from the frame on screen now. A map that asks for nothing new is kept as it is
// (rorlig-lipsync.mjs speak: sameMapFrom), so this costs the worker nothing unless a body really changed.
function respeakOthers(room, dealer, karta, talks, done = []) {
  const skip = new Set(done.map(t => t.id)), now = Date.now();
  for (const t of talks ?? []) {
    if (skip.has(t.id) || t.flex || t.endAt <= now || !rorlig.index(t.id)) continue;
    rorlig.speak(dealer, room, t, karta(t), { fran: Math.max(0, Math.floor((now - t.kartaStart) * 24 / 1000) - 6) });
  }
}
function sendTalk(room, dealer, { talk: spoken, moved, steg, ready, talks, waits }, pcm = null) {
  rorlig.activity(dealer, room); live(dealer);
  const karta = kartaOf(steg, ready, talks, waits);
  rorlig.speak(dealer, room, spoken, karta(spoken), pcm ? { pcm } : {});
  for (const t of moved) rorlig.speak(dealer, room, t, karta(t));   // recorded lines that now come after it
  respeakOthers(room, dealer, karta, talks, [spoken, ...moved]);
  return spoken;
}
async function speakOnTalkTrack(room, dealer, text, language, notBefore = null) {
  const pcm = await draggeVoice(text, language, { dealer }), dur = pcm.length / 48000;
  // Emil 6 Nov (slow internet, the roulette's forsprang): at a chat dealer's table the voice starts late enough for the
  // slowest page at the table to have its mouth (pages report how long a piece takes them, {t:'nat'}), at most 10 s
  // staging 6 Nov: the worker sends her mouth about in real time, ~0.5 s ahead of her voice: with the table's 1.6 s the page
  // had 0.3 s of it at her first word and the reply became text. 2.5 s, as the roulette's LEAD for the same reason.
  const slow = CHAT_DEALERS.includes(dealer) ? Math.max(CHAT_LEAD, Math.min(10_000, forsprang(dur, styckMax(room)))) : 0;
  const spoken = sendTalk(room, dealer, shared.addTalk(room, { text, lang: language, dur, lead: slow, ...(notBefore ? { notBefore } : {}) }), pcm);   // notBefore: a line of her show starts a breath after the last one (blackjack-prat.mjs)
  if (CHAT_DEALERS.includes(dealer)) voiceAac(spoken.id, pcm);
  return spoken;
}
// Slow internet (Emil 6 Nov, as at the roulette): her voice as AAC (~6 kB/s instead of the WAV's 48 kB/s, which took the
// bandwidth her mouth needs), 32 kb/s for a page on the lowest level; mouth pieces coded again per level (NIVAER).
const aacs = new Map(), lowered = new Map(), CHAT_LEAD = 2500;
function voiceAac(id, pcm) {
  aacs.set(id, { at: Date.now(), pcm, k48: aac(pcm, 48), k32: null });
  for (const [k, v] of aacs) if (Date.now() - v.at > 600_000) aacs.delete(k);
}
async function voiceFor(id, q) {
  const v = aacs.get(id);
  if (!v) return null;
  if (q >= 2) v.k32 ??= aac(v.pcm, 32);
  const wait = new Promise(r => setTimeout(() => r(null), 1500));
  return (await Promise.race([q >= 2 ? v.k32 : v.k48, wait])) ?? (q >= 2 ? await Promise.race([v.k48, wait]) : null);
}
function pieceAt(talk, meta, bytes, q) {
  const key = `${talk}:${meta.del}:${meta.ver ?? 1}:${q}`;
  if (!lowered.has(key)) { lowered.set(key, koda(bytes, q)); if (lowered.size > 2000) lowered.delete(lowered.keys().next().value); }
  return lowered.get(key);
}
// the slowest page at the table: ms a mouth piece takes it to arrive and be decoded (reported within the last 30 s)
const styckMax = room => Math.max(0, ...[...clients].filter(c => c.session === room && Date.now() - (c.natAt ?? 0) < 30_000).map(c => c.styck ?? 0));
// Kevin 23 Oct: the dealer's own recorded remarks, which played as clips lip-synced on his still, are said over his idle or
// wait chain on the moving clips instead: his recorded line on the talk track, the worker fetching its voice. Only when
// his worker is warm; else the viewer plays the clip as before. The table hears them all: chatter ("Take your time…"),
// the new round ("Ny runda, nya kort…", placebets), table talk, the win-streak banter, the recorded greeting of a dealer
// the server does not greet (Astrid 2.0). (The remarks on a hit or a stand are gone, Emil 10 Nov.) A player's private lines (his hand facts, his own round result) never
// come here. The same line within 8 s at one table is said once (several viewers ask for it).
const REMARK_TALK = /^((chatter[12]|placebets)_[1-3]|table_(trust|cash)_1|banter_1|greet_[a-z]{2,16})$/, lastRemark = new Map();
// A dealer the moving lip sync serves, at a table now, with no worker ready: his lines fall back to the still (alerts)
function stillCheck(dealer) {
  if (!(rorlig && rorligOn() && rorlig.dealers.includes(dealer))) return;
  if (rorlig.ready(dealer)) alerts.ok('stillbild', dealer);
  else alerts.fail('stillbild', dealer, 'lines fall back to the still picture: no lip-sync worker ready');
}

function speakRemark(room, id) {
  if (typeof id !== 'string' || !REMARK_TALK.test(id)) return false;
  const dealer = dealerOf(room);
  stillCheck(dealer);
  if (!(rorlig && rorligOn() && rorlig.ready(dealer))) return false;
  // Emil 6 Nov: where she talks on her own (blackjack-prat.mjs) the recorded small talk is not said as well (it would talk
  // over hers): handled, so the viewer does not play its clip either. Her calls and the hit/stand remarks stay.
  if (pratAt(room) && /^(chatter[12]_|table_|banter_)/.test(id)) return true;
  const key = `${room}:${id.replace(/_\d+$/, '')}`;
  if (Date.now() - (lastRemark.get(key) ?? 0) < 8000) return true;
  const language = shared.language(room), clip = { id, url: `/media/repliker/${id}.mp4` };
  const line = rorlig.line(dealer, clip.url, language) ?? rorlig.extraLine(dealer, id, language);
  if (!line) return false;
  lastRemark.set(key, Date.now());
  // ljud: the viewer plays the line's own file (an extra line has no shared clip its language lookup knows)
  sendTalk(room, dealer, shared.addTalk(room, { kind: 'line', event: id.replace(/_\d+$/, ''), clip, line: line.url, lang: line.lang, dur: line.dur, ljud: line.url }));
  return true;
}

// privat (Emil 6 Nov, a chat dealer's table): a question about the asker's own money is not shown to the table either
async function talkReply(ws, text, dealer, { privat = false } = {}) {
  const language=shared.language(ws.session), id=`r${Date.now().toString(36)}`;
  if(privat)send(ws,{ t: "said", who: ws.name, text });
  else{broadcast({ t: "said", who: ws.name, text },ws.session);remember({ who: ws.name, text },ws.session);}
  send(ws,{t:'thinking',on:true,queued:0});
  // Memory only per visitor cookie (Svenska Spel rehearsal 12 Oct): keyed by IP, everyone in one office shared it, names included.
  const view=shared.snapshot(ws.session, ws.guest), visitor=ws.guest?dealerMemory.key(ws.guest):null, fid=factId(text);
  let reply, talk=null;
  if(fid)reply=tableFact(fid,view,language);
  else {
    const past=visitor?dealerMemory.recall(visitor,dealer):{known:false,text:'You have never met this player before.',lines:[]};
    const facts=[tableFact('hand',view,'en'),tableFact('last',view,'en')].join(' ');
    talk=await dealerTalk({text,dealer,language,facts,history:past.lines,memory:past.text,playerName:view.me?.name??ws.name}).catch(()=>null);
    reply=talk?.text??localizeResponse(RESPONSES[localResponse(text)??'social'],language);
    if(talk&&visitor)dealerMemory.remember(visitor,dealer,{name:view.me?.name??ws.name,said:text,reply,note:talk.note});
  }
  if(!privat)remember({ who: "astrid", text: reply },ws.session);
  const out=m=>fid?send(ws,m):broadcast(m,ws.session);
  // Emil 12 Oct: with a warm lip-sync worker on the moving clips he answers over whatever he shows, also while he deals:
  // the voice joins the table's talk track and the worker syncs his mouth to those very frames (rorlig-lipsync.mjs).
  // A fact about the asker's own game stays private (his clip, to him only), so it keeps the old path.
  if(!fid&&talk&&canTalkMoving(dealer)){
    try{
      const spoken=await speakOnTalkTrack(ws.session,dealer,reply,language);
      out({t:'answer',id,to:ws.name,text:reply,dealer,talk:spoken.id});
      send(ws,{t:'thinking',on:false,queued:0});
      alerts.ok('chatt_utan_rost',dealer);
      return;
    }catch(e){console.log(`läppsynk rörlig: svaret tar den vanliga vägen (${e.message})`);}
  }
  // His lip-synced voice when it is ready in time; a cold GPU never keeps the player waiting for the words.
  const clip=hasVoice(dealer)&&draggeVoiceReady(dealer)&&(fid||talk)?draggeSay(reply,language,ANSWERS,{dealer}).catch(()=>null):null;   // Dragge and Paow speak; Astrid keeps her pipeline
  const voiced=clip?await Promise.race([clip,new Promise(r=>setTimeout(()=>r(null),VOICE_WAIT_MS))]):null;
  out({t:'answer',id,to:ws.name,text:reply,dealer,...(voiced?{url:voiced.url,engine:voiced.engine??null}:{})});
  send(ws,{t:'thinking',on:false,queued:0});
  if(hasVoice(dealer)){if(voiced)alerts.ok('chatt_utan_rost',dealer);else alerts.fail('chatt_utan_rost',dealer,clip?`the answer came as text only: the voice was not ready in ${VOICE_WAIT_MS/1000} s`:'the answer came as text only: no voice or lip sync ready');}
}

// A chat dealer's reply to the table (blackjack-bordchatt.mjs, Emil 6 Nov): said on the talk track with her moving lip sync,
// its words shown when her voice starts; with no warm worker, as text only (never her voice without her mouth).
// textOk false (her own talk, blackjack-prat.mjs): no worker, nothing said.
async function speakAnswer(room, dealer, text, language, { textOk = true, notBefore = null } = {}) {
  const id = `r${Date.now().toString(36)}`;
  if (canTalkMoving(dealer)) {
    try {
      const spoken = await speakOnTalkTrack(room, dealer, text, language, notBefore);
      remember({ who: "astrid", text }, room);
      broadcast({ t: 'answer', id, text, dealer, talk: spoken.id }, room);
      alerts.ok('chatt_utan_rost', dealer);
      return { id: spoken.id, startAt: spoken.startAt };
    } catch (e) { console.log(`läppsynk rörlig: svaret blir text (${e.message})`); }
  }
  if (!textOk) return null;
  remember({ who: "astrid", text }, room);
  broadcast({ t: 'answer', id, text, dealer }, room);
  alerts.fail('chatt_utan_rost', dealer, 'the answer came as text only: no lip sync ready');
  return null;
}

// "Grattis Anders och Emil!": the names of the players up on the round, said once the last card has landed
// Kevin 24 Nov: Spanish at the live dealers' tables (shared-table.mjs languagesFor)
const CHEER = { sv: ['Grattis', 'och'], en: ['Congratulations,', 'and'], es: ['¡Felicitaciones,', 'y'] };
function cheerText(names, language) {
  const [hi, and] = CHEER[language] ?? CHEER.en;
  return `${hi} ${names.length > 1 ? `${names.slice(0, -1).join(', ')} ${and} ${names.at(-1)}` : names[0]}!`;
}
async function cheerWinners(room, dealer, names, language, notBefore) {
  // Emil 18 Nov: at a table where she talks on her own, her own words about the round in place of the fixed line
  // (blackjack-prat.mjs rundtext: written while her hand is played; the fixed line when it is not there in time)
  const egen = pratAt(room) ? await bjPrat.rundtext(room, names, language).catch(() => null) : null;
  const text = egen ?? cheerText(names, language), pcm = await draggeVoice(text, language, { dealer });
  const { talk: spoken, moved, steg, ready, talks, waits } = shared.addTalk(room, { kind: 'cheer', text, lang: language, dur: pcm.length / 48000, notBefore });
  rorlig.activity(dealer, room);
  const karta = kartaOf(steg, ready, talks, waits);
  rorlig.speak(dealer, room, spoken, karta(spoken), { pcm });
  for (const t of moved) rorlig.speak(dealer, room, t, karta(t));
  respeakOthers(room, dealer, karta, talks, [spoken, ...moved]);
}

/** Serhiy: a visitor on two boxes who lost one and won or pushed the other heard only the table's
 *  one outcome clip. When the client sees its round settle it asks for this; the line is built
 *  from that visitor's own settlement (never client text), only when the results are mixed, and
 *  comes in a lip-synced clip of the dealer the visitor watches, to that visitor only. Once per
 *  round per connection. */
async function roundResultReply(ws, roundId, dealer) {
  if (typeof roundId !== 'string' || ws.resultFor === roundId) return;
  const language = shared.language(ws.session);
  const text = roundResult(shared.snapshot(ws.session, ws.guest), roundId, language);
  if (!text) return;
  ws.resultFor = roundId;
  const id = `x${Date.now().toString(36)}`;
  const alt = [...GAME_DEALERS, ...LOCAL_DEALERS].includes(dealer) ? dealer : null;   // her own voice, not the classic Astrid's pipeline (+ local dealers: Adebayor)
  let voiced = null;
  if (localQA) voiced = null;
  else if (alt) voiced = hasVoice(alt) && draggeVoiceReady(alt) ? await Promise.race([draggeSay(text, language, ANSWERS, { dealer: alt }).catch(() => null), new Promise(r => setTimeout(() => r(null), VOICE_WAIT_MS))]) : null;
  else voiced = await astrid.enqueue({ kind: 'game-fact', lang: language, gameFact: tableFactForVoice(text, language) }).catch(() => null);
  send(ws, { t: 'answer', id, to: ws.name, text, ...(alt ? { dealer: alt } : {}), ...(voiced?.url ? { url: voiced.url, ...(voiced.dur ? { dur: voiced.dur } : {}) } : {}) });
}

/** Exakt text (ingen LLM) — t.ex. dynamiska spelrepliker från kundens spel. */
function speak(text) {
  if(!approvedSpeech(text))throw new Error('Speech must use a reviewed response');
  if(!localQA)lip.notifyActivity('speak');
  const id = `s${Date.now().toString(36)}`;
  return astrid.enqueue({ kind: "speak", text, lang:shared.presentationContext('astrid').language }).then((r) => {
    broadcast({ t: "answer", id, to: null, ...r, spoken: true });
    return r;
  });
}

/** Förproducerat klipp (replik eller utdelning) till alla vid bordet. */
const lastVariant = new Map();   // händelse → senast spelade variant (samma två gånger i rad låter inspelat)

/** Händelse ("blackjack") → slumpad variant, aldrig samma som förra gången; exakt id ("blackjack_2") → den. */
function pickVariant(id) {
  const v = MANIFEST.handelser?.[id]?.varianter;
  if (!v?.length) return id;
  const pool = v.length > 1 ? v.filter((x) => x !== lastVariant.get(id)) : v;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  lastVariant.set(id, pick);
  return pick;
}

function event(requested,session="astrid") {
  const id = pickVariant(requested);
  const language=shared.presentationContext(session).language;
  const line = speechBank(MANIFEST,language).find((l) => l.id === id);
  const deal = MANIFEST.deal.find((d) => d.id === id);
  const clip = line ?? deal;
  if (!clip) return null;
  const msg = { t: "play", id, event: line?.event ?? id, url: clip.url, text: line?.text ?? null, sound: Boolean(line), dur: clip.dur, kort: deal?.kort ?? null };
  broadcast(msg,session);
  return msg;
}

// Kevin 23 Oct (prod, cold worker): the first visitor at an empty table joins ~3 s before the lip-sync worker the page
// woke is up; the greeting then took the old lip-synced clip, missed VOICE_WAIT_MS and came as text only. It waits for
// the moving worker this long (it is ordered now if it was not), then plays the dealer's own recorded greeting.
const WELCOME_WORKER_MS = 8000;
async function movingWorkerFor(dealer, ms = WELCOME_WORKER_MS) {
  if (canTalkMoving(dealer)) return true;
  if (!(rorlig && rorligOn() && rorlig.dealers.includes(dealer) && READY_TAKES[dealer] && hasVoice(dealer) && draggeVoiceReady(dealer))) return false;
  rorlig.activity(dealer);
  // Kevin 23 Oct: only for a worker that is up or on its way (Mårten's table waited 8 s for one no pod carried)
  if (!rorlig.coming(dealer)) return false;
  for (const end = Date.now() + ms; Date.now() < end;) { await new Promise(r => setTimeout(r, 250)); if (canTalkMoving(dealer)) return true; }
  return false;
}
// The dealer's own recorded greeting (repliker/<lang>/greet_guest.mp4, no name) with its caption, or null.
function recordedGreeting(dealer, language) {
  const texts = READY_TAKES[dealer]?.texts ?? {}, lang = texts[language] ? language : 'en';
  if (!texts[lang] || !existsSync(path.join(PUBLIC, 'media', 'dealers', dealer, 'repliker', lang, 'greet_guest.mp4'))) return null;
  return { url: `/media/dealers/${dealer}/repliker/${lang}/greet_guest.mp4`, text: texts[lang].greet_guest ?? null };
}

async function welcomeGuest({session,name}) {
  if(pratAt(session))return;   // Emil 6 Nov: she welcomes them herself, by name and from her memory (/api/table join, blackjack-prat.mjs)
  const lang=shared.presentationContext(session).language,text=personalizedGreeting(name,lang),id=`g${randomId()}`,dealer=dealerOf(session);
  // Kevin 23 Oct: Dragan and Paow greet in their own voice too (the greeting was Astrid's only, so their tables just read
  // it): over their idle takes on the moving clips when the worker is warm (or within WELCOME_WORKER_MS), else in their
  // own recorded greeting, never late and never as text only.
  if(await movingWorkerFor(dealer)){
    try{
      const spoken=await speakOnTalkTrack(session,dealer,text,lang);
      remember({who:'astrid',text},session);
      broadcast({t:'answer',id,to:name,text,dealer,talk:spoken.id},session);
      return;
    }catch(e){console.log(`läppsynk rörlig: hälsningen tar den vanliga vägen (${e.message})`);}
  }
  const recorded=recordedGreeting(dealer,lang);
  if(recorded){
    remember({who:'astrid',text:recorded.text??text,url:recorded.url},session);
    broadcast({t:'answer',id,to:name,text:recorded.text??text,dealer,url:recorded.url},session);
    return;
  }
  if(hasVoice(dealer)&&draggeVoiceReady(dealer)){
    const clip=draggeSay(text,lang,ANSWERS,{dealer}).catch(()=>null);
    const voiced=await Promise.race([clip,new Promise(r=>setTimeout(()=>r(null),VOICE_WAIT_MS))]);
    remember({who:'astrid',text,...(voiced?{url:voiced.url,engine:voiced.engine??null}:{})},session);
    broadcast({t:'answer',id,to:name,text,dealer,...(voiced?{url:voiced.url,engine:voiced.engine??null}:{})},session);
    return;
  }
  // localQA only switches off Astrid's own pipeline (RUNPOD_API_KEY placeholder); the moving path above has its own keys
  if(localQA){broadcast({t:'notice',text},session);return;}
  try {
    const result=await astrid.enqueue({kind:'greeting',name,lang});
    remember({who:'astrid',text:result.text,url:result.url,ms:result.ms},session);
    broadcast({t:'answer',id,to:name,...result,spoken:true},session);
  } catch {
    broadcast({t:'notice',text},session);
  }
}

function randomId(){return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`;}

// ------------------------------------------------------------------ http ---
const TYPES = { ".mp3": "audio/mpeg", ".m4a": "audio/mp4", '.wav': 'audio/wav', ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".mp4": "video/mp4", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".ico": "image/x-icon" };

/**
 * Fil med Range-stöd som ALLTID släpper sitt filhandtag (lärdomar från jep-live-blackjack):
 * utan Range spelar iOS Safari inte video alls; utan pipeline tar filhandtagen slut (EMFILE) när
 * mobiler avbryter range-förfrågningar, och processen dör.
 */
function sendFile(req, res, file) {
  let stat;
  try { stat = statSync(file); if (!stat.isFile()) throw 0; } catch { res.writeHead(404).end("inte hittad"); return; }
  const type = TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
  const immutable = /\.(mp4|m4a|png|jpg|webp)$/.test(file);
  const base = {
    "Content-Type": type, "Accept-Ranges": "bytes",
    "Cache-Control": file.startsWith(ANSWERS+path.sep)?"private, no-store":immutable ? "public, max-age=86400" : "no-cache",
    "ETag": `"${stat.mtimeMs.toString(36)}-${stat.size.toString(36)}"`,
  };
  // Emil 12 Nov: the game's text files go compressed to a browser that takes it (compress-static.mjs); never a part of one
  const encoding = req.headers.range ? null : encodingFor(file, stat.size, String(req.headers["accept-encoding"] ?? ""));
  const packed = encoding ? compressedFile(file, stat, encoding) : null;
  if (/\.(?:js|mjs|css|html|json|svg)$/i.test(file)) base.Vary = "Accept-Encoding";
  if (packed) {
    base.ETag = `"${stat.mtimeMs.toString(36)}-${stat.size.toString(36)}-${encoding}"`;
    if (req.headers["if-none-match"] === base.ETag) { res.writeHead(304, base).end(); return; }
    res.writeHead(200, { ...base, "Content-Encoding": encoding, "Content-Length": packed.length, "Accept-Ranges": "none" });
    res.end(req.method === "HEAD" ? undefined : packed);
    return;
  }
  if (!req.headers.range && req.headers["if-none-match"] === base.ETag) { res.writeHead(304, base).end(); return; }
  const m = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
  if (m) {
    const start = m[1] ? Number(m[1]) : 0;
    const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
    if (start >= stat.size) { res.writeHead(416, { "Content-Range": `bytes */${stat.size}` }).end(); return; }
    res.writeHead(206, { ...base, "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Content-Length": end - start + 1 });
    return pump(res, createReadStream(file, { start, end }), file);
  }
  res.writeHead(200, { ...base, "Content-Length": stat.size });
  pump(res, createReadStream(file), file);
}

function pump(res, read, file) {
  pipeline(read, res, (err) => {
    if (!err) return;
    if (!["ERR_STREAM_PREMATURE_CLOSE", "ECONNRESET", "EPIPE"].includes(err.code)) errors.error("http", "file.read_failed", { code: err.code, file: path.basename(file) });
    read.destroy();
    if (!res.headersSent) res.writeHead(503).end(); else res.destroy();
  });
}

/** Sökväg under en rot, eller null (ingen ../). */
function inside(root, rel) {
  const p = path.normalize(path.join(root, decodeURIComponent(rel)));
  return p.startsWith(root + path.sep) ? p : null;
}

const json = (res, code, o) => {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control":"no-store" });
  res.end(JSON.stringify(o));
};

function body(req, limit = 20000) {
  return new Promise((ok, bad) => {
    let s = "", size=0, tooBig=false;
    req.on("data", (d) => { if(tooBig)return;size+=d.length;if(size>limit){tooBig=true;s="";bad(new Error("Request too large"));return;}s+=d; });
    req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch { bad(new Error("ogiltig JSON")); } });
  });
}

async function api(req, res, route) {
  if(req.headers.origin&&!sameOrigin(req))return json(res,403,{error:'Invalid origin'});
  if(req.method==='OPTIONS')return json(res,405,{error:'Cross-origin integration is disabled'});
  if(DEMO_GATE_STRICT&&demoGate.on&&['table','chat'].includes(route)){let who=null;try{who=await bo.user(req.headers);}catch{}if(!who)return json(res,401,{error:'Enter the demo password first'});}
  if(route.startsWith('backoffice/'))return json(res,410,{error:'Use the existing backoffice at https://croupier.scoutgg.dev/bo/'});
  if(await operatorRoutes(req,res,route))return;
  if(route.startsWith('internal/game-audit')){
    if(!auditAuthorized(req,AUDIT_TOKEN))return json(res,401,{error:'Internal service authorization required'});
    if(req.method!=='GET')return json(res,405,{error:'Use GET'});
    const query=new URL(req.url,'http://localhost').searchParams;
    if(route==='internal/game-audit/integration'){
      try{return json(res,200,{index:integrationIndex(mediaRegister),events:eventEvidence(shared.backoffice({room:sessionName(query.get('room')??'astrid')}))});}
      catch{return json(res,400,{error:'Invalid integration query'});}
    }
    if(route==='internal/game-audit/media'){
      const asset=mediaRegister.find(m=>m.url===query.get('path')&&m.available);
      if(!asset)return json(res,404,{error:'Registered media not found'});
      res.setHeader('Cache-Control','private, no-store');
      return sendFile(req,res,path.join(PUBLIC,asset.url));
    }
    if(route!=='internal/game-audit')return json(res,404,{error:'Not found'});
    try{return json(res,200,{...shared.backoffice({room:auditRoomName(query.get('room')??'astrid'),before:query.get('before'),shoeId:query.get('shoeId'),view:query.get('view'),from:query.get('from'),to:query.get('to'),playerId:query.get('playerId'),kind:query.get('kind')??'settlements'}),media:query.has('shoeId')||['transactions','operations','workspace'].includes(query.get('view'))?undefined:mediaRegister});}
    catch(e){return json(res,400,{error:e.message});}
  }
  if (req.method === 'GET' && route === 'presentation') {
    // Kevin 22 Nov (the console full of 503s every 5 s): a machine without the BO's design service (BO_DESIGN_OFF=1 in its
    // .env, Kevin's own) answers "nothing new", so the page keeps its built-in design quietly. Staging and prod never set it.
    if (process.env.BO_DESIGN_OFF === '1') { res.writeHead(304); return res.end(); }
    const brand=new URL(req.url,'http://localhost').searchParams.get('brand')||'scout';
    try{const design=await readPresentation(brand),tag='"'+design.revision+'"';res.setHeader('ETag',tag);res.setHeader('Cache-Control','no-cache');if(req.headers['if-none-match']===tag){res.writeHead(304);return res.end();}return json(res,200,design);}
    catch{return json(res,503,{error:'Published design unavailable'});}
  }
  // MEDIA_BASE_URL (e.g. https://media.scoutgg.dev): where the game fetches dealer clips; empty = this host. Unset it to go back.
  if (req.method === "GET" && route === "clips") return json(res, 200, { ...MANIFEST, mediaBase: process.env.MEDIA_BASE_URL ?? "" });
  // GET /api/providers: the provider state - "ok", or "degraded" with the keys this boot ran without
  // (GAME_PROVIDERS_OPTIONAL=1) - so nobody reads a silent dealer as broken code. (/api/health keeps its shape.)
  if (req.method === "GET" && route === "providers") return json(res, 200, { ok: true, providers: providersDegraded() ? "degraded" : "ok", missing: [...MISSING_PROVIDERS] });
  // The line's speed for the loading screen (Emil 19 Nov, public/net-probe.js): N bytes that do not compress, never cached
  // (Content-Encoding identity: the proxy in front leaves them as they are).
  // SV2-898: the line check's say here (the roulette asks for it; the blackjack has it with /api/lip/gpu), and with
  // utfall= one line per measure of a visitor's line (anonymous: the values and what they meant), for statistics
  if (req.method === "GET" && route === "netcheck") {
    const q = new URL(req.url, "http://x").searchParams, num = (k) => (q.get(k) == null || q.get(k) === "" || !Number.isFinite(Number(q.get(k))) ? null : Math.round(Number(q.get(k)) * 1000) / 1000);
    if (["ok", "warn", "block"].includes(q.get("utfall"))) console.log(`netcheck ${JSON.stringify({ game: q.get("game") === "roulette" ? "roulette" : "blackjack", mbit: num("mbit"), rtt: num("rtt"), loss: num("loss"), utfall: q.get("utfall"), dealer: /^[a-z0-9]{1,20}$/.test(q.get("dealer") ?? "") ? q.get("dealer") : null })}`);
    return json(res, 200, NETCHECK);
  }
  if (req.method === "GET" && route === "speed") {
    const n = Math.max(1, Math.min(SPEED_BYTES.length, Math.floor(Number(new URL(req.url, "http://x").searchParams.get("bytes")) || SPEED_BYTES.length)));
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": n, "Cache-Control": "no-store", "Content-Encoding": "identity" });
    return res.end(SPEED_BYTES.subarray(0, n));
  }
  // Mouth patches of a line spoken over the moving clips: the index (catch-up for a late viewer) and each 0.5 s piece.
  // Emil 11 Nov: the blackjack's loading screen (public/gpu-grind.js) holds the game until a warm, working lip-sync worker
  // is there for this dealer, like the roulette's (roulette js/grind.mjs): a connected worker measured at >= 30 frames/s
  // (rorlig ready) that knows the dealer's idle takes (the avatar with them). warm=1: the page waits behind the screen, so
  // the table orders its worker now (activity: one session per table, three tables per worker, a warm one first). No
  // moving lip sync here (production, local): av, the game opens as before.
  if (req.method === "GET" && route === "lip/gpu") {
    const q = new URL(req.url, "http://x").searchParams, d = String(q.get("dealer") ?? "");
    if (!rorlig || !rorligOn() || !READY_TAKES[d] || !rorlig.dealers.includes(d)) return json(res, 200, { redo: true, av: true });
    // Kevin's machine (RORLIG_ENDPOINT_ID=local-none, 22 Nov): nothing to rent, a worker only dials in from our own GPU box.
    // With none connected the table opens without the moving lip sync instead of waiting for a rental that never comes;
    // once the box dials in, the screen waits for it as everywhere else.
    if (process.env.RORLIG_ENDPOINT_ID === "local-none" && !rorlig.workers(d).length) return json(res, 200, { redo: true, av: true });
    // (not live(d): a page waiting is no table played, and the warm-up of her calls goes on meanwhile, 11 Nov)
    if (q.get("warm") === "1") { const s = q.get("session"); rorlig.activity(d, s ? sessionName(s) : null); }
    const kanner = !DEALERS[d]?.idles?.length || rorlig.idleTakes(d).length > 0;
    const redo = rorlig.ready(d) && kanner;
    // fel (Emil 23 Nov): no worker to be had just now (RunPod refused the order, or none came in 3 min): the screen says so
    const fel = redo ? null : rorlig.trouble(d);
    return json(res, 200, { redo, steg: redo ? "redo" : rorlig.workers(d).length ? "ansluter" : "hyr", nat: NETCHECK, ...(fel ? { fel } : {}) });
  }
  if (req.method === "GET" && route.startsWith("lip/") && rorlig) {
    const [, id, del] = route.split("/");
    if (!/^[0-9a-f-]{36}$/.test(id ?? "")) return json(res, 404, { error: "okänd replik" });
    if (del === undefined) { const ix = rorlig.index(id); return ix ? json(res, 200, ix) : json(res, 404, { error: "okänd replik" }); }
    if (del === "ljud") {
      // a chat dealer's voice as AAC (Emil 6 Nov, slow internet); ?q=2 (the lowest level) 32 kb/s; else the WAV, as before
      const small = await voiceFor(id, Number(new URL(req.url, "http://x").searchParams.get("q")) || 0);
      if (small) { res.writeHead(200, { "Content-Type": "audio/mp4", "Content-Length": small.length, "Cache-Control": "private, max-age=600" }); return res.end(small); }
      const wav = rorlig.wav(id);
      if (!wav) return json(res, 404, { error: "inget ljud" });
      res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": wav.length, "Cache-Control": "private, max-age=600" });
      return res.end(wav);
    }
    const sp = new URL(req.url, "http://x").searchParams, piece = rorlig.piece(id, Number(del), Number(sp.get("v")) || 0);
    if (!piece) return json(res, 404, { error: "ingen sådan bit" });
    // Emil 26 Nov (4G): a page catching up asks in its own level (?q=1|2), as its pushed pieces come (pieceAt)
    const q = Math.min(2, Math.max(0, Number(sp.get("q")) || 0)), bytes = q ? (await pieceAt(id, piece.meta, piece.bytes, q).catch(() => null)) ?? piece.bytes : piece.bytes;
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "private, max-age=600" });
    return res.end(bytes);
  }
  // Kevin 28 Oct: the maintenance banner's state for one dealer (or all): the table polls it (maintenance-notice.js)
  if (req.method === "GET" && route === "notice") return json(res, 200, runpodNotice.state(new URL(req.url, "http://x").searchParams.get("dealer") || null));
  // + the dial-in pod (Klippstudio's status line, Kevin 22 Nov): is a worker connected, for which dealers, with what engine
  // Kevin 23 Nov (three rounds played on a page that could not speak: the fix was in the page's code, and that only loads on
  // a reload nobody told the Klippstudio pane to do): the local game's pages ask for the change time of the page's code and
  // reload themselves between rounds when it is newer than what they loaded (session-log.js). Local only, like the log.
  if (sessionLog && req.method === "GET" && route === "pagecode") return json(res, 200, { v: pageCodeVersion() });
  if (sessionLog && route === "sessionlog") {
    if (req.method === "POST") { try { sessionLog.take(await body(req, 400000)); } catch {} return json(res, 200, { ok: true }); }
    return json(res, 200, sessionLog.since(Number(new URL(req.url, "http://x").searchParams.get("after")) || 0));
  }
  if (route === "lipmiss") {
    if (req.method === "POST") { try { lipMiss.take(await body(req, 6000)); } catch {} return json(res, 200, { ok: true }); }
    if (req.method === "GET" && sessionLog) return json(res, 200, lipMiss.state());   // the sums and the last reports: the local game only
  }
  if (req.method === "GET" && route === "lipsync-status") return json(res, 200, { runpod: runpodNotice.state(null), rorlig: rorlig ? { on: rorligOn(), origin: publicOrigin || null, dealers: rorlig.status(), lager: lappLager.size(), forvarm: Object.fromEntries([...forvarm].map(([d, f]) => [d, f.status()])) } : null, ...(rorlig ? {} : { orsak: "ingen RunPod-nyckel" }),
    pod: Boolean(pod), name: pod ? (process.env.LIPSYNC_POD_NAME ?? null) : null, dealers: (process.env.LIPSYNC_POD_DEALERS ?? "").split(",").map(s => s.trim()).filter(Boolean), voiceWaitMs: VOICE_WAIT_MS,
    avatars: pod ? Object.fromEntries([...pod.dealers].map(([a, d]) => [a, { up: d.sessionReady, encoder: d.info.encoder ?? null }])) : {} });
  if (req.method === "GET" && route === "health") {
    return json(res, 200, { ok: true, demo: true });
  }
  if (route === "studio/session") {
    try { return json(res, 200, (await bo.user(req.headers)) ?? {}); }
    catch { return json(res, 503, { error: "Sign-in is unavailable. Try again shortly." }); }
  }
  if (route === "studio/login") {
    if (req.method !== "POST") return json(res, 405, { error: "Use POST" });
    if (!sameOrigin(req)) return json(res, 403, { error: "Invalid origin" });
    if (!apiLimit(clientAddress(req))) return json(res, 429, { error: "Too many attempts. Try again later." });
    try {
      const r = await bo.login(await body(req), clientAddress(req), req.headers["user-agent"]);
      if (r.status === 401) return json(res, 401, { error: "Wrong username or password." });
      if (r.status === 429) return json(res, 429, { error: "Too many attempts. Try again in 15 minutes." });
      if (r.status !== 200 || !r.cookie || !r.who) return json(res, 403, { error: "This account cannot sign in here." });
      res.setHeader("Set-Cookie", r.cookie);
      return json(res, 200, r.who);
    } catch { return json(res, 503, { error: "Sign-in is unavailable. Try again shortly." }); }
  }
  if (route === "studio/logout") {
    if (req.method !== "POST") return json(res, 405, { error: "Use POST" });
    if (!sameOrigin(req)) return json(res, 403, { error: "Invalid origin" });
    res.setHeader("Set-Cookie", bo.logoutCookie(req.headers["x-forwarded-proto"] === "https"));
    return json(res, 200, { ok: true });
  }
  // The signed-in account's own tables (Kevin 12 Oct: an aggregator only sees its own account).
  // What signed-in accounts did in the game, per sign-in (Kevin 12 Oct). Back office admins only; the BO reads it on this host.
  if (route === "studio/activity" && req.method === "GET") {
    let who;
    try { who = await bo.user(req.headers); } catch { return json(res, 503, { error: "Sign-in is unavailable. Try again shortly." }); }
    if (!who || !["admin", "superadmin"].includes(who.role)) return json(res, 403, { error: "Admins only" });
    const q = new URL(req.url, "http://x").searchParams;
    return json(res, 200, activity.list({ user: q.get("user") || null, since: q.get("since") || null }));
  }
  if (route === "studio/mine" && req.method === "GET") {
    let who;
    try { who = await bo.user(req.headers); } catch { return json(res, 503, { error: "Sign-in is unavailable. Try again shortly." }); }
    if (!who) return json(res, 401, { error: "Sign in required" });
    // Everyone with the demo password shares the Test Player account: never list its tables to them (prospects would see each other's).
    if (process.env.DEMO_BO_USER && who.user === process.env.DEMO_BO_USER) return json(res, 200, { tables: [] });
    return json(res, 200, { tables: studioTables.ownedBy(who.user).map(({ owner, logo, ...t }) => ({ ...t, url: studioTables.gameUrl(t) })) });
  }
  // Voice and lip-sync keys for this staging server (see RORLIG_KEYS): which are set, and setting them. Signed-in only.
  if (route === "studio/lipsync-keys") {
    if (!rorligOn()) return json(res, 404, { error: "Only on staging" });
    if (req.method === "POST" && !sameOrigin(req)) return json(res, 403, { error: "Invalid origin" });
    let who;
    try { who = await bo.user(req.headers); } catch { return json(res, 503, { error: "Sign-in is unavailable. Try again shortly." }); }
    if (!who) return json(res, 401, { error: "Sign in required" });
    if (req.method === "POST") {
      if (!apiLimit(clientAddress(req))) return json(res, 429, { error: "Please try again later" });
      let input; try { input = await body(req, 4000); } catch (e) { return json(res, 400, { error: e.message }); }
      const keys = savedKeys();
      for (const k of Object.keys(KEY_ENV)) {
        const v = String(input?.[k] ?? "").trim();
        if (!v) continue;
        if (!/^[A-Za-z0-9_\-]{16,200}$/.test(v)) return json(res, 400, { error: `That ${k} key does not look right` });
        keys[k] = v; process.env[KEY_ENV[k]] = v;
      }
      writeFileSync(RORLIG_KEYS, JSON.stringify(keys), { mode: 0o600 });
      if (keys.runpod) { if (rorlig) rorlig.apiKey = keys.runpod; else rorlig = makeRorlig(keys.runpod); }
      activity.log({ user: who.user, sid: sidOf(req.headers), ip: clientAddress(req), ua: req.headers["user-agent"], kind: "lipsync.keys", table: "", detail: { runpod: Boolean(keys.runpod), elevenlabs: Boolean(keys.elevenlabs) } });
    } else if (req.method !== "GET") return json(res, 405, { error: "Use GET or POST" });
    return json(res, 200, { runpod: Boolean(runpodKey()), elevenlabs: Boolean(process.env.ELEVENLABS_VIDEO_KEY), lipsync: rorlig ? rorlig.status() : null });
  }
  if (await roulette.api(req, res, route)) return;
  // Kevin 22 Nov: Klippstudio (this machine) sets its own table per dealer from its side panel, ks-<dealer>: room, felt,
  // language, limits, tempo and logo. Only where the local .env has KLIPPSTUDIO_TOKEN (never staging or prod) and with it.
  if (route === "studio/klippstudio" && req.method === "POST") {
    if (!process.env.KLIPPSTUDIO_TOKEN || !authorized(req.headers, process.env.KLIPPSTUDIO_TOKEN)) return json(res, 401, { error: "fel eller saknad token" });
    try {
      const input = await body(req, LOGO_MAX + 50000);
      if (!/^[a-z0-9]{1,24}$/.test(String(input?.dealer ?? ""))) throw new Error("Invalid dealer");
      const { owner, ...t } = studioTables.put(`ks-${input.dealer}`, input, "klippstudio");
      return json(res, 200, { ...t, url: studioTables.gameUrl(t) });
    } catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (route === "studio/table") {
    if (req.method === "GET") {
      const t = studioTables.get(new URL(req.url, "http://x").searchParams.get("slug") ?? "");
      if (!t) return json(res, 404, { error: "No such table" });
      const { owner, ...pub } = t;   // the share link is public, the owner's account is not
      return json(res, 200, { ...pub, url: studioTables.gameUrl(pub) });
    }
    if (req.method !== "POST") return json(res, 405, { error: "Use GET or POST" });
    // Creating a table needs a signed-in back office user; the cookie-authenticated POST must come from this site.
    if (!sameOrigin(req)) return json(res, 403, { error: "Invalid origin" });
    let who;
    try { who = await bo.user(req.headers); } catch { return json(res, 503, { error: "Sign-in is unavailable. Try again shortly." }); }
    if (!who) return json(res, 401, { error: "Sign in required" });
    if (!apiLimit(clientAddress(req))) return json(res, 429, { error: "Please try again later" });
    // Room for an operator logo (a data URL up to LOGO_MAX); every other route keeps 20 KB.
    try {
      const input = await body(req, LOGO_MAX + 50000);
      if ((who.hiddenDealers ?? []).includes(input?.dealer)) return json(res, 403, { error: "That dealer is not available for this account" });
      const { owner, ...t } = studioTables.create(input, who.user);
      activity.log({ user: who.user, sid: sidOf(req.headers), ip: clientAddress(req), ua: req.headers["user-agent"], kind: "table.created", table: t.slug, detail: { name: t.name, dealer: t.dealer, room: t.room } });
      return json(res, 201, { ...t, url: studioTables.gameUrl(t) });
    }
    catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method !== "POST") return json(res, 405, { error: "använd POST" });
  if (route !== "table" && !authorized(req.headers,API_TOKEN)) return json(res, 401, { error: "fel eller saknad token" });
  if(route!=='table'&&!apiLimit(clientAddress(req)))return json(res,429,{error:'Please try again later'});
  let b;
  try { b = await body(req); } catch (e) { return json(res, 400, { error: e.message }); }
  if (b && typeof b === "object") req.errctx = { session: b.session, table: b.table };   // errlog: the line of a failure names the table
  try {
    if (route === "table") {
      // a move at a table whose dealer speaks over his clips keeps (or wakes) his lip-sync worker; watching alone does not
      if (rorlig && b?.op && b.op !== "state" && rorligOn()) { try { const room = sessionName(b.session ?? "astrid"); rorlig.activity(dealerOf(room), room); } catch {} }
      const out = table.handle(req, res, b);
      // Emil 6 Nov: her own talk at the table (blackjack-prat.mjs): a poll is a page at the table (not a player), a move makes
      // its player active for 5 min, sitting down gets a welcome by name
      try {
        const roomId = sessionName(b?.session ?? "astrid");
        if (b?.op && pratAt(roomId)) {
          const set = [].concat(res.getHeader("Set-Cookie") ?? []).join(";"), guest = guestToken(req.headers) ?? /astrid_guest=([a-f0-9]{64})/.exec(set)?.[1] ?? null;
          if (b.op === "state") { bjPrat.sedd(roomId, guest); if (b.inne === true) bjPrat.inne(roomId, guest); bjPrat.tick(roomId); }
          else if (b.op === "join") bjPrat.valkommen(roomId, guest, String(b.name ?? "").slice(0, 24)).catch(errlog.catcher({ fn: "prat:valkommen", session: roomId, player: guest }));
          else if (b.op !== "leave") bjPrat.aktiv(roomId, guest, shared.snapshot(roomId, guest).me?.name ?? null);
        }
      } catch (e) { console.log(`blackjack prat: ${e.message}`); }
      if ((b?.op === "join" || b?.op === "leave") && sidOf(req.headers)) {
        // A first visit gets its guest cookie in this very response: take it from there, so the rounds can be linked.
        const set = [].concat(res.getHeader("Set-Cookie") ?? []).join(";"), guest = guestToken(req.headers) ?? /astrid_guest=([a-f0-9]{64})/.exec(set)?.[1] ?? null;
        const ev = { sid: sidOf(req.headers), ip: clientAddress(req), ua: req.headers["user-agent"], kind: b.op === "join" ? "seated" : "left", table: String(b.session ?? "").slice(0, 64), guest };
        bo.user(req.headers).then(w => w && activity.log({ user: w.user, ...ev })).catch(() => {});
      }
      return out;
    }
    if (route === "chat") {
      const text = String(b.text ?? "").trim().slice(0, 280);
      if (!text) return json(res, 400, { error: "text saknas" });
      return json(res, 200, await chat(String(b.who ?? "Player").slice(0, 18), text,'astrid',guestToken(req.headers)));
    }
    if (route === "speak") {
      const text = String(b.text ?? "").trim().slice(0, 280);
      if (!text) return json(res, 400, { error: "text saknas" });
      return json(res, 200, await speak(text));
    }
    if (route === "event") {
      const m = event(String(b.id ?? ""));
      return m ? json(res, 200, m) : json(res, 404, { error: "okänt id — se GET /api/clips" });
    }
  } catch (e) {
    try { safetyAudit.write({event:"integration_error",decision:"request_failed"}); } catch {}
    return json(res, 503, { error: "Request could not be completed" });
  }
  json(res, 404, { error: "okänd väg" });
}

// A request that cannot be handled (a path like "//x" that URL rejects, a bad %-escape) answers 400; it must never
// throw out of the handler, because an unhandled rejection stops the process and drops every table (12 Oct).
// A clip cache in front of this host (MEDIA_BASE_URL, e.g. https://media.scoutgg.dev) must be allowed by the CSP, or no clip
// loads (12 Oct: turning it on without this left the tables without video). Unset, the CSP is unchanged.
// DEMO_GATE_STRICT=1 (Kevin o1792873491724: close the password hole in the demo): with the demo gate on, the game page,
// a Studio table link included, the room's WebSocket and the game API need the signed-in session the password gives,
// and without it the answer is 401 (no redirect), before any share or canonical redirect. Unset: as before.
const DEMO_GATE_STRICT = process.env.DEMO_GATE_STRICT === "1";
const strictDenied = res => { res.writeHead(401, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  const href = demoGate.passwordPage.replace(/[<>"&]/g, "");
  res.end(`<!doctype html><meta charset="utf-8"><title>Sign in</title><p>Enter the demo password first: <a href="${href}">${href}</a></p>`); };
// Roulette (Emil 30 Oct): its own Table Studio, tables (roulette-tables.json beside studio-tables.json), share links and
// game page, all in server/roulette-routes.mjs; the blackjack's routes, tables and page policy are untouched.
// Its dealer chat (Emil 1 Nov): Gemini with the roulette personas (server/roulette-personas/), the memory in the same
// dealer-memory.sqlite as the blackjack chat, so a dealer remembers a guest across both games. Off without a key.
// SV2-871: a dealer's recorded welcome text in a language (public/media/dealers/<dealer>/repliker/<lang>/texter.json
// greet_guest), for a generated welcome that could not be said in the table's language; null when there is none
const inspeladHalsning = (dealer, language) => { try { const t = JSON.parse(readFileSync(path.join(PUBLIC, "media", "dealers", String(dealer), "repliker", String(language), "texter.json"), "utf8"));
  return typeof t.greet_guest === "string" && t.greet_guest.trim() ? t.greet_guest.trim() : null; } catch { return null; } };
const rouletteChat = (() => { if (!process.env.GEMINI_API_KEY) return null; try { return createRouletteChat({ inspeladHalsning, personasDir: path.join(ROOT, "server", "roulette-personas"),
  memoryFile: path.join(path.dirname(tableDb), "dealer-memory.sqlite"), apiKey: process.env.GEMINI_API_KEY, model: process.env.ROULETTE_CHAT_MODEL ?? "gemini-3.6-flash" }); }
  catch (e) { errors.error("roulette", "chat.off", { reason: reasonOf(e) }); return null; } })();
// Emil 6 Nov: the roulette's chat at the blackjack table for Astrid 2.0 (blackjack-bordchatt.mjs): the same brain, memory
// and moderation, her blackjack persona (server/blackjack-personas/, her life from the roulette's lore.json). Off without a key.
const bjChat = (() => { const key = process.env.GEMINI_API_KEY; if (!key || key === "local-qa-disabled") return null; try {
  return createRouletteChat({ inspeladHalsning, personasDir: path.join(ROOT, "server", "blackjack-personas"), loreDir: path.join(ROOT, "server", "roulette-personas"),
    game: "blackjack", tableNow: (state, room) => tableNow(shared.snapshot(room)), memoryFile: path.join(path.dirname(tableDb), "dealer-memory.sqlite"),
    apiKey: key, model: process.env.BJ_CHAT_MODEL ?? process.env.ROULETTE_CHAT_MODEL ?? "gemini-3.6-flash" }); }
  catch (e) { errors.error("blackjack", "chat.off", { reason: reasonOf(e) }); return null; } })();
// her own talk at the table (blackjack-prat.mjs): welcome, small talk, questions, jokes; only for active players, only with
// a warm worker (never as text)
const bjPrat = bjChat ? createBlackjackPrat({ vantaInne: true, chat: bjChat, dealer: dealerOf, worker: room => canTalkMoving(dealerOf(room)), ledig: room => shared.talkUntil(room),
  view: room => shared.snapshot(room), lang: room => shared.language(room),
  speak: (room, text, language, o) => speakAnswer(room, dealerOf(room), text, language, { textOk: false, notBefore: o?.notBefore ?? null }) }) : null;
const bjChatt = bjChat ? createBlackjackChatt({ chat: bjChat, shared, dealerOf, speak: speakAnswer, broadcast, send, chattat: room => bjPrat?.chattat(room), svarat: (room, o) => bjPrat?.svarat(room, o) }) : null;
// is this a table where she talks on her own (the shared chat's dealer, her prat on)
const pratAt = room => Boolean(bjPrat && CHAT_DEALERS.includes(dealerOf(room)));
// The roulette's rounds, bets, balances and settlements (Kevin o1794935250962): in the game's TABLE_DB beside the blackjack
// (the croupier-state volume), the same audit chain; the tick settles a closed round even when nobody polls.
// the operator's controls (operator-controls.mjs): a blocked player or roulette switched off stops new bets; accepted bets settle
// errlog (codex2): the roulette's bet at its boundary, rounds.satsa (a plain Error such as 'Betting is closed' or 'Invalid bet'
// is a rule error = WARNING); the rounds object is wrapped here.
const rouletteRounds = (() => { const r = createRouletteRounds({ db: tableDb, timing: timingFor, gate: ({ room, player }) => operatorControls.check({ game: 'roulette', room, player }) ?? null });   // SV2-885 part 8: {key, values, message}
  return { ...r, satsa: errlog.wrap(r.satsa, { fn: "roulette:bet", action: "bet", rule: true, ctx: (key, guest) => ({ table: key, player: guest }) }) }; })();
const rouletteTick = setInterval(() => { try { rouletteRounds.tick(); } catch (e) { errors.error("roulette", "tick.failed", { reason: reasonOf(e), where: whereOf(e) }); } }, 1000);
const roulette = createRouletteRoutes({ rounds: rouletteRounds, errlog, publicDir: PUBLIC, tablesFile: path.join(path.dirname(tableDb), "roulette-tables.json"),
  reserved: slug => slug === "astrid" || shared.hasRoom(slug) || Boolean(studioTables.get(slug)), isOtherTable: slug => Boolean(studioTables.get(slug)),
  sendFile, json, body, bo, sameOrigin, apiLimit, clientAddress, gate: demoGate, strict: DEMO_GATE_STRICT, denied: strictDenied,
  chat: rouletteChat, guest: req => guestToken(req.headers),
  // the dealer's chat replies with lip sync (Emil 2 Nov): the moving lip sync of the blackjack with Astrid's roulette clips
  // (avatar astrid2r, its own endpoint), her Cartesia voice, on where the blackjack's is on (rorligOn)
  lipsync: { on: () => rorligOn(), apiKey: () => runpodKey(), publicBase: () => publicOrigin, alert: alerts,
    voice: (text, language) => draggeVoice(text, language, { dealer: "astrid2" }) },
  onCreated: (req, who, t) => activity.log({ user: who.user, sid: sidOf(req.headers), ip: clientAddress(req), ua: req.headers["user-agent"], kind: "table.created", table: t.slug, detail: { name: t.name, dealer: t.dealer, room: t.room, game: "roulette", wheel: t.wheel } }) });
// MEDIA_BASE_URL may carry a path prefix (https://host/gitlab-<tag> from the GitLab publish job); the CSP needs the origin only.
const MEDIA_ORIGIN = (() => { const v = process.env.MEDIA_BASE_URL ?? ""; if (!/^https:\/\/[a-z0-9.-]+(\/[A-Za-z0-9._~-]+)*$/.test(v)) return ""; try { return " " + new URL(v).origin; } catch { return ""; } })();
const http = createServer((req, res) => {
  req.rid = errlog.requestId(); try { res.setHeader("X-Request-Id", req.rid); } catch {}
  handleHttp(req, res).catch(e => {
    errlog.log(e, { fn: "http", route: String(req.url).split("?")[0].slice(0, 120), method: req.method, requestId: req.rid });
    errors.error("http", "request.failed", { method: req.method, path: String(req.url).split("?")[0].slice(0, 120), reason: reasonOf(e), where: whereOf(e) });
    try { if (!res.headersSent) res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }); res.end(); } catch {}
  });
});
async function handleHttp(req, res) {
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy',`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; media-src 'self' blob:${MEDIA_ORIGIN}; connect-src 'self'${MEDIA_ORIGIN}; frame-ancestors 'self' tauri://localhost http://tauri.localhost https://tauri.localhost; base-uri 'none'; form-action 'self'`);
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  noStoreFor(p, res);
  // the lip-sync worker dials this server back: remember the public https origin visitors reach it on (Caddy in front)
  if (!process.env.RORLIG_PUBLIC_URL && req.headers["x-forwarded-proto"] === "https" && /^[a-z0-9.-]+(:\d+)?$/i.test(req.headers.host ?? "")) publicOrigin = `https://${req.headers.host}`;
  if (p.startsWith("/api/")) { api(req, res, p.slice(5)).catch(e => { errlog.log(e, { fn: "api:" + p.slice(5).split("/").slice(0, 2).join("/"), route: p, method: req.method, requestId: req.rid, ...req.errctx }); json(res, 500, { error: "Request could not be completed", requestId: req.rid }); }); return; }
  // Kevin 23 Oct: "retract the desktop only phone until i say so": the desktop table only with DESKTOP_LAYOUT=1 in the env
  // (desk-mode.js), else every visitor gets the phone layout, ?layout=desk too.
  // Emil 27 Oct: on staging only the Table Studio tables built with "Desktop table" (07 · Desktop view) get it, every other
  // page keeps the phone layout. The page asking is the Referer (same-origin policy: the full URL), its ?table= the table.
  // DESKTOP_LAYOUT=tables does the same on any host, 0 turns it off on staging too.
  if (p === "/layout-flag.js") {
    const flag = process.env.DESKTOP_LAYOUT, perTable = flag === "tables" || flag !== "0" && flag !== "1" && /^staging\./i.test(req.headers.host ?? "");
    let desk = flag === "1";
    if (!desk && perTable) { try { desk = studioTables.get(new URL(req.headers.referer ?? "").searchParams.get("table") ?? "")?.layout === "desk"; } catch {} }
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" }); res.end(`globalThis.DESKTOP_LAYOUT=${desk};`); return; }
  // Kevin 24 Oct: "Runpod is down can you add we currently doing maintance work notification in prod": a banner on the
  // table and the lobby while MAINTENANCE_NOTICE=1 in the env, text from MAINTENANCE_TEXT (maintenance-notice.js)
  if (p === "/local-dealers.js") { let v = 0, land = null, idles = null, skorpionIdles = []; try { const f = path.join(PUBLIC, "media", "dealers", "adebayor", "v2", "meta.json"); v = Math.round(statSync(f).mtimeMs); const m = JSON.parse(readFileSync(f, "utf8")); land = m.land ?? null; idles = Object.keys(m.picks ?? {}).filter(t => !/^(pos|hole|flip)/.test(t)); } catch {}
    // Kevin 19 Nov: Skorpion's idles are whichever idle clips are present in v2/ right now (the Klippstudio app moves removed ones to v2/_disabled/); scanned live so add/remove in the app takes effect on the next page load.
    try { const sdir = path.join(PUBLIC, "media", "dealers", "skorpion", "v2"); skorpionIdles = ["andas", "andasb", "djupandetag", "blickvanster", "blickhoger", "blickhogerb", "huvud", "huvudb", "fingrar"].filter(k => { try { statSync(path.join(sdir, k + ".mp4")); return true; } catch { return false; } }); } catch {}
    // Kevin 20 Nov: dealers built live in Klippstudio (build-bank-dealer.py): their current build folder, landing frames and idles
    const live = liveDealers(LOCAL_DEALERS, PUBLIC);
    // Kevin 23 Nov ("munnen är där och synkar men positionen hoppar som att den studsar i sitt område"): a machine that renders
    // the mouth on its own bank (the local GPU box) keeps that bank's own table of mouth places beside the dealer's
    // (media/dealers/<id>/lapprutor.local.json, never in git), and the page places every patch by it. Staging's table
    // (lapprutor.json) is made from Emil's bank: against ours it was 2-4 px off on 43 % of the frames, differently on each.
    const lipPlaces = {};
    for (const id of [...GAME_DEALERS, ...LOCAL_DEALERS]) { try { lipPlaces[id] = `/media/dealers/${id}/lapprutor.local.json?v=${Math.round(statSync(path.join(PUBLIC, "media", "dealers", id, "lapprutor.local.json")).mtimeMs)}`; } catch {} }
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" }); res.end(`globalThis.SESSION_LOG=${Boolean(sessionLog)};globalThis.LOCAL_LIP_PLACES=${JSON.stringify(lipPlaces)};globalThis.KS_OFF=${ksOff()};globalThis.LOCAL_DEALERS=${JSON.stringify(LOCAL_DEALERS)};globalThis.LOCAL_DEALERS_V=${v};globalThis.LOCAL_DEALERS_LAND=${JSON.stringify(land)};globalThis.LOCAL_DEALERS_IDLES=${JSON.stringify(idles)};globalThis.SKORPION_IDLES=${JSON.stringify(skorpionIdles)};globalThis.LOCAL_LIVE=${JSON.stringify(live)};`); return; }
  if (p === "/notice.js") { const text = runpodNotice.text(null); res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" }); res.end(`globalThis.MAINTENANCE_NOTICE=${JSON.stringify(text)};`); return; }
  if(p.startsWith('/answers/')){
    // Worker/session metadata is private; only generated MP4s can be served.
    if(!/^\/answers\/[a-f0-9-]{36}\.mp4$/.test(p))return json(res,404,{error:'Not found'});
    const file=path.join(ANSWERS,path.basename(p));
    try{if(statSync(file).mtimeMs<Date.now()-86400000)return json(res,404,{error:'Expired'});}catch{return json(res,404,{error:'Not found'});}
    res.setHeader('Cache-Control','private, no-store');return sendFile(req,res,file);
  }
  if (await roulette.http(req, res)) return;
  // The demo starts at the Table Studio sign-in (John's flow: login, build, ready, play). Every game link carries
  // a query (/t/<slug> redirects to /?dealer=…&session=…), so only the bare address moves.
  if(p==="/"&&!new URL(req.url,"http://x").search){res.writeHead(302,{Location:"/studio/","Cache-Control":"no-store"});res.end();return;}
  if(p==="/studio"){res.writeHead(302,{Location:"/studio/","Cache-Control":"no-store"});res.end();return;}
  // Kevin 18 Nov (o1794996051945): a visitor without a back office session on /studio/ (with or without ?resume) goes
  // straight to an open Paow table (STUDIO_ANON_TABLE, a public Studio table, not the demo tables); a signed-in BO user
  // gets Table Studio as before. Nothing of the BO opens to them: the redirect is to the table's own game link. Never
  // under the strict demo gate (k8s lab), and when the BO cannot be asked the page is served as before (its sign-in).
  if(p==="/studio/"){
    let who=null,asked=true;try{who=await bo.user(req.headers);}catch{asked=false;}
    const open=asked&&!who&&!(DEMO_GATE_STRICT&&demoGate.on)?studioTables.get(STUDIO_ANON_TABLE):null;
    if(open){res.writeHead(302,{Location:studioTables.gameUrl(open),"Cache-Control":"no-store"});res.end();return;}
    return sendFile(req,res,path.join(PUBLIC,"studio","index.html"));
  }
  // John's AI Casino link (Kevin/Support 24 Nov): /play opens a Studio table of the visitor's own (memory only, studio-tables.mjs
  // createTemp): Paow, azure, Privé, desktop layout, Normal tempo. ?dealer= and ?lang= as below.
  if(p==="/play"||p==="/play/"){
    if(req.method!=="GET"&&req.method!=="HEAD"){res.writeHead(405,{Allow:"GET, HEAD","Content-Type":"text/plain; charset=utf-8"});res.end("Method not allowed");return;}
    if(DEMO_GATE_STRICT&&demoGate.on){let who=null;try{who=await bo.user(req.headers);}catch{}if(!who)return strictDenied(res);}
    if(!playLimit(clientAddress(req))){res.writeHead(429,{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store","Retry-After":"60"});res.end("Too many tables opened. Try again in a minute.");return;}
    // ?dealer= is one of the game's dealers or this machine's LOCAL_DEALERS (playDealers), else Paow; ?lang= one he speaks, else
    // English, else his first (Support 25 Nov: the landing page links /play?dealer=skorpionlive|betssondam, not a shared ks- table)
    const q=url.searchParams, want=q.get("dealer"), dealer=playDealers().includes(want)?want:"paow", langs=playLangs(dealer), lang=langs.includes(q.get("lang"))?q.get("lang"):langs.includes("en")?"en":langs[0];
    let t;
    try{t=studioTables.createTemp({name:"Play",dealer,room:"azure",felt:"prive",lang,limit:"prive",logoPos:"both",layout:"desk",tempo:1.5});}
    catch(e){console.error("play table:",e.message);res.writeHead(500,{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store"});res.end("This table could not be opened.");return;}
    if(!t){res.writeHead(503,{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store","Retry-After":"60"});res.end("All demo tables are busy. Try again in a few minutes.");return;}
    res.writeHead(302,{Location:studioTables.gameUrl(t),"Cache-Control":"no-store"});res.end();return;
  }
  const shared=/^\/t\/([a-z0-9_-]{1,40})\/?$/.exec(p);
  if(shared&&DEMO_GATE_STRICT&&demoGate.on){let who=null;try{who=await bo.user(req.headers);}catch{}if(!who)return strictDenied(res);}
  if(shared){const t=studioTables.get(shared[1]);res.writeHead(t?302:404,t?{Location:studioTables.gameUrl(t),"Cache-Control":"no-store"}:{"Content-Type":"text/plain; charset=utf-8"});res.end(t?"":"No such table");return;}
  if(["/backoffice","/backoffice/","/backoffice.html"].includes(p)){res.writeHead(302,{Location:"https://croupier.scoutgg.dev/bo/#shoes","Cache-Control":"no-store"});res.end();return;}
  // Play demo password (Kevin 12 Oct): the website's /demo posts here; the right password gives a signed 30-day pass.
  if(p==="/demo/unlock"&&req.method==="POST"){
    const from=req.headers.origin??"";
    if(from&&!["https://scoutgaminggroup.com","https://www.scoutgaminggroup.com","https://croupier.scoutgg.dev"].includes(from)){res.writeHead(403).end();return;}
    if(!demoLimit(clientAddress(req))){res.writeHead(303,{Location:demoGate.passwordPage+"?wrong=limit","Cache-Control":"no-store"});res.end();return;}
    let raw="";req.on("data",c=>{raw+=c;if(raw.length>2000)req.destroy();});
    // Kevin 12 Oct: one path, no parallel solution. The right password signs the visitor in as the shared Test Player
    // back office account (DEMO_BO_USER/DEMO_BO_PASS, an aggregator) and they go through Table Studio like everyone else.
    req.on("end",async()=>{const pw=new URLSearchParams(raw).get("pw");
      if(!demoGate.rightPassword(pw)){res.writeHead(303,{Location:demoGate.passwordPage+"?wrong=1","Cache-Control":"no-store"});res.end();return;}
      let r=null; try{ if(process.env.DEMO_BO_USER&&process.env.DEMO_BO_PASS) r=await bo.login({user:process.env.DEMO_BO_USER,pass:process.env.DEMO_BO_PASS},clientAddress(req),req.headers["user-agent"]); }catch{}
      if(r?.status===200&&r.cookie){res.writeHead(303,{Location:"/studio/?resume","Set-Cookie":r.cookie,"Cache-Control":"no-store"});res.end();return;}
      errors.error("demo", "unlock.sign_in_failed", { status: r?.status ?? null, reason: r ? "sign-in refused" : "no account" });
      res.writeHead(303,{Location:demoGate.passwordPage+"?wrong=down","Cache-Control":"no-store"});res.end();});
    return;
  }
  const file = p === "/" ? path.join(PUBLIC, "index.html") : inside(PUBLIC, p.slice(1));
  if (!file) { res.writeHead(404).end(); return; }
  // A Table Studio table plays its own dealer in its own session (Kevin 12 Oct, edge cases): a shared link edited to
  // another ?dealer=, or pointed at another session, goes back to the table's own link, so a dealer hidden for the
  // account that built the table cannot be called up through it.
  if(file===path.join(PUBLIC,"index.html")&&DEMO_GATE_STRICT&&demoGate.on){let who=null;try{who=await bo.user(req.headers);}catch{}if(!who)return strictDenied(res);}   // before any redirect
  if(file===path.join(PUBLIC,"index.html")){
    const q=new URL(req.url,"http://x").searchParams, t=studioTables.get(q.get("table")??"");
    if(t&&(q.get("dealer")!==t.dealer||q.get("session")!==t.slug)){res.writeHead(302,{Location:studioTables.gameUrl(t),"Cache-Control":"no-store"});res.end();return;}
  }
  // The gate goes by the file, not the path: /index.html and /%69ndex.html are the game page as well.
  if(file===path.join(PUBLIC,"index.html")&&demoGate.on){   // one path (Kevin 12 Oct): a Table Studio table or a signed-in back office account, nothing else
    const q=new URL(req.url,"http://x").searchParams, studioTable=studioTables.get(q.get("table")??"");
    let who=null; if(!studioTable){try{who=await bo.user(req.headers);}catch{}}
    if(!studioTable&&!who){res.writeHead(302,{Location:demoGate.passwordPage,"Cache-Control":"no-store"});res.end();return;}
  }
  if (file === path.join(PUBLIC, "index.html") && sidOf(req.headers)) {
    const q = new URL(req.url, "http://x").searchParams;
    const ev = { sid: sidOf(req.headers), ip: clientAddress(req), ua: req.headers["user-agent"], kind: "table.opened", table: q.get("session") || "astrid", guest: guestToken(req.headers), detail: { dealer: q.get("dealer") } };
    bo.user(req.headers).then(w => w && activity.log({ user: w.user, ...ev })).catch(() => {});
  }
  sendFile(req, res, file);
}

// Två websocket-vägar på samma port: rummet på / och GPU-arbetarens uppringning på /lipsync-worker.
const room = new WebSocketServer({ noServer: true, maxPayload:4096 });
const workers = new WebSocketServer({ noServer: true });
http.on("upgrade", (req, socket, head) => {
  let url; try { url = new URL(req.url, "http://x"); } catch { socket.destroy(); return; }
  // Kevin 23 Nov ("när Paow delar ut första kortet så stelnar det"): a lip-sync worker that dials in over a public https
  // address (the local game's tunnel, a new name every time it restarts) tells this server that address at once. Before,
  // only a page request did, and a fixed RORLIG_PUBLIC_URL of a tunnel that was gone sent the worker to a dead host for
  // the sound of every recorded line: "good luck" at the first card never got its mouth and she stood still.
  if (/^\/lipsync-(rorlig|worker)$/.test(url.pathname) && !process.env.RORLIG_PUBLIC_URL && req.headers["x-forwarded-proto"] === "https" && /^[a-z0-9.-]+(:\d+)?$/i.test(req.headers.host ?? "")) publicOrigin = `https://${req.headers.host}`;
  if (url.pathname === "/lipsync-worker") workers.handleUpgrade(req, socket, head, (ws) => { ws.on("error", e => alerts.fail("callback_fel", url.searchParams.get("avatar") ?? "astrid", `lipsync-worker: ${e?.message ?? "socket error"}`)); (pod ?? lip).adoptWorker(ws, url); });
  else if (url.pathname === "/lipsync-rorlig" && roulette.lipsync?.handles(url.searchParams.get("avatar"))) workers.handleUpgrade(req, socket, head, (ws) => roulette.lipsync.adopt(ws, url));   // the roulette's Astrid (astrid2r)
  else if (url.pathname === "/lipsync-rorlig" && rorlig) workers.handleUpgrade(req, socket, head, (ws) => rorlig.adoptWorker(ws, url));
  else {
    try { if(!sameOrigin(req)){socket.destroy();return;} }
    catch {socket.destroy();return;}
    let session;try{session=sessionName(url.searchParams.get('session')??'astrid');}catch{socket.destroy();return;}
    const join=()=>room.handleUpgrade(req, socket, head, (ws) => {ws.session=session;ws.address=clientAddress(req);ws.guest=guestToken(req.headers);ws.sid=sidOf(req.headers);ws.ua=req.headers["user-agent"];if(ws.sid)bo.user(req.headers).then(w=>{ws.boUser=w?.user??null;}).catch(()=>{});room.emit("connection",ws);});
    if(!(DEMO_GATE_STRICT&&demoGate.on))return join();
    bo.user(req.headers).then(w=>{if(w)return join();socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");},()=>socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n"));
  }
});

room.on("connection", (ws) => {
  ws.name = `${NAMES[seq % NAMES.length]} ${Math.floor(seq / NAMES.length) + 1}`;
  seq++;
  clients.add(ws);
  if(!localQA)lip.notifyPlayers(clients.size);
  const hello = () => send(ws, { t: "hello", name: ws.name, log:roomLog(ws.session), thinking: astrid.working, queued: astrid.queued, status: lip.status });
  hello();
  broadcast({ t: "here", count: [...clients].filter(c=>c.session===ws.session).length },ws.session);

  ws.on("message", errlog.guard((raw) => {
    let j; try { j = JSON.parse(raw.toString()); } catch { return; }
    if (j.t === "name" && typeof j.name === "string") {
      const clean = j.name.trim().slice(0, 18);
      if (clean) { ws.name = clean; send(ws,{t:"named",name:clean}); }
    } else if (j.t === "warm") {
      // a Dragge or Paow viewer arrived: take the GPU warm-up now, unless the moving lip sync speaks for him (Kevin 24 Oct:
      // nothing is ordered that is not needed; the pod lane does his lines)
      if (hasVoice(j.dealer) && !(rorlig && rorligOn() && rorlig.dealers.includes(j.dealer))) draggeWarm(j.dealer);
      if (rorlig && rorligOn() && READY_TAKES[j.dealer]) rorlig.activity(j.dealer);   // and the lip-sync worker, before the first chat (~55 s cold)
    } else if (j.t === "nat") {
      // Emil 6 Nov (slow internet): the page's measure, ms a mouth piece takes it, and the quality level it wants (NIVAER)
      ws.styck = Math.max(0, Math.min(5000, Number(j.styck) || 0)); ws.natAt = Date.now();
      ws.niva = Math.max(0, Math.min(NIVAER.length - 1, Math.floor(Number(j.q) || 0)));
    } else if (j.t === "remark") {
      let talk = false; try { talk = speakRemark(ws.session, j.id); } catch (e) { console.log(`läppsynk rörlig: småpratet tar den vanliga vägen (${e.message})`); }
      send(ws, { t: 'remark', id: String(j.id ?? '').slice(0, 40), talk });
    } else if (j.t === "roundResult") {
      roundResultReply(ws, j.roundId, j.dealer).catch(errlog.catcher({ fn: "ws:roundResult", session: ws.session, player: ws.guest }));
    } else if (j.t === "say") {
      const text = String(j.text ?? "").trim().slice(0, 280);
      if(text&&ws.boUser)activity.log({user:ws.boUser,sid:ws.sid,ip:ws.address,ua:ws.ua,kind:"chat",table:ws.session,guest:ws.guest,detail:{len:text.length}});   // never the text
      if(!chatLimit(ws.address)){send(ws,{t:'notice',text:'Please wait a minute before sending more messages.'});return;}
      if(ws.guest&&shared.paused(ws.guest)){send(ws,{t:'notice',text:RESPONSES.support});return;}
      if(text&&ws.guest)shared.active(ws.session,ws.guest);   // writing to the dealer keeps the seat (Emil 13 Nov, shared-table.mjs active)
      // Emil 6 Nov: at a chat dealer's table (Astrid 2.0) the roulette's shared chat: checked, shared, answered to the table
      // (blackjack-bordchatt.mjs); a question about the asker's own money stays private (talkReply)
      if(text&&bjChatt?.handles(dealerOf(ws.session))){
        const fid=factId(text);
        if(fid==='balance'||fid==='last'){talkReply(ws,text,dealerOf(ws.session),{privat:true}).catch(()=>send(ws,{t:'thinking',on:false,queued:0}));return;}
        bjPrat?.aktiv(ws.session,ws.guest,ws.name);   // writing makes a player active (her own talk, the GPU: blackjack-prat.mjs)
        bjChatt.say(ws,text).then(r=>{if(r.status==='ok')remember({who:ws.name,text},ws.session);}).catch(errlog.catcher({ fn: 'chat:blackjack', session: ws.session, player: ws.guest }));
        return;
      }
      // Paow and Astrid 2.0 answer with their own brain, memory and voice (the classic Astrid's reviewed pipeline below
      // is only reached by a room without one of them).
      const alt=[...GAME_DEALERS,...LOCAL_DEALERS].includes(j.dealer)?j.dealer:null;
      if(text&&alt&&!['privacy','support'].includes(localResponse(text))){
        // Never leave them "thinking": any failure still answers with a reviewed line.
        talkReply(ws,text,alt).catch(()=>{send(ws,{t:'answer',id:`r${Date.now().toString(36)}`,to:ws.name,dealer:alt,text:localizeResponse(RESPONSES.social,shared.language(ws.session))});send(ws,{t:'thinking',on:false,queued:0});});
        return;
      }
      // Emil 14 Oct: where the reviewed pipeline is off (staging), the player learns why the dealer does not answer
      if(text&&localQA){const why=localResponse(text);send(ws,{t:'notice',text:why==='support'
        ?"Held by our responsible gaming filter. Need support? Take a break and contact customer support."
        :why==='privacy'?"Held by our privacy filter. Please don't share personal details at the table."
        :"The dealer can't reply to chat here."});return;}
      if (text) chat(ws.name, text,ws.session,ws.guest).catch(errlog.catcher({ fn: "chat:dealer", session: ws.session, player: ws.guest }));
    } else if (j.t === "event") {
      safetyAudit.write({event:'manual_event_blocked',decision:'public_socket'});
      send(ws,{t:'notice',text:'Game announcements are controlled by the game server.'});
    }
  }, 'ws:message', { ctx: () => ({ session: ws.session, player: ws.guest }) }));
  const gone = () => { clients.delete(ws); broadcast({ t: "here", count: [...clients].filter(c=>c.session===ws.session).length },ws.session); if(!localQA)lip.notifyPlayers(clients.size); };
  ws.on("close", gone);
  ws.on("error", gone);
});

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { clearInterval(tableTick); clearInterval(rouletteTick); rouletteRounds.close(); (pod ?? lip).close(); tts.close(); table.close(); shared.close(); safetyAudit.close(); process.exit(0); });

http.listen(PORT, process.env.BIND_HOST ?? "0.0.0.0", () => {
  if (providersDegraded()) console.warn(`[providers] DEGRADERAT läge: saknar ${MISSING_PROVIDERS.join(", ")} - spelet och borden fungerar, dealerns live-röst/läppsynk inte; /api/providers visar providers: degraded`);
  console.log(`Astrid demo 2.0 på http://127.0.0.1:${PORT}`);
  console.log(`läppsynk: RunPod ${lip.endpointId} · röst: Cartesia ${tts.voiceId} · text: ${astrid.llm.model}`);
  if (!lip.sessionUrlFn()) console.log("  ingen publik adress än (npm run share skriver den) — utan den går svaren jobbvägen, ~1 s långsammare");
  if(!localQA)tts.connect().then(() => console.log("cartesia: ansluten")).catch((e) => console.warn(`cartesia: ${e.message}`));
  // SV2-878 B (Kevin 18 Nov): a restart dropped every lip-sync session and nothing ordered them again until the next
  // table event, so a dealer stood without voice and mouth for minutes under the players already seated (demo 18 Nov
  // 21:38 UTC). The lanes of the tables with someone seated, and the roulette's when a player was seen in the last ten
  // minutes, are ordered as soon as the server listens.
  if (rorlig && rorligOn()) {
    try {
      const warmed = new Set();
      for (const room of shared.activeRooms?.() ?? []) { const d = dealerOf(room); if (READY_TAKES[d] && rorlig.dealers.includes(d) && !warmed.has(d)) { warmed.add(d); rorlig.activity(d, room); } }
      if (warmed.size) console.log(`läppsynk vid start: ${[...warmed].join(", ")} (bord med spelare)`);
    } catch (e) { console.warn(`läppsynk vid start: ${e.message}`); }
  }
  try {
    const seen = shared.recentRoulettePlayerAt?.() ?? 0;
    if (roulette.lipsync?.warm && seen && Date.now() - seen < 10 * 60_000) { roulette.lipsync.warm(); console.log("läppsynk vid start: rouletten (spelare sedd nyss)"); }
  } catch (e) { console.warn(`läppsynk vid start (roulette): ${e.message}`); }
});
