import {isCanonicalWebMediaPath, WEB_MEDIA_ABSENCE_HEADER} from '../../../packages/studio-registry/web-media-aliases.mjs';

// The frontend keeps Git bytes only until the exact scoped row is registered.
// The opt-in reader proves absence/access and selects bytes from one snapshot.
export async function webMediaAliasResponse(media, pathname, request) {
  if (!isCanonicalWebMediaPath(pathname)) return null;
  const headers = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  if (!['GET','HEAD'].includes(request.method) || request.headers.has('next-action'))
    return new Response(null,{status:405,headers:{...headers,Allow:'GET, HEAD'}});
  try {
    const response = await media.publicMediaResponse(pathname,request,{rejectNonPublic:true});
    if (response === null) return new Response(null,{status:404,headers:{...headers,[WEB_MEDIA_ABSENCE_HEADER]:'unregistered'}});
    return response instanceof Response ? response : new Response(null,{status:503,headers});
  } catch {
    return new Response(null,{status:503,headers});
  }
}
