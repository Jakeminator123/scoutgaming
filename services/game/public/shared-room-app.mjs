import { gameLaneFromDocument } from '../../../packages/presentation/contracts/game-selection.mjs';
import { createPresentationStartup } from './presentation-startup.mjs';
import { combineAbortSignals, combineTimedAbortSignals } from './abort-signals.mjs';
import { createSharedRoomClient, ROOM_CONFIG_MISSING } from './shared-room-client.mjs';
import { createSharedRoomCommandClient } from './shared-room-command-client.mjs';
import { createSharedRoomController, ROOM_NOT_READY } from './shared-room-controller.mjs';
import { createSharedRoomView } from './shared-room-view.mjs';
import { mountSharedRoomPresentation } from './shared-room-presentation.mjs';
import { createSharedRoomWaiting } from './shared-room-waiting.mjs';
import { createSharedRoomChatPanel } from './shared-room-chat.mjs';
import { canonicalGameDestination } from '../../../packages/navigation/game-entry.mjs';
import { createLayerComposition } from '../../../packages/presentation/runtime/presentation-composition.mjs';

// The player's sign-in for this table (as auth-modal.mjs): /player-login with the table's own game query,
// so blackjack-entry.mjs returns the player here after signing in. Never a launch token.
function signInPath(location){
  try{return canonicalGameDestination(new URL(location.href),{includeLaunch:false}).replace(/^\/game(?=\?|$)/,'/player-login');}
  catch{return '/player-login';}
}

const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const invalidBinding=()=>{throw new TypeError('shared_room_presentation_binding_invalid');};
const abortError=()=>new DOMException('Shared room presentation replaced','AbortError');
const unavailable=transient=>Object.assign(new Error('shared_room_presentation_binding_unavailable'),transient?{transient:true}:{});
// Dealer Out may take this long before the next dealer takes the table; a clip that has not ended by then is left.
export const DEALER_OUT_MS=12000;
const bounded=(promise,ms)=>new Promise(resolve=>{const timer=setTimeout(()=>resolve(false),ms);Promise.resolve(promise).then(value=>{clearTimeout(timer);resolve(value);},()=>{clearTimeout(timer);resolve(false);});});
// A restore stops waiting when its own signal aborts (a closed connection or page); the awaited work runs on.
const untilAborted=(promise,signal)=>new Promise((resolve,reject)=>{
  if(signal.aborted){reject(signal.reason);return;}
  const abort=()=>reject(signal.reason);signal.addEventListener('abort',abort,{once:true});
  promise.then(value=>{signal.removeEventListener('abort',abort);resolve(value);});
});
const pause=(ms,signal)=>new Promise((resolve,reject)=>{
  if(signal.aborted){reject(signal.reason);return;}
  const abort=()=>{clearTimeout(timer);reject(signal.reason);};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);
  signal.addEventListener('abort',abort,{once:true});
});
const selectionAttributes={lane:'gameLane',dealer:'gameDealer',presentation:'gamePresentation',localDealer:'gameLocalDealer',
  registeredDealers:'gameRegisteredDealers',operator:'gameOperator',roomId:'gameRoomId',packageRevision:'gamePackageRevision',
  branding:'gameBranding',composition:'gameComposition',choices:'gameChoices'};
