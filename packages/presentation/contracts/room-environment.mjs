const layerImage = (operatorSlug, id) => `/api/presentation/layers/${encodeURIComponent(operatorSlug)}/${id}`;

/** Published picture types the engine can draw as the card's small WebP (services/game/storage/layer-card-image.mjs). */
export const CARD_IMAGE_SOURCES = new Set(['image/png', 'image/jpeg', 'image/webp']);

/** The drawing both the catalogue and the engine count with. maxSourceBytes: a larger original has no small copy
 * (the catalogue names none, the engine answers 404). settingsVersion: raise it whenever the drawing changes (width,
 * quality, filter), so the address and the ETag change and no browser keeps the old drawing (1..0xffff). */
export const CARD_IMAGE = Object.freeze({ width: 640, quality: 75, maxSourceBytes: 32 * 1024 * 1024, settingsVersion: 1 });

/** The small copy's version in its address: the first 12 hex of the original's sha256 and the settings version as
 * 4 hex, 16 hex in all. The catalogue names it and the engine answers only this exact value. */
export function cardImageVersion(sha256) {
  return sha256.slice(0, 12) + CARD_IMAGE.settingsVersion.toString(16).padStart(4, '0');
}

/** The id of the published background the game starts with: the room's default dealer's
 * default image, only when it is one of that dealer's published choices. */
function defaultBackgroundId(room) {
  if (typeof room.dealerDefault !== 'string') return undefined;
  const background = room.dealers.find(dealer => dealer.id === room.dealerDefault && dealer.independentLayers)?.background;
  if (!background?.enabled || background.mode !== 'image' || !background.default) return undefined;
  return background.allowed.some(item => item.id === background.default) ? background.default : undefined;
}

/** roomEnvironment with the picture as a material id (imageId) instead of an address. */
function environment(room) {
  const dealers = room.dealers;
  const baked = dealers.filter(dealer => !dealer.independentLayers || dealer.background.mode === 'baked');
  if (baked.length === dealers.length) return {
    kind: 'baked', fixed: dealers.length === 1,
    label: dealers.length === 1 ? 'Bakgrund i dealerfilmen' : 'Bakgrunden följer vald dealer',
  };
  if (dealers.some(dealer => dealer.independentLayers && dealer.background.mode !== 'baked' && !dealer.background.enabled)) {
    return { kind: 'variable', fixed: false, label: 'Bakgrund saknas för minst en dealer' };
  }
  const first = dealers[0].background;
  const asset = first.allowed[0];
  const fixed = !baked.length && asset && dealers.every(dealer =>
    dealer.background.allowed.length === 1 && dealer.background.allowed[0].id === asset.id
      && dealer.background.default === asset.id && dealer.background.mode === first.mode);
  if (!fixed) {
    const imageId = defaultBackgroundId(room);
    return { kind: 'variable', fixed: false, label: 'Flera bakgrunder', ...(imageId ? { imageId } : {}) };
  }
  return { kind: first.mode, fixed: true, label: asset.label, ...(first.mode === 'image' ? { imageId: asset.id } : {}) };
}

/** Describe an already validated public room, without turning defaults into grants.
 * A room is fixed only when every dealer has the same sole background; with several
 * choices the card shows the published default background the game starts with.
 * Draft assets and private storage addresses never enter this projection. */
export function roomEnvironment(room, operatorSlug) {
  const { imageId, ...value } = environment(room);
  return imageId ? { ...value, image: layerImage(operatorSlug, imageId) } : value;
}

/** The room's miljöbild: the published environment picture served from the room's package, or undefined.
 * It is shown in the lobby and Admin, never in the game. */
export function roomIllustrationImage(room, operatorSlug) {
  return typeof room?.illustration === 'string' ? layerImage(operatorSlug, room.illustration) : undefined;
}

/** The material id of the room card's picture: the miljöbild, else the environment's published image, or undefined.
 * The engine names the small copy's version for exactly this id (packages/operators/server/public-rooms.mjs). */
export function roomPictureId(room) {
  return typeof room?.illustration === 'string' ? room.illustration : environment(room).imageId;
}

/** The room card's small picture (≈640 px WebP drawn by the engine from the same published file,
 * services/game/storage/layer-card-image.mjs) as {image, fullImage}: the small copy's address and its original's,
 * or undefined when the catalogue names none. The catalogue picks the id (roomPictureId) and the version
 * (cardImageVersion); the client uses them as given. */
export function roomCardImage(room, operatorSlug) {
  const card = room?.cardImage;
  if (!card?.id || !card.version) return undefined;
  const fullImage = layerImage(operatorSlug, card.id);
  return { image: `${fullImage}/card-${card.version}.webp`, fullImage };
}

/** A dealer's published lobbymedia in this room: {image, clip} served from the room's package, or undefined when the
 * catalogue carries none for that exact dealer id. Lobby artwork only: it grants nothing and never reaches the game. */
export function roomDealerPortrait(room, dealerId, operatorSlug) {
  const row = Array.isArray(room?.portraits) ? room.portraits.find(item => item.id === dealerId) : undefined;
  if (!row) return undefined;
  return { image: layerImage(operatorSlug, row.still), ...(row.loop ? { clip: layerImage(operatorSlug, row.loop) } : {}) };
}
