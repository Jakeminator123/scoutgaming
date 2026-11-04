import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import React from 'react';
import {jsxRequire} from '../test/fixtures/jsx-require.mjs';
import {createBackgroundPlayback} from '../../../packages/presentation/runtime/background-playback.mjs';
import {defaultBackgroundRule,defaultLayerRule} from '../../../packages/presentation/contracts/background-playback-policy.mjs';
import {defaultCompositionSettings} from '../../../packages/presentation/contracts/composition-settings.mjs';

const require=createRequire(import.meta.url),{transformSync}=require('next/dist/build/swc');
const source=new URL('./composition-preview.tsx',import.meta.url);
const {code}=transformSync(readFileSync(source,'utf8'),{filename:fileURLToPath(source),
  jsc:{parser:{syntax:'typescript',tsx:true},transform:{react:{runtime:'automatic'}}},module:{type:'commonjs'}});
function nodes(tree,predicate){if(Array.isArray(tree))return tree.flatMap(node=>nodes(node,predicate));if(!tree||typeof tree!=='object')return [];return [...(predicate(tree)?[tree]:[]),...nodes(tree.props?.children,predicate)];}
const text=tree=>Array.isArray(tree)?tree.map(text).join(''):tree&&typeof tree==='object'?text(tree.props?.children):String(tree??'');
const id='00000000-0000-4000-8000-000000000002',tableId='00000000-0000-4000-8000-000000000003';

