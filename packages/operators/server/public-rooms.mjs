import { isOperatorSlug } from '../../navigation/operator-slug.mjs';
import { clipCompositing } from '../../presentation/runtime/presentation-composition.mjs';
import { selectableLayerBases } from '../../presentation/contracts/background-playback-policy.mjs';
import { ROOM_LIMIT_PRESETS } from '../../presentation/contracts/room-game-config.mjs';
import { CARD_IMAGE, CARD_IMAGE_SOURCES, cardImageVersion, roomPictureId } from '../../presentation/contracts/room-environment.mjs';

const unavailable = () => { throw Error('operator_rooms_unavailable'); };
class UnplayableOperatorRooms extends Error {
  constructor(slug) { super('operator_rooms_unavailable'); this.operatorSlug = slug; }
}
export function isUnplayableOperatorRooms(error, slug) {
  return error instanceof UnplayableOperatorRooms && error.operatorSlug === slug;
}
const UNPLAYABLE_SELECTION_ERRORS = new Set(['presentation_dealer_unavailable', 'presentation_dealer_not_configured',
  'presentation_dealer_mismatch', 'presentation_lane_unavailable']);
export function supportsIndependentLayers(selection, frozen, dealerId, game='blackjack') {
  if (selection.presentation === 'original' || !selection.composition) return false;
  const dealer = frozen.registeredDealers?.find(item => item.id === dealerId);
  if (!dealer) return false;
  const composited = media => Boolean(media && clipCompositing(media.classification.compositing));
  if(game==='roulette') return !dealer.rouletteIdle||composited(dealer.rouletteIdle.base)&&dealer.rouletteIdle.variants.every(composited);
  if(game!=='blackjack') return false;
  if (!composited(dealer.idle)) return false;
  const policy = frozen.playback?.dealerIdlePolicies?.find(item => item.dealerId === dealerId)?.policy;
  // Every weighted base uses its own keying settings or the legacy default.
  // Historical full-frame metadata does not revoke explicit layer grants.
  return !policy || policy.base.every(item => composited(frozen.playback.media.find(media => media.id === item.videoId)));
}
function publicLayer(selection, role, independentLayers, defaults) {
  const composition = selection.composition, source = composition?.[role];
  const enabled = independentLayers && source?.enabled === true
    && (role !== 'background' || source.mode !== 'baked' || source.allowed.length > 0);
  // Table clips named by tablePlayback stay granted but are never offered as a table.
  const offered = enabled && role === 'table' ? selectableLayerBases(source.allowed, composition.tablePlayback, source.default) : source?.allowed;
  const allowed = enabled ? offered.map(id => {
    const asset = composition.assets.find(item => item.id === id && item.role === role);
    if (!asset) unavailable();
    return { id, label: asset.label };
  }) : [];
  const preferred = role === 'table' ? defaults.tableValue : defaults.backgroundValue;
  const value = allowed.some(item => item.id === preferred) ? preferred
    : allowed.some(item => item.id === source?.default) ? source.default : null;
  // The public contract describes the selected independent asset, while the
  // historical package retains its original baked marker unchanged.
  const mode = role === 'background' && enabled && source.mode === 'baked'
    ? (composition.assets.find(item => item.id === (value ?? allowed[0].id)).contentType.startsWith('video/') ? 'video' : 'image')
    : source?.mode;
  return { enabled, default: value, allowed, ...(role === 'background' ? { mode: enabled ? mode : 'baked' } : {}) };
}

/** The bound tables whose game settings have a published head (operator store), or null when the store
 * cannot say: then only the binding is judged. Best effort like the bet profiles: a failed read never takes
 * the catalogue down, and the shared table still refuses at entry. */
export async function readRoomConfigHeads(store, pack) {
  if (typeof store?.getPublishedRoomConfigHeads !== 'function' || !Object.keys(pack?.branding?.roomGameConfigVersions ?? {}).length) return null;
  try { const heads = await store.getPublishedRoomConfigHeads(pack); return heads instanceof Set ? heads : null; }
  catch (error) { console.warn('operator_rooms_config_heads_unavailable', { operatorId: pack.operatorId, code: error?.code ?? 'error' }); return null; }
}
/** Same judgement as the shared table's room_config_missing: no binding, or a binding without a published head. */
export function roomSettingsMissing(pack, roomId, heads) {
  return !Object.hasOwn(pack?.branding?.roomGameConfigVersions ?? {}, roomId) || heads instanceof Set && !heads.has(roomId);
}

