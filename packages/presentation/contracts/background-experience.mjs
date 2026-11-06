import {normalizeBackgroundAnimationProfile,resolveBackgroundAnimationProfile} from './background-animation-profile.mjs';
import {validateMediaStandardV3} from './media-standard-v3.mjs';

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hash=/^[a-f0-9]{64}$/;
const fail=()=>{throw Object.assign(Error('Bakgrundsupplevelsen måste höra till exakt bakgrundsversion och registrerade mediefiler.'),{statusCode:422});};
function exact(value,keys){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!==[...keys].sort().join(','))fail();
}
function canonical(value,depth=0){
  if(depth>14)fail();
  if(value===null||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value);
  if(!value||typeof value!=='object'||Object.getOwnPropertySymbols(value).length)fail();
  if(Object.values(Object.getOwnPropertyDescriptors(value)).some(row=>!Object.hasOwn(row,'value')))fail();
  if(Array.isArray(value))return '['+value.map(item=>canonical(item,depth+1)).join(',')+']';
  if(![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail();
  return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key],depth+1)).join(',')+'}';
}
/** Local file names are provenance only. Only these scoped IDs authorize media reads. */
export function backgroundExperienceAssetIds(value){
  return value?[value.backgroundId,...value.media.map(row=>row.assetId)]:[];
}
// Zones, anchors and masks are fractions of the image. A frozen package keeps four decimals:
// 1/10 000 of a 1920 px background is 0.19 px, so the placement is the same while the
// characters cost far less after compression. Rounding never moves a zone outside the image
// or an anchor outside its zone, and a clip's zoneRect follows its zone exactly. The shape
// is unchanged, so every reader reads it as before. Anything the validator would refuse
// after rounding (a tiny mask, a clip near the aspect bound) keeps the exact input.
export const BACKGROUND_EXPERIENCE_DECIMALS=4;
const step=10**BACKGROUND_EXPERIENCE_DECIMALS,round=n=>Math.round(n*step)/step;
function compactRect([x,y,width,height]){
  const left=round(x),top=round(y);
  return [left,top,Math.min(round(width),round(1-left)),Math.min(round(height),round(1-top))];
}
/** Same experience with zone geometry in BACKGROUND_EXPERIENCE_DECIMALS. Idempotent. */
export function compactBackgroundExperience(value){
  let checked;
  try{checked=validateBackgroundExperience(value);}catch{return value;}
  const next=structuredClone(checked),rects=new Map();
  for(const zone of next.profile.zones){
    const rect=compactRect(zone.rect),[left,top,width,height]=rect;
    rects.set(zone.id,rect);zone.rect=rect;
    zone.anchor=[Math.min(round(zone.anchor[0]),round(left+width)),Math.min(round(zone.anchor[1]),round(top+height))];
    if(zone.mask)zone.mask={polygons:zone.mask.polygons.map(points=>points.map(point=>point.map(round)))};
  }
  for(const effect of next.profile.effects)if(effect.clip)effect.clip.zoneRect=[...rects.get(effect.zoneId)];
  try{return validateBackgroundExperience(next);}catch{return value;}
}
/** The same environment: equal after compact geometry. An experience frozen before compaction
 * and its unchanged saved source are the same experience. */
export function sameBackgroundExperience(left,right){
  try{return canonical(compactBackgroundExperience(left))===canonical(compactBackgroundExperience(right));}catch{return false;}
}
export function validateBackgroundExperience(value,{assets,allowed}={}){
  // Bound both parser work and the frozen package; there is no script, URL or provider field.
  if(canonical(value).length>65536)fail();
  exact(value,['schemaVersion','versionId','backgroundId','sourceManifest','profile','media']);
  if(value.schemaVersion!==1||!uuid.test(value.versionId)||!uuid.test(value.backgroundId))fail();
  let profile,manifest;
  try{profile=normalizeBackgroundAnimationProfile(value.profile);manifest=validateMediaStandardV3(value.sourceManifest);}catch{fail();}
  // Fail closed on unknown keys/modes instead of silently reducing a future schedule to a loop.
  if(canonical(profile)!==canonical(value.profile)||canonical(manifest)!==canonical(value.sourceManifest))fail();
  if(manifest.kind!=='background'||!manifest.contentType.startsWith('image/')
    ||['assetVersion','sha256','width','height'].some(key=>profile.source[key]!==manifest[key]))fail();
  if(resolveBackgroundAnimationProfile(profile,profile.source).effects.some(row=>row.effect.enabled&&row.status!=='ready'))fail();
  if(allowed!==undefined&&(!Array.isArray(allowed)||!allowed.includes(value.backgroundId)))fail();
  const references=new Map();
  for(const effect of profile.effects)if(effect.clip){
    if(effect.clip.backgroundSha256!==manifest.sha256)fail();
    const zone=profile.zones.find(row=>row.id===effect.zoneId);
    if(canonical(effect.clip.zoneRect)!==canonical(zone.rect))fail();
    const previous=references.get(effect.clip.sha256);
    if(previous&&canonical(previous)!==canonical({kind:'video',value:effect.clip}))fail();
    references.set(effect.clip.sha256,{kind:'video',value:effect.clip});
  }
  for(const audio of profile.experience?.audio??[]){
    if(audio.backgroundSha256!==manifest.sha256)fail();
    const previous=references.get(audio.sha256);
    if(previous&&(previous.kind!=='audio'||previous.value.durationMs!==audio.durationMs))fail();
    references.set(audio.sha256,{kind:'audio',value:audio});
  }
  if(!Array.isArray(value.media)||value.media.length!==references.size||value.media.length>16)fail();
  const seen=new Set(),ids=new Set();
  for(const row of value.media){
    exact(row,['sha256','assetId']);
    if(!hash.test(row.sha256)||!uuid.test(row.assetId)||!references.has(row.sha256)||seen.has(row.sha256)||ids.has(row.assetId)||row.assetId===value.backgroundId)fail();
    seen.add(row.sha256);ids.add(row.assetId);
  }
  if(assets!==undefined){
    if(!Array.isArray(assets))fail();
    const source=assets.find(row=>row.id===value.backgroundId);
    if(!source||source.role!=='background'||['sha256','size','contentType','width','height'].some(key=>source[key]!==manifest[key]))fail();
    for(const binding of value.media){
      const asset=assets.find(row=>row.id===binding.assetId),reference=references.get(binding.sha256);
      if(!asset||asset.sha256!==binding.sha256)fail();
      if(reference.kind==='video'){
        const clip=reference.value;
        if(asset.role!=='background'||asset.contentType!=='video/mp4'||asset.width!==clip.width||asset.height!==clip.height
          ||asset.video?.hasAudio!==false||asset.video.fps!==clip.fps||!Number.isFinite(asset.video.durationMs)||Math.abs(asset.video.durationMs-clip.durationMs)>0.001)fail();
      } else if(asset.role!=='background-audio'||asset.contentType!=='audio/wav'||!Number.isFinite(asset.audio?.durationMs)||Math.abs(asset.audio.durationMs-reference.value.durationMs)>0.001)fail();
    }
  }
  return {...structuredClone(value),sourceManifest:manifest,profile};
}
