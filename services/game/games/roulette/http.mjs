import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import {playerLobbyPath} from '../../../../packages/navigation/player-lobby.mjs';
import {revalidatePrivateMedia} from '../../../../packages/studio-registry/server/private-media-revalidation.mjs';

const tableArtworkPath = '/roulette/assets/roulette-bord.png';
const tableArtworkMediaPath = '/media/site/runtime/roulette/assets/roulette-bord.png';

const files = new Map([
  ['/play/roulette','index.html'], ['/roulette-rules.mjs','rules.mjs'], ['/roulette/round-controller.mjs','round-controller.mjs'], ['/roulette/app.mjs','app.mjs'], ['/roulette/style.css','style.css'], ['/roulette/scene.mjs','scene.mjs'],
  ['/roulette/media.mjs','media.mjs'],
  ['/roulette/table-layout.mjs','table-layout.mjs'],
  ['/roulette/wheel.mjs','wheel.mjs'], ['/roulette/wheel-motion.mjs','wheel-motion.mjs'],
]);
const headers = { 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer', 'X-Robots-Tag':'noindex, nofollow',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; media-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" };
export async function rouletteDocument(req,res,{ authenticated, guestPreview, resolveRoom, publicMediaResponse, mediaOrigin = 'http://local' }) {
  const url = new URL(req.url,'http://local');
  if (['/roulette','/roulette/','/play/roulette/'].includes(url.pathname)) {
    res.writeHead(308,{ ...headers, Location:'/play/roulette'+url.search }); res.end(); return true;
  }
  if (!files.has(url.pathname) && url.pathname !== tableArtworkPath) return false;
  if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405,{...headers,Allow:'GET, HEAD'}); res.end(); return true; }
  const context = Object.fromEntries(url.searchParams);
  if ([...url.searchParams.keys()].some(key=>!['operator','table','dealer'].includes(key)||url.searchParams.getAll(key).length!==1)) {
    res.writeHead(400,headers); res.end('Ogiltigt rumsval.'); return true;
  }
  if (url.pathname === tableArtworkPath) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once('close',abort);
    try {
      if (typeof publicMediaResponse !== 'function') throw Error('Media reader unavailable.');
      const request = new Request(new URL(req.url,mediaOrigin),{method:req.method,headers:req.headers,signal:controller.signal});
      // Revalidate verified bytes before Range can turn a cache hit into 416.
      let lookup = request;
      if (request.headers.has('if-none-match') && request.headers.has('range')) {
        const probeHeaders = new Headers(request.headers);
        probeHeaders.delete('range'); probeHeaders.delete('if-range');
        lookup = new Request(request,{headers:probeHeaders});
      }
      let response = await publicMediaResponse(tableArtworkMediaPath,lookup,{rejectNonPublic:true});
      // This URL is owned by the scoped registry; absence never selects a Git file.
      if (response !== null) {
        if (!(response instanceof Response)) throw Error('Invalid media response.');
        const sha256 = /^"sha256-([a-f0-9]{64})"$/.exec(response.headers.get('etag') ?? '')?.[1];
        response = await revalidatePrivateMedia(response,request,sha256);
        if (lookup !== request && response.status === 200) {
          await response.body?.cancel();
          response = await publicMediaResponse(tableArtworkMediaPath,request,{rejectNonPublic:true});
          // A disappeared registration during the retry is an inconsistent read.
          if (!(response instanceof Response)) throw Error('Media registration changed.');
          const currentSha = /^"sha256-([a-f0-9]{64})"$/.exec(response.headers.get('etag') ?? '')?.[1];
          response = await revalidatePrivateMedia(response,request,currentSha);
        }
        const merged = new Headers(response.headers);
        for (const [key,value] of Object.entries(headers)) merged.set(key,value);
        res.writeHead(response.status,Object.fromEntries(merged));
        if (!response.body) { res.end(); return true; }
        const source = Readable.fromWeb(response.body);
        res.once('close',()=>source.destroy());
        source.once('error',()=>res.destroy());
        source.pipe(res); return true;
      }
      res.writeHead(404,headers); res.end(); return true;
    } catch {
      if (!res.destroyed) { res.writeHead(503,headers); res.end(); }
      return true;
    } finally {
      // A streamed response keeps cancellation wired until the response closes.
      if (!res.headersSent) res.removeListener('close',abort);
    }
  }
  if (url.pathname === '/play/roulette' && resolveRoom && !url.search) {
    res.writeHead(303,{...headers,Location:'/lobby'}); res.end(); return true;
  }
  if (url.pathname === '/play/roulette' && !authenticated && !guestPreview) {
    // Sign-in returns to the room's public address; the selectors are validated above.
    const room = url.search ? '&'+url.search.slice(1) : '';
    res.writeHead(303,{ ...headers,Location:'/player-login?returnTo='+encodeURIComponent('/game?game=roulette'+room) }); res.end(); return true;
  }
  let resolvedRoom;
  if (url.pathname === '/play/roulette' && resolveRoom) {
    try { resolvedRoom=(await resolveRoom(context)).room; }
    catch (error) { res.writeHead(error.statusCode ?? 503,{...headers,'Content-Type':'text/plain; charset=utf-8'}); res.end('Rummet är inte tillgängligt. Öppna ett publicerat rum från lobbyn.'); return true; }
  }
  const name = files.get(url.pathname);
  let content = await readFile(new URL(name === 'rules.mjs' ? './rules.mjs' : `../../public/roulette/${name}`,import.meta.url));
  if(name==='index.html'&&resolvedRoom?.operator) {
    const back=playerLobbyPath({operator:resolvedRoom.operator,room:resolvedRoom.id,dealer:resolvedRoom.dealer});
    content=Buffer.from(content.toString('utf8').replaceAll('href="/lobby"','href="'+back.replaceAll('&','&amp;').replaceAll('"','&quot;')+'"'));
  }
  const type = (name.endsWith('.html') ? 'text/html' : name.endsWith('.css') ? 'text/css' : 'text/javascript')+'; charset=utf-8';
  res.writeHead(200,{ ...headers,'Content-Type':type });
  res.end(req.method === 'HEAD' ? undefined : content); return true;
}
