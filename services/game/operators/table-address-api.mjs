// Ett spelbords stabila adress /{bolag}/{spel}/{spelbord} (operatörsvägen, P3). Adressen är bara en
// omdirigering till dagens start: den ändrar varken spelets start, behörigheten eller bolagsbindningen.
//   - aktuellt namn, rätt spel  → 307 /game?game={spel}&operator={bolag}&table={rum}, med de godkända
//     parametrarna (approvedGameQuery, till exempel launch) oförändrade;
//   - gammalt namn eller fel spel → 307 till bordets nuvarande adress, samma parametrar. Tillfällig, inte
//     308: ett gammalt namn kan senare tas av ett annat bord, och en permanent omdirigering cachas;
//   - okänt bolag, okänt namn, ett bord som inte är live i bolagets aktuella paket, ett lager utan
//     Studio 028 och ett lagringsfel → samma 404 som för ett okänt bolag i dag (OPERATOR_NOT_FOUND_HTML),
//     så svaret inte visar vad som saknas. Lagringsfelet och ett paket som inte kan avgöra bordet
//     (utan rooms, paket före Studio 023) skrivs bara i loggen.
// Ett paket utan rooms ger inget spel: dagens start (game-entry-selector.mjs, resolvePackageRoom i
// package-rooms.mjs) ger 404 för varje uttryckligt bord i ett sådant paket, så adressen gör detsamma.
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
 * store: the engine's scoped operator store (getOperatorBySlug, resolveTableAddress with
 * {withPackage: true}), or null without Studio storage. log: where an undecided table or a storage
 * failure is written. Returns a function from a request ({url, method}: a Request or a plain object, so
 * a method that Request refuses, such as TRACE or CONNECT, still gets 405) to a Response, or null when
 * the path is not a table address.
 */
export function createTableAddressApi({ store = null, log = console } = {}) {
  const usable = store !== null && ['getOperatorBySlug', 'resolveTableAddress'].every(name => typeof store?.[name] === 'function');
  const notFound = request => new Response(request.method === 'HEAD' ? null : OPERATOR_NOT_FOUND_HTML,
    { status: 404, headers: headers({ 'Content-Type': 'text/html; charset=utf-8' }) });
  const redirect = location => new Response(null, { status: 307, headers: headers({ Location: location }) });

  // The table behind a valid address, or null for every kind of absence. Reads: the company, then the
  // name together with the package the store checked it against (one package read).
  async function lookup({ operator: slug, address }) {
    if (!usable) return null;
    const operator = await store.getOperatorBySlug(slug);
    if (!operator || operator.status !== 'active' || operator.slug !== slug) return null;
    const found = await store.resolveTableAddress(operator.id, address, { withPackage: true });
    if (!found || typeof found.roomId !== 'string') return null;
    const pack = found.package;
    if (!pack || pack.operatorId !== operator.id || !Array.isArray(pack.tables) || !pack.tables.includes(found.roomId)) return null;
    // The table is in the package's tables; without its room the package cannot say whether it is live
    // or which game it plays, and today's start refuses it too. The reason goes to the log only.
    const room = Array.isArray(pack.rooms) ? pack.rooms.find(item => item?.id === found.roomId) : undefined;
    if (!room) {
      log.warn?.('table_address_undecided', { operator: slug, packageRevision: pack.revision ?? null,
        reason: Array.isArray(pack.rooms) ? 'room_missing_from_package_rooms' : 'package_without_rooms' });
      return null;
    }
    if (room.state !== 'live') return null;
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
    catch (error) {
      // Outward the same 404 as every other absence: a 503 would tell that the form was valid.
      log.error?.('table_address_lookup_failed', { operator: parsed.operator, code: error?.code ?? 'error' });
      return notFound(request);
    }
    if (!table) return notFound(request);
    const carried = carriedQuery(url);
    if (table.state !== 'current' || table.game !== parsed.game || table.current !== parsed.address) {
      let canonical;
      try { canonical = tableAddressPath({ operator: parsed.operator, game: table.game, address: table.current }); }
      catch { return notFound(request); } // A table without a current name has no address to lead to.
      const text = carried.toString();
      return redirect(canonical + (text ? `?${text}` : ''));
    }
    const start = new URLSearchParams({ game: table.game, operator: parsed.operator, table: table.roomId });
    for (const [key, value] of carried) start.append(key, value);
    return redirect(`${GAME_START_PATH}?${start}`);
  };
}
