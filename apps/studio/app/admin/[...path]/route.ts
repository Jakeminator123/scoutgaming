import { isRedirectError } from 'next/dist/client/components/redirect-error';
import { getURLFromRedirectError } from 'next/dist/client/components/redirect';
import { authorizeUiPage } from '../../../lib/ui-server';
import { errorResponse } from '../../../lib/http-guard.mjs';
import { serveDesignPreview, designPreviewHeaders, designPreviewAuthRedirect } from '../../../lib/design-preview.mjs';
import { oldAdminRedirect } from '../../../lib/admin-old-addresses.mjs';
import { serveDesignCatalog } from '../../../lib/design-preview-catalog.mjs';
import { studioNativeRuntime, nativeStudioErrorResponse, nativeStudioAdminConfiguration } from '../../../lib/studio-native-runtime.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Rutten bär det som inte är sidor: katalogen och filerna (_data, _assets) och den interna lobbyn. En annan adress
// är en gammal Admin-adress (ett bokmärke, /admin/ny/...) och skickas till sin nya efter samma behörighetsprövning.
const RESOURCES = new Set(['_data', '_assets', 'lobby']);

async function respond(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const path = (await context.params).path;
  try {
    if (!RESOURCES.has(path[0])) {
      await authorizeUiPage(new Request(request.url, { method: 'GET', headers: request.headers, signal: request.signal }));
      const url = new URL(request.url);
      return oldAdminRedirect(`/admin/${path.join('/')}${url.search}`, designPreviewHeaders);
    }
    if (path.join('/') === '_data/catalog') return await serveDesignCatalog(request, {
      authorize: authorizeUiPage, readCatalog: async () => (await studioNativeRuntime()).readDesignCatalog(),
    });
    return await serveDesignPreview(request, path, {
      authorize: authorizeUiPage,
      readMedia: async (alias, mediaRequest) => (await studioNativeRuntime()).publicMediaResponse(alias, mediaRequest, { rejectNonPublic: true }),
    });
  } catch (error) {
    if (isRedirectError(error)) {
      const response = designPreviewAuthRedirect(getURLFromRedirectError(error), {
        publicOrigin: nativeStudioAdminConfiguration()?.allowedOrigins[0],
        resource: path[0] === '_data' || path[0] === '_assets',
      });
      if (response) return response;
      throw error;
    }
    const response = path[0]==='_data' ? nativeStudioErrorResponse(error) : errorResponse(error);
    for (const [name, value] of Object.entries(designPreviewHeaders)) response.headers.set(name, value);
    return response;
  }
}
export { respond as GET, respond as HEAD };
