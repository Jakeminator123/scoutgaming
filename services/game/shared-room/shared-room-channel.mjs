import { CHAT_REACTION_QUERY, validChatReaction } from '../../../packages/presentation/contracts/shared-room-chat-reaction.mjs';
import { OPENING_BUFFER_QUERY, OPENING_SPEECH_QUERY } from '../public/shared-room-opening-speech.mjs';
import { RECORDED_LINE_QUERY, readRecordedLine } from '../public/shared-room-recorded-line.mjs';
/** Read-only transport adapter, not a WebSocket listener. Ports must return the reviewed
 * coordinator snapshot / K04 current projection, never raw room, audit or shoe state.
 * authorize(request,{roomId}) and revalidate(binding,{signal}) return the same fixed
 * server binding {actorId,sessionId,operatorId,roomId,packageRevision,expiresAt}.
 * Commit hints only request fresh reads; this module never acknowledges an outbox or
 * persists a receiver version. A client still gates presentation replay.
 * Overlap (F11): observeRoom(roomId,{version,presentationVer}) carries the committed room
 * versions the runtime's pass read anyway; a socket that has sent less rereads once. That
 * covers commits by another engine instance (Render deploy/restart), whose hints never
 * arrive here. close() is the SIGTERM path: every socket gets 1012 shared_room_restart.
 * Presence (B4): an optional touch(binding,{signal}) port marks the bound player as seen
 * in the bound room when a socket attaches and then once per presenceIntervalMs while it
 * stays open, after the same revalidation as a read. It is never a game or wallet
 * command; one touch at a time per socket, no touch after close.
 * Speech (PR 4) is bound to a session's place at the table, not to one socket (11 Nov 2026). Production: the public
 * proxy ends every room socket after its lifetime (packages/server-transport/socket-core.mjs) and the browser opens
 * the next one within a second; the closed socket took the playing answer and the opening line with it. The sockets
 * of one session in one room share one listener signal for their speech tickets. It aborts at once when the session
 * is refused (1008 shared_room_unauthorized) or the service stops, and otherwise listenerGraceMs after the session's
 * last socket in the room closed, unless the session has attached a new socket there by then. The grace is the
 * browser's reconnect budget (public/shared-room-client.mjs reconnectBudgetMs).
 * Diagnostics (11 Nov 2026, production: Maud's table lost its socket about 4 s after a round's first bet, twice in twelve
 * rounds, and nothing in the log said why). onTrace gets one shared_room_socket_closed line per socket: who closed it
 * (engine or peer, the peer being the browser or the public proxy), the close code, the engine's cause, the socket's age,
 * its last read, how many state frames it got and, when a read was in flight or waited for its retry, for how long and
 * in which step (a read the close cancels has no timing line); and a shared_room_read_timing line for a refresh read that took
 * slowReadMs or more, failed, or ended the socket (ms per step, the step a failed read was in, the most queries waiting
 * for a connection of the engine's pool). The socket nonce of the upgrade's shared_room_socket_identity line is the only
 * identifier; never an actor, a session or a cookie.
 * A refresh read is bounded by refreshTimeoutMs (two revalidations and both reads; one revalidation may wait up to the
 * repository's 3 s lock_timeout for the Studio scope lock). A read that timed out or whose port failed is read once
 * more, readRetryMs later, before the socket closes: a reconnect would repeat the same reads plus an authorization. A
 * refusal (403) and a pair the projection refuses still close at once. Never a loop: one retry per refresh run (a commit
 * hint or an observation starts one), and a second failure in that run closes the socket; a sent frame resets it.
 * origin is the allowed browser/UI origin. The future listener must validate its own
 * configured engine host and ingress before prepare; forwarded-host headers are not trusted.
 */
