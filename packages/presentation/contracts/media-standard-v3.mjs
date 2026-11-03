// V3 is a compatibility standard, not a file revision or a generation recipe.
// Exported declarations never constitute measurements or approval.
export const MEDIA_STANDARD_V3=Object.freeze({id:'scoutgaming-media-v3',revision:1});
const kinds=['dealer-reference','dealer-video','background','table','chair'];
const token=/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/;
const isToken=value=>typeof value==='string'&&token.test(value);
const hash=/^[a-f0-9]{64}$/;
const fail=()=>{throw Error('Ogiltigt V3-materialmanifest.');};
const exact=(value,required,optional=[])=>value&&typeof value==='object'&&!Array.isArray(value)
  &&required.every(key=>Object.hasOwn(value,key))&&Object.keys(value).every(key=>required.includes(key)||optional.includes(key));
const size=value=>Number.isSafeInteger(value)&&value>0&&value<=16384;
export function validateMediaStandardV3(value) {
  if(!exact(value,['schemaVersion','standard','kind','assetVersion','sha256','size','contentType','width','height','binding'],['video','provenance'])
    ||value.schemaVersion!==1||!exact(value.standard,['id','revision'])||value.standard.id!==MEDIA_STANDARD_V3.id||value.standard.revision!==1
    ||!kinds.includes(value.kind)||!isToken(value.assetVersion)||!hash.test(value.sha256)||!Number.isSafeInteger(value.size)||value.size<16
    ||!size(value.width)||!size(value.height)||!['image/png','image/jpeg','image/webp','video/mp4','video/webm'].includes(value.contentType))fail();
  const binding=value.binding;
  if(!exact(binding,['sceneCanvas'],['dealerVersion','tableId','calibrationId','transform'])||!exact(binding.sceneCanvas,['width','height'])
    ||binding.sceneCanvas.width!==1920||binding.sceneCanvas.height!==1080
    ||['dealerVersion','tableId','calibrationId'].some(key=>binding[key]!==undefined&&!isToken(binding[key])))fail();
  if(binding.transform!==undefined&&(!Array.isArray(binding.transform)||binding.transform.length!==6||binding.transform.some(n=>!Number.isFinite(n)||Math.abs(n)>1_000_000)
    ||Math.abs(binding.transform[0]*binding.transform[3]-binding.transform[1]*binding.transform[2])<1e-8))fail();
  if(value.contentType.startsWith('video/')!==Boolean(value.video)||value.kind==='dealer-video'&&!value.video)fail();
  if(value.video){
    const v=value.video;
    if(!exact(v,['fps','frames','durationMs','hasAudio'])||!Number.isFinite(v.fps)||v.fps<=0||v.fps>240||!Number.isSafeInteger(v.frames)||v.frames<1
      ||!Number.isFinite(v.durationMs)||v.durationMs<=0||Math.abs(v.frames/v.fps*1000-v.durationMs)>1000/v.fps+1||typeof v.hasAudio!=='boolean')fail();
  }
  if(value.provenance){const p=value.provenance;
    if(!exact(p,['recipeId','recipeVersion'],['sourceSha256'])||!isToken(p.recipeId)||!Number.isSafeInteger(p.recipeVersion)||p.recipeVersion<1
      ||p.sourceSha256!==undefined&&!hash.test(p.sourceSha256))fail();
  }
  return structuredClone(value);
}

/** `measured` must be supplied by the server's own byte/probe evidence, never copied from a submitted manifest. */
export function checkMediaStandardV3(manifest,measured,{dealerVersion,tableId,calibrationId,requireSilent=false}={}) {
  const checks=[],add=(id,status,detail)=>checks.push({id,status,detail});
  if(!manifest)return {status:'unverified',checks:[{id:'standard',status:'unverified',detail:'V3-metadata saknas.'}]};
  let value;try{value=validateMediaStandardV3(manifest);}catch{return {status:'failed',checks:[{id:'standard',status:'failed',detail:'Manifestet följer inte V3-kontraktet.'}]};}
  for(const key of ['sha256','size','contentType','width','height']) {
    add(key,measured?.[key]===undefined?'unverified':value[key]===measured[key]?'passed':'failed',
      measured?.[key]===undefined?`${key} är inte uppmätt.`:value[key]===measured[key]?`${key} stämmer med filen.`:`${key} avviker från filen.`);
  }
  if(value.video){
    for(const key of ['fps','frames','durationMs','hasAudio'])add('video.'+key,measured?.video?.[key]===undefined?'unverified':value.video[key]===measured.video[key]?'passed':'failed',
      measured?.video?.[key]===undefined?`${key} är inte uppmätt.`:value.video[key]===measured.video[key]?`${key} stämmer med filmen.`:`${key} avviker från filmen.`);
    add('v3.fps',value.video.fps===24?'passed':'failed','V3:s videoplan använder 24 bildrutor per sekund.');
    if(requireSilent)add('silent',measured?.video?.hasAudio===undefined?'unverified':measured.video.hasAudio?'failed':'passed','Stumt underlag ska sakna ljudspår.');
  }
  const link=(key,expected)=>add('binding.'+key,expected===undefined||value.binding[key]===undefined?'unverified':value.binding[key]===expected?'passed':'failed',
    expected===undefined||value.binding[key]===undefined?`Bindningen ${key} är inte verifierad.`:value.binding[key]===expected?`${key} matchar.`:`${key} matchar inte.`);
  if(value.kind==='dealer-video')link('dealerVersion',dealerVersion);
  if(['table','chair'].includes(value.kind))link('tableId',tableId);
  if(['dealer-reference','dealer-video','table','chair'].includes(value.kind))link('calibrationId',calibrationId);
  // A transform is a declared placement, not a proof of physical contact or perspective.
  if(['table','chair'].includes(value.kind))add('placement', 'unverified','Placering och fysisk passning behöver granskas i den bundna scenen.');
  return {status:checks.some(row=>row.status==='failed')?'failed':checks.some(row=>row.status==='unverified')?'unverified':'passed',checks};
}
