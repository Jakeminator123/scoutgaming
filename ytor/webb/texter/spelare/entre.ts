import type { Tvasprakig } from '../sprak.ts';

type Rubrik = readonly [string, string];

const sv = {
  overrad: 'Sju platser, en dealer',
  // Två rader: den andra står i lime.
  rubrik: ['Live', 'blackjack'] as Rubrik,
  ingress: 'Sätt dig vid ett bord, lägg din insats och spela mot dealern. Du spelar med demokrediter, inga riktiga pengar.',
  spela: 'Spela',
  loggaIn: 'Logga in',
  besked: 'Vi bygger om. Lobbyn är först ut, sedan kommer spelet.',
  visningen: 'Titta på förhandsvisningen',
  bild: 'Ett blackjackbord med sju platser, kort och marker.',
  tryck: 'BLACKJACK BETALAR 3 TILL 2',
  sidfot: '18+ · Demo utan riktiga pengar',
  // Fliken och delade länkar.
  titel: 'Scout Gaming',
  beskrivning: 'Live blackjack med demokrediter. Vi bygger om. Lobbyn är först ut, sedan kommer spelet.',
};

// Entréns ord.
export const entre: Tvasprakig<typeof sv> = {
  sv,
  en: {
    overrad: 'Seven seats, one dealer',
    rubrik: ['Live', 'blackjack'],
    ingress: 'Take a seat, place your bet and play against the dealer. You play with demo credits, no real money.',
    spela: 'Play',
    loggaIn: 'Log in',
    besked: 'We are rebuilding. The lobby comes first, then the game.',
    visningen: 'See the preview (in Swedish)',
    bild: 'A blackjack table with seven seats, cards and chips.',
    tryck: 'BLACKJACK PAYS 3 TO 2',
    sidfot: '18+ · Demo with no real money',
    titel: 'Scout Gaming',
    beskrivning: 'Live blackjack with demo credits. We are rebuilding. The lobby comes first, then the game.',
  },
};
