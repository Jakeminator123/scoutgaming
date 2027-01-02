// Bordets ord på svenska och engelska. Typerna fäller en fas, ett skäl, en felkod eller en kod för ett avbrott som saknar text.
import type { Sprak } from '@scout/spel-blackjack/kontrakt/granser';
import type { FELKODER, Stangningsskal } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Kort } from '@scout/spel-blackjack/kontrakt/lage';
import type { Anslutningsstatus, Avbrottskod } from './anslutning.ts';
import type { Bordsfas } from './bordsvy.ts';
import type { Utfall } from './regler.ts';

/** Vägen vidare när bordet har stängt. Sidan vet adressen. */
export type Vag = 'loggaIn' | 'lobby';
export type Bordstexter = Readonly<{
  faser: Readonly<Record<Bordsfas, string>>;
  /** I stället för fasens text för den som inte har en ruta. */
  tittar: string;
  /** I stället för fasens text för den som har tryckt på Redo medan andra lägger sina insatser. */
  vantar: string;
  dealern: string;
  saldo: string;
  insats: string;
  /** Trycket på det platta bordets filt. Det följer reglerna i karna/runda.ts, som trycket i visning/scen3d/tryck.ts. */
  filten: Readonly<Record<'betalar' | 'stannar', string>>;
  /** Handens utfall. */
  utfall: Readonly<Record<Utfall, string>>;
  /** Rundans resultat på raden. Beloppet läggs till efter vinst och förlust. */
  resultat: Readonly<Record<Utfall, string>>;
  /** I stället för lika när rundan gick jämnt upp utan att handen blev lika. */
  jamntUpp: string;
  /** marker är gruppens namn, och lagg står före beloppet på en mark. lamnar är beskedet till den som väntar på att handen blir klar. */
  konsol: Readonly<Record<'marker' | 'lagg' | 'angra' | 'upprepa' | 'redo' | 'hit' | 'stand' | 'double' | 'split' | 'nasta' | 'lamna' | 'lamnar', string>>;
  /** knapp öppnar valen och är deras rubrik. Lämna bordet står i konsol. fyllPa får beloppet som text. tomt är radens text när saldot inte räcker. */
  mer: Readonly<{ knapp: string; paus: string; tomt: string; fyllPa(belopp: string): string }>;
  /** Under Mer. eget är namnet på en bakgrund som bara finns i spelets egen scen. */
  utseende: Readonly<Record<'bakgrund' | 'bord' | 'eget', string>>;
  /** pp och tp är sidoinsatsernas namn. */
  fler: Readonly<Record<'knapp' | 'pp' | 'tp' | 'alla' | 'dubbla' | 'rensa', string>>;
  /** Frågan före pausen, en mening per rad i text. till är beskedet efteråt och får tiden som text. */
  paus: Readonly<{ fraga: string; text: readonly string[]; avbryt: string; ja: string; till(tid: string): string }>;
  /** namn är ordet för en försäkring som ligger, och hand det som står före handens eget utfall bredvid den. */
  forsakring: Readonly<{ namn: string; hand: string; text: string; ja: string; nej: string; kostar(belopp: string): string }>;
  /** Mina händer på en delad ruta. hand får handens nummer, och paRuta också rutans namn. */
  delning: Readonly<{ mina: string; hand(nr: number): string; paRuta(ruta: string, nr: number): string }>;
  /** I stället för fasens text för den som väntar på en ruta. */
  ko: Readonly<Record<'vantar' | 'ledig', string>>;
  /** En del av rundan som är avgjord: en sidoinsats, handen eller försäkringen. Beloppet är det som vanns eller förlorades. */
  sidoutfall(namn: string, utfall: Utfall, belopp: string): string;
  /** När ingen vet om ett tryck gick fram. */
  osakert: Readonly<{ rad: string; forsokIgen: string }>;
  rutor: Readonly<Record<'ruta' | 'ledig' | 'min' | 'annans' | 'vald' | 'redo' | 'borta', string>>;
  /** namn är det skärmläsaren säger om ett öppet kort. */
  kort: Readonly<{ vant: string; namn(kort: Pick<Kort, 'r' | 's'>): string }>;
  /** Bara för skärmläsaren. 7/17 är två summor. iTur säger vilken av flera egna rutor som ska spela. */
  upplast: Readonly<{ jag(summa: string): string; annan(vem: string, summa: string): string; iTur(ruta: string): string }>;
  /** ansluten har ingen text, och slut står i stangt. sen visas ihop med laddaOm. */
  anslutning: Readonly<Record<Exclude<Anslutningsstatus['lage'], 'ansluten' | 'slut'> | 'ateranslut' | 'sen' | 'laddaOm', string>>;
  /** Skälen vid 1008. Texten gäller också den som bara tittar. */
  stangt: Readonly<Record<Stangningsskal, Readonly<{ text: string; vag: Vag }>>>;
  /** Under spelet_stangt, bara för den som har en hand. */
  dinHand: string;
  vagar: Readonly<Record<Vag, string>>;
  /** Bara orsaken. Om bordet försöker igen eller har slutat säger anslutning. */
  avbrott: Readonly<Record<Avbrottskod, string>>;
  /** Ett nej på ett tryck, efter serverns kod. Läs dem med feltext eller felord: de klarar också en kod som inte finns här. */
  fel: Readonly<Record<keyof typeof FELKODER, string>>;
  okantFel: string;
}>;

