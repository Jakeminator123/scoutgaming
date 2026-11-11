import {clampLook} from '../../../packages/presentation/compositor/geometry.js';
// Panorering in the game: pointer, touch and keyboard looking for a background's experience.pan (Palma Lounge's
// lounge-photo-scene.tsx camera, dragLook in lounge-view-geometry.ts). Decorative only: the look moves the whole scene
// as one camera (geometry.js sceneShift), never the reference plane or any measured place. A press on a control is never captured, and a press that stays
// under the drag threshold is an ordinary click. With prefers-reduced-motion nothing moves by itself (no easing,
// no recentring, no mouse look), but dragging and the keys still work. Jakob 6 Nov 2026: "mycket mer animatisk, där man
// kan dra och få bakgrunden att släppa tillbaka till standard". The drag grows soft towards the edge, and on release
// the picture keeps the finger's speed and springs back past the centre (Palma Lounge's glide after a flick).
export const PAN_DRAG_THRESHOLD_PX = 8;
export const PAN_KEY_STEP = .3;
const EASE_MS = 140, SETTLED = .002, CLICK_GUARD_MS = 400;
// A period of about 0.7 s with damping ratio 0.5: back in about a second, with a small overshoot. Look per ms.
const SPRING_STIFFNESS = 8e-5, SPRING_DAMPING = .009, SPRING_STEP_MS = 4, MAX_FRAME_MS = 64, MAX_SPEED = .01, FRESH_RELEASE_MS = 120;
// Panorama (Jakob 7 Nov 2026): sideways, a panorama travels many times the look-around a 16:9 picture has (geometry.js
// panoramaExcess), and the look is the unit here. Unchanged, the spring would whip the wide room home in the same second and
// a flick would launch it as many times faster in pixels. So sideways the spring and the release cap run in time stretched
// by the square root of travel over look-around (period ∝ √length, as for a pendulum), at most MAX_STRETCH when there is no
// look-around to compare with (a range of 0): a panorama glides home. The height, a 16:9 picture and a travel without
// lookAround (the video studio) are exactly as before.
const MAX_STRETCH = 3;
const stretchOf = travel => { const ratio = travel.x/Math.max(1e-9, travel.lookAround ?? travel.x); return ratio > 1 ? Math.min(MAX_STRETCH, Math.sqrt(ratio)) : 1; };
// Linear to KNEE, then towards the edge without reaching a hard stop: the drag gets heavier instead of ending.
const KNEE = .7, EDGE = .3;
const softLook = value => {const size = Math.abs(value);return size <= KNEE ? value : Math.sign(value)*(KNEE+EDGE*(1-Math.exp(-(size-KNEE)/EDGE)));};
const rawLook = value => {const size = Math.min(Math.abs(value),1-1e-6);return size <= KNEE ? value : Math.sign(value)*(KNEE-EDGE*Math.log(1-(size-KNEE)/EDGE));};
// Presses that start here belong to the game, chat or Admin controls. #seats itself is not one: it spans the table, and
// a press on the bare felt drags the scene like a press on the room.
export const PAN_CONTROLS = 'button,a[href],input,select,textarea,label,summary,details,[role="button"],[role="slider"],[role="dialog"],[role="menu"],[role="listbox"],'
  + '[contenteditable=""],[contenteditable="true"],[data-no-pan],#hud-top,#hud-bottom,#chat,.seat,.spot,.chip,#player-choices';

/** Look after a drag of `delta` client px from `start`; `travel` is the client px a full look moves the picture. */
export function dragLook(start, delta, travel) {
  return {lookX:clampLook(softLook(rawLook(start.lookX)-delta.x/Math.max(1,travel.x))),lookY:clampLook(softLook(rawLook(start.lookY)-delta.y/Math.max(1,travel.y)))};
}

/** travelPixels(): the client px the background moves at |look| = 1, now; lookAround (optional) the px a 16:9 picture
 * would move sideways, for a panorama's slower spring. active(): whether the pan applies now. */
