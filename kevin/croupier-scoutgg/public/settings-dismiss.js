// Settings closes like a normal panel (tester feedback 8 Oct): a close button, Escape, a tap outside,
// and a downward swipe on touch screens. Before this the only way out was pressing Settings again.
import { t as txt } from './texter.js';
const panel=document.querySelector('details.audio-settings');
const pop=panel?.querySelector('.settings-popover');
if(panel&&pop){
  const close=()=>{panel.open=false;};
  const btn=document.createElement('button');
  btn.type='button';btn.className='settings-close';btn.setAttribute('aria-label',txt('closeSettings'));btn.textContent='×';
  btn.addEventListener('click',close);
  pop.prepend(btn);
  // SV2-829 (Oleh, desktop): the open panel is a modal - a dimmed backdrop covers the table and the chat column, so
  // nothing behind it is active and the panel reads as one layer, not as a strip the chat column cuts in half. The
  // backdrop lives INSIDE the details, in the panel's own stacking layer right under the popover (scout-ui.css:
  // shown from 821px up, and the chat column and dock drop under the scene while the panel is open). A click on it
  // closes the panel. Removed when the panel closes.
  let backdrop=null;
  const sync=()=>{
    if(panel.open&&!backdrop){backdrop=document.createElement('div');backdrop.className='settings-backdrop';backdrop.setAttribute('aria-hidden','true');backdrop.addEventListener('click',close);panel.append(backdrop);}
    else if(!panel.open&&backdrop){backdrop.remove();backdrop=null;}
  };
  panel.addEventListener('toggle',sync);
  sync();
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&panel.open)close();});
  document.addEventListener('pointerdown',e=>{if(panel.open&&!panel.contains(e.target))close();});
  let y0=null;
  pop.addEventListener('touchstart',e=>{y0=pop.scrollTop<=0?e.touches[0].clientY:null;},{passive:true});
  pop.addEventListener('touchend',e=>{if(y0!==null&&e.changedTouches[0].clientY-y0>60)close();y0=null;},{passive:true});
}
