// Greppet om kortet i skons mynning: avstånd och vinklar.
// Speglad ur games (rorelser/rigg/standarden/skogrepp.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

export const skogrepp = {
  revision: 1,
  ankare: "A2.3",
  roll: "staende-dealer",
  sida: "Left",
  minHandprofilVersion: 3,
  justeringMm: {
    Thumb:  [0,0,0],
    Index:  [0,0,0],
    Middle: [0,0,0],
  },
  kortbyteMm: {tillSkon: 140, franKortet: 120},
  stodMm: {fullt: 14, slut: 52},
  fingerspelMm: {fullt: 60, slut: 140},
  knogbojGrader: {Index: 20, Middle: 24},
  spretningGrader: 16,
  marginalMm: 0.9,
} as const;
