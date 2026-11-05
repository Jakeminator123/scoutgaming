import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {normalizeBackgroundAnimationProfile} from '../../../packages/presentation/contracts/background-animation-profile.mjs';
import {BACKGROUND_PAN_DEFAULTS} from '../../../packages/presentation/contracts/background-pan.mjs';
import {layerAssetPath} from '../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {defaultCompositionSettings} from '../../../packages/presentation/contracts/composition-settings.mjs';
import {createBackgroundExperience} from '../../../packages/presentation/runtime/background-experience.mjs';
import {mountBackgroundZones} from '../../../packages/presentation/runtime/background-zones.mjs';
import {PAN_DRAG_THRESHOLD_PX} from '../../../packages/presentation/runtime/background-pan.mjs';
import {createLayerComposition} from '../../../packages/presentation/runtime/presentation-composition.mjs';
import {stageGeometry,tableRect,backgroundRect} from '../../../packages/presentation/compositor/geometry.js';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const source={assetVersion:id(9),sha256:'a'.repeat(64),width:1920,height:1080};
const effect=(effectId,zoneId,kind,mode,initialOn=true)=>({id:effectId,zoneId,kind,enabled:true,intensity:.1,cycleSeconds:10,color:'#ffd8a1',clip:null,trigger:{mode,initialOn}});
// Palma Lounge's lamp (switched on and off) and chair (played once), plus a running light and an automatic one that are no zones.
function experienceFixture({pan=null}={}){
  const profile=normalizeBackgroundAnimationProfile({schemaVersion:3,source,quality:{target:'high'},playback:{enabled:true},
    zones:[{id:'lamp',label:'Lampan',rect:[.2,.1,.2,.3],description:''},{id:'chair',label:'Stolen',rect:[.6,.5,.2,.4],description:''},
      {id:'glow',label:'Fönstret',rect:[0,0,.1,.1],description:''},{id:'clock',label:'Klockan',rect:[.9,0,.1,.1],description:''}],
    effects:[effect('lamp','lamp','light-glow','toggle',false),effect('chair','chair','light-variation','once'),effect('glow','glow','light-glow','loop'),
      {...effect('clock','clock','light-glow','schedule'),trigger:{mode:'schedule',initialOn:false,schedule:{intervalSeconds:60,jitterPercent:0,chancePercent:100}}}],
    experience:{timeline:{durationSeconds:120,start:0,autoplay:false,loop:false},audio:[],...(pan?{pan}:{})}});
  const asset={schemaVersion:1,id:id(1),role:'background',label:'Boden',sha256:source.sha256,size:128,contentType:'image/webp',width:1920,height:1080};asset.pathname=layerAssetPath(asset);
  const sourceManifest={schemaVersion:1,standard:{id:'scoutgaming-media-v3',revision:1},kind:'background',assetVersion:source.assetVersion,sha256:source.sha256,size:128,contentType:'image/webp',width:1920,height:1080,binding:{sceneCanvas:{width:1920,height:1080}}};
  return {asset,experience:{schemaVersion:1,versionId:id(3),backgroundId:asset.id,sourceManifest,profile,media:[]}};
}
// A DOM stand-in with real listener bookkeeping: buttons click, pointers press, styles and attributes are kept.
function dom(){
  const created=[];
  const element=tag=>{const listeners=new Map(),node={tagName:tag.toUpperCase(),dataset:{},style:{setProperty(){}},attributes:{},hidden:false,children:[],
    width:0,height:0,complete:true,naturalWidth:1920,naturalHeight:1080,
    setAttribute(name,value){this.attributes[name]=String(value);},removeAttribute(name){delete this.attributes[name];},remove(){this.removed=true;},
    addEventListener(name,listener){listeners.set(name,[...(listeners.get(name)??[]),listener]);},removeEventListener(name,listener){listeners.set(name,(listeners.get(name)??[]).filter(row=>row!==listener));},
    dispatch(name,values={}){const event={type:name,target:node,clientX:0,clientY:0,pointerId:1,isPrimary:true,pointerType:'touch',button:0,
      preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;},...values};for(const listener of listeners.get(name)??[])listener(event);return event;},
    // A zone is a button with data-background-zone; other nodes match nothing.
    closest(selector){return node.dataset.backgroundZone&&selector.split(',').some(part=>['button','[data-background-zone]'].includes(part.trim()))?node:null;},
    getContext:()=>({save(){},restore(){},setTransform(){},clearRect(){},drawImage(){},beginPath(){},rect(){},clip(){},fillRect(){},translate(){},scale(){},arc(){},fill(){},
      moveTo(){},lineTo(){},closePath(){},createRadialGradient:()=>({addColorStop(){}})}),
    append(child){this.children.push(child);}};created.push(node);return node;};
  const document={hidden:false,createElement:element,addEventListener(){},removeEventListener(){},documentElement:{dataset:{}},defaultView:{matchMedia:()=>({matches:false}),performance:{now:()=>0}}};
  return {document,element,created};
}
const zoneButtons=nodes=>nodes.filter(node=>node.dataset.backgroundZone);