/** The room card's small picture (≈640 px WebP the engine draws from the published file, served at
 * `/api/presentation/layers/<bolag>/<id>/card-<version>.webp`): the card picture's id and its version (cardImageVersion),
 * or null when the card has no drawable published image. An original past CARD_IMAGE.maxSourceBytes has no small copy
 * (the engine answers 404), so the card shows the original at once. The id is one this catalogue already publishes. */
export function roomCardImageVersion(room, assets) {
  const id = roomPictureId(room), asset = id && assets?.find(item => item.id === id);
  if (!asset || !CARD_IMAGE_SOURCES.has(asset.contentType) || !/^[a-f0-9]{64}$/.test(asset.sha256 ?? '')
    || !(Number.isSafeInteger(asset.size) && asset.size > 0 && asset.size <= CARD_IMAGE.maxSourceBytes)) return null;
  return { id, version: cardImageVersion(asset.sha256) };
}

/** The layer ids this anonymous catalogue itself publishes: each room's miljöbild, lobby portraits and every
 * dealer's offered table and background. The public allowlist for anonymous layer reads
 * (`/api/presentation/layers/<bolag>/<id>`); every other material of the package keeps the sign-in gate. */
export function publicCatalogLayerIds(catalog) {
  const ids = new Set();
  for (const room of catalog?.rooms ?? []) {
    if (typeof room.illustration === 'string') ids.add(room.illustration);
    for (const portrait of room.portraits ?? []) { ids.add(portrait.still); if (portrait.loop) ids.add(portrait.loop); }
    for (const dealer of room.dealers ?? []) for (const role of ['table', 'background'])
      for (const item of dealer[role]?.allowed ?? []) ids.add(item.id);
  }
  return ids;
}

/** Anonymous read-only directory. Its store is the same validated, scoped
 * operator store used by the public name endpoint. No fixture rooms, draft
 * presentation fallback, private media, player state or launch tokens. */
