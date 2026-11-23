// 368e/Kevin 20 Nov: the CDN in front of the lab (Cloudflare) cached back-office API answers, so the user list
// could be served to a browser without a login. Every answer under /api/ and /bo/ from croupier, web and game,
// therefore says Cache-Control: no-store, whatever the route itself set. An answer that is already private
// (per-player lip-sync audio and pieces the browser may keep for a few minutes) stays as it is: a shared cache
// never stores a private answer. Static files and media outside /api/ and /bo/ keep their own caching.
// This file is copied byte-identical to game/vendor/croupier/no-store.mjs for the game process (test/no-store.mjs).
export const NO_STORE_PATH = /^\/(?:api|bo)(?:\/|$)/;
const shareable = (v) => !/\b(?:no-store|private)\b/i.test(String(v ?? ''));

/** call once per request, before any route writes: true when the answer to `pathname` is marked no-store */
export function noStoreFor(pathname, res) {
  if (!NO_STORE_PATH.test(String(pathname ?? ''))) return false;
  res.setHeader('Cache-Control', 'no-store');
  const writeHead = res.writeHead;
  res.writeHead = function (status, ...rest) {
    // the headers given to writeHead win over setHeader, so the same rule is applied to them (on a copy: a route
    // may pass a shared constant)
    const args = rest.map((h) => {
      if (!h || typeof h !== 'object') return h;
      if (Array.isArray(h)) {
        const flat = h.slice();
        for (let i = 0; i + 1 < flat.length; i += 2) if (String(flat[i]).toLowerCase() === 'cache-control' && shareable(flat[i + 1])) flat[i + 1] = 'no-store';
        return flat;
      }
      const copy = { ...h };
      for (const k of Object.keys(copy)) if (k.toLowerCase() === 'cache-control' && shareable(copy[k])) copy[k] = 'no-store';
      return copy;
    });
    if (shareable(this.getHeader('cache-control'))) this.setHeader('Cache-Control', 'no-store');
    return writeHead.call(this, status, ...args);
  };
  return true;
}
