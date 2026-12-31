import {chainClipAt,waitClipAt,upcomingChainAt,LEAD} from './idle-chain.js';
import {presentationState,themeChips,chipLabel} from './game-presentation.js';
import { betResults,createWinTracker,currentReceipt,mainResults,mainWin,showWinToast,visibleSideResults } from './win-feedback.js';
import { createGameCards } from './game-cards.js';
import { cardsIn,total } from './game-events.js';
import { createWinStreak,tableTalkFor } from './dealer-remarks.js';
import { firstFaceTime } from './card-face-projection.js';
import { DEAL_CONTACT } from './card-table-layout.js';
import { dealer,dealerRoom,readyVariant,variantOffset } from './dealers.js';
import { boxLabel } from './box-label.js';
import { createClockSync } from './clock-sync.js';
import { t as txt } from './texter.js';
import { shownName, serverText } from './texter.js';
// SV2-885 part 7: a refused move's key (server fail(key)); the join retry below asks for the name keys, not English words
const NAME_KEYS=new Set(['bad_name','name_taken']);let noticeKey=null;
const $=s=>document.querySelector(s);
// Emil 7 Nov: how long before her body is needed for a talk her own idles stop (a 3 s idle that just began lands on VILA
// in this at 2.5x, app.js settleIdleBy)
const HOLD_LEAD=1300;
const money=n=>`$${Number(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
// SV2-770: one format for a signed amount everywhere: +$25.00 / −$35.00 (a true minus sign, before the dollar).
const signed=n=>(n>0?'+':n<0?'−':'')+money(Math.abs(n));
export const tableSession=new URLSearchParams(location.search).get('session')||dealerRoom(dealer.id);

export function createSharedGameTable({manifest,boxes,playNow,unlock,audio,onEnter,onBusy,prepareMedia=async()=>{},connection=null,warmPlan=()=>{},preloadNext=()=>{},warmSeats=()=>{},inside=()=>false,voiceReady=()=>true,remark=()=>{},speak=()=>false,lips=null,atRest=()=>true,hold=()=>{},warmTakes=()=>{},warmVoice=()=>{},mouthFirst=false,settle=()=>{}}) {
  const streak=createWinStreak();let quietTimer=null;
  const cards=createGameCards($('#gameCards'),manifest);
  let state=null,offset=0,sending=false,polling=false,notice='',chip=5,entered=false,entryStep=1,autoEntered=false;
  let studioLanguage=new URLSearchParams(location.search).get('lang');
  // Kevin 15 Oct: a language the player picked shows until the table has it, and is sent again when the page was busy
  let pendingLanguage=null;
  let soundedSettlement=null, stateRenderKey='', clockKey='', clockProgress=-1, renderedBusy=false;
  let sideSoundPending=false;
  const trackWins=createWinTracker(win=>{showWinToast(win.title,win.profit,win.profit>=win.stake*10);sideSoundPending=true;});
  let preparing=false,mediaNotice='',mediaPromise=null,mediaKey='';
  const mediaSeats=()=>[...new Set([...selected,...own(),...(state?.owners??[]).flatMap((p,i)=>p?[i]:[])])].sort((a,b)=>a-b);
  async function ensureMedia() {
    const seats=mediaSeats(),language=state?.language??'en',key=`${language}:${seats.join(',')}`;
    if(mediaPromise&&key===mediaKey)return mediaPromise;
    mediaKey=key;preparing=true;
    mediaPromise=prepareMedia(seats,(done,total)=>{if(key!==mediaKey)return;mediaNotice=done===total?'':txt('preparingFull',{done,total});render();},language).then(()=>{if(key===mediaKey){preparing=false;mediaNotice='';render();}return true;},()=>{if(key===mediaKey){preparing=false;mediaPromise=null;mediaNotice=txt('videoInterrupted');render();}return false;});
    return mediaPromise;
  }
  let selected=new Set(),stepKey=null,currentDeal=null,lastTick=null,sourceFrame=0,renderKey='';
  const time=()=>Date.now()+offset;
  // the table's clock from the answer with the shortest round trip, not the latest one (clock-sync.js, Emil 12 Nov)
  const clock=createClockSync();
  let stateSig=null;
  // the table waits for the deal until its last card has landed (plan.turnAt): the next player decides while the dealer
  // finishes the move, and a card he asks for starts after it (server/shared-table.mjs)
  const busy=()=>Boolean(state?.plan&&time()<(state.plan.turnAt??state.plan.endAt));
  // Whose turn the table shows: while the dealer is still dealing a card (a hit that busts, say), the hand that
  // drew it stays highlighted; the next box lights up only once that card is on the felt (Kevin's play test).
  const shownTurn=round=>busy()&&state.plan.before?.hands?state.plan.before:round;
  const own=()=>state?.me?.seats??[];
  const mine=()=>state?.players.find(p=>p.id===state?.me?.id);
  const ownStake=()=>own().reduce((n,i)=>n+Object.values(state.bets[i]).reduce((a,b)=>a+b,0),0);
  const playerName=id=>shownName(state?.players.find(p=>p.id===id)?.name)||txt('playerFallback');
  const ownerOfHand=()=>state?.round?.hands[state.round.active]&&state.owners[state.round.hands[state.round.active].box];
  // The table's limits come from the server (Table Studio presets): chip rack, header, refill and stacks follow them.
  let limitsKey='',chipPicked=false;
  const whole=n=>`$${Number(n).toLocaleString('en-US')}`;
  function applyLimits(L) {
    if(!L)return;const key=JSON.stringify(L);if(key===limitsKey)return;limitsKey=key;
    const rack=document.querySelector('.chip-picker');
    if(rack&&[...rack.querySelectorAll('[data-chip]')].map(b=>Number(b.dataset.chip)).join()!==L.chips.join())
      rack.replaceChildren(...L.chips.map(v=>{const b=document.createElement('button');b.type='button';b.dataset.chip=v;b.setAttribute('aria-label',txt('chipAria',{n:v}));b.textContent=chipLabel(v);return b;}));
    if(!chipPicked||!L.chips.includes(chip))chip=L.chips[0];   // a table starts on its smallest chip
    for(const b of document.querySelectorAll('.chip-picker [data-chip]'))b.setAttribute('aria-pressed',String(Number(b.dataset.chip)===chip));
    themeChips();boxes.setChipValues?.(L.chips);
    $('#refillDemo').textContent=txt('refill',{amount:whole(L.refill)});
    const line=document.querySelector('.brand-lockup p');if(line)line.textContent=txt('tableLine',{table:L.tableName??txt('tableName',{name:L.name}),min:whole(L.min),max:whole(L.max),dealer:dealer.name});
    const kicker=document.querySelector('.gate-kicker');if(kicker)kicker.textContent=`SCOUT / GAMING · ${L.name.toUpperCase()}`;
  }
  function accept(next,sentAt=Date.now()) {
    if(state&&(next.version<state.version||(next.version===state.version&&next.serverNow<state.serverNow)))return;
    const previous=state;
    offset=clock.add(next.serverNow,sentAt);state=next;if(next.sig)stateSig=next.sig;presentationState(next);applyLimits(next.limits);
    if(entered&&previous?.me?.seats.length&&!next.me?.seats.length){
      entered=false;selected.clear();entryStep=1;notice=txt('leftTable');
      $('#gate').classList.remove('off');document.querySelector('.app').classList.remove('seated');
    }
    if(next.plan?.id!==previous?.plan?.id){warmPlan(next.plan);
      // Emil 27 Nov (4G): a plan that comes after its first card should have started (the line was gone): the player is told
      // why the cards come without her dealing them (connection-notice.js)
      const first=next.plan?.steps?.find(s=>s.clip)?.startAt;if(first&&previous)connection?.late(time()-first);}
    // Emil 12 Nov: another player took (or left) a seat: its takes are fetched now, in the background. Before, only the
    // viewer's own seats were, and a card to another player's seat was fetched when the plan came (0.8-0.9 s a take on a
    // good line: it started late, mid-take)
    if(entered&&String(next.owners?.map(Boolean))!==String(previous?.owners?.map(Boolean)))warmSeats(mediaSeats(),next.language??'en');
    if(entered&&next.language!==previous?.language)ensureMedia();
    // A Table Studio link (/t/<slug>) sets the table's language once, the first time it is free to change.
    if(entered&&studioLanguage&&next.language===studioLanguage)studioLanguage=null;   // the table already speaks it
    if(pendingLanguage&&next.language===pendingLanguage)pendingLanguage=null;
    if(entered&&studioLanguage&&!sending&&next.phase==='bets'&&next.language!==studioLanguage&&(next.availableLanguages??[]).includes(studioLanguage)&&!next.bets.some(b=>Object.values(b).some(v=>v>0))){
      const language=studioLanguage;studioLanguage=null;setTimeout(()=>request('language',{language}));
    }
    const receipt=state.me?.lastSettlement;
    if(receipt&&receipt.roundId!==soundedSettlement){
      soundedSettlement=receipt.roundId;
      // A refreshed page must not celebrate an old round or another player's win.
      const win=mainWin(receipt);
      if(entered&&previous?.phase==='round'&&state.phase==='settled'&&win){
        showWinToast(win.title,win.profit,win.big);audio?.play(win.big?'bigwin':'win');
      }
      if(entered&&previous?.phase==='round'&&state.phase==='settled')remark(streak(Boolean(win)));
      // Serhiy: two boxes with different results get their own box-by-box line from the dealer
      // after the table's clip (the server decides whether the results are mixed).
      if(entered&&previous?.phase==='round'&&state.phase==='settled'&&(receipt.hands?.length??0)>1)window.dispatchEvent(new CustomEvent('dealer:round-result',{detail:{roundId:receipt.roundId}}));
    }
    // Table talk between the game's own lines (only the alternative dealer has these takes).
    if(entered&&previous){
      const pick=e=>`${e}_${1+Math.floor(Math.random()*3)}`;
      const myTurn=x=>x?.phase==='round'&&x.round?.phase==='decisions'&&x.owners[x.round.hands[x.round.active]?.box]===x.me?.id;
      if(previous.phase!=='bets'&&state.phase==='bets'){
        remark(tableTalkFor(state.players?.length??0)??pick('placebets'));   // with company at the table, sometimes his table talk instead
        clearTimeout(quietTimer);quietTimer=setTimeout(()=>{if(state?.phase==='bets'&&!ownStake())remark(pick('chatter1'));},18000);
      }
      if(myTurn(state)&&(!myTurn(previous)||previous.round.active!==state.round.active)&&Math.random()<.35)remark(pick('chatter2'));
    }
    if(!entered&&entryStep===1&&!selected.size&&state.me?.seats.length)selected=new Set(state.me.seats);
    // Feedback #1: a player who still holds boxes (e.g. after switching dealer, or a reload) goes
    // straight back to the table instead of through the join gate again. No greeting; sound
    // unlocks on their next tap as usual.
    if(!entered&&!autoEntered&&state.me?.seats.length&&!state.me.leaving){
      autoEntered=true;entered=true;$('#gate').classList.add('off');document.querySelector('.app').classList.add('seated');
      void ensureMedia();queueMicrotask(()=>{render();syncPlayback();});
    }
    // John, 9 Oct: no door at all. A new visitor is seated at once (free box, saved or guest name), the same as
    // pressing Play; once per page load, so someone who left the table is not pulled back. A full table or a taken
    // name leaves the gate up as before.
    // The gate starts hidden (index.html), so it never flashes before this first state; it shows only when a
    // visitor isn't simply seated (the public room, a full table, someone who already has a name here, a failed join).
    else if(!entered&&!autoEntered){
      autoEntered=true;
      // Also someone known here without a box (left, or timed out since): John opening his table again still saw the door.
      // Only a studio table (?table=, the link John shares): on the public room every idle tab would take a box,
      // so there the Play step stays and spectators can watch.
      if(studioTableLink&&!state.me?.seats.length&&!state.me?.leaving&&entryStep===1&&!sending&&seatsToJoin().length)queueMicrotask(joinTable);
      else $('#gate').classList.remove('off');
    }
    // someone watching (the door is up: no seat yet, or the seats were given up) gets the table's clips too
    if(!entered&&!mediaPromise)void ensureMedia();
    const nextRenderKey=JSON.stringify({...next,serverNow:0,notice});
    if(nextRenderKey!==stateRenderKey){stateRenderKey=nextRenderKey;render();}
  }
  async function fetchState(){
    // (also while the page is hidden, Kevin 23 Nov: syncPlayback below. A page that is not looked at still does not say it is
    // inside the table: inside() is false then, as before.)
    if(polling||sending)return;polling=true;
    // Emil 12 Nov: the question names the state this page has (since); when nothing changed the server answers with its
    // time alone (~60 bytes instead of ~5 kB, 86 times a minute), and the page keeps what it has
    try{const sentAt=Date.now();const r=await fetch('/api/table',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({session:tableSession,op:'state',...(state&&stateSig?{since:stateSig}:{}),...(inside()?{inne:true}:{})})});const b=await r.json();if(!r.ok)throw new Error(b.error);
      const lost=notice===txt('connectionLost');if(lost)notice='';
      if(b.same&&state){if(b.serverNow>=state.serverNow){offset=clock.add(b.serverNow,sentAt);state.serverNow=b.serverNow;}if(lost)render();}else accept(b,sentAt);
      $('#reconnectTable').hidden=true;connection?.ok();}
    catch{notice=txt('connectionLost');$('#reconnectTable').hidden=false;render();}
    finally{polling=false;}
  }
  async function request(op,extra={}) {
    if(sending||!state)return false;sending=true;notice='';render();
    const payload={session:tableSession,op,version:state.version,requestId:crypto.randomUUID(),...extra};
    try {
      let response,sentAt;
      for(let attempt=0;attempt<2;attempt++){try{sentAt=Date.now();response=await fetch('/api/table',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});break;}catch(e){if(attempt)throw e;}}
      const body=await response.json();if(!response.ok)throw Object.assign(new Error(serverText(body)||txt('unreachable')),{key:body.key??null});
      accept(body,sentAt);connection?.ok();return true;
    } catch(e){notice=e.message||txt('unreachable');noticeKey=e.key??null;audio?.play('error');return false;}
    finally{sending=false;render();}
  }
  // Nickname is asked once and remembered in this browser (feedback #2).
  const NICK='croupier-nickname';
  const savedNick=()=>{try{return localStorage.getItem(NICK)?.trim()||'';}catch{return '';}};
  // One click to play (John, 9 Oct: "minimise the steps"): no box picked means the first free one from the middle,
  // no saved nickname means a guest name. Picking boxes and a nickname stay possible, just not required.
  const freeSeat=()=>{const i=[3,2,4,1,5,0,6].find(i=>state&&!state.owners[i]);return i==null?[]:[i];};
  const seatsToJoin=()=>selected.size?[...selected].sort():freeSeat();
  const guestName=()=>txt('guestName',{n:100+Math.floor(Math.random()*900)});
  const studioTableLink=new URLSearchParams(location.search).has('table');
  // SV2-772: hearts and diamonds in the hand log are red, as on the cards (the row's light text made ♥ read as white).
  // Text nodes only, so a player's name is never parsed as markup; U+FE0E asks for the text glyph, not an emoji.
  function suitColours(row){
    const parts=row.textContent.split(/([♥♦])/);if(parts.length<2)return;
    row.replaceChildren(...parts.map(t=>{if(t!=='♥'&&t!=='♦')return document.createTextNode(t);const s=document.createElement('span');s.className='suit-red';s.textContent=t+'\uFE0E';return s;}));
  }
  function renderSeats() {
    for(const i of selected)if(state?.owners[i]&&state.owners[i]!==state?.me?.id)selected.delete(i);
    $('#gate').dataset.step=entryStep===1?'boxes':'name';
    const seats=seatsToJoin();
    $('#selectedBoxes').textContent=selected.size?txt('yourBoxes',{boxes:[...selected].map(boxLabel).sort((a,b)=>a-b).join(', ')}):seats.length?txt('youSitAt',{box:boxLabel(seats[0])}):txt('tableFull');
    $('#entryBoxes').hidden=entryStep!==1;$('#entryName').hidden=entryStep!==2;
    $('#entryBack').hidden=entryStep!==2;$('#changeName').hidden=entryStep!==1;$('#changeName').textContent=savedNick()?txt('changeNickname'):txt('chooseNicknameButton');
    $('#enter').textContent=sending?txt('joining'):entryStep===1?(savedNick()?txt('playAs',{name:savedNick()}):txt('play')):txt('joinTable');
    $('#enter').disabled=sending||!state||!seats.length;
    // the one click is taken: show it working while the video loads, and don't take a second one
    if(preparing){$('#enter').textContent=txt('preparingVideo');$('#enter').disabled=true;}
    $('#entryError').textContent=mediaNotice||notice||serverText(state?.operator)||(state?.pausedUntil>time()?txt('breakActiveNotice'):'');   // operator block / table closed (ON-032/033)
  }
  function renderRoster() {
    const list=$('#playersAtTable');list.replaceChildren();
    for(const p of state?.players??[]) {
      const tag=document.createElement('span');tag.className='player-tag';tag.dataset.online=String(p.online);tag.dataset.mine=String(p.id===state.me?.id);
      tag.textContent=`${shownName(p.name)}${p.id===state.me?.id?txt('you'):''} · ${p.seats.map(boxLabel).sort((a,b)=>a-b).join(', ')}${p.online?'':txt('reconnecting')}`;list.append(tag);
    }
    if(!list.children.length){const text=document.createElement('span');text.textContent=txt('beFirst');list.append(text);}
    $('#here').textContent=(state?.players.filter(p=>p.online).map(p=>shownName(p.name)).join(' · ')||txt('noPlayers'));
    boxes.setPlayers?.(state?.players??[],state?.me?.id);
  }
  // Emil 12 Nov ("it must flow on a worse line too"): a take still being fetched when its step begins (a slow line, a round
  // another player started) must not hold the game. The card followed the take's frames alone, so until the take came up
  // it stayed off the table and then appeared when the step ended. Now, until the take's first frame is on screen
  // (dealStarted), the card follows the table's clock: it lies on its place at the time it would have landed, with or
  // without the take.
  const MOUTH_GRACE=400;   // ms a line of the table waits for its mouth (syncTalk)
  let dealStarted=false;
  // SV2-950: the insurance chip of a box. While the question is open: the boxes whose player said yes (the server's
  // insuranceTaken, half the main bet). After it: what the round holds, lost when the dealer has no blackjack (the
  // round went on), won when her two cards are a blackjack.
  // The chip is taken when her check of the hole card has ended (the plan's peek step). A dealer without that take: it
  // lies on the felt for at least INS_SHOWN_MS (alone at a table the insurance is settled the moment the player answers).
  const INS_SHOWN_MS=2500;let insSeen={id:null,at:new Map()};
  const insuranceOn=(round,box,hands)=>{
    if(insSeen.id!==state.roundId)insSeen={id:state.roundId,at:new Map()};
    const seen=()=>{if(!insSeen.at.has(box)){insSeen.at.set(box,performance.now());setTimeout(()=>render(),INS_SHOWN_MS+60);}return performance.now()-insSeen.at.get(box);};
    if(round.phase==='insurance'){if(!(state.insuranceTaken??[]).includes(box))return {};seen();return {ins:hands.reduce((n,h)=>n+h.stake/2,0),insOutcome:'pending'};}
    const ins=hands.reduce((n,h)=>n+(h.insured||0),0);if(!ins)return {};
    const d=round.dealer??[],natural=d.length===2&&d.every(c=>c.r)&&total(d)===21,shown=seen();
    const peek=state.plan?.steps.find(s=>s.kind==='peek');
    return {ins,insOutcome:natural?'won':(peek?time()<peek.endAt:shown<INS_SHOWN_MS)?'pending':'lost'};
  };
  // SV2-950: what her check of the hole card says in the status line: that she checks while the take plays, then for
  // PEEK_SAID_MS what it gave. No blackjack: from the take's end. Blackjack: once the card is turned on film (the reveal
  // that follows the check in the same plan can only be a blackjack). A player who took insurance reads what became of it.
  const PEEK_SAID_MS=3000;let peekTimers=null;
  const peekNote=round=>{
    const plan=state.plan,p=plan?.steps.find(s=>s.kind==='peek');if(!p||!round)return null;
    const now=time(),flip=plan.steps.find(s=>s.kind==='reveal'&&s.startAt>=p.startAt),natural=Boolean(flip);
    const from=natural?Math.round(flip.startAt+.6*(flip.endAt-flip.startAt)):p.endAt,until=from+PEEK_SAID_MS;
    if(peekTimers!==plan.id){peekTimers=plan.id;for(const t of [p.startAt,p.endAt,from,until])if(t>now)setTimeout(()=>render(),t-now+30);}
    if(now<p.startAt||now>=until)return null;
    if(now<from)return now<p.endAt?txt('dealerChecks',{dealer:dealer.name}):null;
    const mine=round.hands.some(h=>own().includes(h.box)&&h.insured>0);
    return natural?txt(mine?'dealerBjInsPays':'dealerBj',{dealer:dealer.name}):txt(mine?'noBjInsLoses':'noBj');
  };
  function drawCards() {
    if(!state)return;
    const plan=state.plan,now=time();
    const round=state.round;
    let visible=new Set(cardsIn(plan&&now<plan.endAt?plan.before:round).map(x=>x.card.shoeDraw));
    let revealed=Boolean((plan&&now<plan.endAt?plan.before:round)?.dealer.length>1);
    if((plan&&now<plan.endAt?plan.before:round)?.holeDraw)visible.add((plan&&now<plan.endAt?plan.before:round).holeDraw);
    if(plan)for(const s of plan.steps){
      // SV2-878 C (Kevin 18 Nov): a card whose take has not started on this page waits for the take (before, the table's
      // clock placed it, so on a device where the take came up late the card lay there before the hand reached it).
      // Only once the slot is over (the take never came, or was given up) does the clock place it, as before.
      const sinceStart=s=>(now-s.startAt)/1000*(s.rate??1)-variantOffset(readyVariant(plan,s),s.track);
      const elapsedOf=s=>dealStarted&&currentDeal?.shoeDraw===s.shoeDraw&&currentDeal?.kind===s.kind?sourceFrame:(!s.clip||now>=s.endAt)?sinceStart(s):-Infinity;
      if(s.kind==='reveal'&&now>=s.startAt){const elapsed=elapsedOf(s);if(!s.clip||elapsed>=firstFaceTime(s.track??'flip'))revealed=true;}
      if(s.kind==='deal') {
        // Not adopted yet (a plan that arrived late): count from the deal take once its slot is over (SV2-878 C).
        const elapsed=elapsedOf(s);
        if(elapsed>=firstFaceTime(s.track??s.seat))visible.add(s.shoeDraw);
      }
    }
    boxes.setDealt?.((round?.hands??[]).filter(h=>h.cards.some(c=>visible.has(c.shoeDraw))).map(h=>h.box));   // SV2-770: the side-bet tag under a dealt box
    trackWins(state,visible,entered);boxes.setSideAwards?.(visibleSideResults(state,visible).map(r=>({...r,animate:true})));
    boxes.setMainResults?.(round?.phase==='settled'&&!(plan&&now<plan.endAt)?mainResults(round,state.roundId).map(r=>({...r,animate:true})):[]);
    if(sideSoundPending){sideSoundPending=false;audio?.play('bigwin');}
    // The old text row is hidden; win toasts and the chip piles carry feedback.
    const focus=currentDeal?round?.hands.findIndex(h=>h.cards.some(c=>c.shoeDraw===currentDeal.shoeDraw)):null;
    const shown=shownTurn(round),key=`${state.version}:${[...visible].join(',')}:${revealed}:${focus}:${shown!==round}`;
    if(key!==renderKey){cards.render(shown===round?round:{...round,active:shown.active,phase:shown.phase},visible,revealed,focus);renderKey=key;}
  }
  function render() {
    renderSeats();renderRoster();if(!state)return;
    const b=busy(),me=state.me,round=state.round,ready=mine()?.ready,paused=state.pausedUntil>time();
    renderedBusy=b;
    $('#leaveTable').hidden=!entered;$('#leaveTable').disabled=sending||Boolean(me?.leaving);
    $('#leaveTable').textContent=me?.leaving?txt('leavingAfterHand'):txt('leaveTable');
    $('#pauseDemo').disabled=sending||paused;
    $('#pauseDemo').textContent=paused?txt('breakActive'):txt('takeBreak');
    const turn=!me?.leaving&&round?.phase==='decisions'&&ownerOfHand()===me?.id&&state.phase==='round';
    const betting=entered&&state.phase==='bets'&&!paused;
    const language=$('#dealerLanguage');
    language.value=pendingLanguage??state.language??'en';
    // Emil 11 Oct: only the languages this dealer speaks are offered: his recorded lines (Dragge, Paow), Astrid's
    // recorded languages (no Swedish), English only for a dealer without a voice yet.
    const spoken=dealer.lines===undefined?(state.availableLanguages??['en']).filter(l=>l!=='sv'&&l!=='pt'&&l!=='ko'):dealer.lines??['en'];
    for(const option of language.options){const ok=(state.availableLanguages??['en']).includes(option.value)&&spoken.includes(option.value);option.disabled=!ok;option.hidden=!ok;}
    language.disabled=!entered||sending||preparing||paused||state.phase!=='bets'||state.bets.some(b=>Object.values(b).some(v=>v>0));
    $('#dealerLanguageHint').textContent=!entered?txt('dealerLanguageJoin',{dealer:dealer.name}):state.phase!=='bets'||state.deadline?txt('dealerLanguageNext'):txt('dealerLanguageShared');
    const choosing=!$('#gate').classList.contains('off')&&entryStep===1;
    boxes.setPreview(false);boxes.setEnabled(choosing||betting&&!sending&&!ready);   // bets need no video: only "Deal now" waits for it
    boxes.setSelection(choosing,selected);boxes.setPlayers(state.players,me?.id);
    $('#gameControls').hidden=!entered||!$('#gate').classList.contains('off');
    boxes.setBets(round?Array.from({length:7},(_,i)=>{const h=round.hands.filter(h=>h.box===i);return{main:h.reduce((n,x)=>n+x.stake,0),pp:h[0]?.pp??0,tp:h[0]?.tp??0,...insuranceOn(round,i,h)};}):state.bets,(t=>t?.phase==='decisions'?t.hands[t.active]?.box:-1)(shownTurn(round)));
    $('#demoBalance').textContent=me?money(me.balance):'0.00';$('#refillDemo').disabled=!me||sending||paused;
    // feedback #8: at a balance below the smallest chip, say so and make the refill the obvious next step
    const smallest=state.limits?.chips[0]??5,broke=!!me&&state.phase==='bets'&&me.balance<smallest&&!ownStake();
    document.querySelector('.table-wallet')?.classList.toggle('out-of-chips',broke);$('#refillDemo').classList.toggle('needed',broke);
    const stake=round?round.hands.filter(h=>own().includes(h.box)).reduce((n,h)=>n+h.stake+h.pp+h.tp+(h.insured||0),0):ownStake();
    $('#totalStake').textContent=money(stake);$('#lastReturn').textContent=me?.lastReturn==null?'-':money(me.lastReturn);$('#shoeCount').textContent=txt('cardsInShoe',{n:state.shoe.remaining});
    $('#lastReturnLabel').textContent=state.phase==='round'?txt('previousReturn'):txt('lastReturn');
    $('#gameControls').dataset.phase=state.phase==='bets'?'bets':state.phase==='settled'?'settled':round?.phase;
    $('#gameStatus').textContent=(state.featureNotice&&!notice)?serverText(state.featureNotice):(state.operator&&!notice)?serverText(state.operator):(me?.boxesAfterRound&&state.phase!=='bets'&&!notice)?txt('newBoxes',{boxes:me.boxesAfterRound.map(boxLabel).sort((a,b)=>a-b).join(', ')}):(broke&&!paused&&!notice)?txt('outOfChips',{amount:whole(state.limits?.refill??1000)}):(paused?txt('breakUntil',{until:new Date(state.pausedUntil).toLocaleString()}):mediaNotice||notice)||(me?.leaving?txt('finishingHand'):peekNote(round)??(b?(document.documentElement.classList.contains('desk')?'':txt('dealerDealing',{dealer:dealer.name})):state.phase==='settled'?txt('roundComplete'):state.phase==='bets'?ready?txt('readyWaiting'):txt('placeBets'):round?.phase==='insurance'?state.insuranceDue?txt('wantInsurance'):txt('waitingInsurance'):turn?txt('yourTurn',{box:boxLabel(round.hands[round.active].box),total:total(round.hands[round.active].cards)}):txt('isPlaying',{name:playerName(ownerOfHand())})));
    $('#betControls').hidden=!betting;$('#betActions').hidden=!betting;
    $('#actionControls').hidden=!turn||b||!entered;
    for(const btn of document.querySelectorAll('[data-action]'))btn.disabled=sending||b||(paused&&btn.dataset.action!=='stand')||!turn||!round.legalActions.includes(btn.dataset.action)||(['double','split'].includes(btn.dataset.action)&&round.hands[round.active].stake>me.balance);
    $('#insuranceControls').hidden=!state.insuranceDue||b||!entered||Boolean(me?.leaving);
    const cost=round?.hands.filter(h=>own().includes(h.box)).reduce((n,h)=>n+h.stake/2,0)??0;
    $('#insuranceCost').textContent=money(cost);$('#insuranceHint').textContent=cost>(me?.balance??0)?txt('insufficient'):txt('insuranceHint');
    for(const btn of document.querySelectorAll('[data-insurance]'))btn.disabled=sending||(btn.dataset.insurance==='yes'&&(paused||cost>(me?.balance??0)));
    // Kevin 27 Oct ("you won dyker upp innan man ser hennes kort"): the result and Next round wait for the plan's end (the
    // cards are drawn from the round only then), not for turnAt (62 % into the last take), which is for decisions.
    const bEnd=Boolean(state?.plan&&time()<state.plan.endAt);
    $('#nextRound').hidden=state.phase!=='settled'||bEnd||!entered;$('#nextRound').disabled=sending;
    $('#dealNow').textContent=ready?txt('readyCheck'):preparing?txt('loading'):txt('deal');$('#dealNow').disabled=sending||ready||preparing||!ownStake();
    // John 12 Oct: only the buttons that apply show (Undo/Clear/2x with a bet down, Repeat with a previous bet and none down).
    for(const id of ['clearBets','doubleBets','undoBet']){$('#'+id).hidden=!ownStake();$('#'+id).disabled=sending||ready;}
    $('#repeatBet').hidden=ownStake()>0||!me?.repeatable||state.phase!=='bets';$('#repeatBet').disabled=sending||ready;
    $('#allSeats').disabled=sending||ready||!own().length;
    for(const btn of document.querySelectorAll('[data-chip]'))btn.disabled=sending||ready;
    $('#changeSeats').disabled=sending;   // mid-round changes are queued for the next round (feedback #7)
    const list=$('#handList');list.replaceChildren();
    if(round&&!b)round.hands.forEach((h,i)=>{const row=document.createElement('div');row.className='hand-summary'+(i===round.active?' current':'');row.textContent=`${playerName(state.owners[h.box])} · ${txt('handBox',{box:boxLabel(h.box)})} · ${h.cards.map(c=>c.r+c.s).join(' ')}${state.phase==='settled'?txt('handSettled',{main:money(h.result),side:money(h.sideReturn)}):''}${h.pp||h.tp?` · PP ${money(h.pp)} / 21+3 ${money(h.tp)}: ${h.sideLabels.join(', ')||txt('sideLost')}${state.phase!=='settled'?txt('sidePending',{side:money(h.sideReturn)}):''}`:''}`;suitColours(row);list.append(row);});
    const receipt=currentReceipt(state);
    $('#roundResult').hidden=state.phase!=='settled'||!receipt||bEnd;
    if(receipt){$('#roundResult').dataset.win=String(receipt.net>0);$('#roundNet').textContent=signed(receipt.net);$('#roundReturn').textContent=txt('roundReturn',{returned:money(receipt.returned),staked:money(receipt.staked)});
      const word={win:txt('win'),push:txt('push'),bust:txt('bust'),lose:txt('lose')},bet={main:txt('main'),pp:'Perfect Pairs',tp:'21+3',ins:txt('insurance')};
      $('#roundBoxes').replaceChildren(...betResults(receipt,round?.dealer?.length===2&&round.dealer.every(c=>c.r)&&total(round.dealer)===21).map(r=>{const li=document.createElement('li');li.dataset.outcome=r.outcome;li.dataset.bet=r.bet;
        li.textContent=`${txt('boxResult',{box:boxLabel(r.box)})} · ${r.bet!=='main'||r.withSide?bet[r.bet]+' · ':''}${word[r.outcome]} · ${r.outcome==='push'?txt('stakeBack'):signed(r.net)}`;return li;}));}

    {const last=me?.lastSettlement;$('#lastReturn').title=last?txt('lastRoundTitle',{staked:money(last.staked),returned:money(last.returned),net:signed(last.net)}):txt('lastRoundNone');}
    if(receipt&&state.phase==='settled'){
      const row=document.createElement('div');row.className='hand-summary';row.textContent=txt('yourRound',{staked:money(receipt.staked),returned:money(receipt.returned),net:signed(receipt.net)});list.append(row);
    }
    drawCards();updateClock();onBusy?.(b||sending);
  }
  function updateClock() {
    const el=$('#roundTimer');
    const deciding=state?.phase==='round'&&!busy()&&['decisions','insurance'].includes(state.round?.phase);
    const hidden=!entered||!(state?.phase==='bets'||deciding);
    if(el.hidden!==hidden)el.hidden=hidden;
    if(hidden)return;
    const deadline=deciding?state.actionDeadline:state?.deadline;
    const duration=deciding?(state.actionMs??15000):20000;
    const remaining=deadline?Math.max(0,deadline-time()):duration;
    const seconds=Math.ceil(remaining/1000),progress=Math.round(Math.min(1,remaining/duration)*200)/200;
    if(progress!==clockProgress){clockProgress=progress;el.style.setProperty('--progress',String(progress));}
    const nextClockKey=`${seconds}:${deadline}:${deciding}:${ownerOfHand()}:${state?.round?.phase}`;
    if(nextClockKey===clockKey)return;clockKey=nextClockKey;
    el.dataset.urgent=String(!!deadline&&seconds<=5);el.dataset.waiting=String(!deadline);
    $('#timerValue').textContent=seconds;$('#timerLabel').textContent=deciding?txt('decision'):txt('closesIn');
    el.setAttribute('aria-label',deciding?txt('timeToDecide'):txt('timeToDeal'));
    const key=deadline&&seconds<=5&&seconds>0?`${deadline}:${seconds}`:null;if(key&&key!==lastTick&&entered)audio?.play('timer');lastTick=key;
  }
  // The table's talk track (state.talk, server/rorlig-lipsync.mjs): lines and answers spoken over the clips. Each starts on
  // the server clock and its mouth patches come from the lip-sync worker; speak() returns whether this viewer hears the
  // language the mouth was synced to. A flexible answer (said between rounds) starts here once the dealer rests: his idle
  // clips are this viewer's own, so it waits for the one playing to end, at most 6 s, and runs shifted by that wait.
  const spoken=new Map(),warmed=new Set();
  const talking=()=>{const n=time();return (state?.talk??[]).some(t=>n<t.endAt+(t.flex?6300:300));};
  // A talk said at rest carries a chain of his moving idle takes (t.idle, server/shared-table.mjs withIdle): the body under
  // his mouth, the same for every viewer and the worker. Its clips are fetched as soon as the talk is known.
  function syncTalk(now){
    for(const t of state?.talk??[]) {
      // a talk just seen: its sound is loaded ahead (warmVoice), and the idle takes its chain runs over are fetched
      if(!warmed.has(t.id)){warmed.add(t.id);if(warmed.size>40)warmed.delete(warmed.values().next().value);if(now<t.endAt)warmVoice(t);if(t.idle?.length)warmTakes([...new Set(t.idle.map(c=>c.take))]);}
      // every tick, not once: each clip of the plan clears the idle hold (playNow), and no idle may start under a line
      const shift=spoken.get(t.id)??0;
      // Emil 7 Nov (mouthFirst): a talk known seconds ahead (her answers 2.5 s, a round's line sooner) held every idle from
      // then on, a still of 2-7 s before she spoke; her idles now play on until HOLD_LEAD before her body is needed (its
      // chain or her first word), and the one still playing then is sped onto VILA in time (settle, at most 2.5x)
      const needed=Math.min(t.startAt,t.kartaStart??t.startAt,t.idle?.[0]?.startAt??Infinity);
      if(!t.flex&&now<t.endAt&&(!mouthFirst||now>=needed-HOLD_LEAD))hold(t.endAt-now+300);
      else if(t.flex&&spoken.has(t.id)&&now-shift<t.endAt)hold(t.endAt-(now-shift)+300);
      if(spoken.has(t.id))continue;
      if(t.flex){
        if(now>=t.endAt+6000)continue;
        lips?.talk(t,false);
        // Emil 7 Nov (mouthFirst): held for its whole length plus 7 s from before its start, the hold outlived the answer
        // by ~5.5 s, a still after every one of her answers; she waits only until it starts (then endAt+300, above)
        if(now>=t.startAt-1500)hold(mouthFirst?Math.max(0,t.startAt-now)+300:t.endAt-t.startAt+7000);
        // Emil 13 Nov (the rule, both): started only with her voice and her mouth here; neither by 6 s after its time: words only
        const both=!mouthFirst||(lips?.hinner(t.id,t.startAt,12)===true&&voiceReady(t));
        if(now>=t.startAt&&both&&(atRest()||now>=t.startAt+6000)){const shift=now-t.startAt;spoken.set(t.id,shift);lips?.talk(t,speak(t,0,t.endAt-t.startAt)!==false,shift);}
        else if(mouthFirst&&!both&&now>=t.startAt+6000){spoken.set(t.id,0);speak(t,0,t.endAt-t.startAt,{tyst:true});}
        continue;
      }
      if(now>=t.endAt)continue;
      // Emil 13 Nov ("she never said 21: her mouth moved a little, no sound came"; then the rule: "her voice always together
      // with its lip-sync clip, never one without the other; on a line too poor for that, the chat text alone").
      // Before: her mouth was on from the talk's first map frame, and whether her voice would follow was decided once, at
      // her first word, on the mouth alone: a frame still being decoded then meant no voice (shown as words) after her
      // mouth had begun to move, and a sound not down yet started past its opening or not at all under a moving mouth.
      // Now BOTH must be here: the mouth for the frame on screen (hinner) and the line's sound loaded (voiceReady, app.js).
      //   - before her first word her mouth shows only while both are here
      //   - at her first word both here: said. Not yet: a line of the table (a call, a result) waits up to MOUTH_GRACE,
      //     mouth off, and is then said from where it is (its sound that far in, the mouth with it)
      //   - still not both: the words alone (the caption, the chat), no voice and no mouth
      //   - a line's mouth "only has to have begun" (need 1 frame: its pieces come about as fast as she speaks) holds on a
      //     good line only: where the page has measured a slow one (lip-layer.js natet: a lower level asked for, or
      //     250 ms a piece) a quarter of a second of mouth must be here; else her voice ran on with her mouth still
      //     (2 Mbit/s, prov-utrop.mjs; with half a second and the answers' rate test nearly every line became words only)
      const slow=(n=>Boolean(n)&&(n.q>0||n.styck>250))(lips?.natet?.());
      const mouthAt=at=>!mouthFirst||lips?.hinner(t.id,at,t.kind==='line'?(slow?6:1):12)===true;
      const sound=!mouthFirst||voiceReady(t);
      // before her first word: her mouth shows only when her first word is sure to follow (the same test as at the start)
      lips?.talk(t,now<t.startAt-40?sound&&mouthAt(t.startAt):false);
      // Emil 6 Nov (mouthFirst, a dealer with the shared chat): an idle gesture still playing lands on VILA before she speaks
      // (app.js settleIdleBy)
      if(mouthFirst&&now<needed)settle(needed);
      if(now>=t.startAt-40){
        const ok=sound&&mouthAt(Math.max(now,t.startAt));
        if(!ok&&t.kind==='line'&&now<t.startAt+MOUTH_GRACE)continue;
        spoken.set(t.id,0);
        lips?.talk(t,speak(t,Math.max(0,now-t.startAt),t.endAt-now,{tyst:!ok})!==false&&ok);}
    }
    lips?.prune();
  }
  lips?.setClock(()=>time());
  let stepTimerFor=0;
  // is the page being painted? (an animation frame within the last 0.6 s: none are given to a page that is truly hidden)
  let paintedAt=0;(function paint(){paintedAt=performance.now();globalThis.requestAnimationFrame?.(paint);})();
  const painting=()=>performance.now()-paintedAt<600;
  function syncPlayback() {
    // Emil 13 Nov ("when you lose your seat you do not see the animations; I want to see and hear everything at the table
    // even when not seated: as it is it just looks broken"): the table plays for someone watching too. Before, nothing of
    // the plan was played without a seat (no takes, no cards dealt, no lines): the dealer stood still over a dimmed table.
    // Kevin 23 Nov ("she needs to keep going even if im off screen seems to affect the video play like it loses connection, all
    // see the same view and se same time and stream"): a hidden page went deaf and blind until it was shown again: no state
    // (fetchState stood still), no lines, no takes, then a stale picture and a jump. It now keeps following the table: its
    // state and clock stay fresh, and her lines are still said (syncTalk: her voice goes on, as a stream's sound does in a
    // covered window), so the page is where the table is the moment it is shown. Only the takes wait for that moment: a
    // hidden page presents no video (they start in step with the clock on visibilitychange, below). A page that is still
    // being painted although it says hidden (a pane of an app in the background) plays everything.
    if(document.hidden&&!painting()){updateClock();if(state)syncTalk(time());return;}
    updateClock();if(!state)return;
    const now=time(),plan=state.plan;
    syncTalk(now);
    const step=plan?.steps.find(s=>s.clip&&now>=s.startAt&&now<s.endAt);
    const upcoming=plan?.steps.find(s=>s.clip&&s.startAt>now);
    if(upcoming&&upcoming.startAt-now<1200)preloadNext({...upcoming.clip,variant:readyVariant(plan,upcoming),startAt:upcoming.startAt});
    // Emil 12 Nov: the take after it too (app.js: on a computer, into an empty element), and the step starts on its time,
    // not on this 50 ms tick (a take came up 25 ms late on average, up to 50)
    const second=upcoming&&plan.steps.find(s=>s.clip&&s.startAt>upcoming.startAt);
    if(second&&second.startAt-now<2200)preloadNext({...second.clip,variant:readyVariant(plan,second),startAt:second.startAt},true);
    if(upcoming&&upcoming.startAt-now<60&&stepTimerFor!==upcoming.startAt){stepTimerFor=upcoming.startAt;setTimeout(syncPlayback,Math.max(0,upcoming.startAt-now)+1);}
    const key=step?`${plan.id}:${step.startAt}`:null;
    if(key!==stepKey) {
      stepKey=key;if(currentDeal){cards.endDeal();currentDeal=null;renderKey='';}
      if(step) {
        // A ready dealer's run variant may start with his in-transition: card timing counts from the deal take itself.
        // peek (SV2-950): her check of the hole card is on film, and the game hides its own card meanwhile (game-cards.js FILMED)
        const variant=readyVariant(plan,step),lead=variantOffset(variant,step.track);
        dealStarted=false;
        currentDeal=step.kind==='deal'||((step.kind==='reveal'||step.kind==='peek')&&step.clip)?step:null;sourceFrame=Math.max(0,(now-step.startAt)/1000)*(step.rate??1)-lead;let landed=false;
        
        // fit: a ready dealer's take is shorter than the slot (timed on Astrid's): the player stretches it to the slot.
        // A table's tempo (step.rate, Emil 28 Oct) gives a slot of frames/(24*rate): the same fit plays it rate times faster,
        // and every count of his frames here is media time (wall time * rate).
        playNow({...step.clip,variant,kind:'shared-game',slot:(step.endAt-step.startAt)/1000,tempo:step.rate??null,fit:dealer.ready&&currentDeal?(step.endAt-step.startAt)/1000-(step.slack??0):null,   // SV2-878 A: the take fits the slot without its slack
          startOffset:Math.max(0,(now-step.startAt)/1000)*(step.rate??1), timelineTime:()=>Math.max(0,(time()-step.startAt)/1000),
          onStart:()=>{if(stepKey!==key)return;dealStarted=true;if(currentDeal)cards.beginDeal(step.seat,step.shoeDraw,step.track??step.seat);},
          onFrame:frame=>{if(stepKey!==key)return;frame-=lead;sourceFrame=frame;if(currentDeal){drawCards();cards.advanceDeal(frame);if(!landed&&step.kind!=='peek'&&frame>=DEAL_CONTACT[step.track??step.seat].contact){landed=true;audio?.play('land');}}},
        });
      }
      render();
    }else if(busy()!==renderedBusy)render();
    drawCards();
  }
  const joinTable=async(retry)=>{
    const quick=retry??(entryStep===1&&(savedNick()||guestName()));
    const name=quick||$('#playerName').value.trim();
    // Sit down at once (John: no waiting at the door). The clips load while the player bets;
    // "Deal now" waits for them, so the first deal never stalls.
    if(await request('join',{name,seats:seatsToJoin()})) {void ensureMedia();
      try{localStorage.setItem(NICK,state.me?.name??name);}catch{}
      entered=true;unlock();$('#gate').classList.add('off');document.querySelector('.app').classList.add('seated');
      onEnter?.(state.me.name);render();syncPlayback();
    // On a studio table a taken nickname never brings the door back: sit down once more under a guest name.
    }else if(quick&&!retry&&studioTableLink&&(NAME_KEYS.has(noticeKey)||/name|already/i.test(notice)))return joinTable(guestName());
    else if(quick&&(NAME_KEYS.has(noticeKey)||/name|already/i.test(notice))){entryStep=2;$('#gate').classList.remove('off');$('#playerName').value=quick;render();$('#playerName').focus();}
    else $('#gate').classList.remove('off');
  };
  $('#enter').addEventListener('click',()=>joinTable());
  $('#playerName').addEventListener('keydown',e=>{if(e.key==='Enter')$('#enter').click();});
  // The player's own choice wins over the Table Studio link's language, which was only a starting point: without this the
  // link's one-time language came in right after the choice and took the table back to English (Kevin 15 Oct).
  $('#dealerLanguage').addEventListener('change',e=>{unlock();studioLanguage=null;pendingLanguage=e.target.value;render();sendLanguage();});
  async function sendLanguage(tries=0){
    const language=pendingLanguage;if(!language)return;
    if(sending){if(tries<40)setTimeout(()=>sendLanguage(tries+1),150);else{pendingLanguage=null;render();}return;}
    const ok=await request('language',{language});
    if(pendingLanguage===language){pendingLanguage=null;render();}   // confirmed (accept has the new state) or refused (notice says why)
    if(ok)await ensureMedia();
  }
  $('#entryBack').addEventListener('click',()=>{entryStep=1;render();});
  $('#changeName').addEventListener('click',()=>{entryStep=2;$('#playerName').value=savedNick();render();ensureMedia();$('#playerName').focus();});
  $('#changeSeats').addEventListener('click',()=>{entryStep=1;selected=new Set(own());$('#playerName').value=state.me?.name??'';$('#gate').classList.remove('off');render();});
  // Emil (10): "Invite a friend" did nothing a seated player could see: its feedback went to the join gate, which is
  // hidden at the table. The button now shares (phone share sheet) or copies, and says so on itself.
  $('#copyTableLink').addEventListener('click',async()=>{const btn=$('#copyTableLink'),label=btn.dataset.label??=btn.textContent;
    const url=new URL(location.href);url.searchParams.set('session',tableSession);const link=url.href;
    const say=(text,ms=2200)=>{btn.textContent=text;clearTimeout(btn._t);btn._t=setTimeout(()=>{btn.textContent=label;},ms);};
    try{if(navigator.share&&matchMedia('(pointer:coarse)').matches){await navigator.share({title:document.title,text:txt('joinMyTable'),url:link});say(txt('shared'));return;}}catch(e){if(e?.name==='AbortError')return;}
    try{await navigator.clipboard.writeText(link);say(txt('linkCopied'));}
    catch{try{const ta=Object.assign(document.createElement('textarea'),{value:link});ta.style.cssText='position:fixed;opacity:0';document.body.append(ta);ta.select();const ok=document.execCommand('copy');ta.remove();say(ok?txt('linkCopied'):txt('copyFailed'));if(!ok)window.prompt?.(txt('tableLink'),link);}catch{say(txt('copyFailed'));}}});
  // One listener for the rack, so a rebuilt rack (other table limits) keeps working.
  document.querySelector('.chip-picker').addEventListener('click',e=>{const btn=e.target.closest('[data-chip]');if(!btn)return;chip=Number(btn.dataset.chip);chipPicked=true;unlock();audio?.play('click');for(const other of document.querySelectorAll('.chip-picker [data-chip]'))other.setAttribute('aria-pressed',String(other===btn));});
  for(const [id,op] of [['dealNow','ready'],['clearBets','clear'],['undoBet','undo'],['doubleBets','doubleBets'],['repeatBet','repeat'],['allSeats','allSeats'],['nextRound','next'],['refillDemo','refill']])$('#'+id).addEventListener('click',async()=>{unlock();if(await request(op,{chip})){audio?.play('chip');if(op==='refill'){notice=txt('refillAdded',{amount:whole(state?.limits?.refill??1000)});render();}}});
  for(const btn of document.querySelectorAll('[data-action]'))btn.addEventListener('click',()=>{unlock();request('act',{action:btn.dataset.action});});   // Emil 10 Nov: no remark on the player's hit or stand any more
  for(const btn of document.querySelectorAll('[data-insurance]'))btn.addEventListener('click',()=>{unlock();request('insurance',{take:btn.dataset.insurance==='yes'});});
  $('#leaveTable').addEventListener('click',()=>request('leave'));
  $('#pauseDemo').addEventListener('click',async()=>{if(confirm(txt('breakConfirm')))await request('pause');});
  $('#reconnectTable').addEventListener('click',fetchState);
  $('#previewMode').disabled=true;$('#previewMode').closest('label').hidden=true;
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){stepKey=null;clock.reset();fetchState();syncPlayback();}});
  setInterval(fetchState,700);setInterval(syncPlayback,50);fetchState();
  return {select:async(id,field='main')=>{
    const seat=Number(id.slice(-1))-1;
    if(!$('#gate').classList.contains('off')) {
      if(entryStep!==1||field!=='main'||(state.owners[seat]&&state.owners[seat]!==state.me?.id))return;
      selected.has(seat)?selected.delete(seat):selected.add(seat);render();return;
    }
    unlock();void ensureMedia();if(await request('bet',{seat,field,chip}))audio?.play('chip');
  },
  // Emil 11 Oct (#9): the chat's name box renames you. Seated, it is the gate's own join with the boxes you hold
  // (boxesAfterRound first, so a box change waiting for the round end survives), under the server's name rules.
  // Not seated yet, it becomes the nickname Play uses.
  rename:async name=>{
    if(!state?.me?.seats.length){try{localStorage.setItem(NICK,name);}catch{}render();return name;}
    if(!await request('join',{name,seats:state.me.boxesAfterRound??state.me.seats}))return null;
    try{localStorage.setItem(NICK,state.me.name);}catch{}
    return state.me.name;
  },sourceStarted:id=>cards.sourceStarted(id),get busy(){return busy()||sending;},get playing(){return state?.phase==='round';},get settled(){return state?.phase==='round'&&state?.round?.phase==='settled';},
    // The idle take the table shows right now under a talk said at rest (null: none due): {take, frames, offset s,
    // timelineTime} on the table clock, shifted like the talk when this viewer started it late (flex). app.js plays it
    // in place of a random idle, so the mouth patches (tagged take and frame) land on the body every viewer shows.
    // next: the clip that follows it in the chain, so app.js can prepare it in the hidden video while this one plays.
    // a talk's own chain first, else the wait's chain while the table waits for a player (Kevin 20 Oct)
    // the first clip of a chain starting within 2.5 s (a wait, a talk's chain), for the player to load ahead
    get upcomingChain(){const n=time();const r=upcomingChainAt(state?.waits,state?.talk,state?.plan,n,2500,t=>t.flex&&!spoken.has(t.id)?null:(spoken.get(t.id)??0));if(!r)return null;const {shift}=r,c=r.clip;return {talk:r.talk.chain?.seed??r.talk.id,take:c.take,frames:c.frames,startAt:c.startAt+shift,endAt:c.endAt+shift,offset:0,timelineTime:()=>Math.max(0,time()-shift-c.startAt)/1000,untilStart:()=>c.startAt+shift-time()};},
    // untilStart (SV2-869): a successor handed over before its time waits for it (app.js start), as upcomingChain's clip does
    get idleChain(){const n=time();let r=chainClipAt(state?.talk,n,t=>t.flex&&!spoken.has(t.id)?null:(spoken.get(t.id)??0))??waitClipAt(state?.waits,n,state?.talk);if(!r)return null;
      // Emil 7 Nov: a talk's chain that runs into the wait for a player (a call said past the card, shared-table.mjs
      // callOverWait) goes on with the wait's clips: from LEAD before its last clip ends the wait's clip is the current one
      // (as within one chain), and before that it is the next one, prepared in the hidden video
      if(!r.next&&!r.shift&&dealer.sharedChat&&!String(r.talk.id).startsWith('wait:')){const w=waitClipAt(state?.waits,r.clip.endAt,state?.talk);if(w&&Math.abs(w.clip.startAt-r.clip.endAt)<50){if(n>=r.clip.endAt-LEAD)r=w;else r={...r,next:w.clip,nextTalk:w.talk};}}
      const {shift}=r;const clip=(c,t=r.talk)=>({talk:t.chain?.seed??t.id,take:c.take,frames:c.frames,startAt:c.startAt+shift,endAt:c.endAt+shift,offset:Math.max(0,time()-shift-c.startAt)/1000,timelineTime:()=>Math.max(0,time()-shift-c.startAt)/1000,untilStart:()=>c.startAt+shift-time()});const cur=clip(r.clip);if(r.next)cur.next=clip(r.next,r.nextTalk??r.talk);return cur;},
    // How long the table surely leaves the screen alone (ms): none while a plan runs or a round is on (anyone may act),
    // the betting countdown while it runs, otherwise open-ended. A chat answer starts only if it ends within this.
    get clock(){return time();},
    // ms until the plan's next take starts (app.js: no idle is started in the frames before it)
    get clipIn(){const n=time(),p=state?.plan,u=p?.steps.find(s=>s.clip&&s.startAt>n-80&&`${p.id}:${s.startAt}`!==stepKey);return u?Math.max(0,u.startAt-n):Infinity;},get talking(){return talking();},get quietMs(){if(busy()||sending||state?.phase==='round'||talking())return 0;return state?.phase==='bets'&&state.deadline?Math.max(0,state.deadline-time()):Infinity;},get preview(){return false;}};
}
