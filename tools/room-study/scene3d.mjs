import * as T from './vendor/three.module.js';
import {GroundedSkybox} from './vendor/GroundedSkybox.js';
import {createTable,createGround} from './furniture.mjs';
import {createShade,createLeaves} from './atmosphere.mjs';
const $=id=>document.getElementById(id),host=$('scene'),canvas=$('world');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let renderer,world,camera,table,sky,environment,pmrem,light,ambient,shadow,leaves;
const shade=createShade(),pointers=new Map(),clamp=T.MathUtils.clamp;
const dayColor=new T.Color(0xffe7c6),eveningColor=new T.Color(0xffa055),cloudColor=new T.Color(0xbac9df);
let angle=0,targetAngle=0,yaw=0,targetYaw=0,pitch=0,targetPitch=0,zoom=100,targetZoom=100,time=0,last=0,frame=0,lastPaint=0,paused=reduced.matches,sunsetPlaying=false;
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
    sky=new GroundedSkybox(next,8,60,96);sky.position.y=8;shade.apply(sky.material);world.add(sky);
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
function setSeat(seat){targetAngle=(seat-4)*22*Math.PI/180;targetYaw=0;$('curve').value=0;for(const button of document.querySelectorAll('[data-seat]'))button.setAttribute('aria-pressed',String(Number(button.dataset.seat)===seat));$('scene-hint').textContent=`Plats ${seat} · dra upp/ned · skrolla för zoom`;inputs();}
function resetView(){$('pitch').value=0;$('zoom').value=100;setSeat(4);}
function freeSeat(){for(const b of document.querySelectorAll('[data-seat]'))b.setAttribute('aria-pressed','false');$('scene-hint').textContent='Fri position · dra upp/ned · skrolla för zoom';}
function setCamera(){const radius=2.9;camera.position.set(Math.sin(angle)*radius,1.48,Math.cos(angle)*radius+.08);camera.lookAt(0,.55,.05);camera.rotateY(-yaw);camera.rotateX(pitch);camera.fov=2*Math.atan(Math.tan(24*Math.PI/180)*100/zoom)*180/Math.PI;camera.updateProjectionMatrix();}
function resize(){if(!renderer)return;const w=host.clientWidth,h=host.clientHeight;renderer.setPixelRatio(Math.min(devicePixelRatio,1.5,2200/w));renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();$('render-size').textContent=`Render: ${canvas.width} × ${canvas.height}`;dirty=true;wake();}
function animate(now){
  frame=0;if(document.hidden||!renderer)return;const dt=last?Math.min((now-last)/1000,.1):0;last=now;if(!paused)time+=dt;
  const moving=Math.abs(targetAngle-angle)+Math.abs(targetYaw-yaw)+Math.abs(targetPitch-pitch)+Math.abs(targetZoom-zoom)>.0001;
  const ease=reduced.matches?1:Math.min(1,dt*7);
  angle+=(targetAngle-angle)*ease;yaw+=(targetYaw-yaw)*ease;pitch+=(targetPitch-pitch)*ease;zoom+=(targetZoom-zoom)*ease;
  const weather=!paused&&$('cloud-auto').checked;
  const effects=!paused&&(weather||sunsetPlaying||$('leaves').checked);
  if(!paused&&sunsetPlaying){
    const next=Math.min(100,Number($('sunset').value)+dt*100/45);$('sunset').value=next;
    // Range values use fractional steps so the 45-second progression does not round away.
    if(next>=100){sunsetPlaying=false;sunsetUi();dirty=true;}
  }
  if(dirty||moving||effects&&now-lastPaint>32){
    dirty=false;lastPaint=now;setCamera();
    const cloud=$('cloud-auto').checked?Math.max(Number($('cloud').value)/100,Math.pow(Math.max(0,Math.sin(time*.17)),2)*.9):Number($('cloud').value)/100;
    const dusk=Number($('sunset').value)/100,sun=(1-cloud*.88)*(1-.88*dusk);
    light.position.set(-3.5+1.7*dusk,7-6.2*dusk,3.5);light.intensity=2.7*sun;
    light.color.copy(dayColor).lerp(eveningColor,dusk).lerp(cloudColor,cloud*.45);
    ambient.intensity=(.85+cloud*.1)*(1-dusk*.5);world.environmentIntensity=(1.1-cloud*.25)*(1-dusk*.6);
    if(sky)sky.material.color.setRGB((1-cloud*.24)*(1-dusk*.30),(1-cloud*.21)*(1-dusk*.48),(1-cloud*.15)*(1-dusk*.58));
    shade.update(dusk,$('spatial-shade').checked);leaves?.update(time,$('leaves').checked);
    shadow.opacity=$('light-sync').checked?.16+.24*sun:0;
    light.castShadow=$('light-sync').checked;renderer.render(world,camera);
    $('sunset-out').textContent=dusk===0?'Dag':dusk===1?'Skymning':Math.round(dusk*100)+' %';
    const label=Math.round(sun*100)+' %';$('sun-value').textContent=label;$('sun-readout').textContent=label;$('light-state').textContent=dusk>.05?'Solnedgång · vandrande skugga':cloud>.45?'Molnskugga · gemensamt ljus':'Solljus · gemensamt ljus';
  }
  if(moving||effects)frame=requestAnimationFrame(animate);
}
function wake(){if(!frame&&!document.hidden&&renderer){last=0;frame=requestAnimationFrame(animate);}}
function inputs(){targetYaw=Number($('curve').value)*Math.PI/180;targetPitch=Number($('pitch').value)*Math.PI/180;targetZoom=Number($('zoom').value);$('curve-out').textContent=$('curve').value+'°';$('pitch-out').textContent=$('pitch').value+'°';$('zoom-out').textContent=$('zoom').value+' %';$('cloud-out').textContent=$('cloud').value+' %';dirty=true;wake();}
function pauseUi(){$('pause').textContent=paused?'Starta rörelser':'Pausa rörelser';$('pause').setAttribute('aria-pressed',String(paused));dirty=true;wake();}
function sunsetUi(){$('play-sunset').textContent=sunsetPlaying?'Stoppa solnedgång':'Spela solnedgång · 45 s';$('play-sunset').setAttribute('aria-pressed',String(sunsetPlaying));}
for(const id of ['curve','pitch','zoom','cloud','cloud-auto','light-sync','sunset','spatial-shade','leaves'])$(id).addEventListener('input',()=>{if(id==='cloud')$('cloud-auto').checked=false;if(id==='sunset'){sunsetPlaying=false;sunsetUi();}inputs();});
$('play-sunset').addEventListener('click',()=>{sunsetPlaying=!sunsetPlaying;if(sunsetPlaying){if(Number($('sunset').value)>=100)$('sunset').value=0;paused=false;pauseUi();}sunsetUi();dirty=true;wake();});
$('quality').addEventListener('change',loadPanorama);
$('source').addEventListener('change',()=>{mode=$('source').value;table?.setView(mode);dirty=true;wake();});
$('table').addEventListener('change',()=>{table?.setFinish($('table').value);dirty=true;wake();});
for(const button of document.querySelectorAll('[data-seat]'))button.addEventListener('click',()=>setSeat(Number(button.dataset.seat)));
$('pause').addEventListener('click',()=>{paused=!paused;pauseUi();});
$('reset-view').addEventListener('click',resetView);
$('reset').addEventListener('click',()=>{resetView();$('source').value='photo';table?.setView('photo');$('cloud').value=0;$('cloud-auto').checked=true;$('light-sync').checked=true;$('table').value='walnut';table?.setFinish('walnut');$('sunset').value=0;$('spatial-shade').checked=true;$('leaves').checked=true;sunsetPlaying=false;sunsetUi();paused=reduced.matches;time=0;inputs();pauseUi();});
$('fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await host.requestFullscreen();}catch{notice('Helskärm är inte tillgängligt här.');}});
function startDrag(){const points=[...pointers.values()];if(!points.length){drag=null;return;}drag={x:points[0].x,y:points[0].y,startAngle:targetAngle,startYaw:targetYaw,startPitch:targetPitch,startZoom:targetZoom,distance:points.length>1?Math.hypot(points[1].x-points[0].x,points[1].y-points[0].y):0};}
host.addEventListener('pointerdown',event=>{if(event.target.closest('button')||event.button!==0)return;host.focus({preventScroll:true});pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});startDrag();host.setPointerCapture(event.pointerId);});
host.addEventListener('pointermove',event=>{
  if(!pointers.has(event.pointerId)||!drag)return;pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  const points=[...pointers.values()];
  if(points.length>1){const distance=Math.hypot(points[1].x-points[0].x,points[1].y-points[0].y);$('zoom').value=Math.round(clamp(drag.startZoom*distance/Math.max(1,drag.distance),70,180));inputs();return;}
  const delta=(event.clientX-drag.x)/host.clientWidth;
  if($('drag-mode').value==='look'){$('curve').value=Math.round(clamp(drag.startYaw-delta*1.7,-Math.PI/3,Math.PI/3)*180/Math.PI);}
  else{targetAngle=clamp(drag.startAngle-delta*2.1,-1.32,1.32);if(Math.abs(event.clientX-drag.x)>2)freeSeat();}
  $('pitch').value=Math.round(clamp(drag.startPitch+(event.clientY-drag.y)/host.clientHeight*1.3,-Math.PI/6,40*Math.PI/180)*180/Math.PI);inputs();
});
for(const name of ['pointerup','pointercancel','lostpointercapture'])host.addEventListener(name,event=>{if(pointers.delete(event.pointerId))startDrag();});
host.addEventListener('wheel',event=>{if(event.ctrlKey)return;event.preventDefault();const pixels=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?host.clientHeight:1);$('zoom').value=Math.round(clamp(targetZoom*Math.exp(-pixels*.0015),70,180));inputs();},{passive:false});
host.addEventListener('keydown',event=>{
  if(event.target!==host)return;
  if(event.key==='Home')resetView();
  else if(['ArrowLeft','ArrowRight'].includes(event.key)){if($('drag-mode').value==='look')$('curve').value=clamp(Number($('curve').value)+(event.key==='ArrowRight'?5:-5),-60,60);else{targetAngle=clamp(targetAngle+(event.key==='ArrowRight'?.08:-.08),-1.32,1.32);freeSeat();}}
  else if(['ArrowUp','ArrowDown'].includes(event.key))$('pitch').value=clamp(Number($('pitch').value)+(event.key==='ArrowUp'?3:-3),-30,40);
  else if(['+','=','-'].includes(event.key))$('zoom').value=clamp(targetZoom+(event.key==='-'?-10:10),70,180);
  else return;event.preventDefault();inputs();
});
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
  for(const material of table.materials)shade.apply(material);shade.apply(ground.material);
  leaves=createLeaves();world.add(leaves.mesh);
  $('source-credit').textContent='Fotopanorama: Andreas Mischok / Poly Haven · trä, läder och tyg: CC0-fotomaterial · Three.js r180.';
  $('motion-note').textContent='Bord och skog står stilla. Dra upp/ned i båda lägena. Zoom ändrar synfältet från samma plats.';
  setSeat(4);pauseUi();inputs();
}catch(error){notice('3D-provet kunde inte starta i den här webbläsaren. Kontrollera WebGL 2 och ladda om.');console.error(error);}
