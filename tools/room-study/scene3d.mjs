import * as T from './vendor/three.module.js';
import {GroundedSkybox} from './vendor/GroundedSkybox.js';
import {createTable,createGround} from './furniture.mjs';
const $=id=>document.getElementById(id),host=$('scene'),canvas=$('world');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let renderer,world,camera,table,sky,environment,pmrem,light,ambient,shadow;
let angle=0,targetAngle=0,yaw=0,targetYaw=0,pitch=0,time=0,last=0,frame=0,lastPaint=0,paused=reduced.matches;
let dirty=true,drag=null,loadRevision=0,selectedWidth=0,texture,mode='photo';
const stats={1024:{file:'panorama-1024.avif',height:512,bytes:75906},2048:{file:'panorama-2048.avif',height:1024,bytes:306672},4096:{file:'panorama-4096.avif',height:2048,bytes:1032861}};
function notice(text){$('load-error').textContent=text;$('load-error').hidden=!text;}
function autoWidth(){const c=navigator.connection;return c?.saveData||['slow-2g','2g','3g'].includes(c?.effectiveType)||(navigator.deviceMemory??8)<=2?1024:host.clientWidth*devicePixelRatio>1000?4096:2048;}
async function loadPanorama(){
  const choice=$('quality').value==='auto'?autoWidth():Number($('quality').value),width=Math.min(choice,renderer.capabilities.maxTextureSize>=4096?4096:2048);
  const revision=++loadRevision,meta=stats[width];
  if(selectedWidth===width){showQuality(width);return;}
  $('quality-badge').textContent='Laddar panorama…';
  try{
    const next=await new T.TextureLoader().loadAsync('./assets/'+meta.file);if(revision!==loadRevision){next.dispose();return;}
    next.colorSpace=T.SRGBColorSpace;next.mapping=T.EquirectangularReflectionMapping;
    const nextEnvironment=pmrem.fromEquirectangular(next);
    if(sky){world.remove(sky);sky.geometry.dispose();sky.material.dispose();}
    // The photographed floor becomes a flat surface at y=0, shared with the table feet.
    // Projection height is an artistic scale, not a measured capture-camera height.
    sky=new GroundedSkybox(next,8,60,96);sky.position.y=8;world.add(sky);
    texture?.dispose();environment?.dispose();texture=next;environment=nextEnvironment;world.environment=environment.texture;
    selectedWidth=width;showQuality(width);
    notice('');dirty=true;wake();
  }catch{if(revision!==loadRevision)return;if(width>1024){$('quality').value='1024';await loadPanorama();}else{notice('Panoramat kunde inte läsas. Modellen kan ändå visas på neutral bakgrund.');}}
}
function showQuality(width){const meta=stats[width];$('quality-badge').textContent=`${width} × ${meta.height} · 360°`;
  $('file-size').textContent=(meta.bytes/1000000).toLocaleString('sv-SE',{maximumFractionDigits:2})+' MB';
  $('memory-size').textContent=(width*meta.height*4/1048576).toFixed(0)+' MiB';
  $('transfer-time').textContent=`Panorama, cirka ${(meta.bytes*8/1e7).toFixed(2)} s vid 10 Mbit/s. Material och kod tillkommer.`;
  $('quality-reason').textContent=`${$('quality').value==='auto'?'Automatiskt':'Manuellt'}: ${width} px runt hela 360°. 90° av bilden innehåller cirka ${width/4} källpixlar.`;
}
function setSeat(seat){targetAngle=(seat-4)*22*Math.PI/180;targetYaw=0;$('curve').value=0;for(const button of document.querySelectorAll('[data-seat]'))button.setAttribute('aria-pressed',String(Number(button.dataset.seat)===seat));$('scene-hint').textContent=`Plats ${seat} · dra för att flytta kameran`;inputs();}
function setCamera(){const radius=2.9;camera.position.set(Math.sin(angle)*radius,1.48,Math.cos(angle)*radius+.08);camera.lookAt(0,.55,.05);camera.rotateY(-yaw);camera.rotateX(pitch);}
function resize(){if(!renderer)return;const w=host.clientWidth,h=host.clientHeight;renderer.setPixelRatio(Math.min(devicePixelRatio,1.5,2200/w));renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();$('render-size').textContent=`Render: ${canvas.width} × ${canvas.height}`;dirty=true;wake();}
function animate(now){
  frame=0;if(document.hidden||!renderer)return;const dt=last?Math.min((now-last)/1000,.1):0;last=now;if(!paused)time+=dt;
  const moving=Math.abs(targetAngle-angle)+Math.abs(targetYaw-yaw)>.0001;
  angle+=(targetAngle-angle)*(reduced.matches?1:Math.min(1,dt*7));yaw+=(targetYaw-yaw)*(reduced.matches?1:Math.min(1,dt*7));
  const weather=!paused&&$('cloud-auto').checked;
  if(dirty||moving||weather&&now-lastPaint>32){
    dirty=false;lastPaint=now;setCamera();
    const cloud=$('cloud-auto').checked?Math.max(Number($('cloud').value)/100,Math.pow(Math.max(0,Math.sin(time*.17)),2)*.9):Number($('cloud').value)/100;
    const sun=1-cloud*.88;light.intensity=2.7*sun;light.color.set(cloud>.5?0xe0e8f0:0xffe7c6);
    ambient.intensity=.85+cloud*.1;world.environmentIntensity=1.1-cloud*.25;
    if(sky)sky.material.color.setRGB(1-cloud*.24,1-cloud*.21,1-cloud*.15);
    shadow.opacity=$('light-sync').checked?.16+.24*sun:0;
    light.castShadow=$('light-sync').checked;renderer.render(world,camera);
    const label=Math.round(sun*100)+' %';$('sun-value').textContent=label;$('sun-readout').textContent=label;$('light-state').textContent=cloud>.45?'Molnskugga · gemensamt ljus':'Solljus · gemensamt ljus';
  }
  if(moving||weather)frame=requestAnimationFrame(animate);
}
function wake(){if(!frame&&!document.hidden&&renderer){last=0;frame=requestAnimationFrame(animate);}}
function inputs(){targetYaw=Number($('curve').value)*Math.PI/180;$('curve-out').textContent=$('curve').value+'°';$('cloud-out').textContent=$('cloud').value+' %';dirty=true;wake();}
function pauseUi(){$('pause').textContent=paused?'Starta molnen':'Pausa molnen';$('pause').setAttribute('aria-pressed',String(paused));dirty=true;wake();}
for(const id of ['curve','cloud','cloud-auto','light-sync'])$(id).addEventListener('input',()=>{if(id==='cloud')$('cloud-auto').checked=false;inputs();});
$('quality').addEventListener('change',loadPanorama);
$('source').addEventListener('change',()=>{mode=$('source').value;table?.setView(mode);dirty=true;wake();});
$('table').addEventListener('change',()=>{table?.setFinish($('table').value);dirty=true;wake();});
for(const button of document.querySelectorAll('[data-seat]'))button.addEventListener('click',()=>setSeat(Number(button.dataset.seat)));
$('pause').addEventListener('click',()=>{paused=!paused;pauseUi();});
$('reset-view').addEventListener('click',()=>setSeat(4));
$('reset').addEventListener('click',()=>{setSeat(4);$('source').value='photo';table.setView('photo');$('cloud').value=0;$('cloud-auto').checked=true;$('light-sync').checked=true;$('table').value='walnut';table.setFinish('walnut');paused=reduced.matches;time=0;inputs();pauseUi();});
$('fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await host.requestFullscreen();}catch{notice('Helskärm är inte tillgängligt här.');}});
host.addEventListener('pointerdown',event=>{if(event.target.closest('button'))return;drag={x:event.clientX,startAngle:targetAngle,startYaw:targetYaw};host.setPointerCapture(event.pointerId);});
host.addEventListener('pointermove',event=>{if(!drag)return;const delta=(event.clientX-drag.x)/host.clientWidth;if($('drag-mode').value==='look'){targetYaw=Math.max(-1,Math.min(1,drag.startYaw-delta*1.7));$('curve').value=Math.round(targetYaw*180/Math.PI);$('curve-out').textContent=$('curve').value+'°';}else{targetAngle=Math.max(-1.32,Math.min(1.32,drag.startAngle-delta*2.1));for(const b of document.querySelectorAll('[data-seat]'))b.setAttribute('aria-pressed','false');$('scene-hint').textContent='Fri position · rummet står stilla';}dirty=true;wake();});
for(const name of ['pointerup','pointercancel','lostpointercapture'])host.addEventListener(name,()=>{drag=null;});
host.addEventListener('keydown',event=>{if(event.target!==host)return;if(event.key==='Home')setSeat(4);else if(['ArrowLeft','ArrowRight'].includes(event.key)){targetAngle=Math.max(-1.32,Math.min(1.32,targetAngle+(event.key==='ArrowRight'?.08:-.08)));}else return;event.preventDefault();dirty=true;wake();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(frame);frame=0;last=0;}else{dirty=true;wake();}});
reduced.addEventListener('change',event=>{if(event.matches){paused=true;pauseUi();}});
navigator.connection?.addEventListener('change',()=>{if($('quality').value==='auto')loadPanorama();});
canvas.addEventListener('webglcontextlost',()=>{cancelAnimationFrame(frame);frame=0;notice('Grafiken stoppades av webbläsaren. Ladda om för att starta om.');});
try{
  renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'low-power'});renderer.setClearColor(0x39443a);renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
  world=new T.Scene();camera=new T.PerspectiveCamera(48,1,.05,120);pmrem=new T.PMREMGenerator(renderer);
  ambient=new T.HemisphereLight(0xd9e6ec,0x49533b,.5);world.add(ambient);
  light=new T.DirectionalLight(0xffe7c6,2.7);light.position.set(-3.5,7,3.5);light.target.position.set(0,0,0);light.castShadow=true;light.shadow.mapSize.set(2048,2048);Object.assign(light.shadow.camera,{left:-4,right:4,top:4,bottom:-4,near:.1,far:20});light.shadow.normalBias=.015;light.shadow.bias=-.0001;world.add(light,light.target);
  shadow=new T.ShadowMaterial({opacity:.55,depthWrite:false});const floor=new T.Mesh(new T.PlaneGeometry(200,200),shadow);floor.rotation.x=-Math.PI/2;floor.position.y=.002;floor.receiveShadow=true;floor.renderOrder=2;world.add(floor);
  resize();new ResizeObserver(resize).observe(host);
  const [result,ground]=await Promise.all([createTable(new T.TextureLoader(),renderer),createGround(new T.TextureLoader(),renderer),loadPanorama()]);table=result;world.add(table.group,ground);
  $('source-credit').textContent='Fotopanorama: Andreas Mischok / Poly Haven · trä, läder och tyg: CC0-fotomaterial · Three.js r180.';
  $('motion-note').textContent='Bord och skog står stilla. Bara kamerans position eller riktning ändras. Harprovet är borttaget.';
  setSeat(4);pauseUi();inputs();
}catch(error){notice('3D-provet kunde inte starta i den här webbläsaren. Kontrollera WebGL 2 och ladda om.');console.error(error);}