type Kortord = Readonly<{ farger: Readonly<Record<Kort['s'], string>>; kladda: Readonly<Partial<Record<Kort['r'], string>>> }>;
const SV: Kortord = { farger: { '♠': 'Spader', '♥': 'Hjärter', '♦': 'Ruter', '♣': 'Klöver' }, kladda: { A: 'ess', K: 'kung', Q: 'dam', J: 'knekt' } };
const EN: Kortord = { farger: { '♠': 'spades', '♥': 'hearts', '♦': 'diamonds', '♣': 'clubs' }, kladda: { A: 'Ace', K: 'King', Q: 'Queen', J: 'Jack' } };

const sagd = (summa: string, eller: string): string => summa.replace('/', ` ${eller} `);

const sv: Bordstexter = {
  faser: {
    utan_plats: 'Tryck på en ruta', fullt: 'Bordet är fullt. Vi säger till när en ruta blir ledig', insats: 'Lägg din insats', given: 'Korten delas ut',
    min_tur: 'Din tur', annans_tur: 'Vänta på din tur', forsakring: 'Vill du försäkra handen?', forsakring_andra: 'Vänta på de andra', avgjord: 'Rundan är klar',
  },
  tittar: 'Du tittar på', vantar: 'Vänta på de andra', dealern: 'Dealern', saldo: 'Saldo', insats: 'Insats',
  filten: { betalar: 'Blackjack betalar 3 till 2', stannar: 'Dealern stannar på 17' },
  utfall: { vinst: 'Vinst', lika: 'Lika', forlust: 'Förlust' },
  resultat: { vinst: 'Du vann', lika: 'Lika. Du får tillbaka insatsen', forlust: 'Du förlorade' },
  jamntUpp: 'Rundan gick jämnt upp',
  konsol: {
    marker: 'Marker', lagg: 'Lägg', angra: 'Ångra', upprepa: 'Upprepa', redo: 'Redo', hit: 'Ta kort', stand: 'Stanna', double: 'Dubbla', split: 'Dela',
    nasta: 'Nästa runda', lamna: 'Lämna bordet', lamnar: 'Du lämnar bordet när handen är klar',
  },
  mer: { knapp: 'Mer', paus: 'Pausa i 24 timmar', tomt: 'Saldot räcker inte. Tryck på Mer och fyll på', fyllPa: (belopp) => `Fyll på ${belopp}` },
  utseende: { bakgrund: 'Bakgrund', bord: 'Bord', eget: 'Spelets egen' },
  fler: {
    knapp: 'Fler val', pp: 'Perfekta par', tp: '21+3', alla: 'Alla mina rutor', dubbla: 'Dubbla insatsen', rensa: 'Rensa',
  },
  paus: {
    fraga: 'Pausa spelet i 24 timmar?',
    text: [
      'Pausen gäller alla bord och går inte att ta tillbaka.', 'Har du lagt en insats får du tillbaka den.', 'Pågår en hand kan du bara stanna.',
    ],
    avbryt: 'Avbryt', ja: 'Ja, pausa', till: (tid) => `Du har paus till ${tid}`,
  },
  forsakring: {
    namn: 'Försäkring', hand: 'Handen', text: 'Dealern har ett ess. Försäkringen vinner om dealern har blackjack.', ja: 'Ja', nej: 'Nej',
    kostar: (belopp) => `Det kostar ${belopp}`,
  },
  delning: { mina: 'Dina händer', hand: (nr) => `Hand ${nr}`, paRuta: (ruta, nr) => `${ruta}, hand ${nr}` },
  ko: { vantar: 'Bordet är fullt. Vi säger till när en ruta blir ledig', ledig: 'En ruta är ledig. Tryck på den' },
  sidoutfall: (namn, utfall, belopp) => (utfall === 'lika' ? `${namn}: lika.` : `${namn}: ${utfall === 'vinst' ? 'vinst' : 'förlust'} ${belopp}.`),
  osakert: { rad: 'Vi vet inte om det gick fram', forsokIgen: 'Försök igen' },
  rutor: { ruta: 'Ruta', ledig: 'Ledig', min: 'Din ruta', annans: 'Upptagen', vald: 'Vald', redo: 'Redo', borta: 'Borta' },
  kort: { vant: 'Vänt kort', namn: ({ r, s }) => `${SV.farger[s]} ${SV.kladda[r] ?? r}` },
  upplast: { jag: (summa) => `Du har ${sagd(summa, 'eller')}.`, annan: (vem, summa) => `${vem} har ${sagd(summa, 'eller')}.`, iTur: (ruta) => `${ruta} är i tur.` },
  anslutning: {
    ansluter: 'Ansluter', ansluter_igen: 'Ansluter igen', bruten: 'Ingen kontakt med bordet', ateranslut: 'Återanslut',
    sen: 'Det tar längre tid än vanligt', laddaOm: 'Ladda om',
  },
  stangt: {
    utloggad: { text: 'Du är utloggad. Logga in för att fortsätta.', vag: 'loggaIn' },
    spelet_stangt: { text: 'Spelet är stängt.', vag: 'lobby' },
    spelaren_stangd: { text: 'Ditt konto är stängt för spel.', vag: 'lobby' },
    nekad: { text: 'Du har inte tillgång till det här bordet.', vag: 'lobby' },
  },
  dinHand: 'Din hand avgörs ändå.',
  vagar: { loggaIn: 'Logga in', lobby: 'Till lobbyn' },
  avbrott: {
    1001: 'Anslutningen förnyas.', 1006: 'Kontakten med bordet bröts.', 1009: 'Bordet gick inte att visa.', 1011: 'Något gick fel hos oss.',
    1012: 'Bordet startar om.', 1013: 'Just nu är det fullt här. Har du bordet öppet på flera ställen? Stäng de andra.',
  },
  fel: {
    INVALID_CHIP: 'Den markern finns inte vid bordet.',
    INVALID_ROOM: 'Det gick inte. Försök igen.',
    INVALID_SEATS: 'Välj minst en ruta.',
    REQUEST_ID_REQUIRED: 'Det gick inte. Försök igen.',
    UNKNOWN_COMMAND: 'Det gick inte. Försök igen.',
    ACTOR_REQUIRED: 'Du behöver logga in igen.',
    AUTHORITY_REJECTED: 'Du har inte tillgång till det här bordet.',
    NOT_YOUR_BOX: 'Välj en av dina rutor.',
    BETTING_CLOSED: 'Tiden för insatser är slut.',
    CLEAR_FIRST: 'Ta bort insatsen innan du byter ruta.',
    DEADLINE_PASSED: 'Tiden att välja är slut.',
    INSUFFICIENT_BALANCE: 'Saldot räcker inte.',
    INSURANCE_NOT_FUNDED: 'Försäkringen gick inte att lägga. Försök igen.',
    INSURANCE_UNAVAILABLE: 'Du kan inte försäkra handen nu.',
    LEAVING: 'Du lämnar bordet när handen är klar.',
    LIMITS: 'Insatsen är utanför bordets gränser.',
    NOT_SEATED: 'Välj en ruta först.',
    NOT_YOUR_TURN: 'Det är inte din tur.',
    NO_BETS: 'Lägg en insats först.',
    NO_REPEAT: 'Det finns ingen insats att upprepa.',
    NO_ROOM: 'Bordet är inte öppet än. Välj en ruta först.',
    PAUSED: 'Du har en paus.',
    READY: 'Du är redan redo.',
    REFILL_REFUSED: 'Du kan inte fylla på här.',
    REQUEST_REUSED: 'Det gick inte. Försök igen.',
    ROUND_IN_PROGRESS: 'Rundan pågår.',
    SEAT_TAKEN: 'Rutan är upptagen.',
    STALE_COMMAND: 'Bordet har ändrats. Titta och välj igen.',
    WRONG_CURRENCY: 'Ditt saldo har en annan valuta än bordet.',
    ILLEGAL_ACTION: 'Det går inte att välja nu.',
    NO_ACTIVE_ROUND: 'Ingen runda pågår.',
    PLAYER_UNAVAILABLE: 'Ditt konto går inte att använda just nu.',
    felformad: 'Det gick inte. Försök igen.',
    ej_inloggad: 'Du behöver logga in igen.',
    nekad: 'Du har inte tillgång till det här bordet.',
    spelet_stangt: 'Spelet är stängt.',
    spelaren_stangd: 'Ditt konto är stängt för spel.',
    saknas: 'Bordet finns inte.',
    fel_metod: 'Det gick inte. Försök igen.',
    for_stor: 'Det gick inte. Försök igen.',
    fel_typ: 'Det gick inte. Försök igen.',
    lagring: 'Bordet svarar inte just nu.',
    avbruten: 'Bordet svarar inte just nu.',
    bordet_otillgangligt: 'Bordet svarar inte just nu.',
    inte_igang: 'Bordet svarar inte just nu.',
    bordet_vilar: 'Bordet svarar inte just nu.',
  },
  okantFel: 'Något gick fel. Försök igen.',
};

