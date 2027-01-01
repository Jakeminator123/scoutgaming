// Orden på steg 1: personerna, samtycket och sätten att få en ny dealer. Texten som personen läser står i innehall/personer.
import type { Kortlage } from '@scout/innehall-personer/format';
import type { Knytfel } from '../app/(skapa-dealer)/1-input/dealerforsok.ts';
import type { Satt } from '../app/(skapa-dealer)/1-input/ny-dealer.tsx';
import type { Personfel } from '../app/(skapa-dealer)/1-input/personforsok.ts';
import type { Raderingsfel } from '../app/(skapa-dealer)/1-input/raderingen.ts';

const lagen: Readonly<Record<Kortlage, string>> = {
  'samtycke-saknas': 'Samtycke saknas',
  'bevis-saknas': 'Bevis saknas',
  klar: 'Klar att använda',
  raderas: 'Raderas',
  raderad: 'Raderad',
};

/** Vad som hände, och vad man kan göra. Namnet står aldrig i ett fel. */
const fel: Readonly<Record<Personfel, string>> = {
  namnet: 'Skriv ett namn på högst 120 tecken.',
  utloggad: 'Du är utloggad. Ladda om sidan och logga in igen.',
  nekad: 'Ditt konto får inte göra det här.',
  inaktuell: 'Texten har ändrats. Ladda om sidan och läs den nya.',
  borta: 'Personen raderas eller finns inte längre. Ladda om sidan.',
  oklart: 'Vi vet inte om det sparades. Försök igen. Det sparas aldrig två gånger.',
  gick_inte: 'Det gick inte att spara. Ladda om sidan och försök igen.',
};

/** Vad som hände med raderingen, och vad man kan göra. */
const raderingsfel: Readonly<Record<Raderingsfel, string>> = {
  namnet: 'Det är inte personens namn. Skriv det så som det står i rubriken.',
  andrad: 'Något har ändrats sedan rutan öppnades, och inget är raderat. Läs raderna igen och skriv namnet en gång till.',
  utloggad: 'Du är utloggad, och det här trycket raderade inget. Ladda om sidan och logga in igen.',
  nekad: 'Ditt konto får inte radera en person.',
  borta: 'Personen finns inte längre. Ladda om sidan.',
  olast: 'Vi kan inte visa vad som försvinner just nu. Stäng rutan och försök igen.',
  oklart: 'Vi vet inte om raderingen började. Tryck en gång till. Den görs aldrig två gånger.',
  okand: 'Vi vet inte om raderingen började. Ladda om sidan, och logga in om den ber om det. Då syns det på personens kort.',
  gick_inte: 'Det gick inte att radera. Ladda om sidan och försök igen.',
};

/** Vad som hände när en dealer skulle få sin person. */
const knytfel: Readonly<Record<Knytfel, string>> = {
  utloggad: 'Du är utloggad. Ladda om sidan och logga in igen.',
  nekad: 'Dealern knöts inte. Det går inte att knyta en verklig person än. Annars saknar ditt konto rätten att göra det.',
  samtycke: 'Personens ja saknas eller gäller inte längre. Ladda om sidan.',
  'gor-klart': 'Gör klart dockan eller filmen först. Dockan står på steg 2 och filmen på steg 3. Se vad som är kvar.',
  annan: 'Dealern hör redan till en annan person.',
  borta: 'Dealern eller personen finns inte längre. Ladda om sidan.',
  oklart: 'Vi vet inte om dealern knöts. Försök igen. Det görs aldrig två gånger.',
  gick_inte: 'Det gick inte att knyta dealern. Ladda om sidan och försök igen.',
};

