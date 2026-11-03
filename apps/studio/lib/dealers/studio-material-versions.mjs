// Private, immutable workbench assets. They are not playable scene layers.
import {validateMediaStandardV3} from '../../../../packages/presentation/contracts/media-standard-v3.mjs';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hash=/^[a-f0-9]{64}$/;
export const STUDIO_MATERIAL_ROLES=Object.freeze(['background','table','chair']);
const fail=()=>{throw Object.assign(Error('Ogiltig materialversion.'),{code:'forge_invalid_version',statusCode:422});};
export function validateStudioMaterial(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||value.kind!=='studio-material'||!uuid.test(value.id)
    ||!STUDIO_MATERIAL_ROLES.includes(value.role)||typeof value.label!=='string'||!value.label.trim()||value.label.length>120
    ||!hash.test(value.sha256)||!hash.test(value.requestHash)||!Number.isSafeInteger(value.size)||value.size<16||value.size>4*1024*1024
    ||!Number.isSafeInteger(value.createdAt)||value.createdAt<0||![value.width,value.height].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384))fail();
  const extension={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[value.contentType];
  if(!extension||typeof value.pathname!=='string'||!new RegExp('^croupier/media/dealers/[a-z][a-z0-9-]{0,39}/source/studio-material/'+value.id+'/'+value.sha256+'\\.'+extension+'$').test(value.pathname))fail();
  let manifest=null;
  if(value.manifest!=null){
    try{manifest=validateMediaStandardV3(value.manifest);}catch{fail();}
    if(manifest.kind!==value.role||['sha256','size','contentType','width','height'].some(key=>manifest[key]!==value[key]))fail();
  }
  return {kind:'studio-material',id:value.id,role:value.role,label:value.label.trim(),pathname:value.pathname,sha256:value.sha256,size:value.size,
    contentType:value.contentType,width:value.width,height:value.height,createdAt:value.createdAt,requestHash:value.requestHash,manifest};
}
export function validateStudioMaterials(values=[]){
  if(!Array.isArray(values)||values.length>200)fail();
  const ids=new Set();return values.map(value=>{const item=validateStudioMaterial(value);if(ids.has(item.id))fail();ids.add(item.id);return item;});
}