test('a toggle zone switches its effect through triggerEffect, a once zone starts one run, other triggers have no zone',()=>{
  const {experience,asset}=experienceFixture(),d=dom(),host=d.element('div');let time=0;
  const player=createBackgroundExperience(d.document,experience,[{...asset,src:'/x/'+asset.id}],{now:()=>time});player.setRunning(true);
  assert.deepEqual(player.zones().map(zone=>[zone.effectId,zone.label,zone.mode,zone.on]),[['lamp','Lampan','toggle',false],['chair','Stolen','once',false]]);
  const triggered=[],zones=mountBackgroundZones(d.document,host,player,{onTrigger:id=>triggered.push(id)}),place=rect=>rect.map(n=>n*1000);
  zones.update(true,place);
  const [lamp,chair]=zoneButtons(host.children);
  assert.equal(lamp.attributes['aria-label'],'Lampan');assert.equal(lamp.attributes['aria-pressed'],'false');assert.equal(lamp.type,'button');
  assert.equal(chair.attributes['aria-label'],'Prova: Stolen');assert.equal(chair.attributes['aria-pressed'],undefined);
  assert.deepEqual([lamp.style.left,lamp.style.top,lamp.style.width,lamp.style.height],['200px','100px','200px','300px'],'the zone rect in the background');
  lamp.dispatch('click');zones.update(true,place);
  assert.equal(player.snapshot().effects.lamp.on,true);assert.equal(lamp.attributes['aria-pressed'],'true');
  lamp.dispatch('click');zones.update(true,place);assert.equal(player.snapshot().effects.lamp.on,false,'and off again');
  chair.dispatch('click');const run=player.snapshot().effects.chair;
  assert.equal(run.sequence,1);assert.ok(run.untilMs>player.snapshot().elapsed,'one run of the effect');
  chair.dispatch('click');assert.equal(player.snapshot().effects.chair.sequence,1,'a running once is not restarted');
  assert.deepEqual(triggered,['lamp','lamp','chair']);
  // A keyboard click (Enter or Space on the focused button) has no press and works too.
  lamp.dispatch('click',{detail:0});assert.equal(player.snapshot().effects.lamp.on,true);
  zones.update(false,place);assert.ok(zoneButtons(host.children).every(node=>node.hidden),'hidden when the experience is not shown');
  zones.update(true,rect=>rect[0]>.5?null:place(rect));assert.equal(lamp.hidden,false);assert.equal(chair.hidden,true,'a zone outside the picture is hidden');
  zones.close();assert.ok(zoneButtons(host.children).every(node=>node.removed));
  player.close();
});

test('a press that travels the drag threshold is a drag, not a click; a short press clicks, also with reduced motion',()=>{
  const {experience,asset}=experienceFixture(),d=dom(),host=d.element('div');
  const player=createBackgroundExperience(d.document,experience,[{...asset,src:'/x/'+asset.id}],{now:()=>0});player.setRunning(true);
  const zones=mountBackgroundZones(d.document,host,player);zones.update(true,rect=>rect.map(n=>n*1000));
  const [lamp]=zoneButtons(host.children);
  lamp.dispatch('pointerdown',{clientX:300,clientY:200});lamp.dispatch('click',{clientX:300+PAN_DRAG_THRESHOLD_PX,clientY:200});
  assert.equal(player.snapshot().effects.lamp,undefined,'the drag did not switch the lamp');
  lamp.dispatch('pointerdown',{clientX:300,clientY:200});lamp.dispatch('click',{clientX:303,clientY:202});
  assert.equal(player.snapshot().effects.lamp.on,true,'a tap within the threshold clicks');
  // Reduced motion pauses dust and clips, never the player's click.
  player.paint({el:{},width:1920,height:1080},16,{active:true,reducedMotion:true});
  const [,chair]=zoneButtons(host.children);chair.dispatch('pointerdown',{clientX:10,clientY:10});chair.dispatch('click',{clientX:10,clientY:10});
  assert.equal(player.snapshot().effects.chair.sequence,1,'clicked with reduced motion');
  zones.close();player.close();
});

