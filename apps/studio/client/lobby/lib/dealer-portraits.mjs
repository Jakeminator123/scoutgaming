// Lobby artwork only. A portrait never adds dealers to a published room or grants launch access; the
// registered catalog remains the authority for every choice.
//
// The published catalog can carry lobbymedia per dealer (capability v47): a room's `portraits` row names a
// dealer id with its lobby still and silent loop in the room's package, and catalog.mjs turns it into
// `dealer.portrait` through roomDealerPortrait (room-environment.mjs). A dealer without that row gets the
// name placeholder (components/dealer-portrait.tsx), never someone else's portrait. The lobby shows only
// the catalogue's dealers: there are no hand-made portraits or locked teasers. The room's `illustration`
// belongs to the environment, never to a dealer.
const assets = '/admin/_assets/lobby/';
export const portraitBackdrop = `${assets}images/lobby/room-salongen.png`;

// One object per catalogue portrait, so a re-rendered card keeps the same `clips` array and its idle timer
// (hooks/use-portrait-video.ts) is not restarted on every render.
const catalogPortraits = new WeakMap();

// The catalogue's lobbymedia for this dealer when published, otherwise nothing.
export function portraitFor(dealer) {
  const media = dealer.portrait;
  if (!media?.image) return undefined;
  const cached = catalogPortraits.get(media);
  if (cached?.id === dealer.id && cached.name === dealer.name && cached.image === media.image) return cached;
  const portrait = { id: dealer.id, name: dealer.name, image: media.image, clips: media.clip ? [media.clip] : [] };
  catalogPortraits.set(media, portrait);
  return portrait;
}