// Render the actual transpiled component, including dependency-sensitive effect
// cleanup. The browser boundary supplies controllable media promises and time;
// the real background scheduler retains its rolling budget and cancellation.
// `reducedMotion` stubs matchMedia, `hidden` starts with a hidden tab and `refuse` makes the browser refuse play().
function fixture(t,{table=false,extra={},reducedMotion,hidden=false,refuse=false}={}){
  const browser={refuse};
  let time=0,serial=0,cursor=0,dirty=true,mounted=true,tree,props,renderedBackground=null,renderedTable=null;
  const slots=[],pending=new Map(),timers=new Map(),frames=new Map(),videos=[],renderers=[],players=[],draws=[];
  const schedule=(fn,ms)=>{const token=++serial;timers.set(token,{fn,at:time+ms});return token;};
  const cancel=token=>timers.delete(token);
  class Video extends EventTarget {
    tagName='VIDEO';src='';videoWidth=1920;videoHeight=1080;readyState=2;currentTime=0;duration=2;paused=true;deferred=null;playCalls=0;
    get currentSrc(){return this.src;}
    load(){if(this.src)queueMicrotask(()=>this.dispatchEvent(new Event('loadeddata')));}
    play(){this.playCalls++;if(browser.refuse)return Promise.reject(Object.assign(Error('play() refused'),{name:'NotAllowedError'}));this.paused=false;if(this.deferred){const value=this.deferred;this.deferred=null;return value.promise;}return Promise.resolve();}
    pause(){this.paused=true;}
    removeAttribute(name){if(name==='src')this.src='';}
    holdNextPlay(){let resolve;const promise=new Promise(done=>{resolve=done;});this.deferred={promise};return resolve;}
  }
  class ImageElement extends EventTarget {
    tagName='IMG';naturalWidth=1920;naturalHeight=1080;value='';
    set src(value){this.value=value;if(value)queueMicrotask(()=>this.dispatchEvent(new Event('load')));}
    get src(){return this.value;}
    removeAttribute(name){if(name==='src')this.value='';}
  }
  class Canvas {width=0;height=0;getContext(){return {};}}
  const document=new EventTarget();document.hidden=hidden;
  document.createElement=tag=>{if(tag==='video'){const video=new Video();videos.push(video);return video;}if(tag==='canvas')return new Canvas();throw Error('Unexpected DOM '+tag);};
  class Compositor {
    released=[];disposed=false;
    constructor(){renderers.push(this);}
    render(_scene,_actor,assets){renderedBackground=assets.get('background')?.el??null;renderedTable=assets.get('table')?.el??null;}
    release(video){this.released.push(video);}
    dispose(){this.disposed=true;}
  }
  const changed=(left,right)=>!left||!right||left.length!==right.length||left.some((value,index)=>!Object.is(value,right[index]));
  const hooks={...React,
    useRef(initial){const n=cursor++;return slots[n]??={current:initial};},
    useState(initial){const n=cursor++;if(!slots[n])slots[n]={value:typeof initial==='function'?initial():initial};return[slots[n].value,value=>{if(!mounted)return;const next=typeof value==='function'?value(slots[n].value):value;if(!Object.is(next,slots[n].value)){slots[n].value=next;dirty=true;}}];},
    useMemo(fn,deps){const n=cursor++;if(!slots[n]||changed(slots[n].deps,deps))slots[n]={deps,value:fn()};return slots[n].value;},
    useEffect(fn,deps){const n=cursor++;if(!slots[n]||changed(slots[n].deps,deps))pending.set(n,{fn,deps});},
  };
  const overrides={react:hooks,'../lib/lab-url.mjs':{labUrl:path=>path},
    '../../../packages/presentation/contracts/dealer-framing.mjs':{drawDealerFrame(_context,source,width,height,framing,_green,fit=null,frame=0){draws.push({source,width,height,framing,fit,frame});}},
    '../../../packages/presentation/runtime/background-playback.mjs':{createBackgroundPlayback(policy,options){
      const player=createBackgroundPlayback(policy,{...options,now:()=>time,setTimeout:schedule,clearTimeout:cancel});
      const observed={starts:0,closes:0,role:options.role??'background'};players.push(observed);
      return {...player,start(){observed.starts++;player.start();},close(){observed.closes++;player.close();}};
    }},'/preview/compositor.js':{Compositor},
  };
  const module={exports:{}};
  vm.runInNewContext(code,{module,exports:module.exports,console,structuredClone,URL,AbortController,
    document,Image:ImageElement,HTMLVideoElement:Video,HTMLCanvasElement:Canvas,queueMicrotask,performance:{now:()=>time},
    ...(reducedMotion===undefined?{}:{matchMedia:query=>({media:query,matches:reducedMotion&&query==='(prefers-reduced-motion: reduce)'})}),
    setTimeout:schedule,clearTimeout:cancel,requestAnimationFrame:fn=>{const token=++serial;frames.set(token,fn);return token;},cancelAnimationFrame:token=>frames.delete(token),
    require:name=>name==='./background-experience-controls'?jsxRequire(source,overrides)('./background-experience-controls.tsx'):Object.hasOwn(overrides,name)?overrides[name]:require(name)});
  const {CompositionPreview}=module.exports;
  props={dealer:{url:'/dealer.mp4',label:'Dealer',contentType:'video/mp4'},
    background:{url:'/base.png',label:'Base',contentType:'image/png'},table:null,
    settings:defaultCompositionSettings(),layout:'desktop',show:{dealer:true,background:true,table:false},
    backgroundPlayback:{schemaVersion:1,rules:[defaultBackgroundRule(id,'celebrate')]},
    backgroundAssets:[{id,url:'/event.mp4',label:'Celebration',contentType:'video/mp4'}],
    ...(table?{table:{url:'/table.png',label:'Table',contentType:'image/png'},show:{dealer:true,background:true,table:true},
      tablePlayback:{schemaVersion:1,rules:[defaultLayerRule(tableId,'flower',{role:'table'})]},
      tableAssets:[{id:tableId,url:'/flower.mp4',label:'Flower',contentType:'video/mp4'}]}:{}),...extra};
  let canvasKey,stage;
  function render(){
    if(!mounted)return;cursor=0;dirty=false;tree=CompositionPreview(props);
    const canvas=nodes(tree,node=>node.type==='canvas')[0];
    if(!stage||canvas.key!==canvasKey){stage=new Canvas();canvasKey=canvas.key;}canvas.props.ref.current=stage;
    const effects=[...pending.entries()];pending.clear();
    for(const [n]of effects)slots[n]?.cleanup?.();
    for(const [n,{fn,deps}]of effects)slots[n]={deps,cleanup:fn()};
  }
  async function flush(){
    for(let n=0;n<12;n++){if(dirty)render();await Promise.resolve();}
    if(dirty)render();
  }
  function button(label){const value=nodes(tree,node=>node.type==='button'&&text(node)===label)[0];assert.ok(value,label);return value;}
  function frame(){const callbacks=[...frames.values()];frames.clear();callbacks.forEach(fn=>fn(time));}
  function advance(ms){const end=time+ms;let loops=0;for(;;){const next=[...timers.entries()].filter(([,row])=>row.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;assert.ok(++loops<100,'timer spin');time=next[1].at;timers.delete(next[0]);next[1].fn();}time=end;}
  function unmount(){if(!mounted)return;mounted=false;for(const slot of slots)slot?.cleanup?.();pending.clear();}
  t.after(unmount);
  return {async ready(){await flush();assert.equal(button('Spela').props.disabled,false);assert.equal(players.length,table?2:1);},
    click(label){const value=button(label);assert.equal(Boolean(value.props.disabled),false);value.props.onClick();},
    async update(patch){props={...props,...patch};dirty=true;await flush();},flush,frame,advance,unmount,
    allowPlay(){browser.refuse=false;},alerts(){return nodes(tree,node=>node.props?.role==='alert').map(text);},
    hide(){document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));},
    show(){document.hidden=false;document.dispatchEvent(new Event('visibilitychange'));},
    get dealer(){return videos.find(video=>video.src==='/dealer.mp4');},get eventVideos(){return videos.filter(video=>video.playCalls&&video!==this.dealer);},
    videos,players,renderers,draws,button,get tree(){return tree;},get now(){return time;},get roles(){return players.map(player=>player.role);},get background(){return renderedBackground;},get table(){return renderedTable;},get pendingTimers(){return timers.size;},get pendingFrames(){return frames.size;}};
}

