import {clampLook} from '../../../packages/presentation/compositor/geometry.js';
// Panorering in the game: pointer, touch and keyboard looking for a background's experience.pan (Palma Lounge's
// lounge-photo-scene.tsx camera, dragLook in lounge-view-geometry.ts). Decorative only: the look moves the background,
// never the reference plane, table, cards or seats. A press on a control is never captured, and a press that stays
// under the drag threshold is an ordinary click. With prefers-reduced-motion nothing moves by itself (no easing,
// no recentring, no mouse look), but dragging and the keys still work.
export const PAN_DRAG_THRESHOLD_PX = 8;
export const PAN_KEY_STEP = .3;
const EASE_MS = 140, SETTLED = .002, CLICK_GUARD_MS = 400;
// Presses that start here belong to the game, chat or Admin controls.
export const PAN_CONTROLS = 'button,a[href],input,select,textarea,label,summary,details,[role="button"],[role="slider"],[role="dialog"],[role="menu"],[role="listbox"],'
  + '[contenteditable=""],[contenteditable="true"],[data-no-pan],#hud-top,#hud-bottom,#chat,#seats,.seat,.spot,.chip,#player-choices';

/** Look after a drag of `delta` client px from `start`; `travel` is the client px a full look moves the picture. */
export function dragLook(start, delta, travel) {
  return {lookX:clampLook(start.lookX-delta.x/Math.max(1,travel.x)),lookY:clampLook(start.lookY-delta.y/Math.max(1,travel.y))};
}