export const personer = {
  rubrik: 'Personer',
  rad: 'En dealer får bara likna en verklig person som har sagt ja.',
  tomt: 'Inga personer än',
  tomtRad: 'Tryck på Ny person för att lägga till den första.',
  utanNamn: 'Raderad person',
  /** Under namnet på kortet. Två personer får heta lika. */
  beteckning: (tecken: string): string => `Beteckning ${tecken}`,
  /** I ett val, när någon annan i listan heter likadant. */
  medBeteckning: (namn: string, tecken: string): string => `${namn} (${tecken})`,
  lagen,

  /** Står överst så länge texten är ett utkast. */
  utkast: {
    rubrik: 'Texten som personen läser är ett utkast',
    rader: [
      'Ett samtycke sparas, men det räknas inte förrän texten är godkänd.',
      'Skriv bara påhittade namn tills vidare.',
    ],
  },

  ny: {
    knapp: 'Ny person',
    rubrik: 'Ny person',
    namn: 'Namn',
    hjalp: 'Namnet syns bara här i studion.',
    hjalpUtkast: 'Skriv ett påhittat namn. Det syns bara här i studion.',
    spara: 'Spara',
    sparad: 'Personen är sparad. Nu ska personen läsa texten.',
  },

  texten: {
    knapp: 'Läs texten',
    rubrik: 'Det här säger du ja till',
    utkast: 'Texten är ett utkast. Ett ja sparas, men det räknas inte än.',
    lamnat: 'Samtycket är lämnat',
    sparat: 'Samtycket är sparat. Nu saknas beviset.',
    sparatUtkast: 'Samtycket är sparat. Texten är ett utkast, så det räknas inte än.',
  },

  taEmot: {
    knapp: 'Ta emot',
    utanSamtycke: 'Låst tills personen har sagt ja till en godkänd text.',
    /** Så länge texten är ett utkast. Ett ja låser då inte upp något. */
    utkast: 'Texten är ett utkast, så ett ja räknas inte än.',
    utanBevis: 'Låst tills beviset för samtycket är lämnat.',
    klar: 'Personen går att välja under Ny dealer, när du tar emot en docka.',
  },

  bevis: {
    knapp: 'Lämna beviset',
    rubrik: 'Lämna beviset',
    rad: 'Ett papper som personen har skrivit under, eller en inspelning där personen själv säger ja.',
    fil: 'Beviset',
    lamna: 'Lämna beviset',
    texten: 'Texten som beviset gäller',
    sparat: 'Beviset är lämnat.',
  },

  knyt: {
    knapp: 'Knyt en dealer',
    rubrik: 'Knyt en dealer',
    rad: 'Välj en dealer som liknar personen. Den och dess filer hör sedan till personen, och raderas med personen.',
    dealer: 'Dealer',
    valj: 'Välj dealer',
    slag: { docka: 'Docka', film: 'Filmdealer' },
    tomt: 'Det finns ingen dealer att knyta. Alla har redan en person.',
    forst: 'Välj en dealer först.',
    knyt: 'Knyt dealern',
    knuten: 'Dealern hör nu till personen.',
    fel: knytfel,
  },
  raderas: 'Allt om personen ska bort. Det går inte att ångra.',
  raderad: 'Allt om personen är borttaget.',
  /** Svaret om raderingen tappades. Står på kortet tills sidan är omläst. */
  okand: { laget: 'Oklart', rad: 'Vi vet inte om raderingen började. Ladda om sidan, så syns det här.' },

  radera: {
    knapp: 'Radera allt om personen',
    rubrik: (namn: string): string => `Radera allt om ${namn}?`,
    samtycket: 'Ta tillbaka samtycket',
    samtycketRubrik: (namn: string): string => `Ta tillbaka samtycket för ${namn}?`,
    /** Överst när rutan öppnades med Ta tillbaka samtycket. */
    samtycketRad: 'Tar du tillbaka samtycket raderas allt om personen.',

    /** Alltid i rutan, för två personer får heta lika. */
    vem: (tecken: string): string => `Det gäller personen med beteckningen ${tecken}. Den står under namnet på kortet.`,
    filer: (antal: number): string => (antal === 0 ? 'Personen har inga filer.' : antal === 1 ? '1 fil tas bort.' : `${antal} filer tas bort.`),
    dealrar: (antal: number): string =>
      antal === 0 ? 'Personen har ingen dealer.' : antal === 1 ? '1 dealer tas bort.' : `${antal} dealrar tas bort.`,
    arbeten: (antal: number): string => (antal === 1 ? '1 arbete som pågår avbryts.' : `${antal} arbeten som pågår avbryts.`),
    pausas: (antal: number): string =>
      antal === 0 ? 'Inget spel pausas.' : `${antal} spel pausas tills en ny dealer är vald.`,
    byter: (antal: number): string =>
      antal === 0 ? 'Inget spel byter namn.' : antal === 1 ? '1 spel får ett nytt namn och en ny adress.' : `${antal} spel får nya namn och nya adresser.`,

    spelen: 'Spel som byter namn',
    pausasMarke: 'Pausas',
    slutgiltigt: 'Det går inte att ångra.',
    falt: 'Skriv personens namn',
    hjalp: 'Skriv det så som det står i rubriken. Då går knappen att trycka på.',
    ja: 'Radera för gott',

    forlopp: 'Raderingen',
    kvar: {
      filer: (antal: number): string => (antal === 1 ? '1 fil är kvar att ta bort.' : `${antal} filer är kvar att ta bort.`),
      tillstand: (antal: number): string =>
        `Väntar på ${antal === 1 ? 'en uppladdning' : `${antal} uppladdningar`} som kan vara på väg. Det kan ta drygt en timme.`,
      kop: (antal: number): string => `Väntar på att ${antal} köp raderas hos leverantören.`,
      jobb: (antal: number): string => (antal === 1 ? 'Väntar på 1 arbete som ska sluta.' : `Väntar på ${antal} arbeten som ska sluta.`),
      mappar: (antal: number): string => `Väntar på att tillfälliga filer tas bort på ${antal === 1 ? '1 ställe' : `${antal} ställen`}.`,
    },
    snart: 'Inget är kvar att vänta på. Snart klart.',
    fel: raderingsfel,
  },

  avbryt: 'Avbryt',
  fel,
} as const;

const satt: Readonly<Record<Satt['id'], { namn: string; rad: string }>> = {
  bilder: { namn: 'Bilder, film eller kamera', rad: 'Vi bygger dealern av det du lämnar.' },
  'fardig-figur': { namn: 'Färdig figur', rad: 'Vi gör så att den kan röra sig.' },
  'fardig-docka': { namn: 'Färdig docka', rad: 'Den är klar att granska.' },
  filmdealer: { namn: 'Filmdealer', rad: 'En dealer av färdiga filmklipp, utan docka.' },
};

export const nyDealer = {
  rubrik: 'Ny dealer',
  rad: 'Fyra sätt att börja.',
  kommer: 'Kommer',
  satt,

  /** Raden Filmdealer. Resten av felen är desamma som för en person. */
  film: {
    knapp: 'Ny filmdealer',
    rubrik: 'Ny filmdealer',
    namn: 'Namn',
    hjalp: 'Namnet syns för spelarna. Skriv inte en verklig persons namn.',
    personensNamn: 'En person i listan heter så. Skriv ett annat namn.',
    spara: 'Spara',
    sparad: 'Filmdealern är sparad. Den har inga klipp än.',
    visa: 'Visa i Grå studio',
  },
} as const;
