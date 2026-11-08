import { validatePublicOperatorRooms } from '../../../../../packages/presentation/contracts/operator-rooms-contract.mjs';
import { roomCardImage, roomDealerPortrait, roomEnvironment, roomIllustrationImage } from '../../../../../packages/presentation/contracts/room-environment.mjs';
import { gameStartPath } from '../../../../../packages/navigation/game-entry.mjs';

// The room card's picture, in order: the published environment's miljöbild, the published background, and
// last this design illustration. A published picture is shown as the engine's small copy (≈640 px WebP) when the
// catalogue names one, with the full file as `fullImage` for a card whose small copy fails. The bet profile no
// longer picks a picture (Jakob 2026-10-29). The asset base lives here, inside client/lobby, so the public build
// rewrites it to /lobby/_assets/lobby/ like every other lobby image (client/build.mjs).
const lobbyImages = '/admin/_assets/lobby/images/lobby/';
const fallbackIllustration = Object.freeze({ image: lobbyImages + 'room-salongen.png', alt: 'Klassiskt blackjackrum i valnöt och mässing' });
/** The internal lobby (/admin/lobby) is staff-facing; the public build's catalog (runtime/public-lobby-catalog.mjs) exports false. */
export const staffLobby = true;

/**
 * Bolagets egen bakgrund när det ännu saknar en bild: två färgtoner räknade ur bolagets id, alltid samma för samma
 * bolag. Ingen fil och inget anrop; bolaget har ett eget utseende från det att det skapas.
 */
export function operatorTint(id) {
  let hash = 2166136261;
  for (const char of String(id)) { hash ^= char.codePointAt(0); hash = Math.imul(hash, 16777619) >>> 0; }
  const first = hash % 360, second = (first + 40 + (hash >>> 9) % 80) % 360;
  return `radial-gradient(120% 85% at 15% 0%, hsl(${first} 60% 30% / .85), transparent 62%), radial-gradient(95% 75% at 100% 100%, hsl(${second} 65% 24% / .9), transparent 66%), linear-gradient(160deg, hsl(${first} 35% 11%), hsl(${second} 30% 7%))`;
}

export function roomIllustration() {
  return { ...fallbackIllustration };
}

/** A room card's dealer line: the spelbord is the room, so its sole dealer is named, otherwise counted. */
export function roomDealerLine(dealers = []) {
  return dealers.length === 1 ? `Dealer: ${dealers[0].name}` : `${dealers.length} dealers`;
}

/** Validate the published subcatalog, never use administration objects as playable data. */
export function parseLobbyCatalog(payload) {
  if (payload?.schemaVersion !== 1 || payload.source !== 'registered'
    || !Array.isArray(payload.lobby?.catalogs) || payload.lobby.catalogs.length > 1000) {
    throw new Error('Ogiltig spelkatalog');
  }
  const operators = [], rooms = [], dealerMap = new Map(), seen = new Set();
  for (const raw of payload.lobby.catalogs) {
    const catalog = validatePublicOperatorRooms(raw);
    const { slug, name } = catalog.operator;
    if (seen.has(slug)) throw new Error('Dubblerat spelbolag');
    seen.add(slug);
    const dealerIds = new Set();
    // Bolagets bild är dess första spelbords publicerade bild: ingen egen fil, och inget som inte redan är publicerat.
    let picture;
    for (const room of catalog.rooms) {
      const environment = roomEnvironment(room, slug), original = roomIllustrationImage(room, slug) ?? environment.image;
      const small = original && roomCardImage(room, slug), image = small ?? original;
      const pictures = image ? { image, ...(small ? { fullImage: original } : {}) } : {};
      picture ??= image && pictures;
      // Lobbymedia (v47): only the contract helper builds a portrait, for exactly the dealer id its row names.
      const portraitOf = dealer => {
        const portrait = roomDealerPortrait(room, dealer.id, slug);
        return portrait ? { portrait } : {};
      };
      for (const dealer of room.dealers) {
        dealerIds.add(dealer.id);
        const known = dealerMap.get(dealer.id);
        // The first room names the dealer; a later room may supply the portrait the first one lacked.
        if (!known) dealerMap.set(dealer.id, { id: dealer.id, name: dealer.label, ...portraitOf(dealer) });
        else if (!known.portrait) Object.assign(known, portraitOf(dealer));
      }
      rooms.push({
        id: room.id, key: `${slug}:${room.id}`, operatorId: slug, name: room.name,
        game: room.game ?? 'blackjack', presentation: room.presentation.label,
        environmentLabel: environment.label, environmentFixed: environment.fixed, environmentKind: environment.kind,
        ...pictures,
        ...(room.limitPreset ? { limitPreset: room.limitPreset } : {}), illustration: roomIllustration(),
        // Without published game settings the room is shown as being prepared and offers no game start.
        // A status this build does not know is treated the same: no game start.
        ...(Object.hasOwn(room, 'status') ? { preparing: true } : {}),
        dealerDefault: room.dealerDefault,
        dealers: room.dealers.map(dealer => ({ ...dealer, name: dealer.label, ...portraitOf(dealer) })),
        playUrl: room.playUrl,
      });
    }
    operators.push({
      id: slug, name, monogram: Array.from(name)[0]?.toLocaleUpperCase('sv') ?? '',
      status: catalog.rooms.length ? 'open' : 'empty',
      roomIds: catalog.rooms.map(room => `${slug}:${room.id}`), dealerIds: [...dealerIds],
      ...(picture || {}),
    });
  }
  return { operators, rooms, dealers: [...dealerMap.values()] };
}