/** travelPixels(): the client px the background moves at |look| = 1, now. active(): whether the pan applies now. */
export function createBackgroundPan(host, pan, {travelPixels, active=()=>true, mouseLook=false, reducedMotion=()=>false,
  now=()=>globalThis.performance?.now?.()??Date.now(), requestFrame=callback=>globalThis.requestAnimationFrame?.(callback),
  cancelFrame=id=>globalThis.cancelAnimationFrame?.(id), setTimer=globalThis.setTimeout, clearTimer=globalThis.clearTimeout, onChange=()=>{}}={}) {
  let x=0,y=0,targetX=0,targetY=0,frame=null,last=0,timer=null,gesture=null,guardUntil=0,keys=null,closed=false;
  const touchAction=host.style?.touchAction??'';
  if(host.style)host.style.touchAction='pan-y pinch-zoom';
  if(host.dataset)host.dataset.backgroundPan='on';
  const usable=()=>!closed&&pan.enabled&&active();
  // A clickable background zone is part of the picture: a drag from it pans, a press under the threshold clicks it.
  const control=target=>Boolean(target?.closest?.(PAN_CONTROLS))&&!target.closest('[data-background-zone]');
  function changed(){onChange({lookX:x,lookY:y});}
  function stopFrame(){if(frame!==null)cancelFrame(frame);frame=null;}
  function stopTimer(){if(timer!==null)clearTimer(timer);timer=null;}
  function step(){
    frame=null;const time=now(),k=1-Math.exp(-Math.max(0,time-last)/EASE_MS);last=time;
    x+=(targetX-x)*k;y+=(targetY-y)*k;
    const settled=Math.abs(targetX-x)+Math.abs(targetY-y)<SETTLED;
    if(settled){x=targetX;y=targetY;}
    changed();if(!settled&&!closed)frame=requestFrame(step);
  }
  function aim(nextX,nextY,{immediate=false}={}){
    targetX=clampLook(nextX);targetY=clampLook(nextY);
    if(immediate||reducedMotion()){stopFrame();x=targetX;y=targetY;changed();return;}
    if(frame===null&&(x!==targetX||y!==targetY)){last=now();frame=requestFrame(step);}
  }
  function recenterLater(){
    stopTimer();if(!pan.recenterMs||reducedMotion()||closed)return;
    timer=setTimer(()=>{timer=null;if(!gesture&&!closed)aim(0,0);},pan.recenterMs);
  }
  function down(event){
    // A new press ends the guard: a touch drag fires no click, so the guard must not swallow the next tap.
    guardUntil=0;
    if(!usable())return;
    // Any press is input, also on a control: recentring waits until it is released (up).
    stopTimer();
    if(!event.isPrimary||event.pointerType==='mouse'&&event.button!==0||control(event.target))return;
    gesture={id:event.pointerId,clientX:event.clientX,clientY:event.clientY,lookX:targetX,lookY:targetY,dragging:false};
  }
  function move(event){
    if(gesture&&event.pointerId===gesture.id){
      const delta={x:event.clientX-gesture.clientX,y:event.clientY-gesture.clientY};
      if(!gesture.dragging){
        if(Math.hypot(delta.x,delta.y)<PAN_DRAG_THRESHOLD_PX)return;
        if(!usable()){gesture=null;return;}
        gesture.dragging=true;if(host.dataset)host.dataset.backgroundPanning='true';
        try{host.setPointerCapture?.(event.pointerId);}catch{/* The pointer may already be gone. */}
      }
      const look=dragLook(gesture,delta,travelPixels());aim(look.lookX,look.lookY,{immediate:true});
      return;
    }
    if(!mouseLook||gesture||event.pointerType!=='mouse'||reducedMotion()||!usable()||control(event.target))return;
    const rect=host.getBoundingClientRect?.();if(!rect?.width||!rect.height)return;
    aim((event.clientX-rect.left)/rect.width*2-1,(event.clientY-rect.top)/rect.height*2-1);
  }
  function up(event){
    if(gesture&&event.pointerId===gesture.id){
      const dragged=gesture.dragging;gesture=null;
      if(dragged){
        delete host.dataset?.backgroundPanning;guardUntil=now()+CLICK_GUARD_MS;
        try{host.releasePointerCapture?.(event.pointerId);}catch{/* Already released. */}
      }
    }
    // Released, after a drag, a tap or a press on a control: an off-centre view recentres after recenterMs.
    if(!gesture&&usable()&&(targetX||targetY))recenterLater();
  }
  // The one click that ends a drag is not a click on whatever lies under the finger.
  function click(event){if(guardUntil&&now()<=guardUntil){guardUntil=0;event.preventDefault?.();event.stopPropagation?.();}else guardUntil=0;}
  function leave(event){if(mouseLook&&!gesture&&event.pointerType==='mouse'&&!reducedMotion())aim(0,0);}
  function key(event){
    if(!usable()||event.target!==keys)return;
    if(event.key==='Home'){event.preventDefault?.();stopTimer();aim(0,0);return;}
    const delta={ArrowLeft:-PAN_KEY_STEP,ArrowRight:PAN_KEY_STEP}[event.key];if(delta===undefined)return;
    event.preventDefault?.();aim(targetX+delta,targetY);recenterLater();
  }
  const listeners=[['pointerdown',down],['pointermove',move],['pointerup',up],['pointercancel',up],['lostpointercapture',up],['pointerleave',leave]];
  for(const [name,listener] of listeners)host.addEventListener(name,listener);
  host.addEventListener('click',click,true);
  function releaseKeys(){
    if(!keys)return;keys.removeEventListener?.('keydown',key);
    for(const name of ['tabindex','aria-label','aria-keyshortcuts'])keys.removeAttribute?.(name);keys=null;
  }
  return {
    view:()=>({lookX:x,lookY:y}),
    /** The focusable element for the arrow keys (the composed canvas); null releases it. */
    keyboard(target){
      if(target===keys||closed)return;releaseKeys();if(!target)return;keys=target;
      keys.setAttribute?.('tabindex','0');keys.setAttribute?.('aria-keyshortcuts','ArrowLeft ArrowRight Home');
      keys.setAttribute?.('aria-label','Bakgrund. Vänster- och högerpil panorerar, Home centrerar.');keys.addEventListener?.('keydown',key);
    },
    /** Straight back to the centre, for example when another background is chosen. */
    reset(){stopTimer();stopFrame();gesture=null;delete host.dataset?.backgroundPanning;x=y=targetX=targetY=0;changed();},
    close(){
      if(closed)return;closed=true;stopTimer();stopFrame();releaseKeys();
      for(const [name,listener] of listeners)host.removeEventListener(name,listener);host.removeEventListener('click',click,true);
      if(host.style)host.style.touchAction=touchAction;
      if(host.dataset){delete host.dataset.backgroundPan;delete host.dataset.backgroundPanning;}
    },
  };
}
