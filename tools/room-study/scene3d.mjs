import * as T from './vendor/three.module.js';
import {GroundedSkybox} from './vendor/GroundedSkybox.js';
import {createTable,createGround} from './furniture.mjs';
import {createShade,createLeaves} from './atmosphere.mjs';
import {createPhotoLayers} from './photo-layers.mjs';
import {createDealerPlayer} from './dealer-player.mjs';
import {createLocalCards} from './local-cards.mjs';
import {ARGA,PAOW,dealingSteps,sampleDeal} from './dealer-dealing.mjs';
import {panoramaRoom} from './panorama-room.mjs';
import {createEnvironmentFx as createLaFx,panoramaLevels as laLevels} from './environments/los-angeles.mjs';
import {createEnvironmentFx as createVegasFx,panoramaLevels as vegasLevels} from './environments/las-vegas.mjs';
const $=id=>document.getElementById(id),host=$('scene'),canvas=$('world');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let renderer,world,camera,table,sky,environment,pmrem,light,ambient,shadow,leaves,photos;
let localDealer=false,fileRevision=0,player;
let practice=null,practiceMoving=false,practiceState='';
let practiceBusy=false,practiceStep=null,practiceArea=4;
let dealerId='paow';
const dealers={arga:{name:'Arga clownen',profile:ARGA,catalog:'./local-media/clip-library.json'},paow:{name:'PAOW',profile:PAOW,catalog:'./local-media/paow-library.json'}};
let room='forest',roomFx=null,forestGround,roomStarted=0;
const clockStarted=Date.now();
const shade=createShade(),pointers=new Map(),clamp=T.MathUtils.clamp;
const dayColor=new T.Color(0xffe7c6),eveningColor=new T.Color(0xffa055),cloudColor=new T.Color(0xbac9df);
let angle=0,targetAngle=0,yaw=0,targetYaw=0,pitch=0,targetPitch=0,zoom=100,targetZoom=100,time=0,last=0,frame=0,lastPaint=0,paused=reduced.matches,sunsetPlaying=false;
let dirty=true,drag=null,loadRevision=0,selectedWidth=0,texture,mode='photo';
const stats={1024:{file:'panorama-1024.avif',height:512,bytes:75906},2048:{file:'panorama-2048.avif',height:1024,bytes:306672},4096:{file:'panorama-4096.avif',height:2048,bytes:1032861}};
const rooms={forest:{name:'Skogsrummet',levels:stats,height:8,effects:'Två fasta effekter: solljus/moln och fallande löv.'},la:{name:'Los Angeles · skyskrapan',levels:laLevels,height:2.2,create:createLaFx,effects:'Två fasta effekter: soluppgång på 45 s och röd digitalklocka.'},vegas:{name:'Las Vegas · kasinot',levels:vegasLevels,height:2.2,create:createVegasFx,effects:'Två fasta effekter: mjukt pulserande neon och tickande klocka.'}};
function roomUi(){
  host.dataset.environment=room;
  $('environment-name').textContent=rooms[room].name;$('environment-effects').textContent=rooms[room].effects;
  $('daylight-controls').hidden=room==='vegas';$('cloud-controls').hidden=room!=='forest';$('leaves').closest('label').hidden=room!=='forest';
  $('sunset-label').textContent=room==='la'?'Soluppgång':'Solnedgång';
  $('demo-light').hidden=room==='vegas';$('demo-light').textContent=room==='la'?'Visa halvvägs i soluppgången':'Visa skugga över klipp och bord';
  $('motion-note').textContent='Bord och miljö står stilla. Dra upp/ned för blicken. Zoom ändrar synfältet från samma plats.';
  $('atmosphere-note').textContent=room==='vegas'?'Neonet färgar 3D-bordet och tonar dealerbilden. Klockan visar Los Angeles-tid vid start. Paus fryser båda effekterna.':room==='la'?'Soluppgången slutar i dagsljus. Klockan visar Los Angeles-tid vid start. Paus fryser både sol och klocka.':'Moln och löv är de två fasta effektfamiljerna. Solnedgång kan provas manuellt inom ljuseffekten.';
  $('quality').querySelector('[value="4096"]').disabled=room!=='forest';sunsetUi();
}
function notice(text){$('load-error').textContent=text;$('load-error').hidden=!text;}
function autoWidth(){const c=navigator.connection;return c?.saveData||['slow-2g','2g','3g'].includes(c?.effectiveType)||(navigator.deviceMemory??8)<=2?1024:host.clientWidth*devicePixelRatio>1000?4096:2048;}
async function loadPanorama(){
  const nextRoom=$('environment').value,config=rooms[nextRoom];
  const choice=$('quality').value==='auto'?autoWidth():Number($('quality').value),width=Math.min(choice,Math.max(...Object.keys(config.levels).map(Number)),renderer.capabilities.maxTextureSize>=4096?4096:2048);
  const revision=++loadRevision,meta=config.levels[width];
  if(selectedWidth===width&&nextRoom===room){showQuality(width);return;}
  $('quality-badge').textContent='Laddar panorama…';
  try{
    const next=await new T.TextureLoader().loadAsync('./assets/'+meta.file);if(revision!==loadRevision){next.dispose();return;}
    next.colorSpace=T.SRGBColorSpace;next.mapping=T.EquirectangularReflectionMapping;
    const nextEnvironment=pmrem.fromEquirectangular(next);
    if(sky){world.remove(sky);sky.geometry.dispose();sky.material.dispose();}
    // The photographed floor becomes a flat surface at y=0, shared with the table feet.
    // Projection height is an artistic scale, not a measured capture-camera height.
    if(nextRoom==='forest'){sky=new GroundedSkybox(next,config.height,60,96);sky.position.y=config.height;}
    else sky=panoramaRoom(next,nextRoom==='la'?Math.PI/2:0);
    shade.apply(sky.material);world.add(sky);
    texture?.dispose();environment?.dispose();texture=next;environment=nextEnvironment;world.environment=environment.texture;
    if(nextRoom!==room){
      if(roomFx){world.remove(roomFx.group);roomFx.dispose();}roomFx=config.create?.(T)??null;if(roomFx)world.add(roomFx.group);
      room=nextRoom;roomStarted=time;$('sunset').value=0;sunsetPlaying=room==='la'&&!paused;
    }
    if(forestGround)forestGround.visible=room==='forest';roomUi();selectedWidth=width;showQuality(width);
    notice('');dirty=true;wake();
  }catch{if(revision!==loadRevision)return;if(width>1024){$('quality').value='1024';await loadPanorama();}else{$('environment').value=room;notice('Miljön kunde inte läsas. Den föregående vyn behålls.');}}
}
function showQuality(width){const meta=rooms[room].levels[width];$('quality-badge').textContent=`${width} × ${meta.height} · 360°`;
  $('file-size').textContent=(meta.bytes/1000000).toLocaleString('sv-SE',{maximumFractionDigits:2})+' MB';
  $('memory-size').textContent=(width*meta.height*4/1048576).toFixed(0)+' MiB';
  $('transfer-time').textContent=`Panorama, cirka ${(meta.bytes*8/1e7).toFixed(2)} s vid 10 Mbit/s. Material och kod tillkommer.`;
  $('quality-reason').textContent=`${$('quality').value==='auto'?'Automatiskt':'Manuellt'}: ${width} px runt hela 360°. 90° av bilden innehåller cirka ${width/4} källpixlar.`;
}
function setSeat(seat){targetAngle=(seat-4)*22*Math.PI/180;targetYaw=0;$('curve').value=0;for(const button of document.querySelectorAll('[data-seat]'))button.setAttribute('aria-pressed',String(Number(button.dataset.seat)===seat));$('scene-hint').textContent=`Plats ${seat} · dra upp/ned · skrolla för zoom`;inputs();}
function resetView(){$('pitch').value=0;$('zoom').value=100;setSeat(4);}
function freeSeat(){for(const b of document.querySelectorAll('[data-seat]'))b.setAttribute('aria-pressed','false');$('scene-hint').textContent='Fri position · dra upp/ned · skrolla för zoom';}
function comparison(){
  const png=$('table-model').value==='png',dealerMode=$('dealer-mode').value;
  if(table)table.group.visible=!png;
  if(photos){photos.table.visible=png;photos.contact.visible=png&&$('light-sync').checked;}
  $('source').disabled=png;$('table').disabled=png;
  $('table-model-note').textContent=png?'PNG: en fast bild med inbakat ljus. Sittplatsbyte visar att den saknar sidor.':'3D: volym och material som följer kameravinkel och ljus.';
  const source=photos?.isRealClip?dealers[dealerId].name+' · '+(player?.current?.label??'ert riktiga klipp')+'. ':localDealer?(photos?.isVideo?'Ditt lokala klipp. ':'Din lokala PNG. '):'Ingen dealer visas förrän ett riktigt klipp är klart. ';
  const explanation=dealerMode==='off'?'Dealern är dold.':dealerMode==='follow'?'Hela bildplanet vänds mot din position. Kanten döljs, men personen vrids och handkontakten kan glida.':Math.abs(angle)>.15?'Du har bytt position. Personen blir smalare eftersom vi saknar en inspelning från denna sida.':'Frontvy: befintliga klipp kan behållas. Vrid blicken eller zooma utan att byta sittplats.';
  const note=source+explanation;if($('comparison-note').textContent!==note)$('comparison-note').textContent=note;
  const credit=(photos?.isRealClip?'Riktiga klipp: '+dealers[dealerId].name+', lokala kopior ur klippkartan. ':localDealer?'Dealer: din lokala fil. ':'')+(room==='forest'?'Skog: Poly Haven / CC0. ':'Miljö: AI-genererad panoramabild. ')+'3D-material: Poly Haven / CC0. PNG-bord: AI-genererad bild.';
  if($('source-credit').textContent!==credit)$('source-credit').textContent=credit;
}
function setCamera(){const radius=2.9;camera.position.set(Math.sin(angle)*radius,1.48,Math.cos(angle)*radius+.08);camera.lookAt(0,.55,.05);camera.rotateY(-yaw);camera.rotateX(pitch);camera.fov=2*Math.atan(Math.tan(24*Math.PI/180)*100/zoom)*180/Math.PI;camera.updateProjectionMatrix();}
function resize(){if(!renderer)return;const w=host.clientWidth,h=host.clientHeight;renderer.setPixelRatio(Math.min(devicePixelRatio,1.5,2200/w));renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();$('render-size').textContent=`Render: ${canvas.width} × ${canvas.height}`;dirty=true;wake();}
function animate(now){
  frame=0;if(document.hidden||!renderer)return;
  const elapsed=last?Math.max(0,(now-last)/1000):0,dt=Math.min(elapsed,.1);last=now;if(!paused)time+=elapsed;
  const moving=Math.abs(targetAngle-angle)+Math.abs(targetYaw-yaw)+Math.abs(targetPitch-pitch)+Math.abs(targetZoom-zoom)>.0001;
  const ease=reduced.matches?1:Math.min(1,dt*7);
  angle+=(targetAngle-angle)*ease;yaw+=(targetYaw-yaw)*ease;pitch+=(targetPitch-pitch)*ease;zoom+=(targetZoom-zoom)*ease;
  const weather=!paused&&room==='forest'&&$('cloud-auto').checked;
  const effects=!paused&&(practiceMoving||roomFx||weather||sunsetPlaying||room==='forest'&&$('leaves').checked||photos?.isVideo&&$('dealer-mode').value!=='off');
  if(!paused&&sunsetPlaying){
    // Wall time keeps the advertised duration on slow GPUs. Capped dt is only
    // for smooth camera/leaf motion; hidden tabs reset last when waking.
    const next=Math.min(100,Number($('sunset').value)+elapsed*100/45);$('sunset').value=next;
    // Range values use fractional steps so the 45-second progression does not round away.
    if(next>=100){sunsetPlaying=false;sunsetUi();dirty=true;}
  }
  if(dirty||moving||effects){
    dirty=false;lastPaint=now;setCamera();
    const cloud=room==='forest'?($('cloud-auto').checked?Math.max(Number($('cloud').value)/100,Math.pow(Math.max(0,Math.sin(time*.17)),2)*.9):Number($('cloud').value)/100):0;
    const phase=Number($('sunset').value)/100,dusk=room==='la'?1-phase:room==='vegas'?0:phase,sun=(1-cloud*.88)*(1-.88*dusk);
    light.position.set(-3.5+1.7*dusk,7-6.2*dusk,3.5);light.intensity=2.7*sun;
    light.color.copy(dayColor).lerp(eveningColor,dusk).lerp(cloudColor,cloud*.45);
    ambient.intensity=(.85+cloud*.1)*(1-dusk*.5);world.environmentIntensity=(1.1-cloud*.25)*(1-dusk*.6);
    ambient.color.set(room==='vegas'?0xbba4df:0xd9e6ec);
    if(room==='vegas'){light.intensity=.35;light.color.set(0xb3b6ff);ambient.intensity=.65;world.environmentIntensity=.85;}
    if(sky)sky.material.color.setRGB((1-cloud*.24)*(1-dusk*.30),(1-cloud*.21)*(1-dusk*.48),(1-cloud*.15)*(1-dusk*.58));
    shade.update(dusk,room!=='vegas'&&$('spatial-shade').checked);leaves?.update(time,room==='forest'&&$('leaves').checked);comparison();
    roomFx?.update({time:time-roomStarted,date:new Date(clockStarted+time*1000),phase});
    if(practice){if(practiceBusy&&player?.frame){const sample=player.frame;presentPractice(sample.step,sample.time);}practiceMoving=practice.update({time,tableModel:$('table-model').value});practiceUi();}
    photos?.update(camera,$('dealer-mode').value,$('dealer-frame').checked,dusk,cloud,paused,()=>{paused=true;pauseUi();notice('Klipprovet kunde inte spelas. Prova Starta rörelser eller välj ett format som webbläsaren stöder.');},$('dealer-light').checked,$('dealer-fit').checked);
    if(room==='vegas'&&photos){const pulse=.5+.5*Math.sin((time-roomStarted)*Math.PI/5);photos.table.material.color.setRGB(.94,.79+.08*pulse,1);if($('dealer-light').checked)photos.dealer.material.color.setRGB(.96,.86+.06*pulse,1);if(sky)sky.material.color.setRGB(.93+.04*pulse,.87+.05*pulse,.96+.04*pulse);}
    shadow.opacity=$('light-sync').checked?.16+.24*sun:0;
    light.castShadow=$('light-sync').checked;renderer.render(world,camera);
    $('sunset-out').textContent=room==='la'?(phase===0?'Gryning':phase===1?'Dag':Math.round(phase*100)+' %'):dusk===0?'Dag':dusk===1?'Skymning':Math.round(dusk*100)+' %';
    const label=room==='vegas'?'Neon':Math.round(sun*100)+' %';$('sun-value').textContent=label;$('sun-readout').textContent=label;$('light-state').textContent=room==='vegas'?'Neon · mjuk puls och tickande klocka':room==='la'?'Soluppgång · röd digitalklocka':dusk>.05?'Solnedgång · vandrande skugga':cloud>.45?'Molnskugga · gemensamt ljus':'Solljus · gemensamt ljus';
  }
  if(moving||effects)frame=requestAnimationFrame(animate);
}
function wake(){if(!frame&&!document.hidden&&renderer){last=0;frame=requestAnimationFrame(animate);}}
function practiceUi(){
  const state=practice?.state;if(!state)return;const profile=dealers[dealerId].profile,ready=player?.available.some(clip=>clip.id===profile.hole.id);
  const key=JSON.stringify([state,practiceBusy,ready,dealerId]);if(key===practiceState)return;practiceState=key;
  $('cards-panel').dataset.dealing=String(practiceBusy);
  $('cards-new').disabled=practiceBusy||!ready;
  $('cards-hit').disabled=practiceBusy||!state.canHit;$('cards-stand').disabled=practiceBusy||!state.canStand;
  $('cards-area').disabled=practiceBusy||state.phase==='player';$('cards-stake').disabled=practiceBusy||state.phase==='player';
  for(const option of $('cards-area').options)option.disabled=!profile.areas[Number(option.value)];
  for(const id of ['dealer-mode','dealer-fit','clip-loop'])$(id).disabled=practiceBusy;
  $('cards-player-total').textContent=state.playerCards.length?state.playerTotal:'—';
  $('cards-dealer-total').textContent=state.dealerCards.length?state.dealerTotal+(state.dealerCards.some(card=>card.hidden)?' + dolt':''):'—';
  $('cards-player-hand').textContent=state.playerCards.map(card=>card.label).join(' · ')||'—';
  $('cards-dealer-hand').textContent=state.dealerCards.map(card=>card.hidden?'[dolt]':card.label).join(' · ')||'—';
  $('cards-result').textContent=practiceBusy?'Dealern delar och flyttar korten…':state.message;
}
function presentPractice(entry,mediaTime,finished=false){
  if(entry!==practiceStep){practiceStep=entry;if(entry.cue?.type==='reveal')practice.present({...entry.cue,type:'deal'},{progress:-1});}
  const sample=sampleDeal(entry,mediaTime,finished);photos.cardMask(sample?.mask??null);
  if(!sample)return;
  if(entry.cue.type==='reveal'){
    if(sample.progress>=0){practice.present({...entry.cue,type:'deal'},sample);practice.present(entry.cue,{progress:1});}
  }else practice.present(entry.cue,sample);
}
function cancelPractice(){practiceBusy=false;practiceStep=null;practice?.clear();photos?.cardMask(null);practiceState='';practiceUi();}
function practiceAction(action){
  if(!practice||!player)return;
  if(action==='clear'){player.stop();cancelPractice();void player.select(dealers[dealerId].profile.idle);dirty=true;wake();return;}
  if(practiceBusy)return;
  if(action==='newRound'){
    player.stop();practiceArea=Number($('cards-area').value);practice.setArea(practiceArea);
    $('cards-round').textContent=`Yta ${practiceArea} · ${$('cards-stake').value} testmarker · inga pengar`;
  }
  practice.update({time,tableModel:$('table-model').value});practice[action]();
  const steps=dealingSteps(practice.takeCues(),practiceArea,dealers[dealerId].profile);if(!steps.length)return;
  resumeClips(true);$('dealer-fit').checked=true;practiceBusy=true;practiceStep=null;practiceUi();
  void player.sequence(steps,{onStepEnd(entry){presentPractice(entry,0,true);},onComplete(){practiceBusy=false;practiceStep=null;photos.cardMask(null);practiceUi();void player.select(dealers[dealerId].profile.idle);dirty=true;wake();},onCancel:cancelPractice});
  dirty=true;wake();
}
for(const [id,action] of [['cards-new','newRound'],['cards-hit','hit'],['cards-stand','stand'],['cards-clear','clear']])$(id).addEventListener('click',()=>practiceAction(action));
async function chooseDealer(){
  if(!player||!photos)return;const revision=++fileRevision;player.stop();cancelPractice();photos.resetLocal();localDealer=false;
  dealerId=$('cards-dealer').value;$('cards-area').value=4;$('dealer-clip').disabled=true;
  $('cards-dealer-name').textContent=dealers[dealerId].name;$('real-dealer').textContent='Spela granskat klippurval · '+dealers[dealerId].name;
  $('cards-calibration').textContent=dealerId==='paow'?'PAOW: mittenytan är kalibrerad. Grundsekvensen använder avslutande rörelser som återgår till vila.':'Arga: yta 1–4 och 7. Yta 5–6 är avstängda eftersom alla deras klipp innehåller ridåer/publik.';
  practiceUi();dirty=true;wake();
  try{await player.init(dealers[dealerId].catalog);if(revision!==fileRevision)return;notice('');}
  catch{if(revision!==fileRevision)return;notice('Dealerns lokala klipp kunde inte läsas. Välj den andra dealern.');}
}
$('cards-dealer').addEventListener('change',chooseDealer);
function inputs(){targetYaw=Number($('curve').value)*Math.PI/180;targetPitch=Number($('pitch').value)*Math.PI/180;targetZoom=Number($('zoom').value);$('curve-out').textContent=$('curve').value+'°';$('pitch-out').textContent=$('pitch').value+'°';$('zoom-out').textContent=$('zoom').value+' %';$('cloud-out').textContent=$('cloud').value+' %';dirty=true;wake();}
function pauseUi(){$('pause').textContent=paused?'Starta rörelser':'Pausa rörelser';$('pause').setAttribute('aria-pressed',String(paused));dirty=true;wake();}
function sunsetUi(){const effect=room==='la'?'soluppgång':'solnedgång';$('play-sunset').textContent=sunsetPlaying?'Stoppa '+effect:'Spela '+effect+' · 45 s';$('play-sunset').setAttribute('aria-pressed',String(sunsetPlaying));}
for(const id of ['curve','pitch','zoom','cloud','cloud-auto','light-sync','sunset','spatial-shade','leaves'])$(id).addEventListener('input',()=>{if(id==='cloud')$('cloud-auto').checked=false;if(id==='sunset'){sunsetPlaying=false;sunsetUi();}inputs();});
$('play-sunset').addEventListener('click',()=>{sunsetPlaying=!sunsetPlaying;if(sunsetPlaying){if(Number($('sunset').value)>=100)$('sunset').value=0;paused=false;pauseUi();}sunsetUi();dirty=true;wake();});
$('quality').addEventListener('change',loadPanorama);
$('environment').addEventListener('change',loadPanorama);
$('source').addEventListener('change',()=>{mode=$('source').value;table?.setView(mode);dirty=true;wake();});
$('table').addEventListener('change',()=>{table?.setFinish($('table').value);dirty=true;wake();});
for(const id of ['table-model','dealer-mode','dealer-frame','dealer-light','dealer-fit'])$(id).addEventListener('input',()=>{comparison();dirty=true;wake();});
function resumeClips(keepPractice=false){if(!keepPractice)cancelPractice();fileRevision++;$('dealer-file').value='';$('dealer-mode').value='fixed';paused=false;pauseUi();notice('');}
$('real-dealer').addEventListener('click',()=>{if(player){resumeClips();void player.start();}});
$('dealer-clip').addEventListener('change',()=>{resumeClips();void player?.select($('dealer-clip').value);});
$('clip-loop').addEventListener('change',()=>player?.loop($('clip-loop').checked));
$('clip-prev').addEventListener('click',()=>{resumeClips();void player?.next(-1);});
$('clip-next').addEventListener('click',()=>{resumeClips();void player?.next();});
$('demo-light').addEventListener('click',()=>{$('dealer-light').checked=true;$('spatial-shade').checked=true;$('sunset').value=58;$('cloud-auto').checked=false;$('cloud').value=0;sunsetPlaying=false;sunsetUi();inputs();});
$('demo-front').addEventListener('click',()=>{$('dealer-mode').value='fixed';$('drag-mode').value='look';resetView();$('pitch').value=photos?.isRealClip?10:5;inputs();comparison();});
$('demo-side').addEventListener('click',()=>{$('dealer-mode').value='fixed';$('drag-mode').value='move';setSeat(1);comparison();});
$('demo-follow').addEventListener('click',()=>{$('dealer-mode').value='follow';$('drag-mode').value='move';setSeat(1);comparison();});
$('dealer-file').addEventListener('change',async()=>{
  const file=$('dealer-file').files[0];if(!file||!photos)return;
  player?.stop();cancelPractice();
  const revision=++fileRevision;$('dealer-file-note').textContent='Läser filen lokalt…';
  try{
    if(!await photos.loadLocal(file)||revision!==fileRevision)return;
    localDealer=true;$('dealer-mode').value='fixed';$('real-dealer-status').textContent='Egen lokal fil vald.';$('dealer-file-note').textContent=photos.isVideo?'Lokalt, ljudlöst videoprov. Bakgrunden är bara transparent om klippet redan har alfa. Uppspelningen i spelet är inte inkopplad.':'Din PNG visas som ett fast bildplan. Filen har inte laddats upp.';notice('');
  }catch{if(revision!==fileRevision)return;localDealer=photos.hasLocal;$('dealer-file-note').textContent='Filen kunde inte läsas. Föregående bild eller klipp finns kvar. Prova PNG eller en video som webbläsaren stöder.';}
  dirty=true;wake();
});
function clearDealer(){fileRevision++;player?.stop();cancelPractice();photos?.resetLocal();localDealer=false;$('dealer-file').value='';$('real-dealer-status').textContent='Dealern är dold. Välj era riktiga klipp för att visa den igen.';$('dealer-file-note').textContent='En egen fil stannar i webbläsaren. Vanlig MP4 är opak; transparent video måste redan ha alfa.';dirty=true;wake();}
$('dealer-clear').addEventListener('click',clearDealer);
for(const button of document.querySelectorAll('[data-seat]'))button.addEventListener('click',()=>setSeat(Number(button.dataset.seat)));
$('pause').addEventListener('click',()=>{paused=!paused;if(paused)photos?.suspend();pauseUi();});
$('reset-view').addEventListener('click',resetView);
$('reset').addEventListener('click',()=>{resetView();$('pitch').value=photos?.isRealClip?10:5;$('table-model').value='3d';$('dealer-mode').value='fixed';$('dealer-light').checked=true;$('dealer-frame').checked=false;$('drag-mode').value='look';$('source').value='photo';table?.setView('photo');$('cloud').value=0;$('cloud-auto').checked=true;$('light-sync').checked=true;$('table').value='walnut';table?.setFinish('walnut');$('sunset').value=0;$('spatial-shade').checked=true;$('leaves').checked=true;sunsetPlaying=false;sunsetUi();paused=reduced.matches;time=0;inputs();pauseUi();});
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
document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(frame);frame=0;last=0;photos?.suspend();}else{dirty=true;wake();}});
$('relight-study').addEventListener('toggle',()=>{if(!$('relight-study').open)$('relight-video').pause();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)$('relight-video').pause();});
window.addEventListener('pagehide',()=>{photos?.suspend();$('relight-video').pause();});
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
  const [result,ground,layers]=await Promise.all([createTable(new T.TextureLoader(),renderer),createGround(new T.TextureLoader(),renderer),createPhotoLayers(new T.TextureLoader(),shade),loadPanorama()]);table=result;photos=layers;world.add(table.group,ground,photos.table,photos.dealer,photos.contact);
  forestGround=ground;forestGround.visible=room==='forest';
  practice=createLocalCards(T,{synchronized:true});world.add(practice.group);practiceUi();
  for(const material of table.materials)shade.apply(material);shade.apply(ground.material);
  leaves=createLeaves();world.add(leaves.mesh);
  $('source-credit').textContent='Skog och 3D-material: Poly Haven / CC0. PNG-bord: AI-genererad bild.';
  $('motion-note').textContent='Bord och skog står stilla. Dra upp/ned i båda lägena. Zoom ändrar synfältet från samma plats.';
  player=createDealerPlayer(photos,{onStatus(state){
    const select=$('dealer-clip');
    if(select.disabled||select.dataset.dealer!==dealerId){select.replaceChildren(...state.clips.map(clip=>new Option(clip.label,clip.id)));select.disabled=false;select.dataset.dealer=dealerId;}
    $('clip-loop').checked=state.single;
    if(state.current&&!state.loading){select.value=state.current.id;localDealer=true;}
    $('real-dealer-status').textContent=state.loading?'Förbereder nästa klipp…':`${state.current?.label??''} · ${state.sequenced?'kortgiv':state.single?'loop':'steg '+(state.position+1)+' / '+state.order.length}`;
    $('dealer-file-note').textContent='Originalklipp lokalt. Kontrollpanelen väljer rörelse efter yta och handling. Ljuset kan ändras under uppspelningen.';
    practiceUi();dirty=true;wake();
  },onError(clip){paused=true;pauseUi();notice(`Klippet ${clip.label} kunde inte spelas. Välj ett annat klipp för att fortsätta.`);}});
  $('drag-mode').value='look';$('pitch').value=10;setSeat(4);pauseUi();inputs();
  await chooseDealer();
}catch(error){notice('3D-provet kunde inte starta i den här webbläsaren. Kontrollera WebGL 2 och ladda om.');console.error(error);}
