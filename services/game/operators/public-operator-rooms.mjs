import { createPublicOperatorRooms as createPublicRoomsReader, publicCatalogLayerIds } from '../../../packages/operators/server/public-rooms.mjs';

const PATH = /^\/api\/operators\/([^/]+)\/rooms$/;

// Game HTTP transport; the shared reader owns the exact frozen room selection.
export function createPublicOperatorRooms(options = {}) {
  const { read } = createPublicRoomsReader(options);
  // Anonymous layer reads ask the same catalogue the lobby reads. A lobby loads several pictures of one
  // company at once; concurrent requests share one read and nothing is kept after it settles.
  const pending = new Map();
  function publicLayers(slug) {
    let layers = pending.get(slug);
    if (!layers) {
      layers = Promise.resolve().then(() => read(slug))
        .then(catalog => catalog && { packageRevision: catalog.packageRevision, ids: publicCatalogLayerIds(catalog) })
        .finally(() => pending.delete(slug));
      pending.set(slug, layers);
    }
    return layers;
  }
  async function handle(req, res, pathname) {
    const match = PATH.exec(pathname);
    if (!match) return false;
    const send = (status, value, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(value));
    };
    if (!['GET', 'HEAD'].includes(req.method)) { send(405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' }); return true; }
    if (new URL(req.url ?? pathname, 'http://local').search) { send(400, { error: 'invalid_query' }); return true; }
    let slug;
    try { slug = decodeURIComponent(match[1]); } catch { slug = ''; }
    try {
      const value = await read(slug);
      send(value ? 200 : 404, value ?? { error: 'not_found' });
    } catch { send(503, { error: 'operator_rooms_unavailable' }); }
    return true;
  }
  return Object.freeze({ read, publicLayers, handle });
}
