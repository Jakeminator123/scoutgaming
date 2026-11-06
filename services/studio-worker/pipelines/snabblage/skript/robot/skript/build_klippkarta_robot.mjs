// Klippkarta för en fabriksdealer som ren JSON: klipp per fack, varianter base/i/v/iv, VILA, skoövergångar,
// landningar (ur filmed_profile.json) och de tio talfacken bundna till ett tyst gestklipp (capability v45).
// Läser bara: repots clip-naming.mjs (fack/poser ur filnamnet), exportens filer. Skriver bara <out>.
// node build_klippkarta.mjs <repo> <admin_export-mapp> <adminId> <gestfil|-> <out.json> [vila-mapp]
// (agent-l, robot: valfri vila-mapp med tysta beteendeklipp; de läggs under idle.ready/ med behaviour:true.)
import {readFileSync,readdirSync,writeFileSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
const [repoArg,exportArg,adminId,gestArg,outArg,vilaArg]=process.argv.slice(2);
if(!repoArg||!exportArg||!adminId||!gestArg||!outArg){console.error('node build_klippkarta.mjs <repo> <admin_export> <adminId> <gestfil|-> <out.json>');process.exit(2);}
const repo=resolve(repoArg),exp=resolve(exportArg);
const load=rel=>import(pathToFileURL(join(repo,rel)).href);
const {parseClipFilename}=await load('packages/presentation/contracts/clip-naming.mjs');
const {inspectMp4Timing}=await load('apps/studio/lib/mp4-media-timing.mjs');
const {NATIVE_ROOM_SPEECH_SLOTS}=await load('packages/presentation/contracts/native-room-game-budget.mjs');
const {DEDICATED_SPEECH_LINES}=await load('packages/presentation/contracts/engine-signals.mjs');
const profile=JSON.parse(readFileSync(join(exp,'filmed_profile.json'),'utf8'));
const sha=b=>createHash('sha256').update(b).digest('hex');
const media=path=>{const bytes=readFileSync(path),size=statSync(path).size,t=inspectMp4Timing((s,e)=>bytes.subarray(s,e),size);
  return {sha256:sha(bytes),size,frames:t.video.frameCount,fps:t.video.fps,hasAudio:(t.audio?.length??0)>0,seconds:+(t.video.frameCount/t.video.fps).toFixed(4)};};
const takeByFile=new Map(profile.takes.map(t=>[t.repositoryPath.split('/').at(-1),t]));
const factoryByFile=new Map(Object.entries(profile.factory?.takes??{}).map(([k,v])=>[v.file,{key:k,...v}]));
const variantName=v=>v===''?'base':v;
const clipPoses=new Map(Object.values(profile.factory?.clips??{}).map(c=>[c.file,String(c.poses??'').split('→')]));
const clips=[];
for(const file of readdirSync(join(exp,'klipp')).filter(f=>f.endsWith('.mp4')).sort()){
  const m=media(join(exp,'klipp',file)),parsed=parseClipFilename(file),take=takeByFile.get(file),fac=factoryByFile.get(file);
  const [eventId,situation]=(parsed.slotId??'').split('/');
  const kind=eventId?.startsWith('idle.')?'idle':eventId?.startsWith('transition.')?'transition':'action';
  if(take&&take.sha256!==m.sha256)throw Error(`${file}: SHA skiljer mot filmed_profile.json`);
  clips.push({file,slotId:parsed.slotId??null,eventId:eventId??null,situation:situation??null,kind,
    startPose:take?.startPose??parsed.poses?.start??clipPoses.get(file)?.[0]??null,endPose:take?.endPose??parsed.poses?.end??clipPoses.get(file)?.[1]??null,
    ...(take?{takeKey:take.key,target:take.target,variant:variantName(take.variant),sourceTakeKey:take.sourceTakeKey??take.key,track:take.track,
      landing:{offsetFrames:take.offsetFrames,firstFaceFrame:take.firstFaceFrame,contactFrame:take.contactFrame,landFrame:take.landFrame,clearFrame:take.clearFrame},
      footage:fac?.footage??null}:{}),
    ...m});
}
const behaviours=[];
if(vilaArg){for(const file of readdirSync(resolve(vilaArg)).filter(f=>f.endsWith('.mp4')).sort()){
  const m=media(join(resolve(vilaArg),file)),parsed=parseClipFilename(file,{path:`vila/${file}`});
  if(m.hasAudio)throw Error(`vila/${file}: har ljudspår`);
  if(parsed.slotId!=='idle.ready/')throw Error(`vila/${file}: tolkas inte som idle.ready/ (${parsed.slotIds})`);
  const [eventId,situation]=parsed.slotId.split('/');
  const c={file,folder:'vila',slotId:parsed.slotId,eventId,situation,kind:'idle',behaviour:true,startPose:'VILA',endPose:'VILA',v3Manifest:`vila/${file}.v3.json`,...m};
  clips.push(c);behaviours.push(c);}}
const bySlot={};
for(const c of clips){(bySlot[c.slotId??'(okänt)']??=[]).push({file:c.file,variant:c.variant??null,startPose:c.startPose,endPose:c.endPose,sha256:c.sha256,...(c.behaviour?{behaviour:true,folder:c.folder}:{})});}
let gesture=null,speechSlots=[];
if(gestArg!=='-'){
  const g=media(resolve(gestArg));
  if(g.hasAudio)throw Error('Gestklippet har ett ljudspår');
  gesture={file:basename(gestArg),...g,kind:'speech',silentGesture:true,entryPose:'VILA',exitPose:'VILA',poseCheck:'mätt mot VILA-bilden (siluett-IoU, standardnyckel): första och sista rutan 0,958 (bankens idle 0,983/0,975)'};
  speechSlots=NATIVE_ROOM_SPEECH_SLOTS.map(line=>{const eventId=DEDICATED_SPEECH_LINES.includes(line)?`speak.${line}`:'speak.other';
    return {slotId:`${eventId}/${line}`,eventId,situation:line,lineId:line,file:gesture.file,sha256:g.sha256,
      classification:{label:gesture.file,notes:'Tyst gest (pekar mot munpartiet/ansiktsplattan), platshållare tills läppsynk finns.',dealerId:adminId,kind:'speech',
        eventId,situation:line,role:'standard',playback:'once',silentGesture:true}};});
}
const out={schemaVersion:1,dealer:profile.factory?.dealer??null,adminDealerId:adminId,profileId:profile.id,derivedFrom:profile.derivedFrom,
  generatedAt:new Date().toISOString(),
  note:'Ren JSON för Admins projekt-PUT. Fack och poser ur repots clip-naming.mjs; landningar (rutnummer) ur filmed_profile.json (härledda ur PAOW, factory.visuallyVerified=false). Talfacken: samma tysta gestklipp i alla tio (capability v45, kind speech, silentGesture true, utan recordedSpeech och utan ljudspår). Mätning och publicering görs i Admin.',
  counts:{clips:clips.length,byKind:clips.reduce((a,c)=>(a[c.kind]=(a[c.kind]??0)+1,a),{}),
    behaviours:behaviours.length,byVariant:clips.filter(c=>c.variant).reduce((a,c)=>(a[c.variant]=(a[c.variant]??0)+1,a),{}),slots:Object.keys(bySlot).length,speechSlots:speechSlots.length},
  vila:clips.filter(c=>c.kind==='idle'&&!c.behaviour).map(c=>c.file),
  behaviours:behaviours.map(c=>`vila/${c.file}`),
  shoeTransitions:Object.fromEntries(clips.filter(c=>c.kind==='transition').map(c=>[c.situation,c.file])),
  landings:{plane:profile.plane,card:profile.card,positions:profile.positions,tracks:profile.tracks,source:'filmed_profile.json'},
  clips,bySlot,gesture,speechSlots};
writeFileSync(resolve(outArg),JSON.stringify(out,null,2)+'\n','utf8');
console.log(JSON.stringify(out.counts));
