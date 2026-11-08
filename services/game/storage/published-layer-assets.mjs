import {readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {validateLayerAsset} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {currentPresentationMaterials} from '../../../packages/presentation/server/current-presentation-materials.mjs';
import {canonicalStudioJson} from '../../../packages/studio-registry/server/document-contract.mjs';
import {CARD_IMAGE_SOURCES} from '../../../packages/presentation/contracts/room-environment.mjs';
import {CARD_IMAGE,createCardImageCache,readCardImageSource} from './layer-card-image.mjs';

/** RFC 9110 13.1.2 If-None-Match: `*`, or a list of entity tags compared weakly (a `W/` prefix is ignored). */
export function noneMatch(header,etag) {
  if(typeof header!=='string'||!header.trim())return false;
  if(header.trim()==='*')return true;
  const opaque=etag.replace(/^W\//,'');
  return [...header.matchAll(/(?:W\/)?("[^"]*")/g)].some(([,tag])=>tag===opaque);
}

// `publicLayers(slug)` answers {packageRevision, ids} from the anonymous room catalogue: the public allowlist.
// `<id>/card-<version>.webp` is the lobby card's small picture of the same layer (layer-card-image.mjs): the same
// allowlist and publication checks, the version being the first 16 hex of the published file's sha256.

// The allowlist is the whole anonymous catalogue of the company (about 3 s per read), so a yes is reused per
// company for a short while. Only a yes is reused: a layer missing from the cached list, an unknown or closed
// company and a failed read always ask the catalogue again, and nothing but a usable list is kept.
// Every request still reads the current publication uncached (resolve below): a closed company, a withdrawn
// material or a new package revision is refused or re-read at once. What the cache can delay is only a change
// that leaves the package and its materials as they are, such as a spelbord taken out of play in Admin
// (another process, so the engine is never told).
// En avpublicerad bild kan synas i högst 15 s.
export const PUBLIC_LAYERS_CACHE_MS=15_000;
/** Companies kept at most; the least recently used goes first. */
export const PUBLIC_LAYERS_CACHE_LIMIT=100;

export function createPublishedLayerAssets({readCurrentContext,privateMedia,publicLayers=null,cardImage=createCardImageCache(),now=Date.now}) {
  if(typeof readCurrentContext!=='function'||typeof privateMedia!=='function')throw TypeError('Explicit uncached scoped material reader required');
  if(publicLayers!==null&&typeof publicLayers!=='function')throw TypeError('Invalid public layer reader');
  if(typeof cardImage!=='function')throw TypeError('Invalid card image reader');
  if(typeof now!=='function')throw TypeError('Invalid clock');
  const noStore={'Cache-Control':'private, no-store'};
  const allowlists=new Map(),reading=new Map();
  // Concurrent misses of one company share one read. A read settled after forgetPublicLayers keeps nothing.
  function readAllowlist(slug){
    let pending=reading.get(slug);
    if(pending)return pending;
    const at=now();
    pending=Promise.resolve().then(()=>publicLayers(slug)).then(value=>{
      const usable=value?.ids instanceof Set?value:null;
      if(reading.get(slug)===pending){
        allowlists.delete(slug);
        if(usable){allowlists.set(slug,{at,value:usable});if(allowlists.size>PUBLIC_LAYERS_CACHE_LIMIT)allowlists.delete(allowlists.keys().next().value);}
      }
      return usable;
    },error=>{if(reading.get(slug)===pending)allowlists.delete(slug);throw error;})
      .finally(()=>{if(reading.get(slug)===pending)reading.delete(slug);});
    reading.set(slug,pending);
    return pending;
  }
  function cachedAllowlist(slug){
    const hit=allowlists.get(slug);
    if(!hit)return null;
    const age=now()-hit.at;
    allowlists.delete(slug);
    if(!(age>=0&&age<PUBLIC_LAYERS_CACHE_MS))return null;
    allowlists.set(slug,hit);
    return hit.value;
  }
  /** For a publication or catalogue change written by this process: the next picture reads the catalogue again. */
  function forgetPublicLayers(slug){allowlists.delete(slug);reading.delete(slug);}
  async function resolve(slug,id){
    const context=await readCurrentContext(slug);
    if(!context?.operator||!context.package)return {status:404};
    if(context.package.operatorId!==context.operator.id)throw Error('Invalid operator publication');
    const pack=readPackagePresentation(context.package),asset=pack?.assets.find(row=>row.id===id);
    if(!asset)return {status:404};
    if(!context.materials)throw Error('Current scoped materials required');
    if(!currentPresentationMaterials(pack,context.materials).assets.some(row=>row.id===id))return {status:410};
    return {asset:validateLayerAsset(asset),revision:context.package.revision};
  }
  // Without a player session only a layer the anonymous room catalogue publishes is read, bound to that
  // catalogue's package revision. Null leaves the answer to the caller's sign-in gate, exactly as before.
  async function publicRevision(request,url,slug,id,{fresh=false}={}){
    if(!publicLayers||!['GET','HEAD'].includes(request.method)||url.search)return null;
    const cached=fresh?null:cachedAllowlist(slug);
    if(cached?.ids.has(id))return {revision:cached.packageRevision,cached:true};
    try{const published=await readAllowlist(slug);return published?.ids.has(id)?{revision:published.packageRevision,cached:false}:null;}
    catch{return null;}
  }
  // A cached yes for another package revision than the current one is asked again once, with a fresh read.
  async function samePublication(request,url,slug,id,published,revision){
    if(published.revision===revision)return true;
    if(!published.cached)return false;
    return (await publicRevision(request,url,slug,id,{fresh:true}))?.revision===revision;
  }
  const handle=async function handle(request,{anonymous=false}={}) {
    const url=new URL(request.url),match=/^\/api\/presentation\/layers\/([a-z][a-z0-9-]{0,62})\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?:\/card-([a-f0-9]{16})\.webp)?$/.exec(url.pathname);
    if(!match)return null;
    const published=anonymous?await publicRevision(request,url,match[1],match[2]):null;
    if(anonymous&&published===null)return null;
    if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{...noStore,Allow:'GET, HEAD'}});
    if(url.search)return new Response(null,{status:400,headers:noStore});
    if(match[3])return card(request,match[1],match[2],match[3],anonymous,published);
    let response;
    try {
      const {asset,status,revision}=await resolve(match[1],match[2]);
      if(anonymous&&(!asset||!await samePublication(request,url,match[1],match[2],published,revision)))return null;
      if(!asset)return new Response(null,{status,headers:noStore});
      const {pathname,sha256,size,contentType}=validateLayerAsset(asset);
      response=await privateMedia({provider:'vercel-blob',pathname,sha256,size,contentType},request);
      const latest=await resolve(match[1],match[2]);
      if(!latest.asset||canonicalStudioJson(latest.asset)!==canonicalStudioJson(asset)||anonymous&&latest.revision!==revision){
        try{await response.body?.cancel();}catch{}
        return new Response(null,{status:latest.status??410,headers:noStore});
      }
      const headers=new Headers(response.headers);
      // Every reuse still resolves the current publication above. Only exact,
      // hash-verified bytes may be retained by this browser, never a shared CDN.
      headers.set('Cache-Control',[200,206,304].includes(response.status)&&headers.get('etag')==='"sha256-'+sha256+'"'
        ?'private, no-cache, must-revalidate':'private, no-store');
      return new Response(response.body,{status:response.status,headers});
    }catch{try{await response?.body?.cancel();}catch{}return Response.json({error:'presentation_asset_unavailable'},{status:503,headers:noStore});}
  };
  return Object.assign(handle,{forgetPublicLayers});
  // The small picture. Its address carries the original's hash, but the browser asks again on every reuse
  // (`private, no-cache` with an ETag, answered 304 from here), exactly like the original: who may read it is decided
  // on every request, so a removed or replaced material answers 404/410 at once and no stored drawing outlives it.
  async function card(request,slug,id,version,anonymous,published) {
    try {
      const {asset,status,revision}=await resolve(slug,id);
      if(anonymous&&(!asset||!await samePublication(request,new URL(request.url),slug,id,published,revision)))return null;
      if(!asset)return new Response(null,{status,headers:noStore});
      const {pathname,sha256,size,contentType}=asset;
      // An original past the drawing limit has no small copy: 404, and the lobby card shows the original.
      if(sha256.slice(0,16)!==version||!CARD_IMAGE_SOURCES.has(contentType)||!(size<=CARD_IMAGE.maxSourceBytes))return new Response(null,{status:404,headers:noStore});
      const etag=`"card-${sha256}"`,headers={'Content-Type':'image/webp','Cache-Control':'private, no-cache',
        ETag:etag,'X-Content-Type-Options':'nosniff'};
      if(noneMatch(request.headers.get('if-none-match'),etag))return new Response(null,{status:304,headers});
      // HEAD never reads or draws: the length only when the drawing is already in the cache.
      if(request.method==='HEAD'){
        const drawn=cardImage.peek?.(sha256);
        return new Response(null,{status:200,headers:{...headers,...(drawn?{'Content-Length':String(drawn.length)}:{})}});
      }
      // The original is read whole and hash-verified by the private reader; range and validators are not passed on.
      const source=new Headers(request.headers);
      for(const name of ['range','if-range','if-none-match','if-match','if-modified-since','if-unmodified-since'])source.delete(name);
      const bytes=await cardImage(sha256,async({signal}={})=>{
        const response=await privateMedia({provider:'vercel-blob',pathname,sha256,size,contentType},new Request(request.url,{method:'GET',headers:source,signal}));
        if(response.status!==200||response.headers.get('etag')!=='"sha256-'+sha256+'"'){try{await response.body?.cancel();}catch{}throw Error('card_image_source_unavailable');}
        return readCardImageSource(response,Math.min(size,CARD_IMAGE.maxSourceBytes));
      },{contentType});
      const latest=await resolve(slug,id);
      if(!latest.asset||canonicalStudioJson(latest.asset)!==canonicalStudioJson(asset)||anonymous&&latest.revision!==revision)
        return new Response(null,{status:latest.status??410,headers:noStore});
      return new Response(bytes,{status:200,headers:{...headers,'Content-Length':String(bytes.length)}});
    }catch(error){
      // A full queue: try again shortly; the lobby card shows the original meanwhile (catalogue-artwork.tsx).
      const retry=error?.code==='card_image_busy'?{'Retry-After':'5'}:{};
      return Response.json({error:'presentation_asset_unavailable'},{status:503,headers:{...noStore,...retry}});
    }
  }
}
