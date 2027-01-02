import type { Utfall as Blackjackslut } from '@scout/visning-ovningsspel/blackjack';
import type { Val } from '@scout/visning-ovningsspel/baccarat';
import type { Slag, Utfall as Trekortsslut } from '@scout/visning-ovningsspel/trekort';
import type { Tvasprakig } from '../sprak.ts';

const KORT = { 11: 'Knekt', 12: 'Dam', 13: 'Kung', 14: 'Ess' } as const;
const CARDS = { 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' } as const;

const sv = {
  marker: 'Övningsmarker',
  insats: 'Insats',
  lagg: (varde: string) => `Lägg ${varde}`,
  valj: (varde: string) => `Marker på ${varde}`,
  angra: 'Ta tillbaka insatsen',
  nyaMarker: 'Markerna var slut, så du har fått nya.',
  du: 'Du',
  dealern: 'Dealern',
  doltKort: 'kort med baksidan upp',
  vinst: (belopp: string) => `Du vinner ${belopp}`,
  forlust: (belopp: string) => `${belopp} till huset`,
  jamnt: 'Insatsen tillbaka',
  delas: 'Dealern delar ut.',
  lage: (mina: string, dealerns: string) => `Din tur. Du har ${mina}, och dealern visar ${dealerns}.`,

  blackjack: {
    dela: 'Dela ut',
    igen: 'Ny hand',
    drag: { kort: 'Ta kort', stanna: 'Stanna', dubbla: 'Dubbla' },
    slut: {
      blackjack: 'Blackjack!', vinst: 'Din hand är bäst.', lika: 'Lika.', forlust: 'Dealerns hand är bäst.', tjock: 'Över 21.',
    } satisfies Record<Blackjackslut, string>,
    regler: 'Blackjack betalar 3 till 2. Dealern stannar på 17. Husets fördel är 0,97 % för den som väljer rätt.',
  },
  baccarat: {
    dela: 'Dela ut',
    igen: 'Ny hand',
    falt: 'Satsa på',
    val: { spelare: 'Spelare', lika: 'Lika', bank: 'Bank' } satisfies Record<Val, string>,
    ger: { spelare: '1 till 1', lika: '8 till 1', bank: '0,95 till 1' } satisfies Record<Val, string>,
    slut: { spelare: 'Spelaren vinner.', lika: 'Lika.', bank: 'Banken vinner.' } satisfies Record<Val, string>,
    regler: 'Husets fördel: bank 1,06 %, spelare 1,24 % och lika 14,36 %.',
  },
  trekort: {
    dela: 'Dela ut',
    igen: 'Ny hand',
    drag: { spela: 'Spela', lagg: 'Lägg dig' },
    tur: (mina: string) => `Du har ${mina}. Spela vidare med en insats till, eller lägg dig.`,
    hand: {
      hogt: (kort: string) => `${kort.toLowerCase()} hög`, par: () => 'par', farg: () => 'färg', stege: () => 'stege', triss: () => 'triss', fargstege: () => 'färgstege',
    } satisfies Record<Slag, (kort: string) => string>,
    kort: KORT as Readonly<Record<number, string>>,
    slut: {
      vinst: 'Din hand är bäst.', okvalificerad: 'Dealern har inte dam hög.', lika: 'Lika.', forlust: 'Dealerns hand är bäst.', lagd: 'Du la dig.',
    } satisfies Record<Trekortsslut, string>,
    regler: 'Stege, triss och färgstege ger bonus på anten. Husets fördel är 3,37 % för den som väljer rätt.',
  },
  roulette: {
    snurra: 'Snurra',
    igen: 'Snurra igen',
    snurrar: 'Kulan rullar.',
    falt: { rod: 'Röd', svart: 'Svart', udda: 'Udda', jamnt: 'Jämnt' },
    nummer: 'Nummer',
    farger: { rod: 'röd', svart: 'svart', noll: 'noll' },
    slut: (nummer: string, farg: string) => (nummer === '0' ? 'Noll.' : `${nummer}, ${farg}.`),
    senaste: 'Senaste numren',
    regler: 'Tryck på duken för att satsa, och dra i hjulet om du vill snurra själv. Ett nummer betalar 35 till 1. Husets fördel är 2,70 %.',
  },
};

// Orden vid startsidans övningsbord.
export const ovning: Tvasprakig<typeof sv> = {
  sv,
  en: {
    marker: 'Practice chips',
    insats: 'Bet',
    lagg: (varde) => `Add ${varde}`,
    valj: (varde) => `Chips of ${varde}`,
    angra: 'Take back the bet',
    nyaMarker: 'You were out of chips, so here are new ones.',
    du: 'You',
    dealern: 'Dealer',
    doltKort: 'card face down',
    vinst: (belopp) => `You win ${belopp}`,
    forlust: (belopp) => `${belopp} to the house`,
    jamnt: 'Your bet is returned',
    delas: 'The dealer is dealing.',
    lage: (mina, dealerns) => `Your turn. You have ${mina}, and the dealer shows ${dealerns}.`,

    blackjack: {
      dela: 'Deal',
      igen: 'New hand',
      drag: { kort: 'Hit', stanna: 'Stand', dubbla: 'Double' },
      slut: { blackjack: 'Blackjack!', vinst: 'Your hand wins.', lika: 'A tie.', forlust: 'The dealer’s hand wins.', tjock: 'Over 21.' },
      regler: 'Blackjack pays 3 to 2. The dealer stands on 17. The house edge is 0.97% with perfect play.',
    },
    baccarat: {
      dela: 'Deal',
      igen: 'New hand',
      falt: 'Bet on',
      val: { spelare: 'Player', lika: 'Tie', bank: 'Banker' },
      ger: { spelare: '1 to 1', lika: '8 to 1', bank: '0.95 to 1' },
      slut: { spelare: 'Player wins.', lika: 'A tie.', bank: 'Banker wins.' },
      regler: 'House edge: banker 1.06%, player 1.24% and tie 14.36%.',
    },
    trekort: {
      dela: 'Deal',
      igen: 'New hand',
      drag: { spela: 'Play', lagg: 'Fold' },
      tur: (mina) => `You have ${mina}. Play on with one more bet, or fold.`,
      hand: {
        hogt: (kort) => `${kort.toLowerCase()} high`, par: () => 'a pair', farg: () => 'a flush', stege: () => 'a straight', triss: () => 'three of a kind', fargstege: () => 'a straight flush',
      },
      kort: CARDS,
      slut: {
        vinst: 'Your hand wins.', okvalificerad: 'The dealer does not have queen high.', lika: 'A tie.', forlust: 'The dealer’s hand wins.', lagd: 'You folded.',
      },
      regler: 'A straight, three of a kind or a straight flush pays a bonus on the ante. The house edge is 3.37% with perfect play.',
    },
    roulette: {
      snurra: 'Spin',
      igen: 'Spin again',
      snurrar: 'The ball is rolling.',
      falt: { rod: 'Red', svart: 'Black', udda: 'Odd', jamnt: 'Even' },
      nummer: 'Number',
      farger: { rod: 'red', svart: 'black', noll: 'zero' },
      slut: (nummer, farg) => (nummer === '0' ? 'Zero.' : `${nummer}, ${farg}.`),
      senaste: 'Latest numbers',
      regler: 'Tap the cloth to bet, and drag the wheel to spin it yourself. A number pays 35 to 1. The house edge is 2.70%.',
    },
  },
};
