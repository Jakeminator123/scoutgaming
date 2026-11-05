// Studions fasta basePath. Lokalt och på www.scoutgaming.tech ligger studion under /skapa
// (next.config.mjs, vercel.json). Ingen variabel väljer vägen. Ren modul: webbläsaren och servern
// importerar samma värde, eftersom Next bara prefixar <Link> och inte fetch, <a href> eller <img src>.
export const SKAPA_BASE_PATH = '/skapa';

/** '/api/media/x' → '/skapa/api/media/x'. Bara absoluta sökvägar inom studion, aldrig en annan värd. */
export function skapaUrl(path) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) {
    throw new TypeError('skapaUrl tar en sökväg som börjar med ett snedstreck');
  }
  if (path === SKAPA_BASE_PATH || path.startsWith(`${SKAPA_BASE_PATH}/`) || path.startsWith(`${SKAPA_BASE_PATH}?`)) {
    throw new TypeError('Sökvägen har redan basePath');
  }
  return path === '/' ? SKAPA_BASE_PATH : `${SKAPA_BASE_PATH}${path}`;
}

/** Sökvägen utan basePath ('/skapa/api/x' → '/api/x'), eller null om den ligger utanför studion. */
export function withoutBasePath(pathname) {
  if (typeof pathname !== 'string') return null;
  if (pathname === SKAPA_BASE_PATH) return '/';
  return pathname.startsWith(`${SKAPA_BASE_PATH}/`) ? pathname.slice(SKAPA_BASE_PATH.length) : null;
}