export async function loadLobbyCatalog({ fetchImpl = fetch, signal } = {}) {
  const response = await fetchImpl('/admin/_data/catalog', {
    headers: { accept: 'application/json' }, cache: 'no-store', credentials: 'same-origin',
    redirect: 'error', signal,
  });
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403
    ? 'Din session har gått ut. Logga in i administrationen igen.'
    : 'Spelkatalogen kan inte hämtas just nu. Försök igen.');
  const text = await response.text();
  if (text.length > 8_000_000) throw new Error('Spelkatalogen är för stor.');
  return parseLobbyCatalog(JSON.parse(text));
}

/** URL room IDs are scoped by the published operator, never inferred or defaulted. */
export function lobbyQuerySelection(catalog, search = '') {
  const query = new URLSearchParams(search);
  const operatorId = query.getAll('operator').length === 1 ? query.get('operator') : null;
  const roomValues = [...query.getAll('room'), ...query.getAll('table')];
  const roomId = roomValues.length === 1 ? roomValues[0] : null;
  const dealerId = query.getAll('dealer').length === 1 ? query.get('dealer') : null;
  const { operator, room } = lobbySelection(catalog, {
    operatorId, roomKey: operatorId && roomId ? operatorId + ':' + roomId : null,
  });
  return {
    operatorId: operator?.id ?? null, roomKey: room?.key ?? null,
    dealerId: room?.dealers.some(row => row.id === dealerId) ? dealerId : null,
    unavailable: query.has('operator') && !operator || roomValues.length > 0 && !room
      || query.has('dealer') && !room?.dealers.some(row => row.id === dealerId),
  };
}
/** Derive each step from the selected parent; stale IDs never broaden access. */
export function lobbySelection(catalog, { operatorId = null, roomKey = null, dealerId = null } = {}) {
  const operator = catalog.operators.find(row => row.id === operatorId) ?? null;
  const availableRooms = catalog.rooms.filter(row => row.operatorId === operator?.id);
  const room = availableRooms.find(row => row.key === roomKey) ?? null;
  const availableDealers = room?.dealers ?? [];
  const dealer = availableDealers.find(row => row.id === dealerId) ?? null;
  return { operator, room, dealer, availableRooms, availableDealers };
}

/** Both tenant and room membership must still match when rendering a launch link.
 * The published playUrl is the engine's room contract; the link itself is the one game start. */
export function playUrlFor({ operator, room, dealer }) {
  if (room.preparing) return undefined;
  if (room.operatorId !== operator.id || !operator.roomIds.includes(room.key)
    || !room.dealers.some(row => row.id === dealer.id)) return undefined;
  const published = `/play/${room.game}?` + new URLSearchParams({ operator: operator.id, table: room.id });
  if (room.playUrl !== published) return undefined;
  return gameStartPath({ game: room.game, operator: operator.id, table: room.id, dealer: dealer.id });
}
