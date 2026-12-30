import type { Bakgrund, Bordsfarg, Dealernamn } from '../../delar/scenbild.tsx';

/** Ett färdigt rum: dealer, bord och bakgrund. scen och bolag i ett spel är id:n härifrån. De syns aldrig på en sida. */
export type Exempelscen = { id: string; namn: string; dealer: Dealernamn; bakgrund: Bakgrund; bord: Bordsfarg };
export type Exempelspel = { id: string; namn: string; scen: string; bolag: string; oppet: boolean; rundor: number };
/** Beloppen är hela kronor. */
export type Exempelbolag = { id: string; namn: string; insats: number; utbetalning: number; rundor: number };

/** Allt i visningen är påhittat och ligger här. Ett bolags rundor är summan av dess spel, och exempel.test.ts räknar efter. */
export const exempel: {
  scener: readonly [Exempelscen, ...Exempelscen[]];
  spel: readonly Exempelspel[];
  bolag: readonly [Exempelbolag, ...Exempelbolag[]];
} = {
  scener: [
    { id: 'salongen', namn: 'Salongen', dealer: 'Dealer A', bakgrund: 'salong', bord: 'gront' },
    { id: 'bla-studion', namn: 'Blå studion', dealer: 'Dealer B', bakgrund: 'studio', bord: 'blatt' },
    { id: 'grona-rummet', namn: 'Gröna rummet', dealer: 'Dealer C', bakgrund: 'gron', bord: 'vinrott' },
  ],
  spel: [
    { id: 'scout-1', namn: 'Salongen', scen: 'salongen', bolag: 'scout', oppet: true, rundor: 1240 },
    { id: 'scout-2', namn: 'Nattbordet', scen: 'bla-studion', bolag: 'scout', oppet: true, rundor: 860 },
    { id: 'a-1', namn: 'Gröna rummet', scen: 'grona-rummet', bolag: 'bolag-a', oppet: true, rundor: 1050 },
    { id: 'b-1', namn: 'Fredagsbordet', scen: 'bla-studion', bolag: 'bolag-b', oppet: false, rundor: 660 },
  ],
  bolag: [
    { id: 'scout', namn: 'Scout', insats: 84_200, utbetalning: 82_150, rundor: 2100 },
    { id: 'bolag-a', namn: 'Bolag A', insats: 42_600, utbetalning: 41_900, rundor: 1050 },
    // Spelarna vann mer än de satsade, så att ett minus också syns.
    { id: 'bolag-b', namn: 'Bolag B', insats: 31_800, utbetalning: 32_450, rundor: 660 },
  ],
};
