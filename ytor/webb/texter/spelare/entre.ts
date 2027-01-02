import type { Filmdelsnamn } from '@scout/visning-salong/filmdelar';
import type { Tvasprakig } from '../sprak.ts';

/** En del av filmen: ordet under linjen, det korta på en telefon, och meningen som står medan delen visas. */
type Del = { readonly namn: string; readonly kort: string; readonly rad: string };
type Stycke = { readonly rubrik: string; readonly ingress: string };

const sv = {
  loggaIn: 'Logga in',
  meny: 'Delar på sidan',
  // Orden i huvudet. Nycklarna är sidans delar.
  delar: { blackjack: 'Blackjack', roulette: 'Roulette', baccarat: 'Baccarat', trekort: 'Trekort', studion: 'Studion' },

  rubrik: 'Från ett foto till ditt bord',
  ingress: 'Vi skannar en person, bygger dealern i 3D och lär den ge kort. Sätt dig, så får du en giv direkt.',
  sattDig: 'Sätt dig vid bordet',
  tillBorden: 'Till spelborden',
  filmen: 'Filmens delar',
  // Knappen vid tidslinjen, efter vad filmen gör.
  filmknapp: { gar: 'Pausa filmen', star: 'Spela filmen', slut: 'Se filmen igen' },
  film: {
    foto: { namn: 'Ett foto', kort: 'Foto', rad: 'Ett vanligt foto. Suddigt, svartvitt och stilla.' },
    skanning: { namn: 'Skanning', kort: 'Skanning', rad: 'Skannern mäter ansiktet och ger fotot färg och skärpa.' },
    natet: { namn: 'Nätet', kort: 'Nät', rad: 'Några hundra punkter blir ett nät som går att vrida på.' },
    modell: { namn: 'Dealern i 3D', kort: '3D', rad: 'Nätet löses upp och byggs om till en hel dealer.' },
    giv: { namn: 'Första given', kort: 'Giv', rad: 'Dealern kan bordet. Här kommer dina två första kort.' },
    bordet: { namn: 'Ditt bord', kort: 'Bord', rad: 'Ess och knekt på första given. Platsen är din.' },
  } satisfies Record<Filmdelsnamn, Del> as Record<Filmdelsnamn, Del>,

  blackjack: { rubrik: 'Blackjack från plats fyra', ingress: 'Du sitter mitt emot dealern. Satsa, så dras korten ur skon och dealern väntar på ditt val.' } as Stycke,
  roulette: { rubrik: 'Roulette vid bordet bredvid', ingress: 'Ett europeiskt hjul med en nolla. Lägg marker på duken, snurra och se var kulan landar.' } as Stycke,
  baccarat: { rubrik: 'Baccarat på åtta lekar', ingress: 'Satsa på spelare, bank eller lika. Närmast nio vinner, och det tredje kortet delas ut av sig självt.' } as Stycke,
  trekort: { rubrik: 'Tre kort mot dealern', ingress: 'Poker utan bluff. Du ser din hand och väljer: spela vidare eller lägg dig. Dealern är med från dam hög.' } as Stycke,

  studion: { rubrik: 'Från ett ansikte till en dealer', ingress: 'I studion blir ett foto en dealer som kan hela bordet. Där väljs filt, ljus och bakgrund, och där läggs dealern ut hos spelbolagen.' } as Stycke,
  stegen: ['Underlaget', 'Dockan', 'Rörelserna', 'Scenen', 'Lägg ut'],

  slutet: { rubrik: 'Ditt bord är dukat', ingress: 'Vid spelborden möter du dealern tillsammans med andra. Du spelar med demokrediter, inga riktiga pengar.' } as Stycke,

  bild: 'Ett blackjackbord med sju platser, kort och marker.',
  tryck: 'BLACKJACK BETALAR 3 TILL 2',
  sidfot: '18+ · Övningsmarker och demokrediter, inga riktiga pengar.',
  stod: 'Behöver du prata om spel?',
  visningen: 'Titta på förhandsvisningen',
  // Fliken och delade länkar.
  titel: 'Scout Gaming',
  beskrivning: 'Från ett foto till ditt bord. Prova blackjack, roulette, baccarat och trekortspoker mot en dealer i 3D, utan riktiga pengar.',
};

// Startsidans ord.
export const entre: Tvasprakig<typeof sv> = {
  sv,
  en: {
    loggaIn: 'Log in',
    meny: 'Parts of this page',
    delar: { blackjack: 'Blackjack', roulette: 'Roulette', baccarat: 'Baccarat', trekort: 'Three Card', studion: 'The studio' },

    rubrik: 'From a photo to your table',
    ingress: 'We scan a person, build the dealer in 3D and teach it to deal. Take a seat and the first hand is yours.',
    sattDig: 'Take a seat',
    tillBorden: 'To the tables',
    filmen: 'Parts of the film',
    filmknapp: { gar: 'Pause the film', star: 'Play the film', slut: 'Watch the film again' },
    film: {
      foto: { namn: 'A photo', kort: 'Photo', rad: 'An ordinary photo. Blurry, black and white, and still.' },
      skanning: { namn: 'Scan', kort: 'Scan', rad: 'The scanner measures the face and brings back colour and focus.' },
      natet: { namn: 'The mesh', kort: 'Mesh', rad: 'A few hundred points become a mesh you can turn.' },
      modell: { namn: 'The dealer in 3D', kort: '3D', rad: 'The mesh dissolves and is rebuilt as a whole dealer.' },
      giv: { namn: 'First deal', kort: 'Deal', rad: 'The dealer knows the table. Here come your first two cards.' },
      bordet: { namn: 'Your table', kort: 'Table', rad: 'Ace and jack on the first deal. The seat is yours.' },
    },

    blackjack: { rubrik: 'Blackjack from seat four', ingress: 'You sit across from the dealer. Place a bet, the cards come out of the shoe, and the dealer waits for your call.' },
    roulette: { rubrik: 'Roulette at the next table', ingress: 'A European wheel with a single zero. Place chips on the cloth, spin, and see where the ball lands.' },
    baccarat: { rubrik: 'Baccarat with eight decks', ingress: 'Bet on player, banker or tie. Closest to nine wins, and the third card is dealt by the rules.' },
    trekort: { rubrik: 'Three cards against the dealer', ingress: 'Poker without the bluff. You see your hand and choose: play on or fold. The dealer needs queen high.' },

    studion: { rubrik: 'From a face to a dealer', ingress: 'In the studio a photo becomes a dealer who knows the whole table. Felt, light and background are chosen there, and the dealer is sent out to the operators.' },
    stegen: ['Photos', 'Model', 'Moves', 'Scene', 'Send out'],

    slutet: { rubrik: 'Your table is set', ingress: 'At the tables you meet the dealer together with others. You play with demo credits, no real money.' },

    bild: 'A blackjack table with seven seats, cards and chips.',
    tryck: 'BLACKJACK PAYS 3 TO 2',
    sidfot: '18+ · Practice chips and demo credits, no real money.',
    stod: 'Need to talk about gambling?',
    visningen: 'See the preview (in Swedish)',
    titel: 'Scout Gaming',
    beskrivning: 'From a photo to your table. Try blackjack, roulette, baccarat and three card poker against a dealer in 3D, with no real money.',
  },
};
