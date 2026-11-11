// Existing table DOM; all visible money, seats and controls come from a server snapshot.
import { BLACKJACK_COMPACT_QUERY } from '../../../packages/presentation/runtime/game-overlay-layout.mjs';
import { LEAVING_TEXT, SEAT_BOXES, availableBettingSeat, bettingOptions, bettingSeat, boxOutcomes, chipStack, dealerShowsText, handTotalText, outcomeShown, payoutStack, phoneRingReach, primarySeat, sideOutcomes, sideShown, tableProfileName } from './shared-room-layout.mjs';
import { installDecisionShortcuts } from './shared-room-shortcuts.mjs';
import { applyTableLook, documentBranding } from './table-look-client.mjs';
import { createConsoleGlass } from './table-console-glass.mjs';
const number = value => new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2}).format(value);
const money = (value,currency) => `${number(value)} ${typeof currency==='string'&&/^[A-Z]{3}$/.test(currency)?currency:'· valuta saknas'}`;
const $ = (document,id) => document.getElementById(id);
// The side bets in the player's words; the payouts are the rules' own (services/game/games/blackjack/round.mjs).
// `words` are a side bet's name and odds as [what a narrow console leaves out, what it keeps]: "Perfekta par, upp till
// 25:1" is "par, 25:1" there.
const SIDE_BETS = Object.freeze({
  pp: { label:'Perfekta par', words:{ label:['Perfekta ','par'], odds:['upp till ','25:1'] }, about:'Sidoinsats: dina två första kort blir ett par. Betalar 6:1, 12:1 eller 25:1.' },
  tp: { label:'21+3', words:{ label:['','21+3'], odds:['upp till ','100:1'] }, about:'Sidoinsats: dina två första kort och dealerns öppna kort bildar en pokerhand. Betalar upp till 100:1.' },
});
// The console's icons (24 px grid, drawn in the button's colour). A button carries its icon and its word; the stylesheet
// shows the one the console has room for, and the word stays the button's name either way (aria-label).
const ICONS = Object.freeze({
  undo:'<path d="M8 8h7a4.5 4.5 0 0 1 0 9H9"/><path d="M11 5 8 8l3 3"/>',
  clear:'<path d="M5 7h14"/><path d="M10 7V5h4v2"/><path d="m7 7 1 12h8l1-12"/>',
  allSeats:'<rect x="4" y="9" width="11" height="10" rx="2"/><path d="M9 5h9a2 2 0 0 1 2 2v8"/>',
  repeat:'<path d="M5 11a7 7 0 0 1 12-4l2 2"/><path d="M19 5v4h-4"/><path d="M19 13a7 7 0 0 1-12 4l-2-2"/><path d="M5 19v-4h4"/>',
  leave:'<path d="M14 5h4a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-4"/><path d="M4 12h10"/><path d="m10 8 4 4-4 4"/>',
});
const svg = paths => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
function button(document,text,action) {
  const node=document.createElement('button'); node.type='button'; node.textContent=text;
  node.addEventListener('click',action); return node;
}
// onRender: called after every render (the app's chat follows the seat from it); it can never stop the table.
export function createSharedRoomView({ document, onLayout = () => {}, signInHref = '/player-login', onRender = () => {} }) {
  const required=['scene','seats','chips','balance','total-bet','last-win','banner','deal-now','insurance','ins-yes','ins-no'];
  if(required.some(id=>!$(document,id)))throw new Error('shared_room_dom_unavailable');
  let actions,model,joining=null,closed=false;
  const cleanups=[],listen=(node,handler)=>{if(!node)return;node.addEventListener('click',handler);cleanups.push(()=>node.removeEventListener('click',handler));};
  const scene=$(document,'scene'),seatsHost=$(document,'seats'),chipHost=$(document,'chips'),hud=$(document,'hud-bottom'),wallet=$(document,'wallet');
  const view=document.defaultView,compact=()=>Boolean(view?.matchMedia?.(BLACKJACK_COMPACT_QUERY).matches);
  // A standing phone has its own console (three rows in a sheet) and its betting spots nearer the player; a lying phone
  // and a computer share the docked row over the scene (table-console.css uses the same query).
  const standing=()=>Boolean(view?.matchMedia?.(`${BLACKJACK_COMPACT_QUERY} and (orientation: portrait)`).matches);
  const make=(tag,className,text)=>{const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
  // A button's face: its icon and its word.
  const face=(node,icon,word)=>{const picture=make('span','tc-ico');picture.setAttribute('aria-hidden','true');
    if(Object.hasOwn(ICONS,icon))picture.innerHTML=svg(ICONS[icon]);else picture.textContent=icon;
    node.replaceChildren(picture,make('span','tc-word',word));};
  // Spelkonsolen (Jakob 7 Nov 2026): the company's panel theme and chip look from the page's published branding, before
  // the first paint; the presentation applies its binding's own branding again (shared-room-presentation.mjs).
  applyTableLook(document,documentBranding(document));
  const status=document.createElement('p');status.id='shared-room-status';status.className='local-presentation-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');scene.append(status);
  const notice=document.createElement('span');status.append(notice);
  // The status box is pointer-transparent (it overlays the table), so the retry
  // control lives in the clickable control bar instead of inside the message.
  // The seat controls share the top bar with the sound button, beside the title on a wide screen and below it on a phone.
  const extra=document.createElement('div');extra.id='shared-room-controls';extra.className='shared-room-controls';
  const topRight=$(document,'top-right');if(topRight)topRight.prepend(extra);else scene.append(extra);
  const retry=button(document,'Försök igen',()=>actions?.retry());retry.id='shared-room-retry';retry.className='shared-room-button';retry.hidden=true;extra.append(retry);
  // A lost connection shows a sign over the table. The last server state stays on screen meanwhile, and the
  // player resumes from the sign instead of reloading the page.
  const sign=document.createElement('div');sign.id='shared-room-connection';sign.className='shared-room-connection';sign.setAttribute('role','alert');sign.hidden=true;
  const signText=document.createElement('strong');signText.textContent='Anslutningen till bordet bröts.';sign.append(signText);scene.append(sign);
  const again=button(document,'Återanslut',()=>actions?.reconnect?.());again.id='shared-room-reconnect';again.className='shared-room-button shared-room-primary';again.hidden=true;sign.append(again);
  // K04 F8: an expired session links to the player's sign-in, which returns to this table (blackjack-entry.mjs).
  const signIn=document.createElement('a');signIn.id='shared-room-sign-in';signIn.className='shared-room-sign-in';signIn.href=signInHref;signIn.textContent='Logga in';signIn.hidden=true;extra.append(signIn);
  const leave=button(document,'Sluta spela',()=>actions?.dispatch('leave'));leave.className='shared-room-button';leave.title='Släpp dina rutor och fortsätt titta på bordet';
  const next=button(document,'Nästa runda',()=>actions?.dispatch('next'));next.id='shared-room-next';next.className='shared-room-next';next.hidden=true;
  // A place is chosen on the table only (Jakob 7 Nov 2026): the box itself is the control, so no menu repeats the seven
  // boxes. A viewer's tap takes the place, a seated player's tap chooses the box his chips go to.
  const select=index=>{
    if(model?.snapshot?.me.active)return actions?.selectBetSeat(index);
    if(!model?.can.join)return;
    joining=index;return actions?.dispatch('join',{seat:index});
  };
  extra.append(leave);
  // The way back to the lobby joins the seat controls; the dealer rail below has no choice at a shared table,
  // whose dealer is the room's, so the bottom controls take its place (styles.css).
  const lobby=document.querySelector('#dealer-picker .casino-return');if(lobby){lobby.classList.add('shared-room-lobby');extra.prepend(lobby);}
  // The sound button wraps with them, so a phone's two rows stay whole (styles.css orders them).
  const sound=$(document,'sound-btn');if(sound&&topRight)extra.append(sound);
  // K04 F15: the native table's small decision bar (#actions) is placed beside the hand by app.mjs, which never runs
  // here. Unplaced, it showed at the top left beside the main panel. Only #actions-top decides at a shared table.
  // `hidden` alone loses to stylesheet display rules (for example `#chat { display:flex }`), so the display is forced too.
  for(const id of ['chat','table-pick','cashier','gate','autobet','sign-out','actions']){const node=$(document,id);if(node){node.hidden=true;node.inert=true;node.style.display='none';}}
  // Spelkonsolen (Jakob 11 Nov 2026): one row along the screen's lower edge on a computer, three rows in a sheet on a
  // standing phone (table-console.css). In order: the wallet, the chips with Ångra, the betting window's buttons, the chosen
  // box's side bets (the dock) and the action zone: the hint, Redo, Nästa runda, insurance and the decision.
  const zone=document.createElement('div');zone.id='shared-room-actions';zone.className='shared-room-actions';
  // The decision's head: the deciding box's number in a ring that runs down with the decision time, the hand against
  // the dealer's card, and what is left of the time in words (the ring alone would say it by colour and shape only).
  const timer=make('div','shared-room-timer tc-turn');timer.id='shared-room-timer';timer.hidden=true;
  const badge=make('span','tc-box'),badgeNumber=make('b','tc-box-number');badge.append(make('span','tc-sr','Ruta '),badgeNumber);
  const turnName=make('span','tc-turn-name'),turnLeft=make('span','tc-turn-left'),turnSub=make('span','tc-turn-sub');
  const turnTitle=make('span','tc-turn-title');turnTitle.append(turnName,turnLeft);
  const turnText=make('span','tc-turn-text');turnText.append(turnTitle,turnSub);timer.append(badge,turnText);zone.append(timer);
  const dock=document.createElement('div');dock.id='shared-room-dock';dock.className='shared-room-dock';dock.hidden=true;dock.setAttribute('role','group');
  // G7: the main bet is placed on the table; a free chosen box has no side bets yet, so the dock says where the chip goes.
  const dockHint=document.createElement('p');dockHint.className='shared-room-dock-hint';dockHint.textContent='Lägg marken i den valda rutan på bordet.';dockHint.hidden=true;dock.append(dockHint);
  if(hud){hud.append(dock,zone);zone.append(...['banner','deal-now'].map(id=>$(document,id)),next,...['insurance','actions-top'].map(id=>$(document,id)).filter(Boolean));}
  else scene.append(next);
  // The chosen box's own stake stands beside the balance on a phone, where the wallet has room for one figure only.
  const boxStake=make('div','tc-box-stake');boxStake.hidden=true;
  const boxStakeLabel=make('label'),boxStakeValue=make('span');boxStake.append(boxStakeLabel,boxStakeValue);
  const totalCell=$(document,'total-bet')?.parentElement;
  if(totalCell?.classList){totalCell.classList.add?.('tc-total');totalCell.after?.(boxStake);}
  // K06 O1: until the first snapshot names the room's stake profile, the heading names no profile at all.
  const profile=$(document,'table-profile');if(profile)profile.textContent='Blackjack';
  // The wallet speaks the shared table's language; index.html keeps the native table's labels.
  for(const [id,text] of [['balance','Saldo'],['total-bet','Insats'],['last-win','Senaste utbetalning']]){
    const label=$(document,id)?.parentElement?.querySelector?.('label');if(label)label.textContent=text;}
  // The chips stand still through the betting window, so the wallet before them keeps one width on a computer: the
  // balance and the total stake each hold the width of the widest amount the window's money can write, the balance and
  // the own stakes together, in an unseen copy under the value (table-console.css .tc-held).
  const held=Object.fromEntries(['balance','total-bet'].map(id=>{const cell=$(document,id)?.parentElement;if(typeof cell?.append!=='function')return[id,null];
    const node=make('span','tc-reserve');node.setAttribute('aria-hidden','true');cell.append(node);cell.classList?.add?.('tc-held');return[id,node];}));
  // A screen reader hears when the console's actions change (R10): the console's own polite line, said only when the set
  // of actions it shows changes, never at the first render.
  const said=make('span','tc-sr');said.id='shared-room-console-said';said.setAttribute('role','status');said.setAttribute('aria-live','polite');said.setAttribute('aria-atomic','true');
  hud?.append?.(said);
  let saidKey=null;
  const listed=words=>{try{return new Intl.ListFormat('sv',{type:'conjunction'}).format(words);}catch{return words.join(', ');}};
  function announce(words){
    const key=words.join('|');if(key===saidKey)return;
    const first=saidKey===null;saidKey=key;if(!first)said.textContent=words.length?`I konsolen: ${listed(words)}.`:'';
  }
  const labels={ 'undo-btn':['Ångra','undo'], 'clear-btn':['Rensa','clear'], 'double-btn':['Dubbla','doubleBets'],
    'max-btn':['Upprepa','repeat'], 'all-sides':['Alla egna','allSeats'], 'add-funds':['Fyll på demosaldo','refill'],
    'pitboss':['Ta paus i 24 timmar','pause'], 'deal-now':['Redo','ready'] };
  // The 24-hour pause asks first (confirmPause); every other control acts at once.
  const faces={undo:'undo',clear:'clear',doubleBets:'2×',repeat:'repeat',allSeats:'allSeats'};
  // The betting window's actions in the order of their places (table-console.css), as a screen reader hears them.
  const ACTION_WORDS=Object.freeze({undo:'Ångra',doubleBets:'Dubbla',repeat:'Upprepa',allSeats:'Alla egna',clear:'Rensa',ready:'Redo'});
  for(const [id,[label,op]] of Object.entries(labels)){const node=$(document,id);if(!node)continue;
    if(Object.hasOwn(faces,op)){face(node,faces[op],label);node.title=label;}else node.textContent=label;
    node.setAttribute('aria-label',op==='allSeats'?'Alla egna insatsrutor':label);
    if(op==='allSeats')node.title='Lägg huvudinsats på alla egna rutor';listen(node,()=>op==='pause'?confirmPause():actions?.dispatch(op));}
  // Redo carries what is left of the betting window (the server's deadline, which starts with the first main bet).
  const redo=$(document,'deal-now'),redoCount=make('span','tc-count');redoCount.setAttribute('aria-hidden','true');redoCount.hidden=true;
  redo.replaceChildren(make('span','tc-word','Redo'),redoCount);
  // The 24-hour pause is responsible gaming and the server takes it in every phase, also mid-round: it sits with the
  // seat controls, outside the betting-window buttons that a round hides. A phone shows "Ta paus"; its name keeps 24 h.
  // Not "Spelpaus": that is the national self-exclusion register (spelpaus.se), which this pause must not be mistaken for.
  const pause=$(document,'pitboss');
  if(pause&&topRight){pause.classList?.add('shared-room-button','shared-room-pause');pause.textContent='Ta paus';
    const hours=document.createElement('span');hours.className='shared-room-long';hours.textContent='i 24 timmar';pause.append(hours);extra.insertBefore?.(pause,sound??null);}
  // The pause is confirmed in a modal dialog: keyboard and screen reader reach it, Escape and Avbryt cancel, and
  // focus starts on Avbryt and returns to the pause button.
  const ask=document.createElement('dialog');ask.id='shared-room-pause';ask.className='shared-room-dialog';
  ask.setAttribute('aria-labelledby','shared-room-pause-title');ask.setAttribute('aria-describedby','shared-room-pause-text');
  const askTitle=document.createElement('h2');askTitle.id='shared-room-pause-title';askTitle.textContent='Pausa spelet i 24 timmar?';
  const askText=document.createElement('p');askText.id='shared-room-pause-text';askText.textContent='Du kan inte spela vid bordet förrän pausen gått ut.';
  const askRow=document.createElement('div');askRow.className='shared-room-dialog-actions';
  const cancelPause=button(document,'Avbryt',()=>closeAsk());cancelPause.className='shared-room-button';cancelPause.autofocus=true;
  const acceptPause=button(document,'Ja, pausa',()=>{closeAsk();actions?.dispatch('pause');});acceptPause.className='shared-room-button shared-room-primary';
  askRow.append(cancelPause,acceptPause);ask.append(askTitle,askText,askRow);ask.hidden=typeof ask.showModal!=='function';(document.body??scene).append(ask);
  function closeAsk(){if(typeof ask.close==='function'){if(ask.open)ask.close();}else ask.hidden=true;}
  function confirmPause(){
    if(closed||pause?.disabled)return;
    if(typeof ask.showModal==='function'){if(!ask.open)ask.showModal();cancelPause.focus?.();}else ask.hidden=false;
  }
  // Keep the dealer's face clear on phones. Native disclosure keeps these same
  // controls one press away, with normal Tab/Enter semantics and no duplicate UI.
  const menu=document.createElement('details');menu.id='shared-room-menu';menu.className='shared-room-menu';menu.hidden=true;
  const menuToggle=document.createElement('summary');menuToggle.id='shared-room-menu-toggle';menuToggle.className='shared-room-button shared-room-menu-toggle';
  menuToggle.textContent='Mer';menuToggle.setAttribute('aria-label','Fler bordskontroller');
  const menuPanel=document.createElement('div');menuPanel.className='shared-room-menu-panel';menu.append(menuToggle,menuPanel);extra.append(menu);
  // A phone's top bar is one row: sound, music, chat and Mer. Everything else lives in Mer: the lobby, leaving, the
  // pause, the demo top-up and Utseende and Musik, which a computer keeps as two icon buttons at the console's end.
  const refill=$(document,'add-funds');
  const secondary=[lobby,leave,pause].filter(Boolean);let menuCompact=false;
  function syncMenu(){
    const phone=compact();
    if(phone!==menuCompact){
      menuCompact=phone;menu.open=false;menu.hidden=!phone;
      if(phone){menuPanel.append(...secondary);if(refill&&wallet)menuPanel.append(refill);}
      else{if(lobby)extra.prepend(lobby);for(const node of [leave,pause].filter(Boolean))extra.insertBefore(node,sound??menu);if(refill&&wallet)wallet.append(refill);}
    }
    placeSettings();
  }
  // Utseende and Musik are mounted by the presentation after the view (table-music-choices.mjs), so their place is
  // settled on every render: the console's end on a computer, Mer on a phone.
  function placeSettings(){
    const group=document.querySelector?.('.tc-settings');if(!group||!hud)return;
    const home=menuCompact?menuPanel:hud;if(group.parentElement!==home)home.append?.(group);
  }
  function closeMenu(returnFocus=false){if(!menuCompact||!menu.open)return;menu.open=false;if(returnFocus)menuToggle.focus?.();}
  const menuKey=event=>{if(event.key==='Escape'&&!event.defaultPrevented&&menu.open){event.preventDefault();event.stopPropagation();closeMenu(true);}};
  // A choice in Utseende or Musik keeps Mer open: its panel is read and changed in place.
  const menuAction=event=>{if(!ask.open&&!event.target.closest?.('.tc-settings')&&(event.type==='change'||event.target.closest?.('button,a')))closeMenu(true);};
  const menuOutside=event=>{if(!ask.open&&!menu.contains?.(event.target))closeMenu();};
  for(const [node,type,handler] of [[menu,'keydown',menuKey],[menuPanel,'click',menuAction],[menuPanel,'change',menuAction],[document,'pointerdown',menuOutside]]){
    node.addEventListener?.(type,handler);cleanups.push(()=>node.removeEventListener?.(type,handler));
  }
  syncMenu();
  const decisions=[...document.querySelectorAll('[data-act]')].filter(node=>!node.closest?.('#actions'));
  for(const node of decisions)listen(node,()=>actions?.dispatch('act',{action:node.dataset.act}));
  // The decision panel: the actions the server allows, as buttons with Swedish words, Ta kort last as the primary
  // one. The order on screen is the order in the document, so Tab follows what the player sees.
  const DECISION_WORDS={stand:'Stanna',double:'Dubbla',split:'Dela',hit:'Ta kort'};
  for(const node of decisions){const word=DECISION_WORDS[node.dataset.act];if(!word)continue;node.setAttribute('aria-label',word);
    const em=node.querySelector?.('em');if(em)em.textContent=word;}
  const decisionPanel=$(document,'actions-top');
  if(typeof decisionPanel?.contains==='function')decisionPanel.append(...Object.keys(DECISION_WORDS).flatMap(act=>decisions.filter(node=>node.dataset.act===act&&decisionPanel.contains(node))));
  // H/S/D/P while a decision button has focus (shared-room-shortcuts.mjs); a key clicks the same button.
  cleanups.push(installDecisionShortcuts($(document,'actions-top'),decisions));
  listen($(document,'ins-yes'),()=>actions?.dispatch('insurance',{take:true}));listen($(document,'ins-no'),()=>actions?.dispatch('insurance',{take:false}));
  $(document,'ins-yes').textContent='Ja';$(document,'ins-no').textContent='Nej';
  const insuranceWord=$(document,'insurance').querySelector?.('span');if(insuranceWord)insuranceWord.textContent='Försäkring?';
  const claimsByBet=index=>Boolean(model?.snapshot?.phase==='bets'&&model.snapshot.me.active&&availableBettingSeat(model.snapshot,index));
  // G7: the betting spot of the chosen box takes the chosen chip as its main bet (an own box, or a free one, which the
  // server claims with that bet). On any other box it chooses the box.
  const betsHere=index=>{const s=model?.snapshot;return Boolean(s?.phase==='bets'&&s.me.active&&bettingSeat(s,model.betSeat)===index&&(s.owners[index]===s.me.id||claimsByBet(index)));};
  const tap=index=>betsHere(index)?actions?.dispatch('bet',{seat:index,field:'main'}):select(index);
  const slots=Array.from({length:7},(_,index)=>{
    // Admin table geometry positions the seat root; the controls keep 44 px touch
    // targets at any scale.
    const root=document.createElement('div');root.className='seat seat-shared';root.dataset.seat=String(index);root.style.setProperty('--seat-i',String(index));
    const inside=document.createElement('div');inside.className='seat-inner seat-shared-inner';root.append(inside);
    // G7 (Jakob 6 Nov 2026): one marker per box, printed on the felt. The first tap chooses the box (a viewer takes the
    // place), the next places the chosen chip there; the chip row chooses the value, the dock keeps the side bets.
    const join=button(document,`Ruta ${index+1}`,()=>tap(index));join.className='spot seat-shared-join';inside.append(join);
    const amount=document.createElement('span');amount.className='seat-shared-amount';
    const box=document.createElement('span');box.className='seat-shared-number';box.textContent=String(index+1);
    const state=document.createElement('span');state.className='seat-shared-state';
    // The outcome on the felt: a win's own stack beside the stake, and the side bets' small stacks below the marker.
    const payout=document.createElement('span');payout.className='seat-shared-payout';payout.setAttribute('aria-hidden','true');
    const sides=Object.fromEntries(['pp','tp'].map(field=>{const node=document.createElement('span');node.className=`seat-shared-side seat-shared-side-${field}`;node.dataset.field=field;node.setAttribute('aria-hidden','true');return[field,node];}));
    join.replaceChildren(amount,payout,sides.pp,sides.tp,box,state);
    const bets=document.createElement('div');bets.className='seat-shared-bets';bets.hidden=true;bets.style.display='none';inside.append(bets);
    // The side bets sit in the dock as smaller targets; the main bet is the betting spot on the table.
    const fields=Object.fromEntries(Object.entries(SIDE_BETS).map(([field,{label}])=>{
      const control=button(document,label,()=>actions?.dispatch('bet',{seat:index,field}));
      control.className='seat-shared-bet seat-shared-bet-side seat-shared-bet-'+field;bets.append(control);return[field,control];
    }));
    const leaveSeat=button(document,'',()=>actions?.dispatch('join',{seat:index}));face(leaveSeat,'leave','Släpp ruta');leaveSeat.title='Släpp rutan';
    leaveSeat.className='seat-shared-leave';leaveSeat.hidden=true;leaveSeat.style.display='none';inside.append(leaveSeat);
    return {root,inside,join,amount,payout,sides,state,bets,fields,leaveSeat,stake:'',payoutKey:'',sideKeys:{pp:'',tp:''}};
  });
  seatsHost.replaceChildren(...slots.map(slot=>slot.root));
  let docked=null;
  // The selected own or free box uses one labelled dock in every viewport.
  // The same buttons move, so a seat never has two sets of controls.
  function dockSeat(index){
    if(docked===index)return;
    const previous=docked===null?null:slots[docked];
    if(previous)previous.inside.append(previous.bets,previous.leaveSeat);
    docked=index;dock.hidden=index===null;
    if(index!==null){const slot=slots[index];dock.setAttribute('aria-label',`Insatser för satsningsruta ${index+1}`);dock.append(slot.bets,slot.leaveSeat);}
  }
  // A stake on the felt is a stack of the rack's chips (shared-room-layout.mjs chipStack) in the rack's colours
  // (styles.css .cN), the amount on the top chip. Rebuilt only when the stack changes, so a render keeps its nodes.
  const chipLayers=(chips,text,className='seat-chip')=>{
    const layers=chips.map((chip,layer)=>{const node=document.createElement('span');node.className=`${className} c${chip}`;node.style.setProperty('--layer',String(layer));return node;});
    if(layers.length){const top=layers.at(-1);top.textContent=text;top.dataset.long=String(text.length>5);}
    return layers;
  };
  // arriving: a chip is on its way from the rack (flyChip); the new top chip lands with it instead of before it.
  function paintStake(slot,amount,rack,arriving=false){
    const chips=amount>0?chipStack(amount,rack):[],key=`${amount}:${chips.join()}`;
    if(key===slot.stake)return;slot.stake=key;
    const layers=chipLayers(chips,number(amount));
    if(arriving&&layers.length)layers.at(-1).classList?.add?.('seat-chip-landing');
    slot.amount.replaceChildren(...layers);
  }
  // A win's profit drops onto its own stack one chip at a time (styles.css .seat-chip-drop); a restored table shows it at rest.
  function paintPayout(slot,verdict,rack,animate){
    const stack=verdict?.outcome==='win'?payoutStack(verdict.stake,verdict.returned,rack):null;
    const key=stack?`${stack.profit}:${stack.chips.join()}`:'';
    if(key===slot.payoutKey)return;slot.payoutKey=key;
    const layers=stack?chipLayers(stack.chips,'+'+number(stack.profit)):[];
    if(animate)layers.forEach((node,i)=>{node.classList?.add?.('seat-chip-drop');node.style.setProperty('--drop-delay',`${i*90}ms`);});
    slot.payout.replaceChildren(...layers);
  }
  // A side bet's small stack below the marker; a won one shows its profit, a lost one leaves the felt (styles.css).
  function paintSide(slot,field,amount,result,rack){
    const node=slot.sides[field],chips=amount>0?chipStack(amount,rack).slice(-3):[];
    const outcome=result?.outcome??'',profit=result?Math.round((result.returned-result.stake)*100)/100:0;
    const key=`${amount}:${chips.join()}:${outcome}:${profit}`;
    if(key===slot.sideKeys[field])return;slot.sideKeys[field]=key;
    node.dataset.outcome=outcome;node.hidden=!amount;
    node.replaceChildren(...chipLayers(chips,outcome==='win'?'+'+number(profit):number(amount),'seat-chip seat-chip-side'));
  }
  // Chips move between the rack and the felt (Jakob 7 Nov 2026): a bet flies from the chosen chip to its box, Ångra and
  // Rensa send it back. Only the own boxes' chips fly, and not at all with reduced motion; the stack itself is the
  // server's, the flight is decoration.
  const reducedMotion=()=>Boolean(view?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  function flyChip(from,to,chip){
    if(reducedMotion()||typeof document.body?.append!=='function')return false;
    const a=rect(from),b=rect(to);if(!a?.width||!b?.width)return false;
    const node=document.createElement('span');node.className=`seat-chip-fly c${chip}`;node.setAttribute('aria-hidden','true');
    const x=a.left+a.width/2,y=a.top+a.height/2,dx=b.left+b.width/2-x,dy=b.top+b.height/2-y;
    node.style.setProperty('left',`${x}px`);node.style.setProperty('top',`${y}px`);document.body.append(node);
    const run=typeof node.animate==='function'?node.animate([{transform:'translate(-50%,-50%) scale(1)'},{transform:`translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px)) scale(.72)`}],
      {duration:380,easing:'cubic-bezier(.2,.75,.3,1)'}):null;
    if(!run){node.remove();return false;}
    run.onfinish=run.oncancel=()=>node.remove();return true;
  }
  const rackChip=chip=>[...(chipHost.children??[])].find(node=>Number(node.dataset?.value)===chip)??chipHost;
  // The last stakes this view drew, per box and field, within one betting window.
  let drawnStakes=null;
  function flights(s,chip){
    const own=s.phase==='bets'?s.me.seats:[],next={windowId:s.windowId,bets:s.bets.map(bet=>({...bet}))},previous=drawnStakes;drawnStakes=next;
    const moves=new Map();
    if(!previous||previous.windowId!==s.windowId)return moves;
    for(const i of own)for(const field of ['main','pp','tp']){const delta=s.bets[i][field]-(previous.bets[i]?.[field]??0);if(delta)moves.set(`${i}:${field}`,delta);}
    return moves;
  }
  // The result per round: what has been shown stays shown (a side bet's cards do not leave the felt when the next plan
  // starts), and only a result that appears while the table is watched animates.
  let resultRound=null;const resultsShown=new Set();
  function resultsFor(s,serverNow){
    if(resultRound!==s.roundId){resultRound=s.roundId;resultsShown.clear();}
    const main=new Map(),side=new Map();if(!s.roundId||!s.round)return {main,side};
    if(outcomeShown(s,serverNow)){const fresh=serverNow-(s.plan?.endAt??0)<4000;
      for(const row of boxOutcomes(s.round)){const key=`main:${row.box}`,animate=fresh&&!resultsShown.has(key);resultsShown.add(key);main.set(row.box,{...row,animate});}}
    const open=sideShown(s,serverNow);
    for(const row of sideOutcomes(s.round)){const key=`${row.field}:${row.box}`;if(open(row))resultsShown.add(key);if(resultsShown.has(key))side.set(key,row);}
    return {main,side};
  }
  // Bottom field (Jakob 7 Nov 2026): docked at the screen's lower edge, the scene above it, so the controls never cover the
  // rail (styles.css --shared-dock-h). The field keeps the tallest height seen at this window size, so the scene does not
  // move between phases; a resize measures anew. The presentation lays the table out again on the resize event.
  let dockSize='',dockMax=0;
  function dockField(){
    const root=document.documentElement;if(!root?.style||!hud||closed)return;
    const size=`${Math.round(view?.innerWidth??0)}x${Math.round(view?.innerHeight??0)}`;
    // A new size measures the field's own height again, without the old reservation as its floor.
    if(size!==dockSize){dockSize=size;dockMax=0;root.style.removeProperty?.('--shared-dock-h');}
    const box=rect(hud);if(!box?.height||box.height<=dockMax+.5)return;
    dockMax=Math.ceil(box.height);root.style.setProperty('--shared-dock-h',`${dockMax}px`);
    if(typeof view?.dispatchEvent==='function'&&typeof view.Event==='function')view.dispatchEvent(new view.Event('resize'));
  }
  // Keyboard focus survives the table's own changes. A restore disables every control for a moment (the binding is
  // checked again), a round hides the bets and a phone's dock moves its buttons: Chrome then drops focus to the page.
  // The control that had it gets it back once usable; one that left the screen hands it to the same control of the
  // docked seat, else to its seat's circle, else to the action zone. A pointer press elsewhere is the player's own move.
  let lastFocus=null,moved=false;
  const focused=event=>{if(scene.contains?.(event.target)){lastFocus=event.target;moved=false;}};
  const pressed=()=>{moved=true;};
  for(const [type,handler] of [['focusin',focused],['pointerdown',pressed]]){document.addEventListener?.(type,handler,true);cleanups.push(()=>document.removeEventListener?.(type,handler,true));}
  // A control is on screen when it is connected, not hidden and visible: a betting action without anything to do keeps its
  // place unseen (visibility, table-console.css), and focus never stays on it or goes to it.
  const present=node=>Boolean(node)&&node.isConnected!==false&&!node.hidden&&(node.checkVisibility?.({visibilityProperty:true})??true);
  const usable=node=>Boolean(node&&!node.disabled&&present(node));
  // A console button that left because it has nothing to do (Rensa after the last chip, Redo once pressed) hands focus
  // to the chosen chip: the next key there chooses a chip and never moves money by itself.
  function substitute(node){
    const slot=slots.find(item=>item.leaveSeat===node||Object.values(item.fields).includes(node)||item.join===node);
    const field=slot&&Object.entries(slot.fields).find(([,control])=>control===node)?.[0];
    const current=docked===null?null:slots[docked];
    const rack=[...(chipHost.children??[])],chosen=rack.find(chip=>chip.classList?.contains?.('sel'));
    return [current&&field?current.fields[field]:null,current&&slot?.leaveSeat===node?current.leaveSeat:null,slot?.join,
      ...(slot?[]:[chosen,...rack]),...(zone.querySelectorAll?.('button')??[])].find(usable)??null;
  }
  // A decision button closed or removed by the new turn (Double after a hit) hands focus to the panel's primary button
  // (Ta kort), else its first open one, so H/S/D/P keep working (shared-room-shortcuts.mjs). The panel closed as a
  // whole (a pending command) opens again with the same button, which then keeps its claim.
  const panel=$(document,'actions-top');
  const sibling=node=>{
    if(!node||!panel?.contains?.(node)||usable(node))return null;
    const open=[...panel.querySelectorAll?.('button')??[]].filter(usable);
    return open.find(button=>button.dataset?.act==='hit')??open[0]??null;
  };
  function keepFocus(){
    if(closed||!lastFocus||moved)return;
    const active=document.activeElement,shown=present(lastFocus);
    const next=sibling(lastFocus);
    // Focus elsewhere is the player's; the control that still holds it on screen needs nothing.
    if(active&&active!==document.body&&(active!==lastFocus||(shown&&!next)))return;
    // A control that is only closed for a moment keeps its claim; one that left the screen hands it on.
    const target=next??(shown?lastFocus:substitute(lastFocus));
    if(usable(target)&&target!==active)target.focus?.({preventScroll:true});
  }
  // Chrome moves focus off a closed control at its next frame, so the check runs again then.
  const keepFocusSoon=()=>{keepFocus();view?.requestAnimationFrame?.(keepFocus);};
  const rect=node=>typeof node?.getBoundingClientRect==='function'?node.getBoundingClientRect():null;
  const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
  // No touch target changes under the finger (Jakob 11 Nov 2026). In the betting window every action keeps its own place
  // (table-console.css); where the console still changes, a button that comes to a place where another button stood
  // takes no pointer press for its first 400 ms, so a second tap meant for the old one never presses the new one: the
  // betting window gives way to the decision, the outcome to the next window. The keyboard is not held back: its focus
  // never moves under a key by itself (keepFocus).
  const SETTLE_MS=400,settling=new Map();
  function places(){
    const out=new Map();if(typeof hud?.querySelectorAll!=='function')return out;
    for(const node of hud.querySelectorAll('button, summary')){if(!present(node))continue;const r=rect(node);if(r?.width>0&&r.height>0)out.set(node,r);}
    return out;
  }
  function settle(before){
    if(!before?.size||closed)return;
    for(const [node,r] of places()){
      const was=before.get(node);
      if(was&&['left','top','width','height'].every(key=>Math.abs(was[key]-r[key])<1))continue;
      for(const [other,o] of before)if(other!==node&&!other.contains?.(node)&&!node.contains?.(other)&&overlap(o,r)){hold(node);break;}
    }
  }
  function release(node){settling.delete(node);delete node.dataset.settling;node.style.removeProperty?.('pointer-events');}
  function hold(node){
    if(settling.has(node))view?.clearTimeout?.(settling.get(node));
    node.dataset.settling='';node.style.setProperty?.('pointer-events','none');
    settling.set(node,view?.setTimeout?.(()=>release(node),SETTLE_MS));
  }
  cleanups.push(()=>{for(const [node,timer] of settling){view?.clearTimeout?.(timer);release(node);}});
  // Settle the dock before presentation measures the reserved control area.
  function arrange(){
    const s=model.snapshot,phone=compact(),visible=[...SEAT_BOXES];
    const primary=s.phase==='bets'?bettingSeat(s,model.betSeat):primarySeat(s,s.round?.hands?.[s.round.active]?.box,visible);
    dockSeat(s.phase==='bets'&&primary!==null?primary:null);
    return {s,phone,visible,primary};
  }
  const shown=node=>{
    for(let parent=node;parent;parent=parent.parentElement){const style=view?.getComputedStyle?.(parent);
      if(parent.hidden||style?.display==='none'||style?.visibility==='hidden'||style?.opacity==='0')return null;}
    const r=rect(node);return r&&r.width>0&&r.height>0?r:null;
  };
  // A drag moves the seats and cards with the painted scene (styles.css --scene-pan-x/y); the layout measures them at rest.
  function atRest(measure){
    const style=scene.style,held=['--scene-pan-x','--scene-pan-y'].map(name=>[name,style?.getPropertyValue?.(name)]).filter(([,value])=>value);
    for(const [name] of held)style.removeProperty(name);
    try{measure();}finally{for(const [name,value] of held)style.setProperty(name,value);}
  }
  function onScreen(){
    if(closed||!model?.snapshot)return;
    dockField();
    atRest(()=>{fitScreen();});
    frost();
  }
  // The console's glass (table-console-glass.mjs): a blurred still of the scene behind it, taken again when the
  // console or the scene has another size or place, and when the scene's pictures change (the observer below).
  const glass=createConsoleGlass({document,view,scene,host:hud});let glassKey='';
  function frost(){
    const a=rect(hud),b=rect(scene);if(!a||!b)return;
    const key=[a.top,a.width,a.height,b.width,b.height].map(Math.round).join();
    if(key!==glassKey){glassKey=key;glass.refresh();}
  }
  // depth: the console's passes within one measurement (fitConsole), so a changed scene is measured again at once.
  function fitScreen(depth=0){
    const {primary}=arrange(),tall=standing();
    for(const [i,slot] of slots.entries())slot.root.classList.toggle('primary',i===primary);
    // Keep the controls below the actual cards/totals, including split hands. Never lift
    // a seat into its total to make room for a betting row: the row has its own dock.
    const totals=[...document.querySelectorAll('#local-card-overlay .card-totals [data-seat]')];
    const edge=rect(scene),reached=parseFloat(seatsHost.style?.getPropertyValue?.('--seat-reach'))||0;
    // The spots at rest: where the layout put them, without the phone's reach towards the player.
    const resting=[];
    for(const slot of slots){
      if(slot.root.hidden)continue;
      slot.root.style.removeProperty('--seat-clearance');slot.root.classList?.remove?.('seat-shared-covered');
      const circle=shown(slot.join);if(circle)resting.push({slot,circle,top:circle.top-reached});
    }
    // A standing phone: the betting spots move towards the player, the cards stay on the film's landings between the
    // dealer and the spots (shared-room-layout.mjs phoneRingReach). The row keeps the console's clearance below its
    // lowest spot, measured against the tallest sheet seen at this size (dockField), so it stands still between phases.
    const lowest=Math.max(-Infinity,...resting.map(({circle,top})=>top+circle.height));
    const reach=tall&&edge&&Number.isFinite(lowest)?phoneRingReach(edge.width,(view?.innerHeight??edge.bottom)-dockMax-CONSOLE_CLEAR-PHONE_BELOW-lowest):0;
    if(reach!==reached){if(reach)seatsHost.style.setProperty('--seat-reach',`${reach}px`);else seatsHost.style.removeProperty?.('--seat-reach');}
    // A spot never stands on its own cards' total: it steps below it where the row (and the reach) left it there.
    for(const {slot,circle,top} of resting){
      const obstacles=totals.map(shown).filter(r=>r&&r.right>circle.left&&r.left<circle.right);
      slot.root.style.setProperty('--seat-clearance',`${Math.max(0,Math.max(top+reach,...obstacles.map(r=>r.bottom+8))-top-reach)}px`);
    }
    // The side bets' small stacks below the spot are part of the row: no control or console may cover them. A stack is
    // measured once, by its lowest chip (the first; the others stand on it), without walking its ancestors again.
    const seatRects=slots.filter(slot=>!slot.root.hidden).flatMap(slot=>[shown(slot.join),shown(slot.state),
      ...[slot.sides.pp,slot.sides.tp].map(side=>side.hidden?null:rect(side.children?.[0])).filter(r=>r?.width>0)]);
    seatKey=placementKey();
    if(!hud)return;
    const floor=rect(hud);if(!edge||!floor)return;
    const cards=[...totals,...document.querySelectorAll('#local-card-overlay .playing-card')].map(shown).filter(Boolean);
    const bottom=Math.max(edge.top+80,...seatRects.filter(Boolean).map(r=>r.bottom),...cards.map(r=>r.bottom));
    if(tall){
      leaveConsole();
      // With no cards on the table, short phones can move only their touch row
      // above the sheet. Filmed cards and totals never move with these controls.
      if(model.snapshot.phase==='bets'){liftRow(bottom,floor);return;}
      // A round keeps the sheet in place, so on a table whose boxes sit low a betting spot pushed below its cards can
      // reach the sheet (mobile play test 2026-11-06). It then rises to the console's clearance above the sheet as far
      // as its own cards and total leave room. The deciding box's own spot is never hidden (Jakob 8 Nov 2026): it rises
      // the rest of the way, over its total if it must. Another box's spot that the sheet would still cover steps aside
      // (styles.css .seat-shared-covered); the decision's head names the box and its stake.
      // A spot's lowest part: the spot itself, its word (Vinst, Lika, Förlust) and its side bets' chips.
      const low=slot=>Math.max(-Infinity,...[shown(slot.join),shown(slot.state),...[slot.sides.pp,slot.sides.tp].map(side=>side.hidden?null:rect(side.children?.[0]))].filter(r=>r?.width>0).map(r=>r.bottom));
      const rise=(slot,toCards)=>{
        const circle=shown(slot.join);if(!circle)return;
        const above=toCards?cards.filter(r=>r.right>circle.left&&r.left<circle.right&&r.top<circle.top).map(r=>r.bottom+4):[];
        const lift=Math.min(low(slot)-(floor.top-CONSOLE_CLEAR),circle.top-Math.max(-Infinity,...above));
        if(lift>0)slot.root.style.setProperty('--seat-clearance',`${(parseFloat(slot.root.style.getPropertyValue?.('--seat-clearance'))||0)-lift}px`);
      };
      const reaches=(slot,clear)=>shown(slot.join)!==null&&low(slot)>floor.top-clear+.5;
      const own=primary!==null&&slots[primary]&&!slots[primary].root.hidden?slots[primary]:null;
      for(const slot of slots){
        if(slot.root.hidden||!reaches(slot,CONSOLE_CLEAR))continue;
        rise(slot,true);if(!reaches(slot,0))continue;
        if(slot===own)rise(slot,false);else slot.root.classList?.add?.('seat-shared-covered');
      }
      return;
    }
    // A changed scene is laid out at once (the presentation answers the resize synchronously) and measured again in
    // this pass, so the steps below (reserve, lift) always run on the final scene and nothing waits a frame.
    const circles=slots.filter(slot=>!slot.root.hidden).map(slot=>shown(slot.join)).filter(Boolean);
    // One pass more than the estimates: the last estimate may put the scene above the console, and that is measured too.
    if(depth>CONSOLE_PASSES)consoleOver(edge,floor);
    else if(fitConsole(edge,floor,[...seatRects.filter(Boolean),...cards],circles,depth>=CONSOLE_PASSES))return fitScreen(depth+1);
    // The console stays at the screen's edge (styles.css), the same place in every round, while the seat row clears it.
    if(bottom+CONSOLE_CLEAR<=floor.top)return;
    // A table whose boxes sit so low that the row reaches the console even with the scene ending at the console's top
    // (production play test 2026-11-05: Kevin V3 at 1440x900, box 4's betting spot under Alla egna). The betting window
    // has no cards on the table, so its touch row steps above the console as on a phone.
    if(model.snapshot.phase==='bets')liftRow(bottom,floor);
    // Review of #1046 (finding 1): a row the console would still cover is never covered in silence. The presentation
    // reserves the console's height, so the layout says the row does not fit (shared-room-presentation.mjs layout).
    const row=[...slots.filter(slot=>!slot.root.hidden).flatMap(slot=>[shown(slot.join),shown(slot.state)]),...cards].filter(Boolean);
    if(row.some(r=>overlap(r,floor)))reserveFloor(edge,floor.height);
  }
  // Spelkonsolen som glas över scenen (Jakob 11 Nov 2026, styles.css): on a computer and a lying phone the scene fills
  // the window's whole height and the console lies over its lower edge, the floor and the table's legs
  // (data-shared-console="over", table-console.css). It never covers the seat row: the betting spots with room for
  // their side bets' chips and outcome below them (SEAT_BELOW), the cards and the totals end at least CONSOLE_CLEAR px
  // above it. A lower row caps the scene (--shared-scene-cap) at the height that keeps that clearance, down to the
  // console's top, where the scene ends above the console. How far the row moves with the scene's height depends on
  // the picture (a taller scene gives it headroom, a wider one scales it), so the first step assumes the picture fills
  // the height and every later one reads the slope from what the last step did. A row that moves up again (another
  // placement, a later table image) gives the scene its height back, only so often per window size, so the two
  // directions cannot take turns.
  // CONSOLE_PASSES: estimates within one measurement; the last pass that still finds the row too low puts the scene
  // above the console. CONSOLE_SHRINKS bounds the steps per window size the same way, so the scene never creeps.
  // PHONE_BELOW: what a phone's spot shows below itself (the chosen box's word, the side bets' chips).
  const CONSOLE_CLEAR=16,SEAT_BELOW=34,SEAT_FIXED=28,PHONE_BELOW=16,CONSOLE_GROWTHS=8,CONSOLE_LEAST=24,CONSOLE_PASSES=3,CONSOLE_SHRINKS=8;
  let consoleSize='',consoleGrowths=0,consoleShrinks=0,consoleStep=null;
  function setSceneCap(value){
    const root=document.documentElement;if(!root?.style)return;
    if(value===null)root.style.removeProperty?.('--shared-scene-cap');else root.style.setProperty('--shared-scene-cap',`${Math.max(0,Math.floor(value))}px`);
    if(typeof view?.dispatchEvent==='function'&&typeof view.Event==='function')view.dispatchEvent(new view.Event('resize'));
  }
  function leaveConsole(){
    const root=document.documentElement;if(!root?.style)return;
    if(root.dataset)delete root.dataset.sharedConsole;
    if(root.style.getPropertyValue?.('--shared-scene-cap'))root.style.removeProperty('--shared-scene-cap');
  }
  // Whether the scene reaches in under the console; the stylesheet paints the console as glass there (table-console.css).
  function consoleOver(edge,floor){
    const over=edge.bottom>floor.top+.5,root=document.documentElement;
    if(root?.dataset)root.dataset.sharedConsole=over?'over':'under';
    return over;
  }
  function fitConsole(edge,floor,rows,circles,last=false){
    const root=document.documentElement;if(!root?.style)return false;
    const width=view?.innerWidth??edge.width,height=view?.innerHeight??edge.bottom,size=`${Math.round(width)}x${Math.round(height)}`;
    if(size!==consoleSize){consoleSize=size;consoleGrowths=0;consoleShrinks=0;consoleStep=null;}
    const over=consoleOver(edge,floor);
    const capped=Boolean(root.style.getPropertyValue?.('--shared-scene-cap'));
    if(!circles.length||!(edge.height>0))return false;
    const lowest=circles.reduce((low,circle)=>circle.bottom>low.bottom?circle:low);
    const reach=Math.max(...rows.map(r=>r.bottom),...circles.map(r=>r.bottom+SEAT_BELOW));
    const fixed=Math.max(0,reach-(lowest.top+lowest.height/2))+SEAT_FIXED;
    const row=reach-edge.top,room=floor.top-CONSOLE_CLEAR-edge.top;
    // Px the row moves per px of scene height: measured from the last step, else as if the picture filled the height.
    const measured=consoleStep&&Math.abs(consoleStep.height-edge.height)>1?(consoleStep.row-row)/(consoleStep.height-edge.height):NaN;
    const slope=measured>.2&&measured<2?measured:row>fixed?(row-fixed)/edge.height:NaN;
    const wanted=Number.isFinite(slope)?edge.height+(room-row)/slope:Infinity;
    // A scene that would reach only a few pixels in under the console ends at its top instead.
    const under=height-(floor.height||0),least=under+CONSOLE_LEAST;
    if(row<=room){
      // Clear of the console. A capped scene grows back towards the window's height when the row leaves room for it.
      if(last||!capped||!(wanted>edge.height+2)||wanted-2<least||row>room-4||consoleGrowths>=CONSOLE_GROWTHS)return false;
      consoleGrowths++;consoleStep={height:edge.height,row};
      setSceneCap(wanted-2>=height?null:wanted-2);return true;
    }
    // The console stands below the scene already: the row gives way below (liftRow, reserveFloor).
    if(!over)return false;
    const next=Number.isFinite(wanted)?Math.min(edge.height-1,wanted):0;
    consoleStep={height:edge.height,row};
    setSceneCap(last||++consoleShrinks>CONSOLE_SHRINKS||next<least?0:next);return true;
  }
  function liftRow(bottom,floor){
    const lift=Math.max(0,bottom-(floor.top-CONSOLE_CLEAR));
    if(lift)for(const slot of slots)if(!slot.root.hidden)slot.root.style.setProperty('--seat-clearance',`${-lift}px`);
  }
  // The bottom controls' height that the presentation reserves at this scene size once they could not give way. It only
  // grows until the size changes, so a row that the reservation moves up never brings the crowded layout back.
  let reserve=null,laidOut=null;
  function reserveFloor(edge,height){
    const size=`${Math.round(edge.width)}x${Math.round(edge.height)}`;
    if(reserve?.size===size&&reserve.height>=Math.ceil(height))return;
    reserve={size,height:Math.ceil(height)};if(laidOut)onLayout({...laidOut,reserve});
  }

  const resized=()=>{syncMenu();view?.requestAnimationFrame?.(onScreen);};
  if(typeof view?.addEventListener==='function'){
    view.addEventListener('resize',resized);cleanups.push(()=>view.removeEventListener('resize',resized));
    view.addEventListener('orientationchange',resized);cleanups.push(()=>view.removeEventListener('orientationchange',resized));
    view.visualViewport?.addEventListener('resize',resized);
    if(view.visualViewport)cleanups.push(()=>view.visualViewport.removeEventListener('resize',resized));
  }
  // An opened disclosure in the bottom controls (Utseende) makes them taller; the seats measure again.
  // toggle does not bubble, so the listener captures it.
  const toggled=()=>view?.requestAnimationFrame?.(onScreen);
  if(typeof hud?.addEventListener==='function'){hud.addEventListener('toggle',toggled,true);cleanups.push(()=>hud.removeEventListener('toggle',toggled,true));}
  // The bottom controls follow the boxes also when they move without a new snapshot (production 2026-11-06, Vera ·
  // Nordisk: a viewer's status line and Nästa runda stood on box 4's chips after the round). The presentation lays the
  // seats out again when the table's placement changes (a table image or dealer plane that loads late) and the card
  // overlay deals and clears cards on its own clock. A changed seat position or card measures the screen again, at most
  // once a frame; the seat clearance fitScreen writes itself leaves the positions alone, so it starts no loop.
  // The key holds what the presentation writes (position, scale and spot width), never the clearance fitScreen
  // writes itself (review of #1046, finding 4: a new scale alone moved nothing).
  let seatKey='',measureSoon=false;
  const placed=['--game-seat-scale','--seat-spot-w'];
  function placementKey(){return slots.map(({root})=>{const style=root.style??{};
    return `${root.hidden?'-':''}${[style.left??'',style.top??'',...placed.map(name=>style.getPropertyValue?.(name)??'')].join(',')}`;}).join(';');}
  function remeasure(){if(measureSoon||closed||!model?.snapshot)return;
    if(typeof view?.requestAnimationFrame!=='function'){onScreen();return;}
    measureSoon=true;view.requestAnimationFrame(()=>{measureSoon=false;onScreen();});}
  // Review of #1046 (finding 2): the scene's own children only say when the card overlay arrives or leaves; the overlay
  // itself is watched for its cards. Watching the whole scene answered every text the bottom controls change.
  const Observer=view?.MutationObserver;
  if(typeof Observer==='function'){
    let overlay=null;
    const follow=()=>{const node=$(document,'local-card-overlay');if(node&&node!==overlay){overlay=node;watch.observe(node,{subtree:true,childList:true});}};
    // A new background, table or film canvas in the scene, and the end of a drag that moved it, renew the glass.
    const picture=node=>Boolean(node.classList?.contains?.('presentation-plane')||node.classList?.contains?.('presentation-composed-film'));
    const watch=new Observer(records=>{follow();
      if(placementKey()!==seatKey||records.some(record=>record.target?.closest?.('#local-card-overlay')||[...(record.addedNodes??[]),...(record.removedNodes??[])].some(node=>node.id==='local-card-overlay')))remeasure();
      if(records.some(record=>record.target===scene&&(record.type==='attributes'||[...(record.addedNodes??[]),...(record.removedNodes??[])].some(picture))))glass.refresh();});
    watch.observe(seatsHost,{subtree:true,attributes:true,attributeFilter:['style','hidden']});
    watch.observe(scene,{childList:true,attributes:true,attributeFilter:['data-background-panning']});follow();
    cleanups.push(()=>watch.disconnect());
  }
  // A picture that finishes loading shows a frame later; load does not bubble, so the listener captures it.
  const loaded=event=>{if(event.target?.classList?.contains?.('presentation-plane'))glass.refresh();};
  if(typeof scene.addEventListener==='function'){scene.addEventListener('load',loaded,true);cleanups.push(()=>scene.removeEventListener('load',loaded,true));}
  // Redo counts the betting window down between snapshots, against the server's clock as the last render knew it.
  let betClock=null,betTick=null;
  function paintCount(){
    const left=betClock?Math.ceil((betClock.deadline-(betClock.server+(Date.now()-betClock.local)))/1000):0;
    redoCount.hidden=!(left>0);redoCount.textContent=left>0?String(left):'';
    if(!(left>0)&&betTick!==null){view?.clearInterval?.(betTick);betTick=null;}
  }
  function countDown(deadline,serverNow){
    betClock=Number.isFinite(deadline)&&Number.isFinite(serverNow)?{deadline,server:serverNow,local:Date.now()}:null;
    paintCount();
    if(betClock&&!redoCount.hidden&&betTick===null&&typeof view?.setInterval==='function')betTick=view.setInterval(paintCount,250);
  }
  cleanups.push(()=>{if(betTick!==null)view?.clearInterval?.(betTick);betTick=null;});
  let chipKey='';
  const table={render(value){
      // Where the console's buttons stood before this render (settle, below); before the first table state the console
      // is still being put together (Utseende and Musik move to a phone's Mer), which no finger is aiming at.
      const before=model?.snapshot?places():null;
      model=value;const s=value.snapshot,can=value.can,hints=value.hints??{};
      if(!value.busy||s?.me.active)joining=null;
      // An empty status box stays away: it overlays the table beside the first seat.
      notice.textContent=value.notice;status.hidden=!value.notice;retry.hidden=!value.retry;retry.disabled=value.busy;signIn.hidden=!value.signIn;
      // The sign shows while the table is lost: offline with Återanslut, or reconnecting by itself.
      sign.hidden=!(value.offline||value.reconnecting)||value.stopped===true;again.hidden=!value.offline;
      signText.textContent=value.offline?'Anslutningen till bordet bröts. Bordet visar senaste läget.':'Återansluter till bordet…';
      sign.dataset.state=value.offline?'offline':'reconnecting';
      leave.disabled=!can.leave;leave.hidden=!s?.me.active;next.hidden=s?.phase!=='settled';next.disabled=!can.next;
      // A button shows only when it would do something (bettingOptions reads the snapshot, so a button does not blink
      // while a command is on its way); `can` says whether it takes a press this instant.
      const options=bettingOptions(s,value.serverNow??s?.serverNow);
      for(const [id,[label,op]] of Object.entries(labels)){const node=$(document,id);if(!node)continue;node.disabled=!can[op];
        if(Object.hasOwn(options,op))node.hidden=!options[op];
        // Redo waits for a main bet and Upprepa for a previous round; the tooltip names the reason.
        if(op==='ready')node.title=hints[op]??'';
        if(op==='repeat')node.title=hints[op]||label;}
      countDown(options.ready?s.deadline:null,value.serverNow??s?.serverNow);
      // A phone's third row ends with Redo, else with the hint (table-console.css); a seated player's row keeps the
      // actions' places, a viewer's gives them to the hint.
      hud?.classList?.toggle?.('tc-redo',options.ready);hud?.classList?.toggle?.('tc-seated',Boolean(s?.me?.active));
      const activeBox=s?.round?.hands?.[s.round.active]?.box;
      // G6: a leaving player's hands stand on the server (coordinator.mjs); he gets no decision, countdown or insurance.
      const leavingRound=Boolean(s?.phase==='round'&&s.players?.find(p=>p.id===s.me.id)?.leaving===true);
      const ownDecision=!leavingRound&&s?.phase==='round'&&s.round?.phase==='decisions'&&s.me.seats.includes(activeBox);
      // Without a plan the decision opened actionMs before its deadline (coordinator.mjs), so the ring is not drawn empty.
      const serverNow=value.serverNow??s?.serverNow,deadline=s?.actionDeadline,opens=s?.plan?.turnAt??(Number.isFinite(deadline)?deadline-(s.settings?.actionMs??15000):0);
      timer.hidden=!ownDecision;hud?.classList?.toggle?.('tc-deciding',Boolean(ownDecision));
      if($(document,'actions-top'))$(document,'actions-top').hidden=!ownDecision;
      // The decision shows the actions the server allows for this hand; one that is not allowed is not there (G6). A
      // snapshot without the list (an older engine) falls back to what the controller lets through. A paused player may
      // only stand (the server's rule, shared-room-controller.mjs available), so the other actions are not there.
      const pausedNow=Boolean(s&&s.me.pausedUntil>serverNow);
      const legal=ownDecision?(Array.isArray(s.round.legalActions)?s.round.legalActions:can.act).filter(act=>!pausedNow||act==='stand'):[];
      for(const node of decisions){node.disabled=!can.act.includes(node.dataset.act);node.hidden=!(legal.includes(node.dataset.act)||can.act.includes(node.dataset.act));}
      announce([...Object.entries(ACTION_WORDS).filter(([op])=>options[op]).map(([,word])=>word),
        ...Object.entries(DECISION_WORDS).filter(([act])=>ownDecision&&(legal.includes(act)||can.act.includes(act))).map(([,word])=>word)]);
      // The decision's head: the deciding box's number in a ring that is full until the decision opens and then runs
      // down to the server's deadline (the countdown's own clock; the ring never extends it); the last 5 s turn it
      // warm. Beside it the hand against the dealer's card, once the decision is open: before that the film has not
      // dealt every card yet, and the head must not tell what the table does not show.
      if(ownDecision){
        const left=Number.isFinite(deadline)?Math.max(0,deadline-serverNow):null,span=Number.isFinite(deadline)?Math.max(1,deadline-Math.max(opens,0)):1;
        const open=serverNow>=opens,hand=s.round.hands[s.round.active];badgeNumber.textContent=String(activeBox+1);
        badge.style.setProperty('--tc-ring',(!open||left===null?1:Math.min(1,left/span)).toFixed(3));
        badge.classList?.toggle?.('tc-urgent',open&&left!==null&&left<=5000);
        const total=open?handTotalText(hand?.cards):'',shows=open?dealerShowsText(s.round.dealer):'';
        turnName.textContent=open?total?`Din tur · ${total}`:'Din tur':`Ruta ${activeBox+1}`;
        turnLeft.textContent=!open?`Beslut om ${Math.ceil((opens-serverNow)/1000)} s`:Number.isFinite(deadline)?deadline>serverNow?`${Math.ceil((deadline-serverNow)/1000)} s kvar`:'Tiden är slut':'';
        const stake=Number.isFinite(hand?.stake)?hand.stake:s.bets[activeBox]?.main;
        turnSub.textContent=[shows?`mot dealerns ${shows}`:'',stake>0?`insats ${money(stake,s.me.currency)}`:''].filter(Boolean).join(' · ');
      }
      // The insurance question shows from turnAt, when every card of its plan shows (K04 review of #481). At the
      // start of the plan it would tell the player of the dealer's ace before the up card was dealt on screen.
      $(document,'insurance').hidden=!(!leavingRound&&s?.me?.insuranceDue&&s.phase==='round'&&s.round?.phase==='insurance'&&(value.serverNow??s.serverNow)>=(s.plan?.turnAt??0));
      $(document,'banner').hidden=Boolean(ownDecision||!$(document,'insurance').hidden);
      $(document,'ins-yes').disabled=!can.insurance||Boolean(s&&s.me.pausedUntil>(value.serverNow??s.serverNow));$(document,'ins-no').disabled=!can.insurance;
      const limits=$(document,'limits');
      if(!s){$(document,'banner').textContent='Ansluter…';$(document,'balance').textContent='–';$(document,'total-bet').textContent='–';if(limits)limits.textContent='–';boxStake.hidden=true;dockSeat(null);placeSettings();keepFocusSoon();return;}
      $(document,'balance').textContent=money(s.me.available,s.me.currency)+' demo';
      // A phone's title has room for the limits only; " · demo" is its own span (styles.css hides it there).
      if(limits)limits.replaceChildren(make('span','',`${number(s.settings.limits.min)} – ${money(s.settings.limits.max,s.me.currency)}`),make('span','shared-room-long',' · demo'));
      // K06 O1: the heading names the room's stake profile instead of a fixed "Privé".
      if(profile)profile.textContent=tableProfileName(s.settings);
      // Settled bets stay on screen after wallet changes; an old receipt must not inherit the new currency.
      const betCurrency=s.phase==='settled'?s.me.lastSettlement?.currency:s.me.currency;
      const staked=s.me.seats.reduce((sum,i)=>sum+s.bets[i].main+s.bets[i].pp+s.bets[i].tp,0);
      $(document,'total-bet').textContent=money(staked,betCurrency);
      // The window's money moves between the balance and the stakes; neither is ever more than the two together.
      if(held.balance)held.balance.textContent=money(s.me.available+staked,s.me.currency)+' demo';
      if(held['total-bet'])held['total-bet'].textContent=money(s.me.available+staked,betCurrency);
      $(document,'last-win').textContent=s.me.lastSettlement?money(s.me.lastSettlement.returned,s.me.lastSettlement.currency):'–';
      const selected=bettingSeat(s,value.betSeat);
      // A phone's wallet names the chosen box and its own stake; a computer's keeps the total (table-console.css).
      const boxed=s.phase==='bets'&&selected!==null;
      boxStake.hidden=!boxed;wallet?.classList?.toggle?.('tc-wallet-box',boxed);
      if(boxed){boxStakeLabel.textContent=`Ruta ${selected+1}`;boxStakeValue.textContent=money(s.bets[selected].main+s.bets[selected].pp+s.bets[selected].tp,s.me.currency);}
      // The hint beside Redo: the next step in the player's words. A ready player waits for the others.
      const ready=s.phase==='bets'&&s.players?.find(p=>p.id===s.me.id)?.ready===true;
      const hint=!s.me.active?'Tryck på en ruta för att ta plats':ready?'Du är redo. Rundan börjar strax.'
        :selected!==null&&s.owners[selected]===s.me.id&&s.bets[selected].main>0?`Ruta ${selected+1} är din. Fler rutor: tryck på bordet.`:'Tryck på en ruta, lägg marker';
      $(document,'banner').textContent=value.notice||(s.me.pausedUntil>(value.serverNow??s.serverNow)?'Pausen är aktiv':leavingRound?LEAVING_TEXT:s.phase==='bets'?hint:s.phase==='settled'?'Rundan är avslutad':can.act.length?'Din tur':'Rundan pågår');
      // The console leaves the hint out where it has no room for it (table-console.css); a notice is always shown.
      $(document,'banner').dataset.kind=value.notice?'notice':'hint';
      // The console clamps the status line to two lines (table-console.css); its full text stays in the title.
      $(document,'banner').title=$(document,'banner').textContent;
      const key=JSON.stringify([s.me.currency,s.settings.chips]);
      // K6: a viewer without a seat at a full table waits for one (shared-room-waiting.mjs renews the wait). The
      // status line's title follows its final text.
      const banner=$(document,'banner');
      if(!value.notice&&!s.me.seats.length&&s.owners.every((_,i)=>!availableBettingSeat(s,i))&&!(s.me.pausedUntil>(value.serverNow??s.serverNow)))banner.textContent='Väntar på ledig satsningsruta';
      banner.title=banner.textContent;
      if(key!==chipKey){chipKey=key;chipHost.replaceChildren(...s.settings.chips.map(amount=>{const node=button(document,number(amount),()=>actions?.selectChip(amount));node.setAttribute('aria-label',money(amount,s.me.currency));node.title=money(amount,s.me.currency);node.className=`chip c${amount}`;node.dataset.value=String(amount);node.dataset.long=String(number(amount).length>3);return node;}));}
      for(const node of chipHost.children){node.disabled=value.busy||!value.connected||value.retry;node.classList.toggle('sel',Number(node.dataset.value)===value.chip);node.setAttribute('aria-pressed',String(Number(node.dataset.value)===value.chip));}
      const chosen=s.phase==='bets'?selected:primarySeat(s,activeBox);
      // Side bets and Lämna act only in the betting window; during a round the seat keeps its circle and main stake,
      // so its controls stay clear of the cards that are dealt above them.
      const betting=s.phase==='bets';
      // An open Utseende or Musik panel lies over the felt: above the console on a computer (table-console.css .tc-popover),
      // in Mer down over the table on a phone. The betting window's end closes it, so it never covers the round's cards
      // and spots; focus inside it goes to its button.
      if(!betting&&scene.dataset.sharedPhase==='bets')for(const open of document.querySelectorAll?.('.tc-settings > details[open]')??[]){
        const inside=open.contains?.(document.activeElement);open.open=false;if(inside)open.querySelector?.('summary')?.focus?.({preventScroll:true});}
      // The chips and table buttons belong to the betting window, as on the native table (body.in-round).
      scene.dataset.sharedPhase=s.phase;
      const results=resultsFor(s,serverNow??s.serverNow),moves=flights(s,value.chip);
      const OUTCOME_TEXT={win:'Vinst',push:'Lika',lose:'Förlust'};
      for(const [i,slot] of slots.entries()){
        const own=s.owners[i]===s.me.id,occupied=Boolean(s.owners[i])&&!availableBettingSeat(s,i),freeBet=claimsByBet(i);
        slot.root.classList.toggle('active',own);slot.root.classList.toggle('occupied',occupied);
        // Selection and a pending join are view state only. The chip amount and
        // ownership always remain those of the last authoritative snapshot.
        const pending=joining===i&&value.busy&&!s.me.active;
        const verdict=results.main.get(i);
        const state=pending?'Väntar':verdict?OUTCOME_TEXT[verdict.outcome]:i===chosen?'Vald':own?'Din':occupied?'Upptagen':betting?'Ledig':'Stängd';
        // G7: the chosen box's betting spot places the chip; every other spot chooses a box.
        const placing=betsHere(i);
        slot.root.classList.toggle('pending',pending);slot.root.classList.toggle('staked',s.bets[i].main>0);slot.root.classList.toggle('placing',placing);
        // The box whose decision the console shows glows on the felt, so the console and its box read as one.
        slot.root.classList.toggle('deciding',ownDecision&&i===activeBox);
        // Outside the betting window a box without a stake has nothing to choose; its spot leaves the felt (styles.css).
        slot.root.classList.toggle('seat-shared-closed',!betting&&!['main','pp','tp'].some(field=>s.bets[i][field]>0));
        // The stake, then the outcome: a win keeps it and adds its profit's stack, a loss goes to the dealer, a push stays.
        const mainMove=moves.get(`${i}:main`)??0;
        paintStake(slot,s.bets[i].main,s.settings.chips,mainMove>0&&!reducedMotion());
        paintPayout(slot,verdict,s.settings.chips,verdict?.animate===true&&!reducedMotion());
        slot.root.dataset.outcome=verdict?.outcome??'';
        slot.root.classList.toggle('seat-shared-lost',verdict?.outcome==='lose');
        slot.root.classList.toggle('seat-shared-still',verdict?.animate===false);
        for(const field of ['pp','tp'])paintSide(slot,field,s.bets[i][field],results.side.get(`${field}:${i}`),s.settings.chips);
        slot.root.classList.toggle('seat-shared-sided',s.bets[i].pp>0||s.bets[i].tp>0);
        // A bet flies from the rack to the box; Ångra and Rensa send it back.
        for(const field of ['main','pp','tp']){const delta=moves.get(`${i}:${field}`);if(!delta)continue;
          const spot=field==='main'?slot.amount:slot.sides[field],chip=delta>0?value.chip:chipStack(-delta,s.settings.chips).at(-1)??value.chip;
          if(delta>0)flyChip(rackChip(chip),spot,chip);else flyChip(spot,rackChip(chip),chip);}
        const take=!s.me.active&&betting&&availableBettingSeat(s,i)&&can.join&&!pending;
        // Local selection never writes ownership or money, even while a command is pending.
        const choosable=own||availableBettingSeat(s,i)&&(freeBet||can.join);
        slot.state.textContent=state;
        const label=placing?`Satsningsruta ${i+1}, huvudinsats, ${money(s.bets[i].main,betCurrency)}`:take?`Ta plats vid satsningsruta ${i+1}`:own?`Välj satsningsruta ${i+1}, din ruta`:occupied?`Satsningsruta ${i+1} upptagen`:betting?`Välj satsningsruta ${i+1}`:`Satsningsruta ${i+1}, ingen insats`;
        slot.join.setAttribute('aria-label',label);slot.join.title=placing?`Lägg ${money(value.chip,s.me.currency)} här`:take?'Ta plats vid bordet':own||occupied?`Ruta ${i+1} · ${own?'Din insats':'Annans insats'} ${money(s.bets[i].main,betCurrency)}`:betting?'Välj rutan och lägg sedan marker här':'Insatser är stängda för den här rundan.';
        const won=verdict?.outcome==='win'?` · tillbaka ${money(verdict.returned,betCurrency)}`:'';
        const sideText=['pp','tp'].map(field=>{const row=results.side.get(`${field}:${i}`);return row?` · ${SIDE_BETS[field].label} ${row.outcome==='win'?`tillbaka ${money(row.returned,betCurrency)}`:'förlorad'}`:'';}).join('');
        slot.join.setAttribute('aria-description',`${state} · huvudinsats ${money(s.bets[i].main,betCurrency)}${won}${sideText}`);slot.join.setAttribute('aria-busy',String(pending));
        slot.join.disabled=placing?!can.bet:!choosable;slot.join.setAttribute('aria-disabled',String(!placing&&i===chosen));
        slot.join.setAttribute('aria-pressed',String(i===chosen));
        slot.leaveSeat.hidden=!own||!betting;slot.leaveSeat.style.display=own&&betting?'':'none';slot.leaveSeat.disabled=!can.join;slot.leaveSeat.setAttribute('aria-label',`Släpp satsningsruta ${i+1}`);
        const showBets=own;
        slot.bets.hidden=!showBets;slot.bets.style.display=showBets?'':'none';
        for(const [field,node] of Object.entries(slot.fields)){
          // A side bet opens once its box has a main bet, and shows only then: it says what it is and what it pays.
          const closedSide=!(s.bets[i].main>0),side=SIDE_BETS[field],stake=s.bets[i][field];
          node.hidden=!betting||closedSide;node.style.display=node.hidden?'none':'';
          node.disabled=!can.bet||!own||closedSide;node.title=closedSide?hints.side??'':`${side.about} Lägg till ${money(value.chip,s.me.currency)}.`;
          node.classList.toggle('staked',stake>0);
          // The words a narrow console leaves out are their own spans (table-console.css .tc-long).
          const words=(className,[long,short])=>{const line=make('span',className);if(long)line.append(make('span','tc-long',long));line.append(make('span','',short));return line;};
          node.replaceChildren(words('seat-shared-bet-label',side.words.label),stake>0?make('span','seat-shared-bet-value',number(stake)):words('seat-shared-bet-odds',side.words.odds));
          node.setAttribute('aria-label',`Satsningsruta ${i+1}, ${field==='pp'?'par':'21 plus 3'}, ${money(s.bets[i][field],betCurrency)}`);}
      }
      arrange();placeSettings();
      dockHint.hidden=docked===null||s.owners[docked]===s.me.id;
      // The chosen box shows its side bets: the console then has no room for the hint beside Redo (table-console.css).
      hud?.classList?.toggle?.('tc-sides',docked!==null&&s.owners[docked]===s.me.id&&s.bets[docked].main>0);
      laidOut={snapshot:s,focusSeat:value.focusSeat,seats:slots.map(slot=>slot.root)};onLayout(reserve?{...laidOut,reserve}:laidOut);
      // The frame's measurement is the one the card overlay's own changes for this snapshot would ask for (remeasure).
      onScreen();if(typeof view?.requestAnimationFrame==='function')remeasure();keepFocusSoon();settle(before);
  }};
  return Object.freeze({
    bind(value){actions=value;},
    render(value){try{table.render(value);}finally{try{onRender(value);}catch{/* A listener never stops the table. */}}},
    get snapshot(){return model?.snapshot;},
    close(){if(closed)return;closeAsk();closed=true;cleanups.forEach(fn=>fn());glass.close();actions=null;document.documentElement?.style?.removeProperty?.('--shared-dock-h');leaveConsole();},
  });
}