test('in the game the zones follow the panned background, never move the reference plane, and a drag from a zone pans instead of clicking',async()=>{
  const pan={...BACKGROUND_PAN_DEFAULTS},{experience,asset}=experienceFixture({pan}),d=dom(),host=d.element('div');
  Object.assign(host,{clientWidth:1920,clientHeight:1080,getBoundingClientRect:()=>({left:0,top:0,width:1920,height:1080}),setPointerCapture(){},releasePointerCapture(){}});
  const listeners=new Map();host.addEventListener=(name,listener,capture)=>listeners.set(name+(capture?':capture':''),[...(listeners.get(name+(capture?':capture':''))??[]),listener]);
  host.removeEventListener=(name,listener,capture)=>listeners.set(name+(capture?':capture':''),(listeners.get(name+(capture?':capture':''))??[]).filter(row=>row!==listener));
  const fire=(name,values,capture=false)=>{const event={pointerId:1,isPrimary:true,pointerType:'touch',button:0,clientX:0,clientY:0,preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;},...values};
    for(const listener of listeners.get(name+(capture?':capture':''))??[])listener(event);return event;};
  const document={...d.document,querySelector:()=>host};
  const strip=({pathname,schemaVersion,...row})=>({...row,src:'/api/presentation/layers/demo/'+row.id});
  const descriptor={schemaVersion:1,background:{enabled:true,mode:'image',default:asset.id,allowed:[asset.id]},table:{enabled:false,default:null,allowed:[]},
    dealer:{enabled:true,compatibility:'per-clip'},settings:defaultCompositionSettings(),backgroundExperience:experience,assets:[strip(asset)]};
  const renders=[];
  class SharedCompositor{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}tableGeometry(scene,image){return tableRect(scene,image,this.geometry(scene));}render(scene){renders.push(scene);}dispose(){}release(){}}
  const c=createLayerComposition(document,descriptor,{loadRuntime:async()=>({Compositor:SharedCompositor})});
  try{
    await c.prepareClip({mode:'green-screen',threshold:.23,softness:.15,despill:0},undefined,{kind:'idle'});c.renderFrame({videoWidth:1920,videoHeight:1080});
    const lamp=zoneButtons(host.children).find(node=>node.dataset.backgroundZone==='lamp'),plane=JSON.stringify(c.referencePlane());
    const expected=look=>{const [x,y,w,h]=backgroundRect(renders.at(-1),{width:1920,height:1080},[1920,1080],{pan,...look});return [x+.2*w,y+.1*h];};
    const at=()=>[parseFloat(lamp.style.left),parseFloat(lamp.style.top)];
    assert.equal(lamp.hidden,false);
    expected({lookX:0,lookY:0}).forEach((value,index)=>assert.ok(Math.abs(at()[index]-value)<.01,'zoomed at the centre'));
    // A drag that starts on the zone pans the picture; the zone moves with it and the drag's click is swallowed.
    fire('pointerdown',{clientX:900,clientY:300,target:lamp});lamp.dispatch('pointerdown',{clientX:900,clientY:300});
    fire('pointermove',{clientX:847.2,clientY:300,target:lamp});fire('pointerup',{clientX:847.2,clientY:300,target:lamp});
    c.renderFrame({videoWidth:1920,videoHeight:1080});
    expected({lookX:.5,lookY:0}).forEach((value,index)=>assert.ok(Math.abs(at()[index]-value)<.01,`follows the pan: ${at()} vs ${value}`));
    assert.ok(fire('click',{},true).defaultPrevented,'the click that ends the drag never reaches the zone');
    lamp.dispatch('click',{clientX:847.2,clientY:300});assert.equal(JSON.stringify(c.referencePlane()),plane,'cards and seats stay put');
    assert.notEqual(lamp.attributes['aria-pressed'],'true','the drag did not switch the lamp');
    lamp.dispatch('pointerdown',{clientX:500,clientY:300});lamp.dispatch('click',{clientX:500,clientY:300});c.renderFrame({videoWidth:1920,videoHeight:1080});
    assert.equal(lamp.attributes['aria-pressed'],'true','a tap switches it');
    c.setBackgroundExperienceEnabled(false);assert.equal(lamp.hidden,true,'paused effects have no zones');
    c.setBackgroundExperienceEnabled(true);assert.equal(lamp.hidden,false);
  }finally{c.close();}
  assert.ok(zoneButtons(host.children).every(node=>node.removed),'closing removes the zones');
});

