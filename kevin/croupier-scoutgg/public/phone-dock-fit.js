// Phones: the side panel (chat, roster, Demo information) grows up from the bottom and used to cover
// the chips and the Deal/Undo/Repeat buttons while open (tester feedback #6). Its top now stops below
// the game controls; below the balance row too when there is room. The panel scrolls inside itself.
const side=document.querySelector('aside.side');
const controls=document.querySelector('#gameControls');
const wallet=document.querySelector('.table-wallet');
const phone=matchMedia('(max-width: 820px)');
// Only write when something changes: classList.add() re-sets the attribute even when the class is
// already there, which would re-trigger the class observer below forever.
function apply(max){const on=max!=='';if(side.style.maxHeight!==max)side.style.maxHeight=max;if(side.classList.contains('dock-fit')!==on)side.classList.toggle('dock-fit',on);}
function bottomOf(el){if(!el||el.hidden||!el.offsetParent)return 0;return el.getBoundingClientRect().bottom;}
function fit(){
  if(!side)return;
  if(!phone.matches){apply('');return;}
  const ctl=bottomOf(controls),wal=bottomOf(wallet);
  // SV2-785: the closed panel (its button grid) never covers the balance row; it scrolls inside the room below it.
  // The open chat is a sheet over the table (style.css), so the old fallback to the controls' edge is not needed.
  const top=wal?wal:ctl;
  if(!top){apply('');return;}
  apply(`${Math.max(56,Math.floor(innerHeight-top-8))}px`);   // SV2-785: 56 = one button row; 120 covered the balance row on a 360 x 740 phone
}
// SV2-830: the game panel (game-design.css) grows with its content but never over the boxes on the felt: --dock-max is
// the room between the lowest box (its name included) and the panel's bottom. When the content needs more than that
// room the panel goes data-tight (lower rows, one button row); it leaves that only when the room has 8 px to spare
// over what it needed, so it cannot flip back and forth.
const dock=document.querySelector('.game-dock');
let tightNeed=0;
function fitDock(){
  if(!dock)return;
  if(!phone.matches||document.documentElement.classList.contains('desk')){dock.style.removeProperty('--dock-max');delete dock.dataset.tight;return;}
  const boxes=[...document.querySelectorAll('.table-box')].map(g=>g.getBoundingClientRect()).filter(r=>r.height);
  if(!boxes.length)return;
  const room=Math.max(0,Math.floor(dock.getBoundingClientRect().bottom-Math.max(...boxes.map(r=>r.bottom))-4));
  if(dock.style.getPropertyValue('--dock-max')!==`${room}px`)dock.style.setProperty('--dock-max',`${room}px`);
  const gc=dock.querySelector("#gameControls");
  // SV2-830 retest: a settled round is not capped under the boxes (game-design.css), so it says nothing about the room
  // the betting phase needs; the tight state is left as it is until the phase changes.
  if(gc?.dataset.phase==='settled')return;
  const need=dock.offsetHeight+(gc?Math.max(0,gc.scrollHeight-gc.clientHeight):0);
  const tight='tight' in dock.dataset;
  if(!tight&&need>room+1){tightNeed=need;dock.dataset.tight='';}
  else if(tight&&room>=tightNeed+8){delete dock.dataset.tight;}
}
if(side&&controls){
  const ro=new ResizeObserver(fit);ro.observe(controls);if(wallet)ro.observe(wallet);ro.observe(side);
  new MutationObserver(fit).observe(side,{attributes:true,attributeFilter:['class']});
  new MutationObserver(fit).observe(controls,{attributes:true,attributeFilter:['hidden']});
  addEventListener('resize',fit);phone.addEventListener?.('change',fit);fit();
}
if(dock){
  const run=()=>requestAnimationFrame(fitDock);
  new ResizeObserver(run).observe(dock);if(controls)new ResizeObserver(run).observe(controls);
  const boxes=document.querySelector('.table-boxes');if(boxes)new MutationObserver(run).observe(boxes,{childList:true,subtree:true,attributes:true,attributeFilter:['transform']});
  if(controls)new MutationObserver(run).observe(controls,{attributes:true,attributeFilter:['data-phase']});
  addEventListener('resize',run);phone.addEventListener?.('change',run);run();
}