export function createPublicOperatorRooms({ store = null, policy = null } = {}) {
  if (store !== null && (typeof store.getOperatorBySlug !== 'function' || typeof store.getCurrentPackage !== 'function')
    || store?.getPublishedRoomLimitPresets !== undefined && typeof store.getPublishedRoomLimitPresets !== 'function'
    || store?.getPublishedRoomConfigHeads !== undefined && typeof store.getPublishedRoomConfigHeads !== 'function'
    || policy !== null && (typeof policy.readSaved !== 'function' || typeof policy.readGameConfiguration !== 'function')) throw TypeError('Invalid operator rooms reader');
  async function read(slug) {
    if (!isOperatorSlug(slug)) return null;
    if (!store || !policy) unavailable();
    // Engines started without the Studio policy have no Studio storage runtime. Keep their public
    // unavailable response independent of modules from that optional runtime.
    const [{ createGameEntrySelector }, { listPackageRooms }, { readPackagePresentation }, { resolvePlayerSelection }, { validatePublicOperatorRooms }] = await Promise.all([
      import('../../presentation/server/game-entry-selector.mjs'), import('../../presentation/server/package-rooms.mjs'), import('../../presentation/server/presentation-package.mjs'),
      import('../../presentation/runtime/player-choices.mjs'), import('../../presentation/contracts/operator-rooms-contract.mjs'),
    ]);
    const operator = await store.getOperatorBySlug(slug);
    if (!operator || operator.status !== 'active' || operator.slug !== slug) return null;
    const pack = await store.getCurrentPackage(operator.id);
    const result = { schemaVersion: 1, operator: { slug, name: operator.name }, packageRevision: pack?.revision ?? null, rooms: [] };
    if (!pack) return validatePublicOperatorRooms(result, { operatorSlug: slug });
    if (pack.operatorId !== operator.id) unavailable();
    const frozen = readPackagePresentation(pack);
    if (!frozen) return validatePublicOperatorRooms(result, { operatorSlug: slug });
    const saved = await policy.readSaved();
    const rooms = listPackageRooms({ administration: saved.administration, package: pack, operatorId: operator.id }).filter(room => room.state === 'live');
    // The bet profile in each room's published game settings, for the lobby's room picture. A store
    // without game settings, or a profile this build does not know, gives the room no profile.
    // Best effort: the picture must never take the catalogue down, so a failed read gives the default
    // picture and a warning (the failure code only), never a 503 for the rooms or Admin's catalogue.
    let limitPresets = new Map();
    if (rooms.length && store.getPublishedRoomLimitPresets) {
      try { limitPresets = await store.getPublishedRoomLimitPresets(pack); }
      catch (error) { console.warn('operator_rooms_limit_presets_unavailable', { operator: slug, code: error?.code ?? 'error' }); }
      if (!(limitPresets instanceof Map)) limitPresets = new Map();
    }
    const heads = rooms.length ? await readRoomConfigHeads(store, pack) : null;
    // All choices in this response use the same saved snapshot and immutable
    // package. Delegate exact room ownership, version and renderer checks to
    // the actual game selector instead of duplicating its authority.
    const select = createGameEntrySelector({
      policy: { readSaved: async () => saved, readGameConfiguration: policy.readGameConfiguration },
      packages: { resolve: async () => ({ operator, package: pack }) }, log: () => {}, game:'any',
    });
    // Ownership and frozen-package validation have already passed. This selector
    // uses only the saved inputs above; storage errors must never receive this
    // operator-specific marker or be hidden by the public directory.
    async function playableEntry(query) {
      let entry;
      try { entry = await select(query); }
      catch (error) {
        if (error?.message === 'Registered cloud presentation required'
          || error?.statusCode === 503 && UNPLAYABLE_SELECTION_ERRORS.has(error.message)) throw new UnplayableOperatorRooms(slug);
        throw error;
      }
      if (entry.status === 404) throw new UnplayableOperatorRooms(slug);
      return entry;
    }
    for (const room of rooms) {
      const game = room.game ?? 'blackjack';
      if (!pack.games?.includes(game)) continue;
      const query = new URLSearchParams({ operator: slug, table: room.id });
      const base = await playableEntry(query);
      if (base.status !== 200 || base.selection.roomId !== room.id) unavailable();
      const initial = resolvePlayerSelection({ choices: base.selection.choices, currentDealer: base.selection.dealer,
        branding: base.selection.branding, composition: base.selection.composition });
      const lane = frozen.lanes.find(item => item.id === room.presentationLaneId), dealers = [];
      for (const id of base.selection.choices.dealers) {
        query.set('dealer', id);
        const entry = await playableEntry(query), selection = entry.selection;
        if (entry.status !== 200 || selection?.dealer !== id || selection.roomId !== room.id || selection.packageRevision !== pack.revision) unavailable();
        const label = frozen.registeredDealers?.find(item => item.id === id)?.label;
        if (!label) unavailable();
        const independentLayers = supportsIndependentLayers(selection, frozen, id, game);
        const defaults = resolvePlayerSelection({ choices: selection.choices, currentDealer: id,
          branding: selection.branding, composition: selection.composition });
        dealers.push({ id, label, presentation: selection.presentation, independentLayers,
          table: publicLayer(selection, 'table', independentLayers, defaults),
          background: publicLayer(selection, 'background', independentLayers, defaults) });
      }
      const limitPreset = limitPresets.get(room.id);
      // The frozen lane's miljöbild; the package validator has already checked that it is an illustration in this package.
      const illustration = typeof lane.illustration === 'string' && frozen.assets.some(item => item.id === lane.illustration && item.role === 'illustration') ? lane.illustration : null;
      // Lobbymedia (capability v47): each published dealer's lobby still and silent loop, as `portrait` material ids in
      // this package, for the lobby's dealer card only. A dealer without them keeps the lobby's name placeholder.
      const portraitAsset = assetId => typeof assetId === 'string' && frozen.assets.some(item => item.id === assetId && item.role === 'portrait');
      const portraits = dealers.flatMap(({ id }) => {
        const lobby = frozen.registeredDealers?.find(item => item.id === id)?.lobby;
        return lobby && portraitAsset(lobby.still) ? [{ id, still: lobby.still, loop: portraitAsset(lobby.loop) ? lobby.loop : null }] : [];
      });
      // The shared table admits a blackjack seat only with the package's game settings binding and its published
      // head (services/game/shared-room/shared-room-access.mjs room_config_missing): without them the room is being prepared.
      const preparing = game === 'blackjack' && roomSettingsMissing(pack, room.id, heads);
      const row = { id: room.id, name: room.name, laneId: room.gameLaneId, ...(game === 'roulette' ? {game} : {}),
        ...(Object.hasOwn(ROOM_LIMIT_PRESETS, limitPreset ?? '') ? { limitPreset } : {}), ...(illustration ? { illustration } : {}), ...(portraits.length ? { portraits } : {}), ...(preparing ? { status: 'preparing' } : {}),
        presentation: { id: lane.id, label: lane.label }, dealerDefault: initial.dealer, dealers,
        playUrl: `/play/${game}?` + new URLSearchParams({ operator: slug, table: room.id }).toString() };
      const cardImage = roomCardImageVersion(row, frozen.assets);
      result.rooms.push(cardImage ? { ...row, cardImage } : row);
    }
    return validatePublicOperatorRooms(result, { operatorSlug: slug });
  }
  return Object.freeze({ read });
}
