import {createHash} from 'node:crypto';
import {planFilmedDealSequence, orderFilmedPresentationEvents} from '../../../../packages/presentation/runtime/filmed-deal-sequence.mjs';
import {registeredFilmedProfile} from '../../public/dealer-filmed-profiles.mjs';
import {transitionClipsForDealer} from '../../../../packages/presentation/runtime/shoe-transitions.mjs';

const fail = code => { throw Object.assign(Error(code), {statusCode:409}); };
export const presentationFingerprint = receipt => createHash('sha256').update(JSON.stringify([receipt.version,receipt.payload])).digest('hex');
function scopeKey(scope){
  const c=scope?.context;
  if(!/^[a-f0-9]{64}$/.test(scope?.ownerHash??'')||typeof scope.sessionRevision!=='string'||!scope.sessionRevision
    ||!c||typeof c.operatorSlug!=='string'||!c.operatorSlug||typeof c.roomId!=='string'||!c.roomId
    ||!Number.isSafeInteger(c.packageRevision)||c.packageRevision<1||typeof c.dealerId!=='string')return null;
  return JSON.stringify([scope.ownerHash,scope.sessionRevision,c.operatorSlug,c.roomId,c.packageRevision,c.dealerId]);
}

// A reservation exists only for a freshly committed opening command in this
// process. Restart, normal playback, another command, or any attempted claim
// closes the window. Browser-supplied events/frames are never accepted.
export function createMovingDealReservations({now=Date.now}={}) {
  const entries=new Map();
  return {
    committed({playerId,view,command,session}) {
      for(const [id,row]of entries)if(row.state!=='reserved'&&row.expires<=now())entries.delete(id);
      if(entries.get(playerId)?.version>=view.version)return;
      entries.delete(playerId);
      if(entries.size>=1000)return; // Fail closed under saturation; never evict an active owner.
      const scope=scopeKey(session?.movingSpeech);
      entries.set(playerId,{version:view.version,dealerId:command.dealer,scope,
        state:command.op==='start'&&scope?'open':'consumed',expires:now()+60000});
    },
    normal(playerId,version) {
      const row=entries.get(playerId);
      if(row?.version!==version)return;
      if(row.state==='reserved')fail('moving_deal_reserved');
      row.state='consumed';
    },
    claim(playerId,dealerId,version,scope) {
      const row=entries.get(playerId);
      if(!row||row.version!==version||row.dealerId!==dealerId||row.state!=='open'||row.expires<=now()
        ||row.scope!==scopeKey(scope))fail('moving_deal_not_available');
      row.state='reserved';
      return {assertCurrent(){if(entries.get(playerId)!==row||row.state!=='reserved')fail('moving_deal_changed');},
        finish(){if(entries.get(playerId)===row)row.state='consumed';},
        // A prewarm that never spoke gives the window back, so its own fallback (or the next prepare) can claim it.
        release(){if(entries.get(playerId)===row&&row.state==='reserved')row.state='open';}};
    },
    clear(playerId){entries.delete(playerId);},
  };
}

// The dealer's shoe transitions as the shared table chooses them (filmed-deal-selection.mjs shoeTransitions): the saved
// standards of the slots to and from the shoe among the clips the dealer's own lines reference.
export function movingDealInventory(frozenContext,dealerId) {
  const refs=new Set(frozenContext.project.lines.filter(l=>l.dealerId===dealerId).flatMap(l=>l.variants.map(v=>v.videoGenerationId)));
  return {videos:frozenContext.inventory.videos.filter(v=>refs.has(v.id))};
}
export function movingDealTransitions(frozenContext,dealerId) {
  if(!frozenContext?.project||!Array.isArray(frozenContext.inventory?.videos))fail('moving_deal_context');
  return transitionClipsForDealer(frozenContext.project,movingDealInventory(frozenContext,dealerId),dealerId);
}

