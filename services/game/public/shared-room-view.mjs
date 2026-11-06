// Existing table DOM; all visible money, seats and controls come from a server snapshot.
import { BLACKJACK_COMPACT_QUERY } from '../../../packages/presentation/runtime/game-overlay-layout.mjs';
import { LEAVING_TEXT, SEAT_COUNT, WINDOW_SIZE, availableBettingSeat, bettingSeat, primarySeat, seatWindow, tableProfileName, windowLabel } from './shared-room-layout.mjs';
import { installDecisionShortcuts } from './shared-room-shortcuts.mjs';
const number = value => new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2}).format(value);
const money = (value,currency) => `${number(value)} ${typeof currency==='string'&&/^[A-Z]{3}$/.test(currency)?currency:'· valuta saknas'}`;
const $ = (document,id) => document.getElementById(id);
function button(document,text,action) {
  const node=document.createElement('button'); node.type='button'; node.textContent=text;
  node.addEventListener('click',action); return node;
}
export function createSharedRoomView({ document, onLayout = () => {}, signInHref = '/player-login' }) {
  const required=['scene','seats','chips','balance','total-bet','last-win','banner','deal-now','insurance','ins-yes','ins-no'];
  if(required.some(id=>!$(document,id)))throw new Error('shared_room_dom_unavailable');
  let actions,model,joining=null,closed=false;
  const cleanups=[],listen=(node,handler)=>{if(!node)return;node.addEventListener('click',handler);cleanups.push(()=>node.removeEventListener('click',handler));};
  const scene=$(document,'scene'),seatsHost=$(document,'seats'),chipHost=$(document,'chips'),hud=$(document,'hud-bottom');
  const view=document.defaultView,compact=()=>Boolean(view?.matchMedia?.(BLACKJACK_COMPACT_QUERY).matches);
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
  const picker=document.createElement('select');picker.id='shared-room-seat-picker';picker.setAttribute('aria-label','Välj satsningsruta');picker.className='shared-room-select';
  picker.title='Du kan satsa på flera lediga rutor. Bordsvyn ändrar bara vad du ser.';
  const select=index=>{
    if(model?.snapshot?.me.active)return actions?.selectBetSeat(index);
    if(!model?.can.join)return;
    joining=index;return actions?.dispatch('join',{seat:index});
  };
  const choose=()=>{const selected=Number(picker.value);if(picker.value!==''&&Number.isInteger(selected))select(selected);};
  picker.addEventListener('change',choose);cleanups.push(()=>picker.removeEventListener('change',choose));
  // A phone shows three boxes at a time; this chooses which three. A wide screen shows all seven and no chooser (styles.css).
  const focus=document.createElement('select');focus.id='shared-room-window';focus.className='shared-room-select';focus.setAttribute('aria-label','Bordsvy, visa satsningsrutor');
  for(let start=0;start<=SEAT_COUNT-WINDOW_SIZE;start++){const option=document.createElement('option');option.value=String(start);option.textContent=windowLabel(start);focus.append(option);}
  const show=()=>{const start=Number(focus.value);if(Number.isInteger(start))actions?.focusSeat(start+1);};focus.addEventListener('change',show);cleanups.push(()=>focus.removeEventListener('change',show));
  extra.append(picker,focus,leave);
  // The way back to the lobby joins the seat controls; the dealer rail below has no choice at a shared table,
  // whose dealer is the room's, so the bottom controls take its place (styles.css).
  const lobby=document.querySelector('#dealer-picker .casino-return');if(lobby){lobby.classList.add('shared-room-lobby');extra.prepend(lobby);}
  // The sound button wraps with them, so a phone's two rows stay whole (styles.css orders them).
  const sound=$(document,'sound-btn');if(sound&&topRight)extra.append(sound);
  // K04 F15: the native table's small decision bar (#actions) is placed beside the hand by app.mjs, which never runs
  // here. Unplaced, it showed at the top left beside the main panel. Only #actions-top decides at a shared table.
  // `hidden` alone loses to stylesheet display rules (for example `#chat { display:flex }`), so the display is forced too.
  for(const id of ['chat','table-pick','cashier','gate','autobet','sign-out','actions']){const node=$(document,id);if(node){node.hidden=true;node.inert=true;node.style.display='none';}}
  // One action zone above the wallet and chips: status line, Redo, Nästa runda, insurance and the decision panel.
  // It is part of the bottom grid, so neither the wallet nor the chips can cover it, and it never covers a card.
  // The chosen own seat's bets dock beside it on desktop and above it on a phone.
  const zone=document.createElement('div');zone.id='shared-room-actions';zone.className='shared-room-actions';
  const timer=document.createElement('span');timer.id='shared-room-timer';timer.className='shared-room-timer';timer.hidden=true;zone.append(timer);
  const dock=document.createElement('div');dock.id='shared-room-dock';dock.className='shared-room-dock';dock.hidden=true;dock.setAttribute('role','group');
  // G7: the main bet is placed on the table; a free chosen box has no side bets yet, so the dock says where the chip goes.
  const dockHint=document.createElement('p');dockHint.className='shared-room-dock-hint';dockHint.textContent='Tryck på rutans insatsruta på bordet för att lägga marken.';dockHint.hidden=true;dock.append(dockHint);
  if(hud){hud.prepend(dock,zone);zone.append(...['banner','deal-now'].map(id=>$(document,id)),next,...['insurance','actions-top'].map(id=>$(document,id)).filter(Boolean));}
  else scene.append(next);
  // K06 O1: until the first snapshot names the room's stake profile, the heading names no profile at all.
  const profile=$(document,'table-profile');if(profile)profile.textContent='Blackjack';
  // The wallet speaks the shared table's language; index.html keeps the native table's labels.
  for(const [id,text] of [['balance','Saldo'],['total-bet','Insats'],['last-win','Senaste utbetalning']]){
    const label=$(document,id)?.parentElement?.querySelector?.('label');if(label)label.textContent=text;}
  const labels={ 'undo-btn':['Ångra','undo'], 'clear-btn':['Rensa','clear'], 'double-btn':['Dubbla','doubleBets'],
    'max-btn':['Upprepa','repeat'], 'all-sides':['Alla egna','allSeats'], 'add-funds':['Fyll på demosaldo','refill'],
    'pitboss':['Ta paus i 24 timmar','pause'], 'deal-now':['Redo','ready'] };
  // The 24-hour pause asks first (confirmPause); every other control acts at once.
  for(const [id,[label,op]] of Object.entries(labels)){const node=$(document,id);if(!node)continue;node.textContent=label;node.setAttribute('aria-label',op==='allSeats'?'Alla egna insatsrutor':label);
    if(op==='allSeats')node.title='Lägg huvudinsats på alla egna rutor';listen(node,()=>op==='pause'?confirmPause():actions?.dispatch(op));}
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
  const secondary=[lobby,focus,leave,pause].filter(Boolean);let menuCompact=false,menuNarrow=false;
  function syncMenu(){
    const phone=compact(),narrow=phone&&Boolean(view?.matchMedia?.('(max-width: 360px)').matches);
    if(phone===menuCompact&&narrow===menuNarrow)return;
    menuCompact=phone;menuNarrow=narrow;menu.open=false;menu.hidden=!phone;
    if(sound)extra.insertBefore(sound,menu);
    if(phone){menuPanel.append(...secondary);if(narrow&&sound)menuPanel.append(sound);}
    else{if(lobby)extra.prepend(lobby);for(const node of [focus,leave,pause].filter(Boolean))extra.insertBefore(node,sound??menu);}
  }
  function closeMenu(returnFocus=false){if(!menuCompact||!menu.open)return;menu.open=false;if(returnFocus)menuToggle.focus?.();}
  const menuKey=event=>{if(event.key==='Escape'&&!event.defaultPrevented&&menu.open){event.preventDefault();event.stopPropagation();closeMenu(true);}};
  const menuAction=event=>{if(!ask.open&&(event.type==='change'||event.target.closest?.('button,a')))closeMenu(true);};
  const menuOutside=event=>{if(!ask.open&&!menu.contains?.(event.target))closeMenu();};
  for(const [node,type,handler] of [[menu,'keydown',menuKey],[menuPanel,'click',menuAction],[menuPanel,'change',menuAction],[document,'pointerdown',menuOutside]]){
    node.addEventListener?.(type,handler);cleanups.push(()=>node.removeEventListener?.(type,handler));
  }
  syncMenu();
  const decisions=[...document.querySelectorAll('[data-act]')].filter(node=>!node.closest?.('#actions'));
  for(const node of decisions)listen(node,()=>actions?.dispatch('act',{action:node.dataset.act}));
  // H/S/D/P while a decision button has focus (shared-room-shortcuts.mjs); a key clicks the same button.
  cleanups.push(installDecisionShortcuts($(document,'actions-top'),decisions));
  listen($(document,'ins-yes'),()=>actions?.dispatch('insurance',{take:true}));listen($(document,'ins-no'),()=>actions?.dispatch('insurance',{take:false}));
  $(document,'ins-yes').textContent='Ja';$(document,'ins-no').textContent='Nej';
  const claimsByBet=index=>Boolean(model?.snapshot?.phase==='bets'&&model.snapshot.me.active&&availableBettingSeat(model.snapshot,index));
  // G7: the betting spot of the chosen box takes the chosen chip as its main bet (an own box, or a free one, which the
  // server claims with that bet). On any other box it chooses the box, like the place marker.
  const betsHere=index=>{const s=model?.snapshot;return Boolean(s?.phase==='bets'&&s.me.active&&bettingSeat(s,model.betSeat)===index&&(s.owners[index]===s.me.id||claimsByBet(index)));};
  const tap=index=>betsHere(index)?actions?.dispatch('bet',{seat:index,field:'main'}):select(index);
  const slots=Array.from({length:7},(_,index)=>{
    // Admin table geometry positions the seat root; the controls keep 44 px touch
    // targets at any scale.
    const root=document.createElement('div');root.className='seat seat-shared';root.dataset.seat=String(index);root.style.setProperty('--seat-i',String(index));
    const inside=document.createElement('div');inside.className='seat-inner seat-shared-inner';root.append(inside);
    // G7: two markers per box. The place marker stands on the box's card landing (--seat-place-dx/dy, set from the
    // overlay layout by shared-room-presentation.mjs) and shows only in the betting window, when no card lies there:
    // the first choice joins, a further one selects the betting box. The betting spot below it, on the layout's seat
    // point, shows the stake and places the chosen chip; the chip row chooses the value, the dock keeps the side bets.
    const place=button(document,`Ruta ${index+1}`,()=>select(index));place.className='seat-shared-place';root.append(place);
    const placeNumber=document.createElement('span');placeNumber.className='seat-shared-place-number';placeNumber.textContent=String(index+1);
    const placeState=document.createElement('span');placeState.className='seat-shared-place-state';place.replaceChildren(placeNumber,placeState);
    const join=button(document,`Ruta ${index+1}`,()=>tap(index));join.className='spot seat-shared-join';inside.append(join);
    const amount=document.createElement('span');amount.className='seat-shared-amount';
    const box=document.createElement('span');box.className='seat-shared-number';box.textContent=String(index+1);
    const state=document.createElement('span');state.className='seat-shared-state';join.replaceChildren(amount,box,state);
    const bets=document.createElement('div');bets.className='seat-shared-bets';bets.hidden=true;bets.style.display='none';inside.append(bets);
    // The side bets sit in the dock as smaller targets; the main bet is the betting spot on the table.
    const fields=Object.fromEntries([['pp','Par'],['tp','21+3']].map(([field,label])=>{
      const control=button(document,label,()=>actions?.dispatch('bet',{seat:index,field}));
      control.className='seat-shared-bet seat-shared-bet-side seat-shared-bet-'+field;bets.append(control);return[field,control];
    }));
    const leaveSeat=button(document,'Släpp ruta',()=>actions?.dispatch('join',{seat:index}));leaveSeat.className='seat-shared-leave';leaveSeat.hidden=true;leaveSeat.style.display='none';inside.append(leaveSeat);
    return {root,inside,place,placeState,join,amount,state,bets,fields,leaveSeat};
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
  // Keyboard focus survives the table's own changes. A restore disables every control for a moment (the binding is
  // checked again), a round hides the bets and a phone's dock moves its buttons: Chrome then drops focus to the page.
  // The control that had it gets it back once usable; one that left the screen hands it to the same control of the
  // docked seat, else to its seat's circle, else to the action zone. A pointer press elsewhere is the player's own move.
  let lastFocus=null,moved=false;
  const focused=event=>{if(scene.contains?.(event.target)){lastFocus=event.target;moved=false;}};
  const pressed=()=>{moved=true;};
  for(const [type,handler] of [['focusin',focused],['pointerdown',pressed]]){document.addEventListener?.(type,handler,true);cleanups.push(()=>document.removeEventListener?.(type,handler,true));}
  const usable=node=>Boolean(node&&!node.disabled&&node.isConnected!==false&&(node.checkVisibility?.()??true));
  function substitute(node){
    const slot=slots.find(item=>item.leaveSeat===node||Object.values(item.fields).includes(node)||item.join===node||item.place===node);
    const field=slot&&Object.entries(slot.fields).find(([,control])=>control===node)?.[0];
    const current=docked===null?null:slots[docked];
    return [current&&field?current.fields[field]:null,current&&slot?.leaveSeat===node?current.leaveSeat:null,slot?.join,
      ...(zone.querySelectorAll?.('button')??[])].find(usable)??null;
  }
  // A decision button closed by the new turn (Double after a hit) hands focus to the panel's first open button, so
  // H/S/D/P keep working (shared-room-shortcuts.mjs). The panel closed as a whole (a pending command) opens again
  // with the same button, which then keeps its claim.
  const panel=$(document,'actions-top');
  const sibling=node=>node&&panel?.contains?.(node)&&!usable(node)?[...panel.querySelectorAll?.('button')??[]].find(usable)??null:null;
  function keepFocus(){
    if(closed||!lastFocus||moved)return;
    const active=document.activeElement,shown=lastFocus.isConnected!==false&&(lastFocus.checkVisibility?.()??true);
    const next=shown?sibling(lastFocus):null;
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
  // Settle the dock before presentation measures the reserved control area.
  function arrange(){
    const s=model.snapshot,phone=compact(),visible=phone?seatWindow(s,model.focusSeat).boxes:slots.map((_,i)=>i);
    const primary=s.phase==='bets'?bettingSeat(s,model.betSeat):primarySeat(s,s.round?.hands?.[s.round.active]?.box,visible);
    dockSeat(s.phase==='bets'&&primary!==null?primary:null);
    return {s,phone,visible,primary};
  }
  const shown=node=>{
    for(let parent=node;parent;parent=parent.parentElement){const style=view?.getComputedStyle?.(parent);
      if(parent.hidden||style?.display==='none'||style?.visibility==='hidden'||style?.opacity==='0')return null;}
    const r=rect(node);return r&&r.width>0&&r.height>0?r:null;
  };
  // G7: a place marker needs room on its landing. Where the layout leaves none (a short window, or boxes closer than
  // two markers), every place marker steps aside and the betting spots alone choose and show the boxes' state.
  function placeRoom(){
    scene.classList?.toggle?.('shared-places-crowded',false);
    if(model?.snapshot?.phase!=='bets')return;
    const live=slots.filter(slot=>!slot.root.hidden),spots=live.map(slot=>shown(slot.join)).filter(Boolean);
    const places=live.map(slot=>shown(slot.place)).filter(Boolean),bar=shown(extra);
    const hit=overlap;
    scene.classList?.toggle?.('shared-places-crowded',places.some((place,i)=>spots.some(spot=>hit(place,spot))
      ||places.some((other,j)=>j!==i&&hit(place,other))||Boolean(bar&&hit(place,bar))));
  }
  // A drag moves the seats and cards with the painted scene (styles.css --scene-pan-x/y); the layout measures them at rest.
  function atRest(measure){
    const style=scene.style,held=['--scene-pan-x','--scene-pan-y'].map(name=>[name,style?.getPropertyValue?.(name)]).filter(([,value])=>value);
    for(const [name] of held)style.removeProperty(name);
    try{measure();}finally{for(const [name,value] of held)style.setProperty(name,value);}
  }
  function onScreen(){
    if(closed||!model?.snapshot)return;
    atRest(()=>{fitScreen();placeRoom();});
  }
  function fitScreen(){
    const {phone,primary}=arrange();
    for(const [i,slot] of slots.entries())slot.root.classList.toggle('primary',i===primary);
    // Keep the controls below the actual cards/totals, including split hands. Never lift
    // a seat into its total to make room for a betting row: the row has its own dock.
    const totals=[...document.querySelectorAll('#local-card-overlay .card-totals [data-seat]')];
    const seatRects=[];
    for(const slot of slots){
      if(slot.root.hidden)continue;
      slot.root.style.removeProperty('--seat-clearance');slot.root.classList?.remove?.('seat-shared-covered');
      const circle=shown(slot.join);if(!circle)continue;
      const obstacles=totals.map(shown).filter(r=>r&&r.right>circle.left&&r.left<circle.right);
      const below=Math.max(circle.top,...obstacles.map(r=>r.bottom+8));
      slot.root.style.setProperty('--seat-clearance',`${Math.max(0,below-circle.top)}px`);
      seatRects.push(shown(slot.join),shown(slot.state));
    }
    seatKey=placementKey();
    if(!hud)return;
    hud.style.removeProperty('top');hud.style.removeProperty('bottom');
    hud.classList?.remove?.('shared-hud-beside');hud.style.removeProperty('--shared-seat-span');
    const edge=rect(scene),floor=rect(hud);if(!edge||!floor)return;
    const cards=[...totals,...document.querySelectorAll('#local-card-overlay .playing-card')].map(shown).filter(Boolean);
    const bottom=Math.max(edge.top+80,...seatRects.filter(Boolean).map(r=>r.bottom),...cards.map(r=>r.bottom));
    // On a tall desktop keep the action/bet panel next to the hands. Short windows
    // retain the normal bottom dock; its layout reservation stays the same either way.
    if(phone){
      // With no cards on the table, short phones can move only their touch row
      // above the dock. Filmed cards and totals never move with these controls.
      if(model.snapshot.phase==='bets')liftRow(bottom,floor);
      else{
        // A round keeps the bottom controls in place, so a betting spot pushed below the cards can land under the
        // decision panel or the status line (mobile play test 2026-11-06). It steps aside instead of showing
        // through them (styles.css .seat-shared-covered); the wallet keeps the stake and the timer names the box.
        const bars=[...(hud.children??[])].map(shown).filter(Boolean);
        for(const slot of slots){const circle=!slot.root.hidden&&shown(slot.join);if(circle&&bars.some(bar=>overlap(circle,bar)))slot.root.classList?.add?.('seat-shared-covered');}
      }
      return;
    }
    const top=bottom+16;
    if(top+floor.height<=edge.bottom-8){hud.style.top=`${top-edge.top}px`;hud.style.bottom='auto';return;}
    // A table whose boxes sit low leaves no room below them (production play test 2026-11-05: Kevin V3 at 1440x900,
    // box 4's betting spot under Alla egna). The controls then stay at the bottom and step aside to both sides of the
    // seat row (styles.css .shared-hud-beside), so none covers a betting spot, place marker, card or total.
    const row=[...slots.filter(slot=>!slot.root.hidden).flatMap(slot=>[shown(slot.join),shown(slot.place),shown(slot.state)]),...cards].filter(Boolean);
    const covers=row.some(r=>Math.min(r.right,floor.right)-Math.max(r.left,floor.left)>1&&Math.min(r.bottom,floor.bottom)-Math.max(r.top,floor.top)>1);
    if(!covers)return;
    const middle=floor.left+floor.width/2,reach=Math.max(...row.map(r=>Math.max(middle-r.left,r.right-middle)));
    hud.style.setProperty?.('--shared-seat-span',`${Math.ceil(2*reach+24)}px`);hud.classList?.add?.('shared-hud-beside');
    // Review of #1046 (finding 1): a row too wide to step aside from squeezes the side columns until the controls leave
    // the screen or cover the row. They then stay whole at the bottom, and the presentation reserves their height after
    // all, so the layout says the row does not fit (shared-room-presentation.mjs layout) instead of covering it in silence.
    const controls=[...(hud.querySelectorAll?.('button,select,summary')??[]),...['banner','wallet','shared-room-timer'].map(id=>$(document,id))].map(shown).filter(Boolean);
    const outside=r=>r.left<edge.left-.5||r.right>edge.right+.5||r.top<edge.top-.5||r.bottom>edge.bottom+.5;
    if(!controls.some(r=>outside(r)||row.some(box=>overlap(r,box))))return;
    hud.classList?.remove?.('shared-hud-beside');hud.style.removeProperty('--shared-seat-span');
    reserveFloor(edge,floor.height);
    // The betting window has no cards on the table, so its touch row steps above the controls as on a phone.
    if(model.snapshot.phase==='bets')liftRow(bottom,floor);
  }
  function liftRow(bottom,floor){
    const lift=Math.max(0,bottom-(floor.top-12));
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
  if(typeof view?.addEventListener==='function'){view.addEventListener('resize',resized);cleanups.push(()=>view.removeEventListener('resize',resized));}
  // An opened disclosure in the bottom controls (the background preferences) makes them taller; the seats measure again.
  // toggle does not bubble, so the listener captures it.
  const toggled=()=>view?.requestAnimationFrame?.(onScreen);
  if(typeof hud?.addEventListener==='function'){hud.addEventListener('toggle',toggled,true);cleanups.push(()=>hud.removeEventListener('toggle',toggled,true));}
  // The bottom controls follow the boxes also when they move without a new snapshot (production 2026-11-06, Vera ·
  // Nordisk: a viewer's status line and Nästa runda stood on box 4's chips after the round). The presentation lays the
  // seats out again when the table's placement changes (a table image or dealer plane that loads late) and the card
  // overlay deals and clears cards on its own clock. A changed seat position or card measures the screen again, at most
  // once a frame; the seat clearance fitScreen writes itself leaves the positions alone, so it starts no loop.
  // The key holds what the presentation writes (position, scale and place marker offset), never the clearance fitScreen
  // writes itself (review of #1046, finding 4: a new scale alone moved nothing).
  let seatKey='',measureSoon=false;
  const placed=['--game-seat-scale','--seat-place-dx','--seat-place-dy'];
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
    const watch=new Observer(records=>{follow();
      if(placementKey()!==seatKey||records.some(record=>record.target?.closest?.('#local-card-overlay')||[...(record.addedNodes??[]),...(record.removedNodes??[])].some(node=>node.id==='local-card-overlay')))remeasure();});
    watch.observe(seatsHost,{subtree:true,attributes:true,attributeFilter:['style','hidden']});
    watch.observe(scene,{childList:true});follow();
    cleanups.push(()=>watch.disconnect());
  }
  let chipKey='';
  return Object.freeze({
    bind(value){actions=value;},
    render(value){
      model=value;const s=value.snapshot,can=value.can,hints=value.hints??{};
      if(!value.busy||s?.me.active)joining=null;
      // An empty status box stays away: it overlays the table beside the first seat.
      notice.textContent=value.notice;status.hidden=!value.notice;retry.hidden=!value.retry;retry.disabled=value.busy;signIn.hidden=!value.signIn;
      // The sign shows while the table is lost: offline with Återanslut, or reconnecting by itself.
      sign.hidden=!(value.offline||value.reconnecting)||value.stopped===true;again.hidden=!value.offline;
      signText.textContent=value.offline?'Anslutningen till bordet bröts. Bordet visar senaste läget.':'Återansluter till bordet…';
      sign.dataset.state=value.offline?'offline':'reconnecting';
      leave.disabled=!can.leave;leave.hidden=!s?.me.active;next.hidden=s?.phase!=='settled';next.disabled=!can.next;
      for(const [id,[,op]] of Object.entries(labels)){const node=$(document,id);if(!node)continue;node.disabled=!can[op];
        // Redo waits for a main bet and Upprepa for a previous round; the tooltip names the reason.
        if(op==='ready'||op==='repeat')node.title=hints[op]??'';}
      // Redo belongs to a seated player's betting window; outside it the action zone shows the next step instead.
      $(document,'deal-now').hidden=!(s?.phase==='bets'&&s.me.seats.length);
      for(const node of decisions)node.disabled=!can.act.includes(node.dataset.act);
      const activeBox=s?.round?.hands?.[s.round.active]?.box;
      // G6: a leaving player's hands stand on the server (coordinator.mjs); he gets no decision, countdown or insurance.
      const leavingRound=Boolean(s?.phase==='round'&&s.players?.find(p=>p.id===s.me.id)?.leaving===true);
      const ownDecision=!leavingRound&&s?.phase==='round'&&s.round?.phase==='decisions'&&s.me.seats.includes(activeBox);
      const serverNow=value.serverNow??s?.serverNow,opens=s?.plan?.turnAt??0,deadline=s?.actionDeadline;
      timer.hidden=!ownDecision;
      if(ownDecision)timer.textContent=`Ruta ${activeBox+1} · `+(serverNow<opens?`Beslut om ${Math.ceil((opens-serverNow)/1000)} s`
        :Number.isFinite(deadline)?deadline>serverNow?`${Math.ceil((deadline-serverNow)/1000)} s kvar`:'Tiden är slut':'Din tur');
      if($(document,'actions-top'))$(document,'actions-top').hidden=!ownDecision;
      // The insurance question shows from turnAt, when every card of its plan shows (K04 review of #481). At the
      // start of the plan it would tell the player of the dealer's ace before the up card was dealt on screen.
      $(document,'insurance').hidden=!(!leavingRound&&s?.me?.insuranceDue&&s.phase==='round'&&s.round?.phase==='insurance'&&(value.serverNow??s.serverNow)>=(s.plan?.turnAt??0));
      $(document,'banner').hidden=Boolean(ownDecision||!$(document,'insurance').hidden);
      $(document,'ins-yes').disabled=!can.insurance||Boolean(s&&s.me.pausedUntil>(value.serverNow??s.serverNow));$(document,'ins-no').disabled=!can.insurance;
      const limits=$(document,'limits');
      if(!s){$(document,'banner').textContent='Ansluter…';$(document,'balance').textContent='–';$(document,'total-bet').textContent='–';if(limits)limits.textContent='–';dockSeat(null);keepFocusSoon();return;}
      $(document,'balance').textContent=money(s.me.available,s.me.currency)+' demo';
      if(limits)limits.textContent=`${number(s.settings.limits.min)} – ${money(s.settings.limits.max,s.me.currency)} · demo`;
      // K06 O1: the heading names the room's stake profile instead of a fixed "Privé".
      if(profile)profile.textContent=tableProfileName(s.settings);
      // Settled bets stay on screen after wallet changes; an old receipt must not inherit the new currency.
      const betCurrency=s.phase==='settled'?s.me.lastSettlement?.currency:s.me.currency;
      $(document,'total-bet').textContent=money(s.me.seats.reduce((sum,i)=>sum+s.bets[i].main+s.bets[i].pp+s.bets[i].tp,0),betCurrency);
      $(document,'last-win').textContent=s.me.lastSettlement?money(s.me.lastSettlement.returned,s.me.lastSettlement.currency):'–';
      $(document,'banner').textContent=value.notice||(s.me.pausedUntil>(value.serverNow??s.serverNow)?'Pausen är aktiv':leavingRound?LEAVING_TEXT:s.phase==='bets'?(s.me.active?'Välj ruta, lägg insats':'Välj en satsningsruta för att börja'):s.phase==='settled'?'Rundan är avslutad':can.act.length?'Din tur':'Rundan pågår');
      // A narrow phone clamps the status line to two lines (styles.css); its full text stays in the title.
      $(document,'banner').title=$(document,'banner').textContent;
      const selected=bettingSeat(s,value.betSeat);
      picker.replaceChildren(...['Välj ruta',...s.owners.map((owner,i)=>`Ruta ${i+1} · ${['main','pp','tp'].some(field=>s.bets[i][field]>0)?owner===s.me.id?'din':'upptagen':s.phase==='bets'?'ledig':'utan insats'}`)].map((text,i)=>{const option=document.createElement('option');option.textContent=text;option.value=i===0?'':String(i-1);option.disabled=i>0&&!availableBettingSeat(s,i-1);return option;}));
      picker.value=selected===null?'':String(selected);picker.disabled=s.me.active?s.phase!=='bets':!can.join;focus.value=String(seatWindow(s,value.focusSeat).start);
      const key=JSON.stringify([s.me.currency,s.settings.chips]);
      // K6: a viewer without a seat at a full table waits for one (shared-room-waiting.mjs renews the wait). The
      // status line's title follows its final text.
      const banner=$(document,'banner');
      if(!value.notice&&!s.me.seats.length&&s.owners.every((_,i)=>!availableBettingSeat(s,i))&&!(s.me.pausedUntil>(value.serverNow??s.serverNow)))banner.textContent='Väntar på ledig satsningsruta';
      banner.title=banner.textContent;
      if(key!==chipKey){chipKey=key;chipHost.replaceChildren(...s.settings.chips.map(amount=>{const node=button(document,number(amount),()=>actions?.selectChip(amount));node.setAttribute('aria-label',money(amount,s.me.currency));node.title=money(amount,s.me.currency);node.className=`chip c${amount}`;node.dataset.value=String(amount);return node;}));}
      for(const node of chipHost.children){node.disabled=value.busy||!value.connected||value.retry;node.classList.toggle('sel',Number(node.dataset.value)===value.chip);node.setAttribute('aria-pressed',String(Number(node.dataset.value)===value.chip));}
      const chosen=s.phase==='bets'?selected:primarySeat(s,activeBox);
      // Side bets and Lämna act only in the betting window; during a round the seat keeps its circle and main stake,
      // so its controls stay clear of the cards that are dealt above them.
      const betting=s.phase==='bets';
      // The chips and table buttons belong to the betting window, as on the native table (body.in-round).
      scene.dataset.sharedPhase=s.phase;
      // A stake on the felt shows as a chip in the colours of the largest rack chip it holds (styles.css .cN).
      const rack=[...s.settings.chips].sort((a,b)=>b-a),chipOf=amount=>amount>0?rack.find(chip=>chip<=amount)??rack.at(-1)??null:null;
      for(const [i,slot] of slots.entries()){
        const own=s.owners[i]===s.me.id,occupied=Boolean(s.owners[i])&&!availableBettingSeat(s,i),freeBet=claimsByBet(i);
        slot.root.classList.toggle('active',own);slot.root.classList.toggle('occupied',occupied);
        // Selection and a pending join are view state only. The chip amount and
        // ownership always remain those of the last authoritative snapshot.
        const pending=joining===i&&value.busy&&!s.me.active;
        const state=pending?'Väntar':i===chosen?'Vald':own?'Din':occupied?'Upptagen':betting?'Ledig':'Stängd';
        // G7: the chosen box's betting spot places the chip; every other spot, and the place marker, chooses a box.
        const placing=betsHere(i);
        slot.root.classList.toggle('pending',pending);slot.root.classList.toggle('staked',s.bets[i].main>0);slot.root.classList.toggle('placing',placing);
        // Outside the betting window a box without a stake has nothing to choose; its spot leaves the felt (styles.css).
        slot.root.classList.toggle('seat-shared-closed',!betting&&!['main','pp','tp'].some(field=>s.bets[i][field]>0));
        const chip=chipOf(s.bets[i].main);slot.amount.className=chip===null?'seat-shared-amount':`seat-shared-amount c${chip}`;
        // The place marker shows in the betting window only (styles.css), when no card lies on the landing.
        const take=!s.me.active&&betting&&availableBettingSeat(s,i)&&can.join&&!pending;
        slot.placeState.textContent=take?'Ta plats':state;slot.place.hidden=!betting;
        slot.place.setAttribute('aria-label',take?`Ta plats vid satsningsruta ${i+1}`:`Satsningsruta ${i+1}, ${state.toLowerCase()}`);
        slot.place.setAttribute('aria-pressed',String(i===chosen));slot.place.setAttribute('aria-busy',String(pending));
        // Local selection never writes ownership or money, even while a command is pending.
        const choosable=own||availableBettingSeat(s,i)&&(freeBet||can.join);
        slot.place.disabled=!choosable;slot.place.title=take?'Ta plats vid bordet':own?'Din ruta':occupied?'Annan spelares ruta':'Välj rutan och lägg sedan marker i insatsrutan';
        slot.amount.textContent=own||occupied?number(s.bets[i].main):'+';
        slot.state.textContent=placing?'Insats':state;
        const label=placing?`Satsningsruta ${i+1}, huvudinsats, ${money(s.bets[i].main,betCurrency)}`:own?`Välj satsningsruta ${i+1}, din ruta`:occupied?`Satsningsruta ${i+1} upptagen`:betting?`Välj satsningsruta ${i+1}`:`Satsningsruta ${i+1}, ingen insats`;
        slot.join.setAttribute('aria-label',label);slot.join.title=placing?`Lägg ${money(value.chip,s.me.currency)} här`:own||occupied?`Ruta ${i+1} · ${own?'Din insats':'Annans insats'} ${money(s.bets[i].main,betCurrency)}`:betting?'Välj rutan och lägg sedan marker här':'Insatser är stängda för den här rundan.';
        slot.join.setAttribute('aria-description',`${state} · huvudinsats ${money(s.bets[i].main,betCurrency)}`);slot.join.setAttribute('aria-busy',String(pending));
        slot.join.disabled=placing?!can.bet:!choosable;slot.join.setAttribute('aria-disabled',String(!placing&&i===chosen));
        slot.join.setAttribute('aria-pressed',String(i===chosen));
        slot.leaveSeat.hidden=!own||!betting;slot.leaveSeat.style.display=own&&betting?'':'none';slot.leaveSeat.disabled=!can.join;slot.leaveSeat.setAttribute('aria-label',`Släpp satsningsruta ${i+1}`);
        const showBets=own;
        slot.bets.hidden=!showBets;slot.bets.style.display=showBets?'':'none';
        for(const [field,node] of Object.entries(slot.fields)){
          node.hidden=!betting;
          // A side bet opens once its box has a main bet; until then the tooltip says why.
          const closedSide=!(s.bets[i].main>0);
          node.disabled=!can.bet||!own||closedSide;node.title=closedSide?hints.side??'':`Lägg till ${money(value.chip,s.me.currency)}`;
          node.classList.toggle('staked',s.bets[i][field]>0);
          const label=document.createElement('span');label.className='seat-shared-bet-label';label.textContent=({pp:'Par',tp:'21+3'})[field];
          const amount=document.createElement('span');amount.className='seat-shared-bet-value';amount.textContent=number(s.bets[i][field]);node.replaceChildren(label,amount);
          node.setAttribute('aria-label',`Satsningsruta ${i+1}, ${field==='pp'?'par':'21 plus 3'}, ${money(s.bets[i][field],betCurrency)}`);}
      }
      arrange();
      dockHint.hidden=docked===null||s.owners[docked]===s.me.id;
      laidOut={snapshot:s,focusSeat:value.focusSeat,seats:slots.map(slot=>slot.root)};onLayout(reserve?{...laidOut,reserve}:laidOut);
      // The frame's measurement is the one the card overlay's own changes for this snapshot would ask for (remeasure).
      onScreen();if(typeof view?.requestAnimationFrame==='function')remeasure();keepFocusSoon();
    },
    get snapshot(){return model?.snapshot;},
    close(){if(closed)return;closeAsk();closed=true;cleanups.forEach(fn=>fn());actions=null;},
  });
}
