import {readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {validateLayerAsset} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {currentPresentationMaterials} from '../../../packages/presentation/server/current-presentation-materials.mjs';
import {canonicalStudioJson} from '../../../packages/studio-registry/server/document-contract.mjs';

export function createPublishedLayerAssets({readCurrentContext,privateMedia}) {
  if(typeof readCurrentContext!=='function'||typeof privateMedia!=='function')throw TypeError('Explicit uncached scoped material reader required');
  const noStore={'Cache-Control':'private, no-store'};
  async function resolve(slug,id){
    const context=await readCurrentContext(slug);
    if(!context?.operator||!context.package)return {status:404};
    if(context.package.operatorId!==context.operator.id)throw Error('Invalid operator publication');
    const pack=readPackagePresentation(context.package),asset=pack?.assets.find(row=>row.id===id);
    if(!asset)return {status:404};
    if(!context.materials)throw Error('Current scoped materials required');
    if(!currentPresentationMaterials(pack,context.materials).assets.some(row=>row.id===id))return {status:410};
    return {asset:validateLayerAsset(asset)};
  }
  return async function handle(request) {
    const url=new URL(request.url),match=/^\/api\/presentation\/layers\/([a-z][a-z0-9-]{0,62})\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(url.pathname);
    if(!match)return null;
    if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{...noStore,Allow:'GET, HEAD'}});
    if(url.search)return new Response(null,{status:400,headers:noStore});
    let response;
    try {
      const {asset,status}=await resolve(match[1],match[2]);
      if(!asset)return new Response(null,{status,headers:noStore});
      const {pathname,sha256,size,contentType}=validateLayerAsset(asset);
      response=await privateMedia({provider:'vercel-blob',pathname,sha256,size,contentType},request);
      const latest=await resolve(match[1],match[2]);
      if(!latest.asset||canonicalStudioJson(latest.asset)!==canonicalStudioJson(asset)){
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
