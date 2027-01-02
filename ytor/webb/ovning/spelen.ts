// De tre kortspelen vid övningsbordet, kopplade till kortbordet. Ett nytt kortspel får en rad i BORDEN. Roulette har sitt eget bord.
import { spela, type Val } from '@scout/visning-ovningsspel/baccarat';
import * as blackjack from '@scout/visning-ovningsspel/blackjack';
import * as trekort from '@scout/visning-ovningsspel/trekort';
import { type Kortbord, skapaKortbord, type Spelet } from './kortbord.ts';
import type { Kortspelet } from './regi.ts';

const BLACKJACK: Spelet<blackjack.Lage, blackjack.Drag, 'insats'> = {
  id: 'blackjack',
  val: 'insats',
  starta: (insats, _val, slump) => blackjack.start(insats, slump),
  dra: blackjack.dra,
  mojliga: blackjack.mojliga,
  hogar: (insats, forsta) => [
    { plats: 'insats', belopp: forsta },
    ...(insats > forsta ? [{ plats: 'dubbelt', belopp: insats - forsta }] : []),
  ],
};

const BACCARAT: Spelet<ReturnType<typeof spela>['lage'], never, Val> = {
  id: 'baccarat',
  val: 'spelare',
  starta: (insats, val, slump) => spela(val, insats, slump),
  hogar: (insats, _forsta, val) => [{ plats: val, belopp: insats }],
};

const TREKORT: Spelet<trekort.Lage, trekort.Drag, 'ante'> = {
  id: 'trekort',
  val: 'ante',
  starta: (ante, _val, slump) => trekort.start(ante, slump),
  dra: trekort.dra,
  mojliga: trekort.mojliga,
  tillagg: 1,
  hogar: (insats, forsta) => [
    { plats: 'ante', belopp: forsta },
    ...(insats > forsta ? [{ plats: 'spela', belopp: insats - forsta }] : []),
  ],
};

type Bordsval = Parameters<typeof skapaKortbord>[1];
const BORDEN: Readonly<Record<Kortspelet, (val?: Bordsval) => Kortbord>> = {
  blackjack: (val) => skapaKortbord(BLACKJACK, val) as Kortbord,
  baccarat: (val) => skapaKortbord(BACCARAT, val) as Kortbord,
  trekort: (val) => skapaKortbord(TREKORT, val) as Kortbord,
};

/** Ett nytt övningsbord med fulla marker. Proven skickar in en egen regi. */
export const nyttKortbord = (spel: Kortspelet, val?: Bordsval): Kortbord => BORDEN[spel](val);