const jsonAttributes=new Set(['registeredDealers','branding','composition','choices']);
function checkedBinding(value,snapshot,roomId){
  if(!object(value)||Object.keys(value).sort().join(',')!=='configVersion,owner,presentationContext,roomId,selection,windowId'
    ||value.owner!=='web'||value.roomId!==roomId||value.configVersion!==snapshot.configVersion||value.windowId!==snapshot.windowId)invalidBinding();
  const context=value.presentationContext,raw=value.selection;
  if(!object(context)||Object.keys(context).sort().join(',')!=='dealerId,operatorSlug,packageRevision,roomId'
    ||!object(raw)||Object.keys(raw).some(key=>!Object.hasOwn(selectionAttributes,key))
    ||!Number.isSafeInteger(raw.packageRevision)||raw.packageRevision<1)invalidBinding();
  const dataset={};
  for(const [key,item]of Object.entries(raw)){
    if(!jsonAttributes.has(key)&&key!=='packageRevision'&&typeof item!=='string')invalidBinding();
    dataset[selectionAttributes[key]]=jsonAttributes.has(key)?JSON.stringify(item):String(item);
  }
  // Reuse the document contract, without trusting the initial document's dealer
  // or package. The active room can still belong to an older published package.
  const selection=gameLaneFromDocument(dataset);
  if(selection.presentation!=='local'||selection.roomId!==roomId||context.roomId!==roomId
    ||context.operatorSlug!==selection.operator||context.packageRevision!==selection.packageRevision||context.dealerId!==selection.dealer)invalidBinding();
  return {owner:'web',roomId,configVersion:value.configVersion,windowId:value.windowId,presentationContext:{...context},selection};
}
// Conflicts that a fresh socket can resolve (shared-room-client.mjs rereads the room within its outage budget).
const recoverable=new Set(['shared_room_presentation_stale','shared_room_presentation_binding_unavailable']);
const canonical=value=>JSON.stringify(value,(_key,item)=>object(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
// Bakgrundens djup (Jakob 11 Nov 2026) is the shared table's default: the background is drawn enlarged, softened and a
// little darker behind the dealer and the table (scene-standard.mjs SCENE_STANDARD.backdrop). Other users of the
// compositor (Admin's previews and placement tools, the video studio) do not ask for it.
const tableComposition=(document,composition)=>createLayerComposition(document,composition,{backdrop:true});

// A snapshot is the only input to this lazy owner. Controls become usable once
// the presentation adapter is mounted and the server confirms the same binding
// again after loading it. The dealer's film is not part of that gate: on a slow
// connection the idle clip alone took longer than the 30 s render callback and
// startup limits (K04, 400 kbit/s), so it loads afterwards and the dealer
// appears with its first verified frame. Every film keeps its exact hash,
// package and identity checks; a media error never grants or revokes controls.
function boundPresentation({document,window,roomId,signal,fetchImpl,createPresentation,transport,startupFor,onError,onRecovered,retryDelaysMs}){
  let current=null,job=null,generation=0,closed=false,confirming=null;
  const pending=new Set();
  // Dealer Out is the leaving dealer's own sequence, started once and kept on that owner: a restore that is replaced
  // or whose connection closes stops waiting for it, but the clip plays on, and the next restore waits for the same
  // exit (a second leave() would find the clip busy and change the dealer mid-clip). Closing the page or the owner
  // ends it; its time limit runs from the first start.
  const departure=owned=>owned.departure??=bounded(owned.port?.leave?.(),DEALER_OUT_MS);
  function dispose(owned){
    if(!owned||owned.closed)return;
    owned.closed=true;owned.lifetime.abort();owned.port?.close();owned.startup.close();pending.delete(owned);
  }
  async function readOnce(snapshot,requestSignal){
    const request=new AbortController();
    const combined=combineTimedAbortSignals([signal,requestSignal,request.signal],10000);
    try{
      combined.throwIfAborted();
      const query=new URLSearchParams({configVersion:snapshot.configVersion,windowId:snapshot.windowId});
      let response;
      try{
        response=await fetchImpl(`/api/presentation/shared-room/${roomId}/binding?${query}`,{
          method:'GET',credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',headers:{Accept:'application/json'},signal:combined});
      }catch(error){
        // A refused or dropped request, or this attempt's own 10 s limit. A closed connection or page is no retry.
        if(!signal.aborted&&!requestSignal.aborted&&['TypeError','TimeoutError'].includes(error?.name))throw unavailable(true);
        throw error;
      }
      combined.throwIfAborted();
      if(response.status===409){
        const failure=await response.json().catch(()=>null);combined.throwIfAborted();
        if(failure?.error==='shared_room_presentation_stale')throw Object.assign(new Error('shared_room_presentation_stale'),{code:'shared_room_presentation_stale'});
      }
      if(response.status!==200)throw unavailable([502,503,504].includes(response.status));
      const value=await response.json();combined.throwIfAborted();return checkedBinding(value,snapshot,roomId);
    }finally{request.abort();}
  }
  // K04 (external review 28 Oct 2026, fynd 3): a network error, an attempt's 10 s limit or a 502/503/504 failed the
  // table at once. Such a read is made again, at most retryDelaysMs.length more times with a growing wait. 401/403,
  // any other status or 409, and an invalid or foreign binding stop as before; the stale window stays the recognized
  // conflict. When the attempts are spent the socket rereads the room within its own reconnect budget. Nothing opens
  // before the server has confirmed the binding.
  async function read(snapshot,requestSignal){
    if(!id(snapshot.configVersion)||!id(snapshot.windowId))invalidBinding();
    for(let attempt=0;;attempt++){
      try{return await readOnce(snapshot,requestSignal);}
      catch(error){
        if(!error?.transient)throw error;
        if(attempt>=retryDelaysMs.length)throw Object.assign(error,{code:'shared_room_presentation_binding_unavailable'});
        await pause(retryDelaysMs[attempt],requestSignal);
      }
    }
  }
  // Production 6 Nov 2026: this read took 3-6 s and the view, the cards and every control waited for it, so the window
  // after a round opened 8-10 s after the result instead of 4. The same configuration names the same dealer and media,
  // and the server decides every command, so a new window of it opens at once and is confirmed behind the view. A read
  // that fails or names anything else leaves the binding unconfirmed: the next snapshot reads it first and stops there.
  function confirmWindow(owned,snapshot){
    confirming?.abort();
    const own=new AbortController();confirming=own;
    const live=()=>!closed&&!own.signal.aborted&&current===owned;
    read(snapshot,combineAbortSignals([signal,own.signal])).then(binding=>{
      if(live()&&canonical({presentationContext:binding.presentationContext,selection:binding.selection})!==owned.key)owned.configVersion=null;
    },()=>{if(live())owned.configVersion=null;}).finally(()=>{if(confirming===own)confirming=null;});
  }
  return Object.freeze({
    async restoreSnapshot(snapshot,{signal:connection,receivedAt=Date.now()}={}){
      signal.throwIfAborted();connection?.throwIfAborted();if(closed)throw abortError();
      const epoch=++generation;
      job?.abort();const work=new AbortController();job=work;
      const active=combineAbortSignals([signal,connection,work.signal]);
      const check=()=>{active.throwIfAborted();if(closed||epoch!==generation)throw abortError();};
      let candidate,abortMount;
      try{
        // K04 F5b: a binding the server already confirmed for this exact window and configuration is reused.
        // Reading it again before every plan held each snapshot for one more request (1-2.5 s in staging).
        // Another configuration or an unconfirmed binding is still read before media or controls.
        if(current?.authorized&&!current.closed&&current.configVersion===snapshot.configVersion&&current.windowId===snapshot.windowId){
          await current.port.restoreSnapshot(snapshot,{signal:connection,receivedAt});check();return;
        }
        if(current?.authorized&&!current.closed&&current.configVersion===snapshot.configVersion){
          const owned=current;
          await owned.port.restoreSnapshot(snapshot,{signal:connection,receivedAt});check();
          owned.windowId=snapshot.windowId;confirmWindow(owned,snapshot);return;
        }
        confirming?.abort();
        const binding=await read(snapshot,active);check();
        const key=canonical({presentationContext:binding.presentationContext,selection:binding.selection});
        if(current?.key===key){
          await current.port.restoreSnapshot(snapshot,{signal:connection,receivedAt});check();
          current.configVersion=binding.configVersion;current.windowId=binding.windowId;return;
        }
        // Dealerbyte (Jakob 7 Nov 2026): when the table's dealer changes (a new published configuration names another
        // dealer), the leaving dealer walks out with its exit clip (Dealer Out) and the next one walks in with its entry
        // clip (Dealer In); only then does the new dealer take the table. The exit is bounded, so a missing or slow clip
        // never holds the table, and the server's betting window runs on as before.
        const leaving=current?.authorized&&!current.closed&&current.dealer&&current.dealer!==binding.selection.dealer?current:null;
        if(leaving){await untilAborted(departure(leaving),active);check();}
        dispose(current);current=null;
        candidate={key,dealer:binding.selection.dealer,lifetime:new AbortController(),port:null,closed:false,authorized:false,mismatch:null,startup:startupFor(binding.selection.dealer)};
        pending.add(candidate);
        const owned=candidate,mountSignal=combineAbortSignals([signal,owned.lifetime.signal]);
        const mismatch=()=>{if(owned.mismatch)throw owned.mismatch;};
        abortMount=()=>dispose(owned);active.addEventListener('abort',abortMount,{once:true});
        const port=await createPresentation({document,window,selection:structuredClone(binding.selection),signal:mountSignal,transport,...(leaving?{arriving:true}:{}),
          createComposition:tableComposition,
          // A frame of any other dealer is refused: before the binding is
          // confirmed it fails this restore, afterwards it closes the media.
          onReady:dealer=>{if(owned.closed||mountSignal.aborted||dealer===binding.selection.dealer)return;
            owned.mismatch??=new Error('shared_room_presentation_dealer_mismatch');
            if(owned.authorized){dispose(owned);onError();}},
          onError:error=>{if(!owned.closed)onError(error);},
          onRecovered:error=>{if(!owned.closed&&!mountSignal.aborted)onRecovered(error);}});
        if(owned.closed){port.close();check();throw abortError();}
        owned.port=port;check();mismatch();
        await port.restoreSnapshot(snapshot,{signal:connection,receivedAt});check();mismatch();
        const confirmed=await read(snapshot,active);check();mismatch();
        if(canonical(confirmed)!==canonical(binding))throw new Error('shared_room_presentation_binding_changed');
        current=owned;pending.delete(owned);owned.authorized=true;owned.configVersion=binding.configVersion;owned.windowId=binding.windowId;
        active.removeEventListener('abort',abortMount);abortMount=null;
        owned.startup.ready(binding.selection.dealer);
      }catch(error){
        if(candidate){if(!active.aborted&&!recoverable.has(error?.code))candidate.startup.fail();dispose(candidate);}
        throw error;
      }finally{
        if(abortMount)active.removeEventListener('abort',abortMount);
        work.abort();if(job===work)job=null;
      }
    },
    present(value,options){if(closed||!current?.authorized)throw new Error('shared_room_media_authority_unavailable');return current.port.present(value,options);},
    // A chat answer's speech descriptor plays only through the confirmed binding's dealer (shared-room-presentation.mjs speak).
    async speak(value,options){if(closed||!current?.authorized||!current.port.speak)throw new Error('shared_room_media_authority_unavailable');return current.port.speak(value,options);},
    react(value){return !closed&&current?.authorized?current.port.react?.(value)===true:false;},
    // PR E: a ticket for the start's opening line; kept by the confirmed binding's dealer until its start plays.
    openingSpeech(value){if(!closed&&current?.authorized)current.port.openingSpeech?.(value);},
    // Smet slut: the server's recorded line plays only through the confirmed binding's dealer (shared-room-presentation.mjs recordedLine).
    recordedLine(value){return !closed&&current?.authorized?current.port.recordedLine?.(value)??false:false;},
    // The socket's reconnect budget is spent: speech that was kept while the socket was exchanged ends with it.
    connectionLost(){if(!closed)current?.port?.connectionLost?.();},
    enableSound(){if(!closed&&current?.authorized)current.port.enableSound?.();},
    layout(value){current?.port.layout?.(value);},
    close(){if(closed)return;closed=true;++generation;job?.abort();confirming?.abort();for(const owned of pending)dispose(owned);dispose(current);current=null;},
  });
}

export async function mountSharedRoomApp({document=globalThis.document,window=globalThis.window,
  createSocket=createSharedRoomClient,createCommands=createSharedRoomCommandClient,
  createView=createSharedRoomView,createPresentation=mountSharedRoomPresentation,createChat=createSharedRoomChatPanel,presentationTransport=null,
  fetchImpl=(...args)=>window.fetch(...args),bindingRetryDelaysMs=[250,1000]}={}) {
  if(!Array.isArray(bindingRetryDelaysMs)||bindingRetryDelaysMs.length>4||!bindingRetryDelaysMs.every(ms=>Number.isSafeInteger(ms)&&ms>=0&&ms<=5000))
    throw new TypeError('shared_room_invalid_options');
  const dataset=document?.documentElement?.dataset,roomId=dataset?.gameRoomId;
  if(dataset?.sharedRoom!=='1'||!roomId||!/^[a-z0-9_-]{1,128}$/.test(roomId))throw new Error('shared_room_entry_required');
  const loading=document.getElementById('presentation-loading'),loadingText=loading?.textContent??'Visar spelbordet…';
  let startup=createPresentationStartup({document,dealerId:null});
  const lifetime=new AbortController();
  let presentation,view,controller,socket,commands,seats,chat,closed=false;
  const mediaWarning='Presentationen är inte tillgänglig. Bordets spelstatus är oförändrad.';
  let captionFailure=null;
  // A room without published game settings says so on the loading screen too, not the generic reload text.
  const fail=code=>{startup.fail(code===ROOM_CONFIG_MISSING?ROOM_NOT_READY:undefined);controller?.fail(code);};
  const close=()=>{if(closed)return;closed=true;lifetime.abort();window.removeEventListener('pagehide',close);socket?.stop();seats?.stop();chat?.close();controller?.stop();
    if(!controller){commands?.stop();view?.close();presentation?.close();}startup.close();};
  window.addEventListener('pagehide',close,{once:true});
  try {
    commands=createCommands({roomId});
    presentation=boundPresentation({document,window,roomId,signal:lifetime.signal,fetchImpl,createPresentation,transport:presentationTransport,retryDelaysMs:bindingRetryDelaysMs,
      startupFor:dealerId=>{startup.close();if(loading){loading.hidden=false;loading.textContent=loadingText;}
        startup=createPresentationStartup({document,dealerId});return startup;},onError:error=>{
        captionFailure=error;
        const caption=document.getElementById('caption');if(caption)caption.textContent=mediaWarning;
      },onRecovered:error=>{
        if(!error||captionFailure!==error)return;
        captionFailure=null;
        const caption=document.getElementById('caption');if(caption?.textContent===mediaWarning)caption.textContent='';
      }});
    // Every table render also tells the chat (the view's onRender), so taking or leaving a seat opens or closes its field at once.
    view=createView({document,onLayout:layout=>presentation.layout?.(layout),signInHref:signInPath(window.location),onRender:()=>chat?.update?.()});
    controller=createSharedRoomController({roomId,commands,view,presentation,reconnect:()=>socket?.reconnect?.()});
    // K6: at a full table without a seat the viewer's wait is renewed after each restored snapshot (shared-room-waiting.mjs).
    seats=createSharedRoomWaiting({roomId,createCommands,state:()=>controller.state});
    const restoreSnapshot=async(raw,options)=>{await controller.restoreSnapshot(raw,options);seats.update();};
    // Chat (PR 1b): text with the dealer; a missing or failing chat never changes the table.
    // PR 4: every member plays the dealer's answer through the confirmed binding's presentation.speak.
    try{chat=createChat({document,roomId,fetchImpl,state:()=>controller.state,speak:value=>presentation.speak(value),react:value=>presentation.react?.(value),enableSound:()=>presentation.enableSound()});}catch{chat=null;}
    // A spent reconnect budget leaves the socket offline: the table keeps its last state and offers Återanslut. The
    // dealer's speech, which a socket that is only exchanged does not end (shared-room-presentation.mjs), ends here.
    const offline=()=>{try{presentation.connectionLost();}catch{}controller.offline();};
    socket=createSocket({roomId,browserOrigin:window.location.origin,restoreSnapshot,
      present:controller.present,onChat:line=>chat?.receive(line),onReaction:value=>presentation.react?.(value),onOpeningSpeech:value=>presentation.openingSpeech?.(value),onRecordedLine:value=>{void Promise.resolve(presentation.recordedLine?.(value)).catch(()=>{});},onError:error=>socket?.status?.().state==='offline'?offline():fail(error?.code),callbackTimeoutMs:30000});
    socket.start();
    // The room's chat panel plays an answer with presentation.speak(result.decision.speechStream).
    return Object.freeze({close,controller,presentation:Object.freeze({speak:presentation.speak,enableSound:presentation.enableSound})});
  }catch(error){fail();close();throw error;}
}
if(globalThis.document?.documentElement?.dataset.sharedRoom==='1') {
  void mountSharedRoomApp().catch(()=>{
    const status=document.getElementById('presentation-loading');
    if(status){status.hidden=false;status.textContent='Spelbordet kunde inte starta. Ladda om sidan för att försöka igen.';status.setAttribute('role','alert');}
  });
}
