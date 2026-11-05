import {readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {validateLayerAsset} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {currentPresentationMaterials} from '../../../packages/presentation/server/current-presentation-materials.mjs';
import {canonicalStudioJson} from '../../../packages/studio-registry/server/document-contract.mjs';

// `publicLayers(slug)` answers {packageRevision, ids} from the anonymous room catalogue: the public allowlist.
export function createPublishedLayerAssets({readCurrentContext,privateMedia,publicLayers=null}) {
  if(typeof readCurrentContext!=='function'||typeof privateMedia!=='function')throw TypeError('Explicit uncached scoped material reader required');
  if(publicLayers!==null&&typeof publicLayers!=='function')throw TypeError('Invalid public layer reader');
  const noStore={'Cache-Control':'private, no-store'};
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
  async function publicRevision(request,url,slug,id){
    if(!publicLayers||!['GET','HEAD'].includes(request.method)||url.search)return null;
    try{const published=await publicLayers(slug);return published?.ids instanceof Set&&published.ids.has(id)?published.packageRevision:null;}
    catch{return null;}
  }
  return async function handle(request,{anonymous=false}={}) {
    const url=new URL(request.url),match=/^\/api\/presentation\/layers\/([a-z][a-z0-9-]{0,62})\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(url.pathname);
    if(!match)return null;
    const published=anonymous?await publicRevision(request,url,match[1],match[2]):null;
    if(anonymous&&published===null)return null;
    if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{...noStore,Allow:'GET, HEAD'}});
    if(url.search)return new Response(null,{status:400,headers:noStore});
    let response;
    try {
      const {asset,status,revision}=await resolve(match[1],match[2]);
      if(anonymous&&(!asset||revision!==published))return null;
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
}
