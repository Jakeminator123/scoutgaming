// Orden när en färdig docka tas emot på steg 1 och visas på steg 2. Vad kontrollen säger om filen står i dockbesked.ts.
import type { Dockfel } from '../app/(skapa-dealer)/1-input/dockforsok.ts';

/** Vad som hände, och vad man kan göra. Namnet står aldrig i ett fel. */
const fel: Readonly<Record<Dockfel, string>> = {
  namnet: 'Skriv ett namn på högst 120 tecken.',
  personens_namn: 'En person i listan heter så. Skriv ett annat namn.',
  utloggad: 'Du är utloggad. Ladda om sidan, logga in och välj filen igen.',
  // Servern säger inte vilket av de två det är.
  nekad: 'Dockan togs inte emot. Dockor som liknar en verklig person går inte att ta emot än. Annars saknar ditt konto rätten att ta emot.',
  samtycke: 'Personens ja saknas eller gäller inte längre. Ordna det först och försök sedan igen.',
  saknas: 'Filen går inte att använda. Välj den på nytt.',
  oklart: 'Vi vet inte om dockan togs emot. Försök igen. Den tas aldrig emot två gånger.',
  gick_inte: 'Det gick inte att ta emot dockan. Ladda om sidan och försök igen.',
};

export const taEmotDocka = {
  knapp: 'Ta emot en docka',
  rubrik: 'Ta emot en docka',
  namn: 'Namn',
  hjalp: 'Namnet syns för spelarna. Skriv inte en verklig persons namn.',
  fil: 'Dockans fil',
  gron: 'Filen klarade kontrollen.',
  /** Steg 1 mäter händerna, men valet görs på steg 2. */
  storlekSen: 'Du väljer storleken på steg 2, när dockan är mottagen.',
  ingenKontroll: 'Det gick inte att kontrollera dockan. Kontrollera nätet och välj filen igen.',
  /** Svaret är Ja, men ingen person går att välja. */
  utanPerson:
    'Ingen person är klar att använda än, så dockan går inte att ta emot. Personen måste ha sagt ja, och beviset ska finnas. ' +
    'Välj Nej bara om ingen verklig person syns.',
  taEmot: 'Ta emot',

  bilder: {
    rubrik: 'Bilder av personen',
    rad: 'Högst tre, i PNG, JPG eller WebP. Det går också utan.',
    valj: 'Välj bilder',
    taBort: (nr: number): string => `Ta bort bild ${nr}`,
    felTyp: 'Alla filer är inte bilder. Välj PNG, JPG eller WebP.',
    forManga: 'Det får vara högst tre bilder. De första är valda.',
  },

  mottagen: 'Filen är mottagen.',
  startar: 'Startar kontrollen',
  igen: 'Försök igen',
  fel,
} as const;

/** Steg 2. */
export const dockan = {
  lista: 'Dockorna',
  tomt: 'Inga dockor än',
  tomtRad: 'Ta emot en färdig docka på steg 1. Då syns den här.',
  tillSteg1: 'Till steg 1',
  okand: 'Dockan i länken finns inte. Välj en i listan.',
  valj: 'Välj en docka i listan för att se den.',
  person: 'Liknar en person',
  nummer: (nr: number): string => `Nummer ${nr}`,
  ejKlar: 'Inte klar än',

  visas: 'Visas nu',

  kontrollen: 'Kontrollen av dockan',
  klar: 'Dockan är mottagen.',
  kontrolleras: 'Dockan kontrolleras.',
  ingetSvar: 'Svaret från kontrollen kom inte fram. Försök igen, så kontrolleras dockan en gång till.',
  bilderna: 'Bilderna av personen',
  /** Dockan är färdig utan bilderna, så det enda som saknas är bilden själv. */
  olasligaBilder: (antal: number): string =>
    `${antal === 1 ? 'En bild av personen' : `${antal} bilder av personen`} gick inte att använda. Dockan påverkas inte. ` +
    `Spara ${antal === 1 ? 'bilden' : 'bilderna'} på nytt som JPG, och skicka med ${antal === 1 ? 'den' : 'dem'} nästa gång du tar emot en docka av personen.`,
  storlek: 'Välj handstorlek',
  storlekRad: 'Den som ligger närmast är redan vald.',
  spara: 'Använd storleken',

  bilden: (namn: string): string => `${namn} står stilla bakom bordet`,
  hamtar: 'Hämtar dockan',
  ingetBord: 'Bordet går inte att visa här än',
  ingetBordRad: 'Därför går det inte heller att visa dockan.',
  ingenFil: 'Dockan är inte klar än',
  ingenFilRad: 'Den syns här när kontrollen är klar. Öppna den från länken du fick, eller ta emot filen igen på steg 1.',
  nekadFil: 'Den här dockan går inte att visa',
  ingenVisning: 'Dockan gick inte att visa.',
  igen: 'Försök igen',
} as const;
