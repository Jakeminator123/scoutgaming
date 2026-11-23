// The side panel (players, chat, info) can be closed completely and reopened from a small button
// (tester feedback: many players have no interest in chat). The choice is remembered per browser.
// SV2-885: the buttons' words come from texter.js (Stäng chatten / Chatt och bord on lang=sv).
import { t as txt } from './texter.js';
const app=document.querySelector('.app'),head=document.querySelector('.side-head');
if(app&&head){
  const KEY='croupier-panel-closed';
  const hide=document.createElement('button');hide.type='button';hide.id='hidePanel';hide.className='ghost panel-hide';hide.title=txt('closeChat');hide.textContent=txt('closeChat');   // a bare × read as nothing (Emil)
  const show=document.createElement('button');show.type='button';show.id='showPanel';show.className='panel-show';show.textContent=txt('chatAndTable');show.hidden=true;
  head.append(hide);app.append(show);
  const set=closed=>{app.classList.toggle('panel-closed',closed);show.hidden=!closed;try{localStorage.setItem(KEY,closed?'1':'0');}catch{}dispatchEvent(new Event('resize'));};
  hide.addEventListener('click',()=>{set(true);show.focus();});
  show.addEventListener('click',()=>{set(false);hide.focus();});
  let saved=false;try{saved=localStorage.getItem(KEY)==='1';}catch{}
  if(saved)set(true);
}
