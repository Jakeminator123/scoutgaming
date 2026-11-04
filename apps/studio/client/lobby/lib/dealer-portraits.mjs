// Lobby artwork only. These IDs never add dealers to a published room or grant
// launch access; the registered catalog remains the authority for every choice.
//
// The published catalog can carry lobbymedia per dealer (capability v47): a room's `portraits` row names a
// dealer id with its lobby still and silent loop in the room's package, and catalog.mjs turns it into
// `dealer.portrait` through roomDealerPortrait (room-environment.mjs). That portrait wins. The hand-made list
// below stays only for the locked teasers and for the three hand-made portraits of Mårten, Anna and Paow.
// Either way a portrait is shown only for the exact dealer ID it belongs to; every other dealer gets the
// name placeholder (components/dealer-portrait.tsx), never someone else's portrait. The room's
// `illustration` belongs to the environment, never to a dealer.
const assets = '/admin/_assets/lobby/';
// Portrait clips are decorative identity media, never a blackjack/roulette
// gameplay bank. The selected published room supplies the game and dealer ID.
export const dealerPortraits = [
  { id: 'marten', name: 'Mårten', image: `${assets}images/dealers/marten.jpg`, clips: [`${assets}videos/dealers/marten-look.mp4`] },
  { id: 'anna', name: 'Anna', image: `${assets}images/dealers/anna.png`, clips: [`${assets}videos/dealers/anna.mp4`] },
  // Last, so the centred lock box over the row does not hide her.
  { id: 'paow', name: 'Paow', image: `${assets}images/dealers/paow.jpg`, clips: [`${assets}videos/dealers/paow-hair.mp4`] },
];
export const portraitBackdrop = `${assets}images/lobby/room-salongen.png`;

// Exact registered IDs only: PAOW was published as `paow-v2`.
const artworkAliases = Object.freeze({ 'paow-v2': 'paow' });

// The hand-made portrait for an exact registered ID, never an approximate display name.
export function suppliedPortraitFor(dealer) {
  const id = Object.hasOwn(artworkAliases, dealer.id) ? artworkAliases[dealer.id] : dealer.id;
  return dealerPortraits.find(portrait => portrait.id === id);
}

// One object per catalogue portrait, so a re-rendered card keeps the same `clips` array and its idle timer
// (hooks/use-portrait-video.ts) is not restarted on every render.
const catalogPortraits = new WeakMap();

// The catalogue's lobbymedia for this dealer when published, otherwise the hand-made portrait.
export function portraitFor(dealer) {
  const media = dealer.portrait;
  if (!media?.image) return suppliedPortraitFor(dealer);
  const cached = catalogPortraits.get(media);
  if (cached?.id === dealer.id && cached.name === dealer.name && cached.image === media.image) return cached;
  const portrait = { id: dealer.id, name: dealer.name, image: media.image, clips: media.clip ? [media.clip] : [] };
  catalogPortraits.set(media, portrait);
  return portrait;
}

/**
 * Published dealers first, in publication order. Portraits the room does not
 * publish follow as locked teasers, so step 3 is never empty before a room is
 * chosen. Teasers are never available and never produce a launch link.
 */
export function dealerCards(availableDealers = []) {
  // Teasers are counted against the hand-made list, so paow-v2 with catalogue media hides the locked Paow too.
  const shown = new Set(availableDealers.map(suppliedPortraitFor).filter(Boolean));
  return [
    ...availableDealers.map(dealer => ({ ...dealer, available: true })),
    ...dealerPortraits.filter(portrait => !shown.has(portrait))
      .map(portrait => ({ id: portrait.id, name: portrait.name, available: false })),
  ];
}
