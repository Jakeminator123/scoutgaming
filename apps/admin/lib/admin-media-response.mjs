import {revalidatePrivateMedia} from '../../../packages/studio-registry/server/private-media-revalidation.mjs';
import {restoreLobbyConditional} from './lobby-conditional-request.mjs';

// Private Admin bytes of one saved record: a layer asset, or a Dealer Studio version's material. Call only after the
// route's fresh authorization and record lookup. The record's sha256 binds the response, so the browser may store the
// file but must ask on every use (private-media-revalidation.mjs): a 304 costs the same authorization and live record
// as the bytes, a removed material answers 404 and a logged-out browser 401, and neither gets its stored copy shown.
// Responses are never for a shared cache; one without the verified identity stays no-store.
const perSession=response=>{response.headers.set('Vary','Cookie');return response;};

export async function adminMediaResponse(read,request,{sha256}) {
  const conditional=restoreLobbyConditional(request);
  return perSession(await revalidatePrivateMedia(await read(conditional),conditional,sha256));
}

const PREVIEW_WIDTH=800,PREVIEW_SOURCES=new Set(['image/png','image/jpeg','image/webp']);
const loadSharp=async()=>(await import('sharp')).default;

/** A card-sized WebP of the same file, drawn on request and kept only by the browser. Its validator is the source's:
 * the source is verified as for a full read before a 304 or a drawing, and a different drawing needs a new address.
 * The preview only saves bytes, so a file that cannot be drawn is served whole, uncached, for the card to still show it. */
export async function adminMediaPreview(read,request,{sha256,contentType},{imageLibrary=loadSharp}={}) {
  const conditional=restoreLobbyConditional(request),wholeHeaders=new Headers(conditional.headers);
  wholeHeaders.delete('range');wholeHeaders.delete('if-range');
  const whole=new Request(conditional,{headers:wholeHeaders});
  const source=await revalidatePrivateMedia(await read(whole),whole,sha256);
  if(source.status!==200||!PREVIEW_SOURCES.has(contentType))return perSession(source);
  const headers=new Headers(source.headers);
  headers.delete('Accept-Ranges');headers.delete('Content-Length');headers.set('Content-Type','image/webp');
  if(request.method==='HEAD')return perSession(new Response(null,{status:200,headers}));
  const original=Buffer.from(await source.arrayBuffer());
  try {
    const sharp=await imageLibrary();
    const preview=await sharp(original).rotate().resize({width:PREVIEW_WIDTH,withoutEnlargement:true}).webp({quality:80}).toBuffer();
    headers.set('Content-Length',String(preview.length));
    return perSession(new Response(preview,{status:200,headers}));
  } catch {
    console.warn('admin_media_preview_unavailable',{contentType});
    const served=new Headers(source.headers);served.set('Cache-Control','private, no-store');
    return perSession(new Response(original,{status:200,headers:served}));
  }
}