test('keystone draws once, reframes without reload and switches to video and back without stale playback',async t=>{
  const h=fixture(t);await h.ready();
  const initialVideo=h.dealer;
  const still={url:'/vila.png',label:'VILA',contentType:'image/png'};
  await h.update({dealer:still});h.frame();
  const image=h.draws.at(-1).source;
  assert.equal(image.src,still.url);assert.equal(image.tagName,'IMG');
  assert.equal(initialVideo.src,'');assert.equal(initialVideo.paused,true);
  assert.equal(h.button('Spela två gånger').props.disabled,true);
  const count=h.draws.length;h.frame();assert.equal(h.draws.length,count,'unchanged still is cached');
  const framing={scale:1.4,x:.1,y:-.2};
  await h.update({framing});h.frame();
  assert.equal(h.draws.at(-1).source,image);assert.deepEqual(h.draws.at(-1).framing,framing);
  await h.update({dealer:{url:'/dealer.mp4',label:'Spin',contentType:'video/mp4'}});h.frame();
  const video=h.dealer;assert.notEqual(video,initialVideo);assert.equal(h.draws.at(-1).source,video);
  assert.equal(h.button('Spela två gånger').props.disabled,false);
  const release=video.holdNextPlay();h.click('Spela');
  await h.update({dealer:still});release();await h.flush();h.frame();
  assert.equal(video.paused,true);assert.equal(video.src,'');
  assert.equal(h.draws.at(-1).source.tagName,'IMG');assert.equal(h.draws.at(-1).source.src,still.url);
  assert.equal(h.button('Spela').props.disabled,true);assert.equal(h.pendingTimers,0);
});

test('a saved klippassning reaches the frame draw with the frame on screen, and leaves when the clip has none',async t=>{
  const h=fixture(t);await h.ready();h.frame();
  const fit={schemaVersion:1,plane:{width:1080,height:1920,fps:24},lead:1,cuts:[1],fits:[[0.9681,17,14],[0.9893,5.7,8]]};
  assert.equal(h.draws.at(-1).fit,null,'no fit: drawn as before');
  await h.update({dealerFit:fit});h.frame();
  assert.deepEqual(h.draws.at(-1).fit,fit);assert.equal(h.draws.at(-1).frame,0);
  h.dealer.currentTime=12/24;h.frame();
  assert.deepEqual(h.draws.at(-1).fit,fit);assert.equal(h.draws.at(-1).frame,12,'the segment follows the frame on screen');
  const count=h.draws.length;h.frame();assert.equal(h.draws.length,count,'an unchanged frame is cached');
  await h.update({dealerFit:null});h.frame();
  assert.equal(h.draws.at(-1).fit,null);
});

test('hidden preview stays paused when an earlier dealer play promise resolves',async t=>{
  const h=fixture(t);await h.ready();const dealer=h.dealer,release=dealer.holdNextPlay();
  h.click('Spela');h.hide();release();await h.flush();h.show();h.advance(60000);await h.flush();
  assert.equal(h.players[0].starts,0);assert.equal(dealer.paused,true);assert.equal(h.videos.length,1);
  assert.ok(h.button('Spela'));assert.equal(h.pendingTimers,0);
});

test('explicit pause cancels a pending repeat-play attempt and does not restart automation',async t=>{
  const h=fixture(t);await h.ready();h.click('Spela');await h.flush();assert.equal(h.players[0].starts,1);
  const release=h.dealer.holdNextPlay();h.click('Spela två gånger');h.click('Pausa');release();await h.flush();
  h.advance(60000);await h.flush();assert.equal(h.players[0].starts,1);assert.equal(h.dealer.paused,true);
  assert.equal(h.videos.length,1);assert.ok(h.button('Spela'));assert.equal(h.pendingTimers,0);
});