const en: Bordstexter = {
  faser: {
    utan_plats: 'Tap a spot', fullt: 'The table is full. We will tell you when a spot opens', insats: 'Place your bet', given: 'Dealing',
    min_tur: 'Your turn', annans_tur: 'Wait for your turn', forsakring: 'Do you want to insure your hand?', forsakring_andra: 'Wait for the others', avgjord: 'The round is over',
  },
  tittar: 'You are watching', vantar: 'Wait for the others', dealern: 'Dealer', saldo: 'Balance', insats: 'Bet',
  filten: { betalar: 'Blackjack pays 3 to 2', stannar: 'Dealer stands on 17' },
  utfall: { vinst: 'Win', lika: 'Push', forlust: 'Loss' },
  resultat: { vinst: 'You won', lika: 'Push. You get your bet back', forlust: 'You lost' },
  jamntUpp: 'The round broke even',
  konsol: {
    marker: 'Chips', lagg: 'Bet', angra: 'Undo', upprepa: 'Repeat', redo: 'Ready', hit: 'Hit', stand: 'Stand', double: 'Double', split: 'Split',
    nasta: 'Next round', lamna: 'Leave the table', lamnar: 'You leave the table when the hand is over',
  },
  mer: { knapp: 'More', paus: 'Take a 24-hour break', tomt: 'Your balance is too low. Tap More and top up', fyllPa: (belopp) => `Top up ${belopp}` },
  utseende: { bakgrund: 'Background', bord: 'Table', eget: 'The game\'s own' },
  fler: {
    knapp: 'More bets', pp: 'Perfect Pairs', tp: '21+3', alla: 'All my spots', dubbla: 'Double the bet', rensa: 'Clear',
  },
  paus: {
    fraga: 'Take a 24-hour break?',
    text: [
      'The break covers every table and cannot be undone.', 'If you have placed a bet you get it back.', 'If a hand is on you can only stand.',
    ],
    avbryt: 'Cancel', ja: 'Yes, take a break', till: (tid) => `You are on a break until ${tid}`,
  },
  forsakring: {
    namn: 'Insurance', hand: 'Your hand', text: 'The dealer has an ace. The insurance wins if the dealer has blackjack.', ja: 'Yes', nej: 'No',
    kostar: (belopp) => `It costs ${belopp}`,
  },
  delning: { mina: 'Your hands', hand: (nr) => `Hand ${nr}`, paRuta: (ruta, nr) => `${ruta}, hand ${nr}` },
  ko: { vantar: 'The table is full. We will tell you when a spot opens', ledig: 'A spot is open. Tap it' },
  sidoutfall: (namn, utfall, belopp) => (utfall === 'lika' ? `${namn}: push.` : `${namn}: ${utfall === 'vinst' ? 'win' : 'loss'} ${belopp}.`),
  osakert: { rad: 'We do not know if it went through', forsokIgen: 'Try again' },
  rutor: { ruta: 'Spot', ledig: 'Open', min: 'Your spot', annans: 'Taken', vald: 'Selected', redo: 'Ready', borta: 'Away' },
  kort: { vant: 'Face-down card', namn: ({ r, s }) => `${EN.kladda[r] ?? r} of ${EN.farger[s]}` },
  upplast: { jag: (summa) => `You have ${sagd(summa, 'or')}.`, annan: (vem, summa) => `${vem} has ${sagd(summa, 'or')}.`, iTur: (ruta) => `${ruta} is up.` },
  anslutning: {
    ansluter: 'Connecting', ansluter_igen: 'Reconnecting', bruten: 'No contact with the table', ateranslut: 'Reconnect',
    sen: 'This is taking longer than usual', laddaOm: 'Reload',
  },
  stangt: {
    utloggad: { text: 'You are logged out. Log in to continue.', vag: 'loggaIn' },
    spelet_stangt: { text: 'The game is closed.', vag: 'lobby' },
    spelaren_stangd: { text: 'Your account is closed for play.', vag: 'lobby' },
    nekad: { text: 'You do not have access to this table.', vag: 'lobby' },
  },
  dinHand: 'Your hand will still be settled.',
  vagar: { loggaIn: 'Log in', lobby: 'To the lobby' },
  avbrott: {
    1001: 'Renewing the connection.', 1006: 'We lost contact with the table.', 1009: 'The table could not be shown.', 1011: 'Something went wrong on our side.',
    1012: 'The table is restarting.', 1013: 'It is full here right now. Is the table open in several places? Close the others.',
  },
  fel: {
    INVALID_CHIP: 'That chip is not used at this table.',
    INVALID_ROOM: 'That did not work. Try again.',
    INVALID_SEATS: 'Choose at least one spot.',
    REQUEST_ID_REQUIRED: 'That did not work. Try again.',
    UNKNOWN_COMMAND: 'That did not work. Try again.',
    ACTOR_REQUIRED: 'You need to log in again.',
    AUTHORITY_REJECTED: 'You do not have access to this table.',
    NOT_YOUR_BOX: 'Choose one of your spots.',
    BETTING_CLOSED: 'Betting is closed.',
    CLEAR_FIRST: 'Remove your bet before you change spots.',
    DEADLINE_PASSED: 'The time to choose is up.',
    INSUFFICIENT_BALANCE: 'Your balance is too low.',
    INSURANCE_NOT_FUNDED: 'The insurance could not be placed. Try again.',
    INSURANCE_UNAVAILABLE: 'You cannot insure your hand now.',
    LEAVING: 'You leave the table when the hand is over.',
    LIMITS: 'The bet is outside the table limits.',
    NOT_SEATED: 'Choose a spot first.',
    NOT_YOUR_TURN: 'It is not your turn.',
    NO_BETS: 'Place a bet first.',
    NO_REPEAT: 'There is no bet to repeat.',
    NO_ROOM: 'The table is not open yet. Choose a spot first.',
    PAUSED: 'You are on a break.',
    READY: 'You are already ready.',
    REFILL_REFUSED: 'You cannot top up here.',
    REQUEST_REUSED: 'That did not work. Try again.',
    ROUND_IN_PROGRESS: 'The round is still on.',
    SEAT_TAKEN: 'That spot is taken.',
    STALE_COMMAND: 'The table has changed. Take a look and choose again.',
    WRONG_CURRENCY: 'Your balance is in another currency than the table.',
    ILLEGAL_ACTION: 'You cannot choose that now.',
    NO_ACTIVE_ROUND: 'There is no round right now.',
    PLAYER_UNAVAILABLE: 'Your account cannot be used right now.',
    felformad: 'That did not work. Try again.',
    ej_inloggad: 'You need to log in again.',
    nekad: 'You do not have access to this table.',
    spelet_stangt: 'The game is closed.',
    spelaren_stangd: 'Your account is closed for play.',
    saknas: 'The table does not exist.',
    fel_metod: 'That did not work. Try again.',
    for_stor: 'That did not work. Try again.',
    fel_typ: 'That did not work. Try again.',
    lagring: 'The table is not responding right now.',
    avbruten: 'The table is not responding right now.',
    bordet_otillgangligt: 'The table is not responding right now.',
    inte_igang: 'The table is not responding right now.',
    bordet_vilar: 'The table is not responding right now.',
  },
  okantFel: 'Something went wrong. Try again.',
};
export const TEXTER: Readonly<Record<Sprak, Bordstexter>> = { sv, en };

/** Texten för serverns kod. En okänd kod visas aldrig, och ett ärvt namn som toString är också okänt. */
export const felord = ({ fel, okantFel }: Bordstexter, kod: string): string =>
  (Object.hasOwn(fel, kod) ? fel[kod as keyof typeof fel] : okantFel);
export const feltext = (kod: string, sprak: Sprak): string => felord(TEXTER[sprak], kod);
