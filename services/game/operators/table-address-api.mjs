// Ett spelbords stabila adress /{bolag}/{spel}/{spelbord} (operatörsvägen, P3). Adressen är bara en
// omdirigering till dagens start: den ändrar varken spelets start, behörigheten eller bolagsbindningen.
//   - aktuellt namn, rätt spel  → 307 /game?game={spel}&operator={bolag}&table={rum}, med de godkända
//     parametrarna (approvedGameQuery, till exempel launch) oförändrade;
//   - gammalt namn eller fel spel → 308 till bordets nuvarande adress, samma parametrar;
//   - okänt bolag, okänt namn, ett bord som inte är live i bolagets aktuella paket och ett lager utan
//     Studio 028 → samma 404 som för ett okänt bolag i dag (OPERATOR_NOT_FOUND_HTML), så svaret
//     inte visar vad som saknas.
// En väg som inte har adressens form ger null (inte vår väg) utan att fråga databasen. Varje mål är
// en relativ väg på samma origin som byggs av adressens egna delar; inget värde ur frågan blir ett mål.
import { OPERATOR_NOT_FOUND_HTML } from '../../../packages/navigation/operator-entry.mjs';
import { approvedGameQuery, GAME_START_PATH } from '../../../packages/navigation/game-entry.mjs';
import { parseTableAddressPath, tableAddressPath } from '../../../packages/navigation/table-address.mjs';

// The address supplies these three; the same keys in the query never override it.
const ADDRESS_KEYS = ['game', 'operator', 'table'];
const headers = extra => ({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', ...extra });

/** The approved query of the request (approvedGameQuery) without the keys the address owns. */
function carriedQuery(url) {
  const approved = approvedGameQuery(url.searchParams, { origin: url.origin });
  for (const key of ADDRESS_KEYS) approved.delete(key);
  return approved;
}

/**
 * store: the engine's scoped operator store (getOperatorBySlug, resolveTableAddress, getCurrentPackage),
 * or null without Studio storage. Returns a function from a Request to a Response, or null when the
 * path is not a table address.
 */
export function createTableAddressApi({ store = null } = {}) {
  const usable = store !== null && ['getOperatorBySlug', 'resolveTableAddress', 'getCurrentPackage'].every(name => typeof store?.[name] === 'function');
  const notFound = request => new Response(request.method === 'HEAD' ? null : OPERATOR_NOT_FOUND_HTML,
    { status: 404, headers: headers({ 'Content-Type': 'text/html; charset=utf-8' }) });
  const redirect = (status, location) => new Response(null, { status, headers: headers({ Location: location }) });

  // The table behind a valid address, or null for every kind of absence.
  async function lookup({ operator: slug, address }) {
    if (!usable) return null;
    const operator = await store.getOperatorBySlug(slug);
    if (!operator || operator.status !== 'active' || operator.slug !== slug) return null;
    const found = await store.resolveTableAddress(operator.id, address);
    if (!found || typeof found.roomId !== 'string') return null;
    const pack = await store.getCurrentPackage(operator.id);
    if (!pack || pack.operatorId !== operator.id || !Array.isArray(pack.rooms) || !pack.tables?.includes(found.roomId)) return null;
    const room = pack.rooms.find(item => item?.id === found.roomId);
    if (!room || room.state !== 'live') return null;
    const game = Object.hasOwn(room, 'game') ? room.game : 'blackjack';
    if (!pack.games?.includes(game)) return null;
    return { roomId: found.roomId, game, state: found.state, current: found.current };
  }

  return async function response(request) {
    const url = new URL(request.url);
    const parsed = parseTableAddressPath(url.pathname);
    if (!parsed) return null;
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: headers({ Allow: 'GET, HEAD' }) });
    let table;
    try { table = await lookup(parsed); }
    catch { return new Response(request.method === 'HEAD' ? null : 'Spelbordet kunde inte öppnas. Försök igen om en stund.',
      { status: 503, headers: headers({ 'Content-Type': 'text/plain; charset=utf-8' }) }); }
    if (!table) return notFound(request);
    const carried = carriedQuery(url);
    if (table.state !== 'current' || table.game !== parsed.game || table.current !== parsed.address) {
      let canonical;
      try { canonical = tableAddressPath({ operator: parsed.operator, game: table.game, address: table.current }); }
      catch { return notFound(request); } // A table without a current name has no address to lead to.
      const text = carried.toString();
      return redirect(308, canonical + (text ? `?${text}` : ''));
    }
    const start = new URLSearchParams({ game: table.game, operator: parsed.operator, table: table.roomId });
    for (const [key, value] of carried) start.append(key, value);
    return redirect(307, `${GAME_START_PATH}?${start}`);
  };
}
