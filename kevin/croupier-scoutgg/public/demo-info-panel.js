// Demo information opens inside the side panel, in place of the chat log, instead of a new tab
// (tester feedback 8 Oct). The link keeps working as a plain page when scripts do not run.
// SV2-885: Swedish tables (?lang=sv) show the Swedish page, demo-information.sv.html; the panel's own words come from texter.js.
import { t as txt, LANG } from './texter.js';
const link=document.querySelector('a[href="/demo-information.html"]');
const log=document.querySelector('#log');
// SV2-836 (Oleh, desktop): the panel takes the chat's place, so the chat's input bar (nickname / message / Send)
// goes with the log - it sat under the panel on the desktop table, where no stylesheet hid it.
const compose=document.querySelector('#form');
if(link&&log){
  if(LANG==='sv')link.setAttribute('href','/demo-information.sv.html');
  const panel=document.createElement('section');
  panel.id='demoInfo';panel.className='demo-info';panel.hidden=true;panel.setAttribute('aria-label',txt('demoInformation'));
  const close=document.createElement('button');
  close.type='button';close.className='ghost demo-info-close';close.textContent=txt('backToChat');
  const body=document.createElement('div');body.className='demo-info-body';
  panel.append(close,body);log.before(panel);
  link.setAttribute('role','button');link.setAttribute('aria-expanded','false');link.setAttribute('aria-controls','demoInfo');
  let loaded=false;
  const show=async open=>{
    if(open&&!loaded){
      try{
        const html=await (await fetch(link.getAttribute('href'))).text();
        const main=new DOMParser().parseFromString(html,'text/html').querySelector('main');
        if(!main)throw new Error('no content');
        main.querySelectorAll('a[href="/"]').forEach(x=>x.remove());   // the page's own 'back' link has no job here
        body.replaceChildren(...main.childNodes);loaded=true;
      }catch{location.href=link.href;return;}   // fall back to the page itself
    }
    panel.hidden=!open;log.hidden=open;if(compose)compose.hidden=open;link.setAttribute('aria-expanded',String(open));
    if(open)close.focus({preventScroll:true});
    try{document.dispatchEvent(new CustomEvent('demoinfo',{detail:{open}}));}catch{}   // SV2-838: app.js relights Table chat / the chat icon
  };
  // SV2-838: Table chat and the header's chat icon switch back to the chat (app.js asks, the panel closes itself)
  document.addEventListener('demoinfo:close',()=>{if(!panel.hidden)show(false);});
  // SV2-769: one side panel at a time. Opening Table settings closes Demo information, and the reverse.
  const settings=document.querySelector('details.audio-settings');
  settings?.addEventListener('toggle',()=>{if(settings.open&&!panel.hidden)show(false);});
  link.addEventListener('click',e=>{e.preventDefault();if(panel.hidden&&settings?.open)settings.open=false;show(panel.hidden);});
  close.addEventListener('click',()=>{show(false);link.focus();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden)show(false);});
}