test('unmount cancels media, animation and timers before a delayed play settles',async t=>{
  const h=fixture(t);await h.ready();const dealer=h.dealer,release=dealer.holdNextPlay();h.click('Spela');h.unmount();
  release();await h.flush();h.advance(60000);
  assert.equal(h.players[0].starts,0);assert.equal(h.players[0].closes,1);assert.equal(dealer.paused,true);assert.equal(dealer.src,'');
  assert.equal(h.renderers[0].disposed,true);assert.equal(h.pendingTimers,0);assert.equal(h.pendingFrames,0);
});

test('two manual background plays restore a still base and release each event without resetting dealer or budget',async t=>{
  const h=fixture(t);await h.ready();h.frame();const base=h.background,dealer=h.dealer;assert.equal(base.src,'/base.png');
  for(const request of [1,2]){
    if(request===2)h.advance(25000);
    await h.update({previewBackgroundRuleId:'celebrate',previewBackgroundRequest:request});h.frame();
    const video=h.background;assert.notEqual(video,base);assert.equal(video.src,'/event.mp4');assert.equal(video.muted,true);assert.equal(video.loop,false);
    video.dispatchEvent(new Event('ended'));await h.flush();h.frame();
    assert.equal(h.background,base);assert.equal(video.paused,true);assert.equal(video.src,'');assert.ok(h.renderers[0].released.includes(video));
  }
  assert.equal(dealer.playCalls,0);assert.equal(h.players.length,1);
  const before=h.videos.length;
  await h.update({settings:{...defaultCompositionSettings(),tableFront:true},previewBackgroundRequest:3});
  assert.equal(h.videos.length,before,'placement change and third immediate request cannot reset cooldown');
  assert.equal(h.players.length,1);assert.equal(h.pendingTimers,0);
});

for(const role of ['background','table'])test(`manual ${role} preview waits for a simultaneous material reload and runs once`,async t=>{
  const h=fixture(t,{table:true});await h.ready();
  const table=role==='table',rule=table?'flower':'celebrate',clip=table?'/flower.mp4':'/event.mp4';
  const request=table?{previewTableRuleId:rule,previewTableRequest:1}:{previewBackgroundRuleId:rule,previewBackgroundRequest:1};
  await h.update({[role]:{url:'/alternative.png',label:'Alternative',contentType:'image/png'}});
  await h.update({[role]:{url:table?'/table.png':'/base.png',label:'Base',contentType:'image/png'},...request});h.frame();
  assert.equal(h[role].src,clip,'first click plays after the selected base is ready');
  const video=h[role];video.dispatchEvent(new Event('ended'));await h.flush();h.frame();
  assert.equal(h[role].src,table?'/table.png':'/base.png');
  const plays=h.videos.reduce((count,video)=>count+video.playCalls,0);
  await h.update({settings:{...defaultCompositionSettings(),tableFront:true}});
  await h.update({dealer:{url:'/another-dealer.mp4',label:'Another dealer',contentType:'video/mp4'}});h.frame();
  assert.equal(h.videos.reduce((count,video)=>count+video.playCalls,0),plays,'old request is not replayed after another source reload');
});

test('a table clip swaps only the table layer and returns to the base table while the background channel keeps its own budget',async t=>{
  const h=fixture(t,{table:true});await h.ready();h.frame();
  const baseTable=h.table,baseBackground=h.background,dealer=h.dealer;assert.equal(baseTable.src,'/table.png');assert.equal(baseBackground.src,'/base.png');
  assert.deepEqual(h.roles,['background','table'],'one scheduler per layer, each bound to its role');
  await h.update({previewTableRuleId:'flower',previewTableRequest:1});h.frame();
  const clip=h.table;assert.notEqual(clip,baseTable);assert.equal(clip.src,'/flower.mp4');assert.equal(clip.muted,true);assert.equal(clip.loop,false);
  assert.equal(h.background,baseBackground,'background untouched while the table clip plays');
  assert.match(text(h.tree),/Bordsklipp: Flower/);
  clip.dispatchEvent(new Event('ended'));await h.flush();h.frame();
  assert.equal(h.table,baseTable);assert.equal(clip.paused,true);assert.equal(clip.src,'');assert.ok(h.renderers[0].released.includes(clip));
  assert.match(text(h.tree),/Grundbordet visas\./);
  // The background preview still runs independently with its own scheduler.
  await h.update({previewBackgroundRuleId:'celebrate',previewBackgroundRequest:1});h.frame();
  assert.equal(h.background.src,'/event.mp4');assert.equal(h.table,baseTable);
  // Timer automation: the table rule is due roughly every 195 s ± 74 s once playback runs.
  h.click('Spela');await h.flush();assert.equal(h.players[1].starts,1);
  // Step the clock so the clip's loadeddata microtask can run before its 10 s deadline passes.
  const started=h.now;for(let step=0;step<60&&h.table===baseTable;step++){h.advance(5000);await h.flush();h.frame();}
  assert.equal(h.table.src,'/flower.mp4','the table clip started by its timer');
  const elapsed=h.now-started;assert.ok(elapsed>=195000-74000&&elapsed<=195000+74000+5000,`started after ${elapsed} ms, inside 195 s ± 74 s`);
  assert.equal(dealer.playCalls,1);assert.equal(h.players.length,2);
});