export function createBackgroundPan(host, pan, {travelPixels, active=()=>true, mouseLook=false, reducedMotion=()=>false,
  now=()=>globalThis.performance?.now?.()??Date.now(), requestFrame=callback=>globalThis.requestAnimationFrame?.(callback),
  cancelFrame=id=>globalThis.cancelAnimationFrame?.(id), setTimer=globalThis.setTimeout, clearTimer=globalThis.clearTimeout, onChange=()=>{}}={}) {
  let x=0,y=0,targetX=0,targetY=0,speedX=0,speedY=0,stretch=1,spring=false,frame=null,last=0,timer=null,gesture=null,guardUntil=0,keys=null,closed=false;
  const touchAction=host.style?.touchAction??'';
  if(host.style)host.style.touchAction='pan-y pinch-zoom';
  if(host.dataset)host.dataset.backgroundPan='on';
  const usable=()=>!closed&&pan.enabled&&active();
  // A clickable background zone is part of the picture: a drag from it pans, a press under the threshold clicks it.
  const control=target=>Boolean(target?.closest?.(PAN_CONTROLS))&&!target.closest('[data-background-zone]');
  function changed(){onChange({lookX:x,lookY:y});}
  function stopFrame(){if(frame!==null)cancelFrame(frame);frame=null;}
  function stopTimer(){if(timer!==null)clearTimer(timer);timer=null;}
  function springStep(elapsed){
    // Stretched time sideways: stiffness over the square, damping over the stretch keep the damping ratio.
    const stiffnessX=SPRING_STIFFNESS/(stretch*stretch),dampingX=SPRING_DAMPING/stretch;
    for(let left=Math.min(elapsed,MAX_FRAME_MS);left>0;left-=SPRING_STEP_MS){
      const dt=Math.min(SPRING_STEP_MS,left);
      speedX+=(-stiffnessX*x-dampingX*speedX)*dt;speedY+=(-SPRING_STIFFNESS*y-SPRING_DAMPING*speedY)*dt;
      x+=speedX*dt;y+=speedY*dt;
    }
    x=clampLook(x);y=clampLook(y);
    if(Math.abs(x)+Math.abs(y)<SETTLED&&Math.abs(speedX)+Math.abs(speedY)<SETTLED/100){x=y=speedX=speedY=0;spring=false;}
    changed();if(spring&&!closed)frame=requestFrame(step);
  }
  function step(){
    frame=null;const time=now(),elapsed=Math.max(0,time-last),k=1-Math.exp(-elapsed/EASE_MS);last=time;
    if(spring){springStep(elapsed);return;}
    x+=(targetX-x)*k;y+=(targetY-y)*k;
    const settled=Math.abs(targetX-x)+Math.abs(targetY-y)<SETTLED;
    if(settled){x=targetX;y=targetY;}
    changed();if(!settled&&!closed)frame=requestFrame(step);
  }
  function aim(nextX,nextY,{immediate=false}={}){
    spring=false;targetX=clampLook(nextX);targetY=clampLook(nextY);
    if(immediate||reducedMotion()){stopFrame();x=targetX;y=targetY;changed();return;}
    if(frame===null&&(x!==targetX||y!==targetY)){last=now();frame=requestFrame(step);}
  }
  function recenterLater(){
    stopTimer();if(!pan.recenterMs||reducedMotion()||closed)return;
    timer=setTimer(()=>{timer=null;if(!gesture&&!closed)aim(0,0);},pan.recenterMs);
  }
  // recenterMs 0 keeps the view where it was left; otherwise a released picture goes home at once, with the finger's speed
  // up to the cap (a panorama's cap is lower by its stretch, so the launch is the same in pixels).
  function springBack(releaseX=0,releaseY=0){
    stopTimer();if(!pan.recenterMs||reducedMotion()||closed)return;
    stretch=stretchOf(travelPixels());const capX=MAX_SPEED/stretch;
    targetX=targetY=0;speedX=Math.max(-capX,Math.min(capX,releaseX));speedY=Math.max(-MAX_SPEED,Math.min(MAX_SPEED,releaseY));spring=true;
    if(frame===null){last=now();frame=requestFrame(step);}
  }
  function down(event){
    // A new press ends the guard: a touch drag fires no click, so the guard must not swallow the next tap.
    guardUntil=0;
    if(!usable())return;
    // Any press is input, also on a control: recentring waits until it is released (up).
    stopTimer();
    if(!event.isPrimary||event.pointerType==='mouse'&&event.button!==0||control(event.target))return;
    // A press catches a picture on its way home.
    if(spring){spring=false;stopFrame();targetX=x;targetY=y;speedX=speedY=0;}
    gesture={id:event.pointerId,clientX:event.clientX,clientY:event.clientY,lookX:targetX,lookY:targetY,dragging:false,speedX:0,speedY:0,at:now()};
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
      const look=dragLook(gesture,delta,travelPixels()),time=now(),dt=Math.max(1,time-gesture.at);
      gesture.speedX=gesture.speedX*.6+.4*(look.lookX-x)/dt;gesture.speedY=gesture.speedY*.6+.4*(look.lookY-y)/dt;gesture.at=time;
      aim(look.lookX,look.lookY,{immediate:true});
      return;
    }
    if(!mouseLook||gesture||event.pointerType!=='mouse'||reducedMotion()||!usable()||control(event.target))return;
    const rect=host.getBoundingClientRect?.();if(!rect?.width||!rect.height)return;
    aim((event.clientX-rect.left)/rect.width*2-1,(event.clientY-rect.top)/rect.height*2-1);
  }
  function up(event){
    let releaseX=0,releaseY=0;
    if(gesture&&event.pointerId===gesture.id){
      const dragged=gesture.dragging;
      // A finger that stopped before it let go has no speed left to give.
      if(dragged&&now()-gesture.at<FRESH_RELEASE_MS){releaseX=gesture.speedX;releaseY=gesture.speedY;}
      gesture=null;
      if(dragged){
        delete host.dataset?.backgroundPanning;guardUntil=now()+CLICK_GUARD_MS;
        try{host.releasePointerCapture?.(event.pointerId);}catch{/* Already released. */}
      }
    }
    // Released, after a drag, a tap or a press on a control: an off-centre view goes home.
    if(!gesture&&usable()&&(x||y||targetX||targetY))springBack(releaseX,releaseY);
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
    /** Whether the look is on its way by itself: easing to an aim or springing home. When it arrives it is set exactly to
     * its aim (home: 0, 0) and this turns false. */
    moving:()=>frame!==null,
    /** The focusable element for the arrow keys (the composed canvas); null releases it. */
    keyboard(target){
      if(target===keys||closed)return;releaseKeys();if(!target)return;keys=target;
      keys.setAttribute?.('tabindex','0');keys.setAttribute?.('aria-keyshortcuts','ArrowLeft ArrowRight Home');
      keys.setAttribute?.('aria-label','Bakgrund. Vänster- och högerpil panorerar, Home centrerar.');keys.addEventListener?.('keydown',key);
    },
    /** Straight back to the centre, for example when another background is chosen. */
    reset(){stopTimer();stopFrame();gesture=null;spring=false;delete host.dataset?.backgroundPanning;x=y=targetX=targetY=speedX=speedY=0;changed();},
    close(){
      if(closed)return;closed=true;spring=false;stopTimer();stopFrame();releaseKeys();
      for(const [name,listener] of listeners)host.removeEventListener(name,listener);host.removeEventListener('click',click,true);
      if(host.style)host.style.touchAction=touchAction;
      if(host.dataset){delete host.dataset.backgroundPan;delete host.dataset.backgroundPanning;}
    },
  };
}
