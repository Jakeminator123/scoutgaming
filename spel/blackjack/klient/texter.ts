// Bordets ord på svenska och engelska. Typerna fäller en fas, ett skäl eller en kod för ett avbrott som saknar text.
// Kommandonas felkoder får sina texter i samma leverans som kommandona.
import type { Sprak } from '@scout/spel-blackjack/kontrakt/granser';
import type { Stangningsskal } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Anslutningsstatus, Avbrottskod } from './anslutning.ts';
import type { Bordsfas } from './bordsvy.ts';
import type { Utfall } from './regler.ts';

/** Vägen vidare när bordet har stängt. Sidan vet adressen. */
export type Vag = 'loggaIn' | 'lobby';
export type Bordstexter = Readonly<{
  faser: Readonly<Record<Bordsfas, string>>;
  utfall: Readonly<Record<Utfall, string>>;
  rutor: Readonly<Record<'ruta' | 'ledig' | 'min' | 'annans' | 'vald' | 'redo' | 'borta', string>>;
  /** ansluten har ingen text, och slut står i stangt. sen visas ihop med laddaOm. */
  anslutning: Readonly<Record<Exclude<Anslutningsstatus['lage'], 'ansluten' | 'slut'> | 'ateranslut' | 'sen' | 'laddaOm', string>>;
  /** Skälen vid 1008. */
  stangt: Readonly<Record<Stangningsskal, Readonly<{ text: string; vag: Vag }>>>;
  vagar: Readonly<Record<Vag, string>>;
  /** Bara orsaken. Om bordet försöker igen eller har slutat säger anslutning. */
  avbrott: Readonly<Record<Avbrottskod, string>>;
}>;

const sv: Bordstexter = {
  faser: {
    utan_plats: 'Tryck på en ruta', fullt: 'Bordet är fullt. Vi säger till när en ruta blir ledig', insats: 'Lägg din insats', given: 'Korten delas ut',
    min_tur: 'Din tur', annans_tur: 'Vänta på din tur', forsakring: 'Vill du försäkra handen?', avgjord: 'Rundan är klar',
  },
  utfall: { vinst: 'Vinst', lika: 'Lika', forlust: 'Förlust' },
  rutor: { ruta: 'Ruta', ledig: 'Ledig', min: 'Din ruta', annans: 'Upptagen', vald: 'Vald', redo: 'Redo', borta: 'Borta' },
  anslutning: {
    ansluter: 'Ansluter', ansluter_igen: 'Ansluter igen', bruten: 'Ingen kontakt med bordet', ateranslut: 'Återanslut',
    sen: 'Det tar längre tid än vanligt', laddaOm: 'Ladda om',
  },
  stangt: {
    utloggad: { text: 'Du är utloggad. Logga in för att fortsätta.', vag: 'loggaIn' },
    spelet_stangt: { text: 'Spelet är stängt. Din hand avgörs ändå. Se Historik.', vag: 'lobby' },
    spelaren_stangd: { text: 'Ditt konto är stängt för spel.', vag: 'lobby' },
    nekad: { text: 'Du har inte tillgång till det här bordet.', vag: 'lobby' },
  },
  vagar: { loggaIn: 'Logga in', lobby: 'Till lobbyn' },
  avbrott: {
    1001: 'Anslutningen förnyas.', 1006: 'Kontakten med bordet bröts.', 1009: 'Bordet gick inte att visa.', 1011: 'Något gick fel hos oss.',
    1012: 'Bordet startar om.', 1013: 'Just nu är det fullt här. Har du bordet öppet på flera ställen? Stäng de andra.',
  },
};

const en: Bordstexter = {
  faser: {
    utan_plats: 'Tap a spot', fullt: 'The table is full. We will tell you when a spot opens', insats: 'Place your bet', given: 'Dealing',
    min_tur: 'Your turn', annans_tur: 'Wait for your turn', forsakring: 'Do you want to insure your hand?', avgjord: 'The round is over',
  },
  utfall: { vinst: 'Win', lika: 'Push', forlust: 'Loss' },
  rutor: { ruta: 'Spot', ledig: 'Open', min: 'Your spot', annans: 'Taken', vald: 'Selected', redo: 'Ready', borta: 'Away' },
  anslutning: {
    ansluter: 'Connecting', ansluter_igen: 'Reconnecting', bruten: 'No contact with the table', ateranslut: 'Reconnect',
    sen: 'This is taking longer than usual', laddaOm: 'Reload',
  },
  stangt: {
    utloggad: { text: 'You are logged out. Log in to continue.', vag: 'loggaIn' },
    spelet_stangt: { text: 'The game is closed. Your hand will still be settled. See History.', vag: 'lobby' },
    spelaren_stangd: { text: 'Your account is closed for play.', vag: 'lobby' },
    nekad: { text: 'You do not have access to this table.', vag: 'lobby' },
  },
  vagar: { loggaIn: 'Log in', lobby: 'To the lobby' },
  avbrott: {
    1001: 'Renewing the connection.', 1006: 'We lost contact with the table.', 1009: 'The table could not be shown.', 1011: 'Something went wrong on our side.',
    1012: 'The table is restarting.', 1013: 'It is full here right now. Is the table open in several places? Close the others.',
  },
};
export const TEXTER: Readonly<Record<Sprak, Bordstexter>> = { sv, en };