/** Chat text never carries control (except \n), bidi override/isolate/mark or zero-width characters. */
export const unsafeChatText=/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/;
const fail = (code='shared_room_unavailable',statusCode=503) => { throw Object.assign(new Error(code),{code,statusCode}); };
const id = value => typeof value==='string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const integer = value => Number.isSafeInteger(value) && value>=0;
const object = value => value && Object.getPrototypeOf(value)===Object.prototype;
const fields = names => Object.fromEntries(names.split(' ').map(key=>[key,true]));
const list = (each,limit=32) => ({each,limit});
const card = fields('r s shoeDraw');
const side = {...fields('stake returned profit label'),draws:list(true,3)};
const hand = {...fields('box splitFrom stake pp tp done doubled insured result sideReturn busted'),cards:list(card),sideLabels:list(true,4),sideResults:{pp:side,tp:side}};
const snapshotShape = {
  ...fields('contract roomId version configVersion windowId phase roundId turnSeq presentationVer deadline actionDeadline serverNow unopened'),
  settings:{...fields('configVersion language betMs actionMs refill'),limits:fields('min max sideMax'),chips:list(true,64)},
  owners:list(true,7),seatGen:list(true,7),bets:list(fields('main pp tp'),7),
  plan:fields('id startAt endAt turnAt'),
  round:{...fields('phase active holeDraw'),boxes:list(hand,7),hands:list(hand,28),dealer:list(card),legalActions:list(true,8)},
  shoe:fields('id total remaining dealt cutAfter cutReached commitment shufflePending decks burn'),
  // Seven box owners plus the active viewer when they have no box.
  players:list({...fields('id ready leaving online'),seats:list(true,7)},8),
  me:{...fields('id memberGen active available currency pausedUntil insuranceDue'),seats:list(true,7),
    lastSettlement:{...fields('roundId settledAt returned staked net currency'),hands:list(hand,28)}}
};
// K04 F5c: a filmed step's server choice (shared-room-filmed-steps.mjs); never a card.
const clipRef = fields('id sha256');
const filmed = {filmedTake:fields('profileId takeKey id sha256'),filmedTransitions:{before:clipRef,after:clipRef}};
// Speech lag (28 Oct 2026): a spoken line's standard clip (shared-room-filmed-steps.mjs withSpeechTakes).
const eventShapes = {
  // PR E: moving = the opening line over the deal (partner-presentation.mjs withMovingOpening); goodluck stays its fallback.
  speak:{...fields('type line blocking family silent'),speechTake:clipRef,moving:{...fields('speechId planKey text'),cue:fields('after frame silenceMs audioLeadMs')}},
  idle:fields('type family'),
  deal:{...fields('type to box handIndex faceDown shoeDraw family'),card,clip:fields('action prefer fallback'),...filmed},
  reveal:{...fields('type to shoeDraw family'),card,...filmed},
  settle:{...fields('type dealerTotal dealerBlackjack'),hands:list(fields('box stake returned outcome'),28)},
  turn:{...fields('type box handIndex'),legalActions:list(true,8)}
};
// Select only explicit public fields at every level. Unknown/private properties are
// not traversed, serialized, or spread into a message; scalar/array bounds also apply.
function project(value,shape) {
  if(value===null)return null;
  if(shape===true) {
    if(typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value)||typeof value==='string'&&value.length<=256)return value;
    fail();
  }
  if(shape.each) {
    if(!Array.isArray(value)||value.length>shape.limit)fail();
    return value.map(item=>project(item,shape.each));
  }
  if(!object(value))fail();
  return Object.fromEntries(Object.entries(shape).filter(([key])=>Object.hasOwn(value,key)&&value[key]!==undefined).map(([key,child])=>[key,project(value[key],child)]));
}
export function projectSharedRoomSnapshot(rawSnapshot,binding) {
  const s=project(rawSnapshot,snapshotShape);
  if(!s||s.contract!=='blackjack-table/1'||s.roomId!==binding.roomId||s.me?.id!==binding.actorId
    ||!integer(s.version)||!integer(s.presentationVer)||!id(s.configVersion)||!id(s.windowId))fail();
  for(const currency of [s.me.currency,s.me.lastSettlement?.currency])
    if(currency!==undefined&&(typeof currency!=='string'||!/^[A-Z]{3}$/.test(currency)))fail();
  if(s.unopened!==undefined&&typeof s.unopened!=='boolean')fail();
  if(s.settings!==undefined) {
    const cfg=s.settings,positive=value=>typeof value==='number'&&Number.isFinite(value)&&value>0;
    if(!object(cfg)||cfg.configVersion!==s.configVersion||!['en','sv'].includes(cfg.language)
      ||!Number.isSafeInteger(cfg.betMs)||cfg.betMs<=0||!Number.isSafeInteger(cfg.actionMs)||cfg.actionMs<=0
      ||!cfg.limits||!positive(cfg.limits.min)||!positive(cfg.limits.max)||cfg.limits.max<cfg.limits.min
      ||typeof cfg.limits.sideMax!=='number'||!Number.isFinite(cfg.limits.sideMax)||cfg.limits.sideMax<0
      ||!positive(cfg.refill)||!Array.isArray(cfg.chips)||cfg.chips.length===0
      ||!cfg.chips.every(positive)||new Set(cfg.chips).size!==cfg.chips.length)fail();
  }
  if(s.round&&s.round.phase!=='settled'&&s.round.holeDraw!=null
    &&s.round.dealer?.some(c=>c.shoeDraw===s.round.holeDraw))fail();
  return s;
}
function publicPair(rawSnapshot,rawPresentation,binding) {
  const s=projectSharedRoomSnapshot(rawSnapshot,binding);
  if(rawPresentation===null)return {snapshot:s,presentation:null,consistent:s.presentationVer===0};
  const p=project(rawPresentation,{...fields('roomId ver talkId auditSeq kind status windowId configVersion language startAt endAt'),lines:list(fields('index line lineId'),128)});
  if(!p||p.roomId!==binding.roomId||!integer(p.ver)||!id(p.talkId)||!integer(p.auditSeq)
    ||!['ready','legacy'].includes(p.status)||!Array.isArray(rawPresentation.events)||rawPresentation.events.length>128)fail();
  p.events=rawPresentation.events.map(event=>{
    if(!object(event)||!Object.hasOwn(eventShapes,event.type))fail();
    if(event.type==='deal'&&event.faceDown===true&&event.card!==null)fail();
    const value=project(event,eventShapes[event.type]),take=value.filmedTake,moves=value.filmedTransitions;
    const sha=ref=>typeof ref?.sha256==='string'&&/^[a-f0-9]{64}$/.test(ref.sha256)&&id(ref.id);
    if(take!==undefined&&(!sha(take)||!id(take.profileId)||!id(take.takeKey)))fail();
    if(moves!==undefined&&(take===undefined||!object(moves)||['before','after'].some(key=>moves[key]!==null&&!sha(moves[key]))))fail();
    if(value.speechTake!==undefined&&!sha(value.speechTake))fail();
    const moving=value.moving;
    if(moving!==undefined&&(value.type!=='speak'||value.line!=='goodluck'||!object(moving)||typeof moving.speechId!=='string'||!/^[a-f0-9]{32}$/.test(moving.speechId)
      ||typeof moving.planKey!=='string'||!/^[a-f0-9]{64}$/.test(moving.planKey)||typeof moving.text!=='string'||!moving.text.trim()
      ||moving.text.length>200||unsafeChatText.test(moving.text)||!object(moving.cue)
      ||!['after','frame','silenceMs'].every(key=>Number.isSafeInteger(moving.cue[key])&&moving.cue[key]>=0)||moving.cue.audioLeadMs!==220))fail();
    return value;
  });
  if(!Array.isArray(p.lines))fail();
  if(p.status==='legacy') {
    if(p.kind!==null||p.events.length||p.lines.length)fail();
  } else if(!['plan','collect','window'].includes(p.kind)||!['en','sv'].includes(p.language)
    ||!id(p.configVersion)||!id(p.windowId)||!Number.isFinite(p.startAt)||!Number.isFinite(p.endAt)||p.endAt<p.startAt)fail();
  if(p.ver===s.presentationVer&&p.status==='ready'&&(p.configVersion!==s.configVersion||p.windowId!==s.windowId))fail();
  for(const line of p.lines)if(!integer(line.index)||p.events[line.index]?.type!=='speak'
    ||p.events[line.index].line!==line.line||!/^[a-f0-9]{32}$/.test(line.lineId))fail();
  return {snapshot:s,presentation:p,consistent:p.ver===s.presentationVer};
}
const bindingKeys=['actorId','sessionId','operatorId','roomId','packageRevision','expiresAt'];
function bind(value,roomId,now) {
  if(!object(value)||!bindingKeys.every(key=>Object.hasOwn(value,key))
    ||!['actorId','sessionId','operatorId','roomId'].every(key=>id(value[key]))||value.roomId!==roomId
    ||!Number.isSafeInteger(value.packageRevision)||value.packageRevision<1||!Number.isSafeInteger(value.expiresAt)||value.expiresAt<=now())fail('shared_room_unauthorized',403);
  return Object.freeze(Object.fromEntries(bindingKeys.map(key=>[key,value[key]])));
}
// The socket nonce the upgrade logs (shared-room-upgrade.mjs, crypto.randomUUID): the one id a close or timing line carries.
const NONCE=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// A peer's close reason only when it is one we know: the browser's own close (public/shared-room-client.mjs) and the public
// proxy's default ('Transport closed', socket-core.mjs). The browser chooses this text, so no other reason reaches the log.
const PEER_REASONS=new Map([['shared_room_closed','shared_room_closed'],['Transport closed','transport_closed']]);
function peerReason(value) {
  const text=Buffer.isBuffer(value)?value.toString():typeof value==='string'?value:'';
  return PEER_REASONS.has(text)?{reason:PEER_REASONS.get(text)}:{};
}
function bounded(work,controller,timeoutMs) {
  let cancel,timer,expired=false;
  const aborted=new Promise((_,reject)=>{
    // timedOut: this bound's own timer ended the work, not a close or a stop.
    cancel=()=>reject(Object.assign(Error('shared_room_read_cancelled'),{code:'shared_room_read_cancelled',timedOut:expired}));
    controller.signal.addEventListener('abort',cancel,{once:true});
    timer=setTimeout(()=>{expired=true;controller.abort();},timeoutMs);
    if(controller.signal.aborted)cancel();
  });
  const task=Promise.resolve().then(()=>{if(controller.signal.aborted)fail();return work(controller.signal);});
  // Cleanup follows the race, even when a broken port never settles after abort.
  return Promise.race([task,aborted]).finally(()=>{clearTimeout(timer);controller.signal.removeEventListener('abort',cancel);});
}
export function createSharedRoomChannel({origin,authorize,revalidate,readSnapshot,readPresentation,touch,now=Date.now,
  readTimeoutMs=2000,refreshTimeoutMs=4000,readRetryMs=250,slowReadMs=1000,maxBufferedBytes=256*1024,maxReadAttempts=3,maxConnections=128,consistencyTimeoutMs=10000,
  presenceIntervalMs=10000,observeRetryMs=1000,chatLimit=30,listenerGraceMs=60000,onTrace,poolPressure}={}) {
  let parsed;try{parsed=new URL(origin);}catch{fail();}
  if(parsed.origin!==origin||!['https:','http:'].includes(parsed.protocol)
    ||![authorize,revalidate,readSnapshot,readPresentation,now].every(port=>typeof port==='function')
    ||!Number.isSafeInteger(readTimeoutMs)||readTimeoutMs<1||readTimeoutMs>30000
    ||!Number.isSafeInteger(refreshTimeoutMs)||refreshTimeoutMs<1||refreshTimeoutMs>30000
    ||!Number.isSafeInteger(readRetryMs)||readRetryMs<0||readRetryMs>5000
    ||!Number.isSafeInteger(slowReadMs)||slowReadMs<0||slowReadMs>60000
    ||onTrace!==undefined&&typeof onTrace!=='function'||poolPressure!==undefined&&typeof poolPressure?.open!=='function'
    ||!Number.isSafeInteger(consistencyTimeoutMs)||consistencyTimeoutMs<1||consistencyTimeoutMs>30000
    ||!Number.isSafeInteger(maxBufferedBytes)||maxBufferedBytes<256||maxBufferedBytes>1024*1024
    ||!Number.isSafeInteger(maxReadAttempts)||maxReadAttempts<1||maxReadAttempts>5
    ||!Number.isSafeInteger(maxConnections)||maxConnections<1||maxConnections>10000
    ||touch!==undefined&&typeof touch!=='function'
    ||!Number.isSafeInteger(presenceIntervalMs)||presenceIntervalMs<1||presenceIntervalMs>60000
    ||!Number.isSafeInteger(observeRetryMs)||observeRetryMs<1||observeRetryMs>30000
    ||!Number.isSafeInteger(chatLimit)||chatLimit<1||chatLimit>200
    ||!Number.isSafeInteger(listenerGraceMs)||listenerGraceMs<0||listenerGraceMs>600000)fail();
  const rooms=new Map(),actors=new Map(),connections=new Set(),chats=new Map(),listeners=new Map();let stopped=false;
  // Diagnostics never change a socket's outcome (see the header).
  const trace=entry=>{if(onTrace)try{onTrace(Object.freeze(entry));}catch{}};
  const poolWindow=()=>{try{return poolPressure?.open()??null;}catch{return null;}};
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  // One speech listener per session and room (see the header). leave(true) ends it at once, also for another socket
  // of the same session that still holds it (that socket is refused by its own next revalidation).
  function listen(binding) {
    const key=[binding.roomId,binding.operatorId,binding.sessionId,binding.actorId].join(' ');
    let entry=listeners.get(key);
    if(!entry){entry={controller:new AbortController(),sockets:0,timer:undefined};listeners.set(key,entry);}
    clearTimeout(entry.timer);entry.timer=undefined;entry.sockets++;
    const end=()=>{clearTimeout(entry.timer);entry.timer=undefined;if(listeners.get(key)===entry)listeners.delete(key);entry.controller.abort();};
    let left=false;
    return {signal:entry.controller.signal,leave(atOnce) {
      if(left)return;left=true;entry.sockets--;
      if(atOnce||entry.controller.signal.aborted)end();
      else if(entry.sockets<=0){entry.timer=setTimeout(end,listenerGraceMs);entry.timer.unref?.();}
    }};
  }
  async function prepare(request) {
    if(stopped)fail();
    const header=request?.headers?.get?.bind(request.headers);
    if(request?.method!=='GET'||!header||header('origin')!==origin)fail('shared_room_request_rejected',403);
    let url;try{url=new URL(request.url);}catch{fail('shared_room_request_rejected',403);}
    const roomId=url.pathname.slice('/shared-room/'.length);
    // The browser Origin can differ from the engine host. The listener owns its
    // transport host; this adapter owns the exact browser origin and room path.
    // PR E: a socket that asks for opening-line frames (OPENING_SPEECH_QUERY) also takes reactions. Smet slut: one that asks
    // for recorded-line frames (RECORDED_LINE_QUERY) also takes both. Förbuffring: one that asks for the opening line
    // ahead of its start (OPENING_BUFFER_QUERY) takes all three.
    const bufferFrames = url.search === OPENING_BUFFER_QUERY, recordedFrames = bufferFrames || url.search === RECORDED_LINE_QUERY,
      openingFrames = recordedFrames || url.search === OPENING_SPEECH_QUERY,
      reactions = openingFrames || url.search === CHAT_REACTION_QUERY;
    if(url.username||url.password||url.search&&!reactions||url.hash||!url.pathname.startsWith('/shared-room/')
      ||!id(roomId)||request.url!==url.origin+'/shared-room/'+roomId+url.search)fail('shared_room_request_rejected',403);
    const binding=bind(await bounded(signal=>authorize(request,{roomId,signal}),new AbortController(),readTimeoutMs),roomId,now);
    let used=false;
    return Object.freeze({attach(socket,options) {
      if(used||stopped)fail();used=true;
      if(!socket||!['on','off','send','close'].every(key=>typeof socket[key]==='function')||socket.readyState!==1)fail();
      // Diagnostics (see the header): the upgrade's socket nonce, the socket's age, its last read and its state frames.
      const nonce=typeof options?.socketNonce==='string'&&NONCE.test(options.socketNonce)?options.socketNonce:null,openedAt=performance.now();
      // reading: the refresh read in flight (or its retry's wait) when the socket closes, so a close during a hung read
      // says so (readingMs, readingStep); a read cancelled by the close writes no timing line of its own.
      let frames=0,lastReadMs=null,reading=null;
      const report=(event,fields)=>trace({event,...(nonce?{socketNonce:nonce}:{}),...fields});
      const ended=(by,code,fields)=>report('shared_room_socket_closed',{by,code,...fields,ageMs:Math.round(performance.now()-openedAt),lastReadMs,frames,
        ...(reading?{readingMs:Math.round(performance.now()-reading.at),readingStep:reading.step}:{})});
      if(binding.expiresAt<=now()){socket.close(1008,'shared_room_unauthorized');ended('engine',1008,{reason:'shared_room_unauthorized',cause:'expired'});fail('shared_room_unauthorized',403);}
      if(connections.size>=maxConnections){socket.close(1013,'shared_room_capacity');ended('engine',1013,{reason:'shared_room_capacity',cause:'capacity'});fail();}
      let closed=false,refused=false,running=false,dirty=false,generation=0,expiryTimer,operation,consistencyTimer,presenceTimer,presence;
      // The session's speech listener at this table: a ticket issued to this socket can be redeemed and keeps streaming
      // while the session's socket is exchanged, and no longer once the listener has ended (PR 4, see the header).
      const listener=listen(binding);
      let sentVersion=-1,sentPresentation=-1,observed=null;
      const cleanup=()=>{
        if(closed)return;closed=true;clearTimeout(expiryTimer);clearTimeout(consistencyTimer);clearTimeout(presenceTimer);
        operation?.abort();presence?.abort();listener.leave(refused||stopped);
        socket.off('message',inbound);socket.off('close',lost);socket.off('error',broken);
        connections.delete(connection);const group=rooms.get(roomId);group?.delete(connection);
        // The last socket out takes the room's chat with it: the next company starts empty.
        if(!group?.size){rooms.delete(roomId);chats.delete(roomId);}
        const own=actors.get(binding.actorId);own?.delete(connection);if(!own?.size)actors.delete(binding.actorId);
      };
      // cause: why the engine closed it (read_timeout, read_failed, read_behind, inconsistent, invalid_state, unauthorized,
      // expired, backpressure, send_failed, socket_error, read_only, restart, internal; closed for a caller's own close).
      const close=(code=1000,reason='shared_room_closed',cause='closed')=>{if(closed)return;refused=reason==='shared_room_unauthorized';cleanup();
        ended('engine',code,{reason,cause});try{socket.close(code,reason);}catch{}};
      // Closed by the browser or the public proxy (its lifetime 1001, socket-core.mjs), or the connection was lost.
      const lost=(code,reason)=>{if(closed)return;cleanup();ended('peer',Number.isInteger(code)?code:null,peerReason(reason));};
      const inbound=()=>close(1008,'shared_room_read_only','read_only'),broken=()=>close(1011,'shared_room_unavailable','socket_error');
      const unsent=error=>{if(error)close(1011,'shared_room_unavailable','send_failed');};
      // Every frame of this socket: a full send buffer closes it (1013) instead of queueing without bound.
      const deliver=data=>{
        if(socket.readyState!==1||!Number.isFinite(socket.bufferedAmount)||socket.bufferedAmount<0
          ||socket.bufferedAmount+Buffer.byteLength(data)>maxBufferedBytes){close(1013,'shared_room_backpressure','backpressure');return false;}
        socket.send(data,unsent);return true;
      };
      const expire=()=>{if(binding.expiresAt<=now())close(1008,'shared_room_unauthorized','expired');
        else {expiryTimer=setTimeout(expire,Math.min(2147483647,binding.expiresAt-now()));expiryTimer.unref?.();}};
      const check=async signal=>{
        const current=bind(await revalidate(binding,{signal}),roomId,now);
        if(!bindingKeys.every(key=>current[key]===binding[key]))fail('shared_room_unauthorized',403);
      };
      // One bounded read of the pair: revalidate, both reads side by side, project, revalidate again. ms per step;
      // pending is the step a failed or timed-out read was in. Never throws.
      async function readPair() {
        const steps={},startedAt=performance.now(),closeWindow=poolWindow(),current={at:startedAt,step:'check'};
        const timed=async(key,work)=>{const at=performance.now();try{return await work();}finally{steps[key]=Math.round(performance.now()-at);}};
        operation=new AbortController();reading=current;
        try {
          const pair=await bounded(async signal=>{
            await timed('checkMs',()=>check(signal));
            if(closed||signal.aborted)fail();
            current.step='read';
            const [snapshot,presentation]=await Promise.all([timed('snapshotMs',()=>readSnapshot(roomId,binding.actorId,{signal})),
              timed('presentationMs',()=>readPresentation(roomId,{signal}))]);
            if(closed||signal.aborted)fail();
            current.step='project';
            let projected;try{projected=publicPair(snapshot,presentation,binding);}catch(error){throw Object.assign(error,{invalidState:true});}
            current.step='recheck';
            await timed('recheckMs',()=>check(signal));return projected;
          },operation,refreshTimeoutMs);
          return {pair,steps};
        } catch(error) {return {error,steps,pending:current.step};}
        finally {
          operation=null;if(reading===current)reading=null;lastReadMs=Math.round(performance.now()-startedAt);
          let waiting=null;try{waiting=closeWindow?.()??null;}catch{}
          steps.totalMs=lastReadMs;if(Number.isSafeInteger(waiting)&&waiting>=0)steps.poolWaitingMax=waiting;
        }
      }
      // A slow, failed or final read gets a timing line; a quick ordinary one does not.
      const timing=(read,outcome,cause,retry)=>{
        if(!read.error&&outcome!=='closed'&&lastReadMs<slowReadMs)return;
        report('shared_room_read_timing',{outcome,...(cause?{cause}:{}),retry,timeoutMs:refreshTimeoutMs,...read.steps,
          ...(read.error?{pending:read.pending}:{})});
      };
      async function refresh() {
        if(closed||running)return;running=true;let mismatches=0,retried=false;
        try {
          while(dirty&&!closed) {
            dirty=false;const observed=generation,retry=retried,read=await readPair();
            if(closed)return;
            if(read.error) {
              const error=read.error,cause=error?.statusCode===403?'unauthorized':error?.invalidState?'invalid_state':error?.timedOut?'read_timeout':'read_failed';
              // One more read of a slow or failed pair; a refusal or a refused projection closes at once.
              const again=!retried&&(cause==='read_timeout'||cause==='read_failed');
              timing(read,again?'retry':'closed',cause,retry);
              if(!again){close(cause==='unauthorized'?1008:1011,cause==='unauthorized'?'shared_room_unauthorized':'shared_room_unavailable',cause);return;}
              retried=true;dirty=true;const wait={at:performance.now(),step:'retry_wait'};reading=wait;
              try{await pause(readRetryMs);}finally{if(reading===wait)reading=null;}
              continue;
            }
            const pair=read.pair;
            if(observed!==generation){timing(read,'reread',null,retry);dirty=true;continue;}
            if(pair.snapshot.version<sentVersion||pair.snapshot.presentationVer<sentPresentation) {
              if(++mismatches>=maxReadAttempts){timing(read,'closed','read_behind',retry);close(1011,'shared_room_unavailable','read_behind');return;}
              timing(read,'behind',null,retry);dirty=true;continue;
            }
            if(!pair.consistent) {
              timing(read,'inconsistent',null,retry);
              if(++mismatches>=maxReadAttempts) {
                // Game state can commit before its outbox reaches the receiver.
                // Wait for that receiver's next hint (or, from another instance, the
                // runtime's next observation, observeRetryMs), with one bounded timer;
                // never poll SQL in a loop or send a mixed-version frame.
                if(!consistencyTimer) {
                  consistencyTimer=setTimeout(()=>close(1011,'shared_room_unavailable','inconsistent'),consistencyTimeoutMs);
                  consistencyTimer.unref?.();
                }
                break;
              }
              dirty=true;continue;
            }
            clearTimeout(consistencyTimer);consistencyTimer=undefined;
            if(binding.expiresAt<=now()){close(1008,'shared_room_unauthorized','expired');return;}
            const data=JSON.stringify({type:'shared-room-state',roomId,snapshot:pair.snapshot,presentation:pair.presentation});
            if(!deliver(data))return;
            frames++;sentVersion=pair.snapshot.version;sentPresentation=pair.snapshot.presentationVer;mismatches=0;retried=false;
            timing(read,'sent',null,retry);
          }
        } catch {if(!closed)close(1011,'shared_room_unavailable','internal');}
        finally {running=false;operation=null;}
      }
      const requestRefresh=()=>{if(closed)return;generation++;dirty=true;if(!running)queueMicrotask(refresh);};
      // F11: committed room versions seen by the runtime's own pass, which also covers a commit
      // by another engine instance. Behind what this socket has sent -> one ordinary reread
      // (same revalidation, projection and consistency gate). Never while a read is pending;
      // the same unchanged observation retries at most once per observeRetryMs (a receiver
      // that has not caught up yet), so an observation never becomes a read loop.
      const observe=(version,presentationVer)=>{
        if(closed||running||dirty||version<=sentVersion&&presentationVer<=sentPresentation)return;
        const at=now();
        if(observed&&observed.version===version&&observed.presentationVer===presentationVer&&at-observed.at<observeRetryMs)return;
        observed={version,presentationVer,at};requestRefresh();
      };
      // The next touch is armed only after the previous one settled: at most one per interval.
      async function beat() {
        if(closed||!touch)return;presence=new AbortController();
        try {
          await bounded(async signal=>{await check(signal);if(closed||signal.aborted)fail();await touch(binding,{signal});},presence,readTimeoutMs);
        } catch(error) {
          // A revoked session closes like a read; a missed touch only ages presence.
          if(!closed&&error?.statusCode===403){close(1008,'shared_room_unauthorized','unauthorized');return;}
        } finally {presence=null;}
        if(!closed){presenceTimer=setTimeout(beat,presenceIntervalMs);presenceTimer.unref?.();}
      }
      // Chat (PR 1): server -> client only. who is per socket; the actor id never leaves the server.
      const chat=(entry,speech)=>{
        if(closed)return;
        deliver(JSON.stringify({type:'shared-room-chat',roomId,lineId:entry.lineId,requestId:entry.requestId,
          who:entry.actorId===null?'dealer':entry.actorId===binding.actorId?'you':'player',seat:entry.seat,text:entry.text,at:entry.at,...(speech?{speech}:{})}));
      };
      // PR 4: the dealer's spoken answer for this socket only. issue gets this socket's session and its listener signal and
      // returns a descriptor with a ticket of its own, or null (this socket keeps the text it already has).
      const speak=(entry,issue)=>{
        if(closed)return;
        let speech=null;
        try{speech=issue(Object.freeze({owner:binding.sessionId,playerId:binding.actorId,signal:listener.signal}));}catch{}
        if(speech)chat(entry,speech);
      };
      const react=reaction=>{
        if(closed||!reactions)return;
        deliver(JSON.stringify({type:'shared-room-reaction',roomId,reaction}));
      };
      const opening=(ver,speechId,issue)=>{
        if(closed||!openingFrames)return false;
        let speech=null;
        try{speech=issue(Object.freeze({owner:binding.sessionId,playerId:binding.actorId,signal:listener.signal}));}catch{}
        if(!speech)return false;
        return deliver(JSON.stringify({type:'shared-room-opening-speech',roomId,ver,speechId,speech}));
      };
      // Förbuffring: the rendered line's ticket for this socket before any start carries the line. Only a socket that
      // asked for it: it redeems the ticket at once, where another client would let it expire before its start.
      const buffer=(speechId,issue)=>{
        if(closed||!bufferFrames)return false;
        let speech=null;
        try{speech=issue(Object.freeze({owner:binding.sessionId,playerId:binding.actorId,signal:listener.signal}));}catch{}
        if(!speech)return false;
        return deliver(JSON.stringify({type:'shared-room-opening-buffer',roomId,speechId,speech}));
      };
      const recorded=data=>{
        if(closed||!recordedFrames)return false;
        return deliver(data);
      };
      const connection={close,requestRefresh,observe,roomId,chat,speak,react,opening,buffer,recorded,openingFrames,get closed(){return closed;}};
      connections.add(connection);if(!rooms.has(roomId))rooms.set(roomId,new Set());rooms.get(roomId).add(connection);
      if(!actors.has(binding.actorId))actors.set(binding.actorId,new Set());actors.get(binding.actorId).add(connection);
      socket.on('message',inbound);socket.on('close',lost);socket.on('error',broken);
      expire();requestRefresh();void beat();for(const entry of chats.get(roomId)??[])chat(entry);return Object.freeze({close});
    }});
  }
  return Object.freeze({prepare,
    emitCommitted(roomId){if(!id(roomId))fail('shared_room_request_rejected',400);for(const connection of rooms.get(roomId)??[])connection.requestRefresh();},
    // Private invalidation only: every connection rereads its own authorized
    // room through the same before/after revalidation and projection path.
    emitActorsCommitted(actorIds,{exceptRoom}={}){
      if(!Array.isArray(actorIds)||actorIds.some(actor=>typeof actor!=='string'||!actor)
        ||exceptRoom!==undefined&&!id(exceptRoom))fail('shared_room_request_rejected',400);
      for(const actor of new Set(actorIds))for(const connection of actors.get(actor)??[])
        if(connection.roomId!==exceptRoom)connection.requestRefresh();
    },
    // F11: {version,presentationVer} as committed in the store, from the runtime pass. Only
    // sockets in that room that have sent less reread; a room without sockets costs nothing.
    observeRoom(roomId,{version,presentationVer}={}){
      if(!id(roomId)||!integer(version)||!integer(presentationVer))fail('shared_room_request_rejected',400);
      for(const connection of rooms.get(roomId)??[])connection.observe(version,presentationVer);
    },
    // Chat (PR 1): the last chatLimit lines per room live in memory only (no DB). A socket
    // attaching later gets them first. actorId null is the dealer; seat is 1-7 or null. lineId is
    // the server's own row id (q-/a-<hex>); clients deduplicate on it, never on requestId.
    // A room without sockets keeps no log, and its log goes when its last socket closes.
    emitChat(roomId,{lineId,requestId,actorId,seat,text,at}={}){
      if(stopped)return;
      if(!id(roomId)||typeof lineId!=='string'||!/^[qa]-[0-9a-f]{24}$/.test(lineId)||!id(requestId)||actorId!==null&&!id(actorId)
        ||seat!==null&&!(Number.isSafeInteger(seat)&&seat>=1&&seat<=7)
        ||typeof text!=='string'||!text.trim()||text.length>1000||unsafeChatText.test(text)||!integer(at))fail('shared_room_request_rejected',400);
      const group=rooms.get(roomId);if(!group?.size)return;
      const entry=Object.freeze({lineId,requestId,actorId,seat,text,at}),log=chats.get(roomId)??[];
      log.push(entry);if(log.length>chatLimit)log.splice(0,log.length-chatLimit);chats.set(roomId,log);
      for(const connection of group)connection.chat(entry);
    },
    // PR 4: a spoken dealer line, sent per socket with that socket's own ticket and never kept in the log: a
    // socket that attaches later gets the text only. The text line itself went out earlier through emitChat.
    emitSpeech(roomId,{lineId,requestId,text,at}={},issue){
      if(stopped)return;
      if(!id(roomId)||typeof lineId!=='string'||!/^a-[0-9a-f]{24}$/.test(lineId)||!id(requestId)||typeof text!=='string'||!text.trim()
        ||text.length>1000||unsafeChatText.test(text)||!integer(at)||typeof issue!=='function')fail('shared_room_request_rejected',400);
      const entry=Object.freeze({lineId,requestId,actorId:null,seat:null,text,at});
      for(const connection of rooms.get(roomId)??[])connection.speak(entry,issue);
    },
    // PR E: the opening line over the deal, per socket with that socket's own ticket (issue as for emitSpeech). ver is
    // the room's committed start whose goodluck carries the moving part; a socket without a ticket plays goodluck.
    // Returns how many sockets got a ticket (0: nobody hears it, and the caller stops the line).
    emitOpeningSpeech(roomId,{ver,speechId}={},issue){
      if(stopped)return 0;
      if(!id(roomId)||!integer(ver)||typeof speechId!=='string'||!/^[a-f0-9]{32}$/.test(speechId)||typeof issue!=='function')fail('shared_room_request_rejected',400);
      let sent=0;
      for(const connection of rooms.get(roomId)??[])if(connection.opening?.(ver,speechId,issue)===true)sent++;
      return sent;
    },
    // Förbuffring (11 Nov 2026): the opening line is rendered, typically 10-15 s before its start. Each socket that asked
    // (OPENING_BUFFER_QUERY) gets its own ticket now, redeems it and buffers the line until the start that names the same
    // speechId. Nothing is kept: a socket that attaches later gets the start's own ticket (emitOpeningSpeech), as every
    // socket still does. Returns how many sockets got a ticket.
    emitOpeningBuffer(roomId,{speechId}={},issue){
      if(stopped)return 0;
      if(!id(roomId)||typeof speechId!=='string'||!/^[a-f0-9]{32}$/.test(speechId)||typeof issue!=='function')fail('shared_room_request_rejected',400);
      let sent=0;
      for(const connection of rooms.get(roomId)??[])if(connection.buffer?.(speechId,issue)===true)sent++;
      return sent;
    },
    // PR E: a socket in the room asked for opening frames (OPENING_SPEECH_QUERY). Without one no opening line is asked
    // for: no model, no GPU.
    hearsOpening(roomId){
      if(stopped||!id(roomId))return false;
      for(const connection of rooms.get(roomId)??[])if(connection.openingFrames&&!connection.closed)return true;
      return false;
    },
    // Smet slut (11 Nov 2026): a recorded line of the room's own config outside every plan (shared-room-recorded-line.mjs),
    // only to sockets that asked for such frames. Transient: no history or reconnect replay. Returns how many sockets got it.
    emitRecordedLine(roomId,{line,configVersion,speechTake}={}){
      if(stopped)return 0;
      const frame={type:'shared-room-recorded-line',roomId,line,configVersion,speechTake};
      let known=null;try{known=readRecordedLine(frame,roomId);}catch{known=null;}
      if(!id(roomId)||!known)fail('shared_room_request_rejected',400);
      const data=JSON.stringify(frame);let sent=0;
      for(const connection of rooms.get(roomId)??[])if(connection.recorded(data)===true)sent++;
      return sent;
    },
    // Transient: no history/reconnect replay, and never sent to an older client.
    emitReaction(roomId,reaction){
      if(stopped)return;
      if(!validChatReaction(reaction)||reaction.presentationContext.roomId!==roomId)fail('shared_room_request_rejected',400);
      if(reaction.expiresAt<=now()||reaction.expiresAt>now()+30000)return;
      for(const connection of rooms.get(roomId)??[])connection.react(reaction);
    },
    // B2: the service closes only on shutdown/restart (SIGTERM). 1012 tells the client to
    // reconnect with a fresh authenticated snapshot; 1000 would stop it for good.
    // No speech listener outlives the service: one that waited for its session's next socket ends now.
    close(){if(stopped)return;stopped=true;chats.clear();for(const connection of [...connections])connection.close(1012,'shared_room_restart','restart');
      for(const entry of [...listeners.values()]){clearTimeout(entry.timer);entry.controller.abort();}listeners.clear();}
  });
}