// The frozen context's own landings (frozen-dealer-presentation.mjs resolve), else the code register.
// transitions ({toShoe, fromShoe}, registry rows): the shared table plans its opening with the shoe transitions, so the
// first card begins with the reach for the shoe (to-shoe, its own clip) and every take is a base take. Such a clip is a
// sequence step of its own, {first, end, video, transition: 'before'|'after'} without an event, right before or after
// its take; it lands no card. Without transitions (the solo table) the plan uses the pose variants as before.
export function prepareMovingDealPlan({receipt,version,frozenContext,sourceSet,publicVideo,transitions={},
  profile=frozenContext?.filmedProfile&&frozenContext.dealer?.id===sourceSet?.dealerId?frozenContext.filmedProfile:registeredFilmedProfile(sourceSet?.dealerId)}={}) {
  if(!Number.isSafeInteger(version)||version<1||receipt?.version!==version||frozenContext?.schemaVersion!==3
    ||!frozenContext.project||typeof publicVideo!=='function'||!transitions||typeof transitions!=='object')fail('moving_deal_context');
  let events;try{events=JSON.parse(receipt.payload);}catch{fail('moving_deal_instructions');}
  if(!Array.isArray(events)||!events.some(e=>e.type==='deal'&&e.to==='dealer'&&e.faceDown===true)
    ||events.some(e=>e.type==='reveal'))fail('moving_deal_opening_required');
  const inventory=movingDealInventory(frozenContext,sourceSet.dealerId);
  const ordered=orderFilmedPresentationEvents(events);
  const selected=planFilmedDealSequence({profile,events:ordered,inventory,dealerId:sourceSet.dealerId,
    transitions:{toShoe:transitions.toShoe??null,fromShoe:transitions.fromShoe??null}});
  if(!selected.complete||!selected.steps.length)fail('moving_deal_'+(selected.reason??'empty'));
  const frames=[],steps=[],sources=new Map();
  // One clip of the plan: in the bank's source set, 24 fps, the published row with the same bytes, never recorded speech.
  const clip=(videoId,sha256,frameCount)=>{
    const source=sourceSet.clips.find(c=>c.videoId===videoId&&(sha256===undefined||c.sha256===sha256));
    const published=frozenContext.records.find(r=>r.id===videoId);
    if(!source||(frameCount!==undefined&&source.frameCount!==frameCount)||source.fps!==24||published?.sha256!==source.sha256
      ||published.size!==source.bytes||published.classification?.recordedSpeech)fail('moving_deal_source_mismatch');
    const video=publicVideo(videoId);
    if(!video?.src)fail('moving_deal_source_mismatch');
    const first=frames.length;
    for(let frame=0;frame<source.frameCount;frame++)frames.push({videoId:source.videoId,frame});
    sources.set(source.videoId,{...source,url:video.src});
    return {first,end:frames.length,video};
  };
  const transition=(videoId,expected,role)=>{
    if(!expected||expected.id!==videoId)fail('moving_deal_source_mismatch');
    const part=clip(videoId,expected.sha256);
    steps.push({...part,transition:role});
  };
  for(const step of selected.steps){
    if(step.beforeVideoId)transition(step.beforeVideoId,transitions.toShoe,'before');
    const take=profile.takes.find(t=>t.key===step.takeKey&&t.sha256===step.sha256);
    if(!take)fail('moving_deal_source_mismatch');
    const part=clip(step.videoId,step.sha256,take.frames);
    const event=ordered[step.eventIndex];
    steps.push({first:part.first,end:part.end,video:{...part.video,filmedTake:{profileId:profile.id,takeKey:take.key}},
      event:{type:event.type,to:event.to,box:event.box??null,faceDown:event.faceDown===true,shoeDraw:event.shoeDraw}});
    if(step.afterVideoId)transition(step.afterVideoId,transitions.fromShoe,'after');
  }
  if(frames.length>1000)fail('moving_deal_too_long');
  // The player prepares its compositor once (moving-speech-player.mjs sequenceGeometryChanged): a step video with another
  // key, framing or klippassning would be refused in the browser after the render was paid for.
  const geometry=video=>JSON.stringify([video.compositing??null,video.framing??null,video.sourceFit??null]);
  if(steps.some(step=>geometry(step.video)!==geometry(steps[0].video)))fail('moving_deal_geometry_changed');
  return {version,fingerprint:presentationFingerprint(receipt),frames,steps,sources:[...sources.values()]};
}
// The plan's deal steps (a transition step lands no card).
export const movingDealSteps=plan=>Array.isArray(plan?.steps)?plan.steps.filter(step=>step?.transition===undefined):[];

// PR E (tal under given, 9 Nov 2026): the shared table's opening line is said over the opening deal, on Emil's timing
// (kevin-staging croupier-scoutgg/server/rorlig-lipsync.mjs scheduleTalks/alignCall, read only):
// - before the first card the voice starts 600 ms into the reach for the shoe (the plan's first step: the to-shoe clip
//   when the table plans with shoe transitions, else the first take); after a card, once it has landed (62 % into that
//   card's take; after counts deal steps, never a transition);
// - the mouth map starts 220 ms before the voice (the worker's lead, moving-speech-frame-layer.mjs LEAD_MS), on a whole
//   frame of the take, so the voice starts 220 ms before the picture it belongs to.
// cue.frame is the plan frame where the map starts; cue.silenceMs is the silence the room speech puts before the voice,
// so speech frame k stays plan frame k from the deal's first frame (the body and the cards come from the original takes).
export const OPENING_SPEECH_TIMING=Object.freeze({fps:24,reachMs:600,landedShare:0.62,audioLeadMs:220});
export function openingSpeechCue(plan,{after=0}={}) {
  const {fps,reachMs,landedShare,audioLeadMs}=OPENING_SPEECH_TIMING;
  const deals=movingDealSteps(plan);
  if(!Array.isArray(plan?.steps)||!plan.steps.length||!deals.length||!Array.isArray(plan.frames)||!Number.isSafeInteger(after)
    ||after<0||after>=deals.length)fail('moving_deal_cue');
  const step=after?deals[after-1]:plan.steps[0];
  // The voice frame (fractional) within the plan, then the map's whole frame 220 ms earlier.
  const voice=after?step.first+landedShare*(step.end-step.first):step.first+reachMs*fps/1000;
  const frame=Math.max(0,Math.round(voice-audioLeadMs*fps/1000));
  if(frame>=plan.frames.length)fail('moving_deal_cue');
  return Object.freeze({after,frame,silenceMs:Math.round(frame*1000/fps),audioLeadMs});
}

