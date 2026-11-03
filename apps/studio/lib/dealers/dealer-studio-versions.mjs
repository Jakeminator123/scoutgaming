// Standard V3 is independent of the Forge profile's storage schema version.
// Versions are immutable candidates, never approvals or runtime bindings.
import { validateLayerAsset } from '../../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {validateMediaStandardV3,checkMediaStandardV3} from '../../../../packages/presentation/contracts/media-standard-v3.mjs';
import {validateStudioMaterial} from './studio-material-versions.mjs';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hash = /^[a-f0-9]{64}$/;
const fail = () => { throw Object.assign(Error('Ogiltig studioversion.'), {code:'forge_invalid_version',statusCode:422}); };
export function studioText(value, max, required = false) {
  if (typeof value !== 'string' || value.length > max || required && !value.trim()) fail();
  return value.trim();
}
export function validateStudioFraming(value = {}) {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['fit','zoom','x','y'].includes(key)))fail();
  const framing = {fit:value.fit ?? 'contain',zoom:value.zoom ?? 1,x:value.x ?? 0,y:value.y ?? 0};
  if (!['contain','cover'].includes(framing.fit) || !Number.isFinite(framing.zoom) || framing.zoom < 1 || framing.zoom > 2
    || ![framing.x,framing.y].every(n => Number.isFinite(n) && Math.abs(n) <= .5)) fail();
  return framing;
}
export function validateStudioVersions(input = []) {
  if (!Array.isArray(input) || input.length > 100) fail();
  const ids = new Set();
  return input.map((value,index) => {
    if (!value || !uuid.test(value.id) || ids.has(value.id) || value.standardVersion !== 3 || value.sequence !== index + 1
      || !Number.isSafeInteger(value.createdAt) || value.createdAt < 0 || !hash.test(value.requestHash)) fail();
    ids.add(value.id);
    let source = null;
    if (value.source) {
      const row = value.source;
      if (!['image','video'].includes(row.kind) || !hash.test(row.sha256) || !Number.isSafeInteger(row.size) || row.size < 16
        || typeof row.pathname !== 'string' || !row.pathname.startsWith('croupier/media/dealers/')) fail();
      source = {kind:row.kind,pathname:row.pathname,sha256:row.sha256,size:row.size,contentType:row.contentType};
      if (row.kind === 'image') {
        if (!['image/png','image/jpeg','image/webp'].includes(row.contentType)
          || ![row.width,row.height].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384)) fail();
        Object.assign(source,{width:row.width,height:row.height});
      } else {
        if (!uuid.test(row.id) || !['video/mp4','video/webm'].includes(row.contentType) || typeof row.revision !== 'string') fail();
        Object.assign(source,{id:row.id,revision:row.revision});
        if(row.video!==undefined){
          const v=row.video;
          if(![row.width,row.height].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384)||!v||typeof v.hasAudio!=='boolean'
            ||Object.keys(v).some(key=>!['hasAudio','fps','frames','durationMs'].includes(key)))fail();
          const fields=['fps','frames','durationMs'];
          if(fields.some(key=>v[key]!==undefined)&&(!fields.every(key=>Number.isFinite(v[key])&&v[key]>0)||!Number.isSafeInteger(v.frames)||v.fps>240
            ||Math.abs(v.frames/v.fps*1000-v.durationMs)>1000/v.fps+1))fail();
          Object.assign(source,{width:row.width,height:row.height,video:{...v}});
        }
      }
    }
    const layer = (role) => {
      if (!value[role]) return null;
      const asset = value[role].kind==='studio-material'?validateStudioMaterial(value[role]):validateLayerAsset(value[role]);
      if (asset.role !== role) fail();
      return asset;
    };
    const manifests={};
    if(value.manifests!==undefined){
      if(!value.manifests||Array.isArray(value.manifests)||Object.keys(value.manifests).some(key=>!['source','background','table','chair'].includes(key)))fail();
      for(const [role,manifest] of Object.entries(value.manifests)){try{manifests[role]=validateMediaStandardV3(manifest);}catch{fail();}}
    }
    return {id:value.id,standardVersion:3,sequence:value.sequence,title:studioText(value.title,120,true),description:studioText(value.description,2000),
      createdAt:value.createdAt,requestHash:value.requestHash,source,framing:validateStudioFraming(value.framing),background:layer('background'),table:layer('table'),chair:layer('chair'),manifests};
  });
}

export function studioVersionCompatibility(version) {
  return Object.fromEntries(['source','background','table','chair'].map(role=>{
    const material=version[role],manifest=version.manifests?.[role];
    return [role,material?checkMediaStandardV3(manifest,material,{requireSilent:role==='source'&&material.kind==='video',
      ...(role==='chair'?{tableId:version.manifests?.table?.binding.tableId}:{})}):
      {status:'unverified',checks:[{id:'missing',status:'unverified',detail:'Inget material är bundet till versionen.'}]}];
  }));
}
