import { createStudioMediaApi } from './studio-media-api.mjs';
import { studioNativeRuntime, nativeStudioErrorResponse } from './studio-native-runtime.mjs';
import { getPrivateMedia } from './cloud-media-store.mjs';
import { validateLayerAsset } from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {createLayerAssetDeletion} from './layer-asset-deletion.mjs';
import {adminMediaPreview,adminMediaResponse} from './admin-media-response.mjs';

// Reuse the native media endpoint's session, scope, origin, bounded body and
// re-authorization checks. No unauthenticated path can expose the private library.
export function createLayerAssetApi(runtime, {privateMedia = getPrivateMedia} = {}) {
  const base = runtime.config.apiBase === '/api/admin' ? '/api' : '/admin-app/api';
  const media = createStudioMediaApi({...runtime, uploads:runtime.layerUploads,
    layerDeletion:runtime.layerDeletion??createLayerAssetDeletion({repository:runtime.repository,mutationTransaction:runtime.mutationTransaction}),
    videoRegistry: async () => ({assets:(await runtime.repository.readDocument('project'))?.value.layerAssets ?? []}),
    videoResponse: async (id, request, {preview = false} = {}) => {
      // Arkiverat material visas också (galleriets Används inte), tills det tas bort.
      const project = (await runtime.repository.readDocument('project'))?.value;
      const asset = project?.layerAssets?.find(row => row.id === id) ?? project?.layerAssetTrash?.find(row => row.asset?.id === id)?.asset;
      if (!asset) return new Response(null,{status:404,headers:{'Cache-Control':'private, no-store','Vary':'Cookie'}});
      const {pathname,sha256,size,contentType} = validateLayerAsset(asset);
      const record = {provider:'vercel-blob',pathname,sha256,size,contentType}, read = lookup => privateMedia(record,lookup);
      return preview ? adminMediaPreview(read,request,record) : adminMediaResponse(read,request,record);
    }, baseOverride:`${base}/layer-assets`});
  return media;
}
export async function handleNativeLayerAssets(request) {
  try {return await createLayerAssetApi(await studioNativeRuntime()).handle(request);}
  catch (error) {return nativeStudioErrorResponse(error);}
}