// The opening as the table deals it before any command commits it: every boxed seat right to left, the dealer's up
// card, the seats again and the hole card (filmed-deal-coverage.mjs opening). Card values and shoe positions are
// placeholders: the takes follow the track (box, dealer, hole), never a card. Only for planning the line ahead of the
// start; the committed start replaces it (openingTakeKey must match, else the line is dropped).
export function predictOpeningEvents(boxes) {
  const seats=[...new Set(boxes)].filter(box=>Number.isSafeInteger(box)&&box>=0&&box<=6).sort((a,b)=>b-a);
  if(!seats.length)return null;
  let draw=1;const card=box=>box===null?{type:'deal',to:'dealer',box:null,faceDown:false,shoeDraw:draw++}
    :{type:'deal',to:'box',box,faceDown:false,shoeDraw:draw++};
  const events=[{type:'speak',line:'goodluck',blocking:true},...seats.map(card),card(null),...seats.map(card)];
  events.push({type:'deal',to:'dealer',box:null,faceDown:true,shoeDraw:draw++});
  return events;
}

// The opening's deal steps as the table will show them: track and exact take per card, in order. Independent of shoe
// positions and card values, so a planned line can be compared with the committed start (filmedTake on its events).
export function openingTakeKey(steps) {
  if(!Array.isArray(steps)||!steps.length)return null;
  return createHash('sha256').update(JSON.stringify(steps.map(step=>[step.to,step.box??null,step.faceDown===true,
    step.takeKey,step.videoId]))).digest('hex');
}
// Only the deal steps count: the table's committed events carry no transition (the takes already differ without one).
export const preparedOpeningTakeKey=plan=>openingTakeKey(movingDealSteps(plan).map(step=>({to:step.event.to,box:step.event.box,
  faceDown:step.event.faceDown,takeKey:step.video.filmedTake.takeKey,videoId:plan.frames[step.first]?.videoId})));
export const committedOpeningTakeKey=events=>{
  const deals=Array.isArray(events)?events.filter(event=>event?.type==='deal'):[];
  const hole=deals.findIndex(event=>event.to==='dealer'&&event.faceDown===true);
  if(hole<0||deals.slice(0,hole+1).some(event=>!event.filmedTake?.takeKey||!event.filmedTake.id))return null;
  return openingTakeKey(deals.slice(0,hole+1).map(event=>({to:event.to,box:event.to==='box'?event.box:null,faceDown:event.faceDown===true,
    takeKey:event.filmedTake.takeKey,videoId:event.filmedTake.id})));
};

// The shared table's reservation: one opening line per room and round. committed() opens a new round and closes every
// older one; planned() records the start the table really committed; a line whose take key differs, a newer round or
// a released claim makes assertCurrent() throw moving_deal_changed, so its late packets are dropped (Kevin's principle).
export function createRoomDealReservations({now=Date.now,ttlMs=120000}={}) {
  const rows=new Map();
  const sweep=()=>{for(const [id,row]of rows)if(row.expires<=now())rows.delete(id);};
  return {
    committed(roomId,roundKey) {
      sweep();
      if(typeof roomId!=='string'||!roomId||typeof roundKey!=='string'||!roundKey)fail('moving_deal_round');
      if(rows.get(roomId)?.roundKey===roundKey)return;
      if(!rows.has(roomId)&&rows.size>=1000)return; // Fail closed under saturation.
      rows.set(roomId,{roundKey,state:'open',takeKey:null,committedKey:null,expires:now()+ttlMs});
    },
    claim(roomId,roundKey,takeKey) {
      const row=rows.get(roomId);
      if(!row||row.roundKey!==roundKey||row.state!=='open'||row.expires<=now()||!/^[a-f0-9]{64}$/.test(takeKey??''))fail('moving_deal_not_available');
      // Each claim is its own handle: a released and reclaimed round never revives an older render's packets.
      const claim=row.claim=(row.claim??0)+1;row.state='reserved';row.takeKey=takeKey;
      const mine=()=>rows.get(roomId)===row&&row.claim===claim;
      const live=()=>mine()&&row.state!=='open'&&(row.committedKey===null||row.committedKey===row.takeKey);
      return {assertCurrent(){if(!live())fail('moving_deal_changed');},
        get current(){return live();},
        finish(){if(mine()&&row.state==='reserved')row.state='consumed';},
        release(){if(mine()&&row.state==='reserved'){row.state='open';row.takeKey=null;}}};
    },
    // The committed start: true when the reserved line was planned for exactly these takes.
    planned(roomId,roundKey,takeKey) {
      const row=rows.get(roomId);
      if(!row||row.roundKey!==roundKey)return false;
      row.committedKey=takeKey??'none';
      return row.state==='reserved'&&row.takeKey===takeKey;
    },
    clear(roomId){rows.delete(roomId);},
  };
}