test('a zone lies under the dealer and the table graphic: a click where their pixels cover the background is not the zone\'s',async()=>{
  const {experience,asset}=experienceFixture(),d=dom(),host=d.element('div');
  Object.assign(host,{clientWidth:1920,clientHeight:1080,getBoundingClientRect:()=>({left:0,top:0,width:1920,height:1080})});
  // The last pixel drawn into a canvas is the one read back: the dealer frame is green screen except a skin patch at
  // x 500–600, y < 400 (frame px), and the table graphic is opaque.
  let sampled=null;
  const context={save(){},restore(){},setTransform(){},clearRect(){},beginPath(){},rect(){},clip(){},fillRect(){},translate(){},scale(){},arc(){},fill(){},moveTo(){},lineTo(){},closePath(){},
    createRadialGradient:()=>({addColorStop(){}}),drawImage(source,x,y){sampled={source,x,y};},
    getImageData:()=>({data:sampled.source.tagName==='IMG'?[20,40,30,255]:sampled.x>=500&&sampled.x<600&&sampled.y<400?[200,120,90,255]:[0,255,0,255]})};
  const document={...d.document,querySelector:()=>host,createElement:tag=>{const node=d.element(tag);if(tag==='canvas')node.getContext=()=>context;return node;}};
  const table={schemaVersion:1,id:id(2),role:'table',label:'Bordet',sha256:'b'.repeat(64),size:128,contentType:'image/png',width:1920,height:1080};table.pathname=layerAssetPath(table);
  const strip=({pathname,schemaVersion,...row})=>({...row,src:'/api/presentation/layers/demo/'+row.id});
  const descriptor={schemaVersion:1,background:{enabled:true,mode:'image',default:asset.id,allowed:[asset.id]},table:{enabled:true,default:table.id,allowed:[table.id]},
    dealer:{enabled:true,compatibility:'per-clip'},settings:defaultCompositionSettings(),backgroundExperience:experience,assets:[strip(asset),strip(table)]};
  class SharedCompositor{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}tableGeometry(scene,image){return tableRect(scene,image,this.geometry(scene));}render(){}dispose(){}release(){}}
  const c=createLayerComposition(document,descriptor,{loadRuntime:async()=>({Compositor:SharedCompositor})});
  try{
    await c.prepareClip({mode:'green-screen',threshold:.23,softness:.15,despill:0},undefined,{kind:'idle'});c.renderFrame({videoWidth:1920,videoHeight:1080});
    const zone=name=>zoneButtons(host.children).find(node=>node.dataset.backgroundZone===name),press=(node,x,y)=>{node.dispatch('pointerdown',{clientX:x,clientY:y});node.dispatch('click',{clientX:x,clientY:y});};
    const lamp=zone('lamp');
    // The default table graphic sits at x 656–1264, y 43–385 and overlaps the lamp zone (x 384–768, y 108–432).
    press(lamp,700,200);assert.equal(sampled.source.tagName,'IMG');c.renderFrame({videoWidth:1920,videoHeight:1080});
    assert.equal(lamp.attributes['aria-pressed'],'false','the table graphic is in front of the lamp zone');
    press(lamp,550,250);c.renderFrame({videoWidth:1920,videoHeight:1080});assert.equal(lamp.attributes['aria-pressed'],'false','her pixels are in front of the lamp zone');
    press(lamp,450,250);c.renderFrame({videoWidth:1920,videoHeight:1080});assert.equal(lamp.attributes['aria-pressed'],'true','beside her the background shows and the lamp switches');
    lamp.dispatch('click',{detail:0});c.renderFrame({videoWidth:1920,videoHeight:1080});assert.equal(lamp.attributes['aria-pressed'],'false','the keyboard always reaches the zone');
  }finally{c.close();}
});

test("the game's overlay wins over a zone: zones sit under the table and every control layer",async()=>{
  const css=await readFile(new URL('../../../services/game/public/styles.css',import.meta.url),'utf8');
  const z=selector=>Number(new RegExp(`(?:^|\\n)${selector.replace(/[.#]/g,'\\$&')}\\s*\\{[^}]*z-index:\\s*(\\d+)`).exec(css)?.[1]);
  const zone=z('.background-zone'),film=z('.presentation-composed-film');
  assert.ok(zone>film,'above the film it is drawn on');
  for(const overlay of ['#table2d','#hud-top'])assert.ok(zone<z(overlay),`under ${overlay}`);
});