test('without autoplay the dealer waits for Spela, plays with sound and stops after its plays',async t=>{
  const h=fixture(t);await h.ready();
  const dealer=h.dealer;assert.equal(dealer.playCalls,0,'nothing starts by itself');
  assert.equal(dealer.loop,false);assert.equal(dealer.muted,false);
  h.click('Spela');await h.flush();assert.equal(dealer.playCalls,1);
  dealer.dispatchEvent(new Event('ended'));await h.flush();
  assert.equal(dealer.paused,true,'the dealer clip stops after one play');assert.ok(h.button('Spela'));
});

test('autoplay with loopDealer starts the muted dealer and background on load and keeps the dealer looping',async t=>{
  const h=fixture(t,{extra:{autoplay:true,loopDealer:true,minimal:true}});await h.flush();
  const dealer=h.dealer;
  assert.equal(dealer.loop,true,'the dealer idle loops');assert.equal(dealer.muted,true,'autoplay is muted so the browser allows it');
  assert.equal(dealer.playCalls,1,'started once when ready, without a click');assert.equal(dealer.paused,false);
  assert.equal(h.players[0].starts,1,'background automation starts with the channels');
  assert.ok(h.button('Pausa'),'the viewer can still pause');
  h.click('Pausa');await h.flush();assert.equal(dealer.paused,true);
  await h.update({settings:{...defaultCompositionSettings(),tableFront:true}});
  assert.equal(dealer.playCalls,1,'a placement change does not restart a paused preview');
});

const autoplay={autoplay:true,loopDealer:true,minimal:true};
test('autoplay waits while the viewer prefers reduced motion; Spela still starts the preview',async t=>{
  const h=fixture(t,{extra:autoplay,reducedMotion:true});await h.flush();
  const dealer=h.dealer;assert.equal(dealer.playCalls,0,'nothing moves by itself');assert.equal(h.players[0].starts,0);
  h.hide();h.show();await h.flush();assert.equal(dealer.playCalls,0,'showing the tab does not start it either');
  h.click('Spela');await h.flush();assert.equal(dealer.playCalls,1);assert.equal(dealer.paused,false);assert.ok(h.button('Pausa'));
});

test('autoplay waits for a hidden tab, resumes when shown and stays paused after the viewer paused',async t=>{
  const h=fixture(t,{extra:autoplay,reducedMotion:false,hidden:true});await h.flush();
  const dealer=h.dealer;assert.equal(dealer.playCalls,0,'a hidden tab does not start playback');
  h.show();await h.flush();assert.equal(dealer.playCalls,1,'starts when the tab is shown');assert.equal(dealer.paused,false);
  h.hide();await h.flush();assert.equal(dealer.paused,true,'hiding pauses');
  h.show();await h.flush();assert.equal(dealer.playCalls,2,'and showing resumes');assert.equal(dealer.paused,false);assert.ok(h.button('Pausa'));
  h.click('Pausa');await h.flush();h.hide();h.show();await h.flush();
  assert.equal(dealer.playCalls,2,'a viewer pause is kept');assert.equal(dealer.paused,true);assert.ok(h.button('Spela'));
  h.click('Spela');await h.flush();h.hide();h.show();await h.flush();assert.equal(dealer.playCalls,4,'after Spela it resumes again');
});

test('a refused autoplay returns quietly to Spela without an alert',async t=>{
  const h=fixture(t,{extra:autoplay,refuse:true});await h.flush();
  const dealer=h.dealer;assert.equal(dealer.playCalls,1,'autoplay was tried once');assert.equal(dealer.paused,true);
  assert.deepEqual(h.alerts(),[],'no alert for a refused autoplay');assert.ok(h.button('Spela'));
  h.hide();h.show();await h.flush();assert.equal(dealer.playCalls,1,'not retried on its own');
  h.click('Spela');await h.flush();assert.deepEqual(h.alerts(),['Videorna kunde inte starta. Försök igen.'],'a refused click is still said');
  h.allowPlay();h.click('Spela');await h.flush();assert.equal(dealer.paused,false);assert.deepEqual(h.alerts(),[]);
});
