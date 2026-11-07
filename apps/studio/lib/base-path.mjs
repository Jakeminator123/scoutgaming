// Studions fasta basePath. Lokalt och på www.scoutgaming.tech ligger studion under /studio
// (next.config.mjs, vercel.json). Ingen variabel väljer vägen. Ren modul: webbläsaren och servern
// importerar samma värde, eftersom Next bara prefixar <Link> och inte fetch, <a href> eller <img src>.
export const STUDIO_BASE_PATH = '/studio';

/** '/api/media/x' → '/studio/api/media/x'. Bara absoluta sökvägar inom studion, aldrig en annan värd. */
export function studioUrl(path) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) {
    throw new TypeError('studioUrl tar en sökväg som börjar med ett snedstreck');
  }
  if (path === STUDIO_BASE_PATH || path.startsWith(`${STUDIO_BASE_PATH}/`) || path.startsWith(`${STUDIO_BASE_PATH}?`)) {
    throw new TypeError('Sökvägen har redan basePath');
  }
  return path === '/' ? STUDIO_BASE_PATH : `${STUDIO_BASE_PATH}${path}`;
}

/** Sökvägen utan basePath ('/studio/api/x' → '/api/x'), eller null om den ligger utanför studion. */
export function withoutBasePath(pathname) {
  if (typeof pathname !== 'string') return null;
  if (pathname === STUDIO_BASE_PATH) return '/';
  return pathname.startsWith(`${STUDIO_BASE_PATH}/`) ? pathname.slice(STUDIO_BASE_PATH.length) : null;
}
