import {createHash} from 'node:crypto';
import {readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {validateLayerAsset} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {currentPresentationMaterials} from '../../../packages/presentation/server/current-presentation-materials.mjs';
import {canonicalStudioJson} from '../../../packages/studio-registry/server/document-contract.mjs';
import {CARD_IMAGE_SOURCES,cardImageVersion} from '../../../packages/presentation/contracts/room-environment.mjs';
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
// allowlist and publication checks, the version being cardImageVersion (the original's sha256 and the drawing settings).

// The allowlist is the whole anonymous catalogue of the company (about 3 s per read), so the whole list (a yes and
// a no alike) is reused per company for at most 15 s. Every request first reads the current publication uncached
// (resolve below), and the list is bound to that read's publication key: the package revision and a hash of Admin's
// saved administration document, both from the same read. A republish or an Admin change such as a spelbord taken out
// of play changes the key, and the next picture reads the catalogue again at once; an id outside the list is
// answered from the list and never makes a read. A read is joined only by requests that saw the same key, and it is
// started only after a request saw that key, so it never answers with a catalogue from before that publication.
// A failed or empty read keeps the list already held. What the cache can delay is only a change the key does not
// see (the project document, or the store's settings heads): at most 15 s from the start of the read.
// En avpublicerad bild kan synas i högst 15 s.
export const PUBLIC_LAYERS_CACHE_MS=15_000;
/** Companies kept at most; the least recently used goes first. */
export const PUBLIC_LAYERS_CACHE_LIMIT=100;

/** The version of the catalogue's inputs that the publication read already holds: package revision and a hash of the
 * saved administration (rooms, their state and lanes). Cheap: no catalogue, no extra query. */
export function publicationKey(context) {
  const administration=context.administration===undefined?'-':createHash('sha256').update(canonicalStudioJson(context.administration)).digest('hex').slice(0,32);
  return `${context.package.revision}:${administration}`;
}

export function createPublishedLayerAssets({readCurrentContext,privateMedia,publicLayers=null,cardImage=createCardImageCache(),now=Date.now}) {
  if(typeof readCurrentContext!=='function'||typeof privateMedia!=='function')throw TypeError('Explicit uncached scoped material reader required');
  if(publicLayers!==null&&typeof publicLayers!=='function')throw TypeError('Invalid public layer reader');
  if(typeof cardImage!=='function')throw TypeError('Invalid card image reader');
  if(typeof now!=='function')throw TypeError('Invalid clock');
  const noStore={'Cache-Control':'private, no-store'};
  // One map per company: {list:{key,at,value}|null, reading:{key,promise}|null}. The only cache and the only sharing.
  const allowlists=new Map();
  function companyEntry(slug){
    const entry=allowlists.get(slug)??{list:null,reading:null};
    allowlists.delete(slug);allowlists.set(slug,entry);
    if(allowlists.size>PUBLIC_LAYERS_CACHE_LIMIT)allowlists.delete(allowlists.keys().next().value);
    return entry;
  }
  function allowlist(slug,key){
    const entry=companyEntry(slug),list=entry.list;
    if(list?.key===key){const age=now()-list.at;if(age>=0&&age<PUBLIC_LAYERS_CACHE_MS)return Promise.resolve(list.value);}
    if(entry.reading?.key===key)return entry.reading.promise;
    // `at` is the start: the list is never kept longer than 15 s after the catalogue could last have been read.
    const reading={key},at=now();
    reading.promise=Promise.resolve().then(()=>publicLayers(slug)).then(value=>{
      const usable=value?.ids instanceof Set?value:null;
      if(usable&&entry.reading===reading)entry.list={key,at,value:usable};
      return usable;
    }).finally(()=>{if(entry.reading===reading)entry.reading=null;});
    entry.reading=reading;
    return reading.promise;
  }
  async function resolve(slug,id,{keyed=false}={}){
    const context=await readCurrentContext(slug);
    if(!context?.operator||!context.package)return {status:404};
    if(context.package.operatorId!==context.operator.id)throw Error('Invalid operator publication');
    const pack=readPackagePresentation(context.package),asset=pack?.assets.find(row=>row.id===id);
    if(!asset)return {status:404};
    if(!context.materials)throw Error('Current scoped materials required');
    if(!currentPresentationMaterials(pack,context.materials).assets.some(row=>row.id===id))return {status:410};
    return {asset:validateLayerAsset(asset),revision:context.package.revision,...(keyed?{key:publicationKey(context)}:{})};
  }
  // Without a player session only a layer the anonymous room catalogue publishes is read, bound to that
  // catalogue's package revision and the publication key above. False leaves the answer to the caller's sign-in gate.
  async function isPublic(slug,id,{asset,revision,key}){
    if(!asset)return false;
    try{const published=await allowlist(slug,key);return Boolean(published?.ids.has(id)&&published.packageRevision===revision);}
    catch{return false;}
  }
  const handle=async function handle(request,{anonymous=false}={}) {
    const url=new URL(request.url),match=/^\/api\/presentation\/layers\/([a-z][a-z0-9-]{0,62})\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?:\/card-([a-f0-9]{16})\.webp)?$/.exec(url.pathname);
    if(!match)return null;
    const readable=['GET','HEAD'].includes(request.method);
    if(anonymous&&(!publicLayers||!readable||url.search))return null;
    if(!readable)return new Response(null,{status:405,headers:{...noStore,Allow:'GET, HEAD'}});
    if(url.search)return new Response(null,{status:400,headers:noStore});
    let current;
    try{current=await resolve(match[1],match[2],{keyed:anonymous});}
    catch{return anonymous?null:Response.json({error:'presentation_asset_unavailable'},{status:503,headers:noStore});}
    if(anonymous&&!await isPublic(match[1],match[2],current))return null;
    if(match[3])return card(request,match[1],match[2],match[3],anonymous,current);
    let response;
    try {
      const {asset,status,revision}=current;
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
  return handle;
  // The small picture. Its address carries the original's hash and the drawing settings, but the browser asks again
  // on every reuse (`private, no-cache` with an ETag, answered 304 from here), exactly like the original: who may read it is decided
  // on every request, so a removed or replaced material answers 404/410 at once and no stored drawing outlives it.
  async function card(request,slug,id,version,anonymous,current) {
    try {
      const {asset,status,revision}=current;
      if(!asset)return new Response(null,{status,headers:noStore});
      const {pathname,sha256,size,contentType}=asset;
      // An original past the drawing limit has no small copy: 404, and the lobby card shows the original.
      if(cardImageVersion(sha256)!==version||!CARD_IMAGE_SOURCES.has(contentType)||!(size<=CARD_IMAGE.maxSourceBytes))return new Response(null,{status:404,headers:noStore});
      // The ETag carries the settings version too: a changed width or quality is never answered 304 with the old drawing.
      const etag=`"card-${sha256}-${CARD_IMAGE.settingsVersion}"`,headers={'Content-Type':'image/webp','Cache-Control':'private, no-cache',
        ETag:etag,'X-Content-Type-Options':'nosniff'};
      if(noneMatch(request.headers.get('if-none-match'),etag))return new Response(null,{status:304,headers});
      // HEAD answers 200 at once only for a drawing already in the cache. Otherwise it answers exactly as GET would
      // (the drawing is made and kept, or 404/410/503), without the body.
      const drawn=request.method==='HEAD'?cardImage.peek?.(sha256):undefined;
      if(drawn)return new Response(null,{status:200,headers:{...headers,'Content-Length':String(drawn.length)}});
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
      return new Response(request.method==='HEAD'?null:bytes,{status:200,headers:{...headers,'Content-Length':String(bytes.length)}});
    }catch(error){
      // A full queue: try again shortly; the lobby card shows the original meanwhile (catalogue-artwork.tsx).
      const retry=error?.code==='card_image_busy'?{'Retry-After':'5'}:{};
      return Response.json({error:'presentation_asset_unavailable'},{status:503,headers:{...noStore,...retry}});
    }
  }
}
