// Local preflight: actual MP4 bytes and sample tables -> the repository's import
// and full blackjack sequence planner. No API calls, approvals or publication.
import {readFileSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
const [repoArg,dealerDir,dealerId='factory-dealer']=process.argv.slice(2);
if(!repoArg||!dealerDir){console.error('Användning: node tools/verify-admin-import.mjs <repo> <dealer_outputs/namn> [dealer-id]');process.exit(2);}
const repo=resolve(repoArg),load=rel=>import(pathToFileURL(join(repo,rel)).href);
const {importedFilmedProfile,measuredFilmedProfile}=await load('apps/studio/lib/dealers/dealer-filmed-profile.mjs');
const {expandStudioFilmedProfile}=await load('packages/presentation/contracts/filmed-profiles/studio-profile.mjs');
const {requiredNativeFilmedTakes}=await load('packages/presentation/runtime/filmed-deal-coverage.mjs');
const {inspectMp4Timing}=await load('apps/studio/lib/mp4-media-timing.mjs');
const {parseClipFilename}=await load('packages/presentation/contracts/clip-naming.mjs');
const generated=join(resolve(dealerDir),'generated');
let failed=0;
function attempt(label,fn){try{const value=fn();console.log(`OK  ${label}`);return value;}catch(error){failed++;console.error(`FEL ${label}: ${error.code??error.message} ${JSON.stringify(error.filmedProfileDetails??{}).slice(0,500)}`);return null;}}
const profile=JSON.parse(readFileSync(join(generated,'filmed_profile.json'),'utf8'));
const measurement=JSON.parse(readFileSync(join(generated,'filmed_measurement.json'),'utf8'));
const records=attempt('Filhashar, MP4-rutor och deklarerad rörelsekälla',()=>profile.takes.map((take,i)=>{
  const file=take.repositoryPath.split('/').at(-1);
  if(!file||basename(file)!==file||file.includes('\\'))throw Error('Ogiltigt klippnamn');
  const path=join(generated,'assets',file),size=statSync(path).size;
  if(size>128*1024*1024)throw Error(`${file}: för stor fil`);
  const bytes=readFileSync(path),sha256=createHash('sha256').update(bytes).digest('hex');
  if(sha256!==take.sha256)throw Error(`${file}: SHA skiljer; exportera igen på denna dator`);
  const timeline=inspectMp4Timing((start,end)=>bytes.subarray(start,end),size);
  if(timeline.video.frameCount!==take.frames||timeline.video.fps!==profile.plane.fps)throw Error(`${file}: uppmätta rutor/fps skiljer från profilen`);
  const actual=profile.factory?.takes?.[take.key]?.actualTiming;
  if(actual&&Object.entries(actual).some(([key,value])=>take[key]!==value))throw Error(`${take.key}: importtimingen skiljer från faktisk rörelsekälla; exportera igen`);
  const parsed=parseClipFilename(file);
  if(!parsed.slotId||!parsed.poses)throw Error(`${file}: fack eller poser saknas`);
  const [eventId,situation]=parsed.slotId.split('/'),id=`20000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`;
  return {id,sha256,size,classification:{dealerId,kind:'action',eventId,situation,startPose:parsed.poses.start,endPose:parsed.poses.end},
    mediaTiming:{schemaVersion:1,mediaId:id,sha256,size,recordedSpeechIdentitySha256:null,...timeline}};
}));
if(records){
  for(const [label,importer,field,value] of [['profile',importedFilmedProfile,'profile',profile],['measurement',measuredFilmedProfile,'measurement',measurement]]){
    attempt(`Import + alla sekvensfall (${label})`,()=>{
      const full=expandStudioFilmedProfile(importer({dealerId,records,[field]:value}),{dealerId});
      const plain=requiredNativeFilmedTakes({profile:full,dealerId});
      const shoe=requiredNativeFilmedTakes({profile:full,dealerId,transitions:{toShoe:{id:'to'},fromShoe:{id:'from'}}});
      if(!plain.complete||!shoe.complete)throw Error(`Ofullständig posekedja: ${plain.reason??shoe.reason}`);
      console.log(`    ${full.takes.length} tagningar; ${plain.requiredTakeKeys.length} krävs utan skoövergångar, ${shoe.requiredTakeKeys.length} med.`);
    });
  }
}
console.log('Kontrollen ger inget visuellt godkännande, talgodkännande eller publicering.');
process.exitCode=failed?1:0;
