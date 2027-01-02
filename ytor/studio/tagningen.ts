// Det som sidan Ladda upp en tagning läser. Bara för servern: listan över filmerna räknas ur rörelselistan.
// En fil i webbläsaren läser bara typerna härifrån.
import type { Las } from '@scout/grund-databas';
import { lasJobb, lasPayload } from '@scout/grund-jobb';
import type { Filmdealer } from '@scout/innehall-dockor/format';
import { lasFilmdealrar, lasInlamnade } from '@scout/innehall-dockor/lagring';
import { type Filmval, idFor, valbaraFilmer } from '@scout/innehall-filmklipp/foljdval';
import { kapgeneration, KAPSATT } from '@scout/innehall-filmklipp/generation';
import { kapmal, lasKapjobb } from '@scout/innehall-filmklipp/kapjobb';
import { type Kaphinder, kaphinder, type Kapskal, lasTal } from '@scout/innehall-filmklipp/kapskal';
import {
  type Klippnamn, lasDealerperson, lasKapadeKlipp, lasSnitt, lasStillbilder, lasTagning, lasTagningar, lasTagningensKlipp, lasTagningForFilm,
  type Stillbild, type Tagning,
} from '@scout/innehall-filmklipp/lagring';
import { type Ledkant, ledkanter } from '@scout/innehall-filmklipp/strecken';
import type { Snittled } from '@scout/innehall-filmklipp/tagning';
import { lasTagningsjobb, tagningsmal } from '@scout/innehall-filmklipp/tagningsjobb';
import { lasPersoner } from '@scout/innehall-personer/lagring';
import type { Granskning } from '@scout/innehall-rorelsescheman/format';
import { arSlut, type Jobbuppgift, jobbuppgift } from './delar/jobblage.ts';
import { personfilerOppna } from './grind.ts';
import type { Tagningsfraga } from './tagningsrutter.ts';

/** Om dealern är en verklig person, och om en film av henne går att ladda upp nu. Servern prövar det igen i varje steg. */
export type Personlage =
  /** Ingen person hör till dealern. Då ställs frågan om en verklig person syns. */
  | { readonly lage: 'ingen' }
  /** Filer med en verklig person tas inte emot än. */
  | { readonly lage: 'stangd' }
  /** Personens ja saknas, är återkallat eller saknar bevis. */
  | { readonly lage: 'ja-saknas' }
  /** Personens id, som ska följa med filen. Namnet skickas aldrig. */
  | { readonly lage: 'klar'; readonly id: string };

/** En tagning i dealerns lista. Mätningen av det gröna är stor och stannar på servern. */
export type Tagningsrad = Pick<Tagning, 'id' | 'metod' | 'rutor' | 'bilderPerSekund' | 'bild' | 'kort' | 'skapad'> & {
  /** Om filmen har en grön bakgrund. */
  readonly gron: boolean;
};

/** Ett led i snittet: rutorna, båda med, och vad dealern gör. Rörelsens avtryck stannar på servern. `fran` och `till` är ankarnas namn. */
export type Ledrad = Pick<Snittled, 'forsta' | 'sista' | 'handling' | 'plats' | 'hand' | 'franHand' | 'kort' | 'riktning'> & { readonly fran: string; readonly till: string };

/** Klippen ur den senaste versionen av snittet, och arbetet som gör dem. */
export type Kapning = {
  /** Varför tagningen inte går att göra klipp av. Null när det går. */
  readonly hinder: Kaphinder | null;
  /** Arbetet som pågår, också ur en äldre version, eller det senaste som är slut för den här. */
  readonly jobb: Jobbuppgift | null;
  /** Sant när ett tryck till inte hade gjort något nytt. */
  readonly klart: boolean;
  /** Leden som har ett klipp eller ett skäl, i filmens ordning. `led` är numret i snittet, från 1. */
  readonly rader: readonly { readonly led: number; readonly granskning: Granskning | null; readonly skal: Kapskal | null }[];
};

/** Tagningen som sidan visar. Filmen och bilderna hämtas med sina id:n genom /studio/api/fil/[id]. */
export type Oppnad = Tagningsrad & {
  readonly film: string;
  /** I filmens ordning. */
  readonly stillbilder: readonly Stillbild[];
  /** Leden i den senaste versionen av snittet. Null när ingen har sagt vad dealern gör, eller när filmen inte gick att dela efter det. */
  readonly snitt: readonly Ledrad[] | null;
  /** Snittets version, som följer med när strecken sparas. 0 utan snitt. */
  readonly version: number;
  /** Det som strecken räknas ur, i samma ordning som `snitt`. Null utan snitt. */
  readonly kanter: readonly Ledkant[] | null;
  /** Klippen som visar tagningen. Så länge listan inte är tom går tagningen inte att radera. */
  readonly klipp: readonly Klippnamn[];
  readonly kapning: Kapning;
};

/** Läsningen av en film. `fraga` är den som köade jobbet, så att samma film går att läsa igen med samma svar. Null när den är trasig. */
export type Filmjobb = Jobbuppgift & { readonly fraga: Tagningsfraga | null };

export type Tagningssida = {
  readonly dealrar: readonly Filmdealer[];
  /** Null när adressen inte väljer någon. En okänd dealer, en docka och en som är tagen ur bruk är alla `saknas`. */
  readonly vald: Filmdealer | 'saknas' | null;
  /** Null utan en vald dealer. */
  readonly person: Personlage | null;
  /**
   * Jobbet ur adressen. Null när det saknas, är av ett annat slag eller gäller en annan dealer. Säger adressen varken jobb eller
   * tagning är det den senaste läsningen som hindrar att dealern knyts till en person, se `lasOlast`.
   */
  readonly jobb: Filmjobb | null;
  /** Dealerns tagningar, den nyaste först. En borttagen är inte med. */
  readonly tagningar: readonly Tagningsrad[];
  /** Tagningen ur adressen, och annars den som jobbet har gett när det är klart. */
  readonly oppnad: Oppnad | 'saknas' | null;
  /** Det som dealern kan göra i en film. Tom utan en vald dealer. */
  readonly filmer: readonly Filmval[];
};

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const raden = ({ id, metod, rutor, bilderPerSekund, bild, kort, skapad, gront }: Tagning): Tagningsrad =>
  ({ id, metod, rutor, bilderPerSekund, bild, kort, skapad, gron: gront !== null });

/**
 * Det som sidan visar, ur adressens frågor `dealer`, `jobb` och `tagning`. Allt annat än dealrarna läses bara för en dealer som
 * står i listan, så ett id ur adressen når aldrig något hos någon annan.
 */
export async function lasTagningssidan(db: Las, sok: URLSearchParams, nu: Date = new Date()): Promise<Tagningssida> {
  const dealrar = await lasFilmdealrar(db);
  const id = sok.get('dealer');
  const vald = id === null ? null : dealrar.find((en) => en.id === id) ?? 'saknas';
  if (vald === null || vald === 'saknas') return { dealrar, vald, person: null, jobb: null, tagningar: [], oppnad: null, filmer: [] };

  const personId = await lasDealerperson(db, vald.id);
  const iAdressen = sok.has('jobb') || sok.has('tagning');
  const jobbet = iAdressen || personId !== null ? await lasJobbet(db, sok.get('jobb'), vald.id) : await lasOlast(db, vald.id);
  const klar = jobbet?.jobb.lage === 'succeeded' ? await lasTagningForFilm(db, jobbet.fil) : null;
  return {
    dealrar, vald,
    person: await personlaget(db, personId, nu),
    jobb: jobbet && jobbet.jobb,
    tagningar: (await lasTagningar(db, vald.id)).filter(({ borttagen }) => borttagen === null).map(raden),
    oppnad: await oppna(db, sok.get('tagning') ?? klar?.id ?? null, vald.id),
    filmer: valbaraFilmer(),
  };
}

type Last = { readonly jobb: Filmjobb; readonly fil: string };

/** Jobbet och filmen som det läser. Null när det inte är en läsning av en film för just den dealern. */
async function lasJobbet(db: Las, id: string | null, dealer: string): Promise<Last | null> {
  if (id === null || !UUID.test(id)) return null;
  const [jobb] = await lasJobb(db, { id });
  const start = tagningsmal({ dealer, fil: '' });
  if (jobb?.typ !== 'las-tagning' || !jobb.mal?.startsWith(start)) return null;
  const uppgift = lasTagningsjobb(await lasPayload(db, id));
  // Finns en rörelse inte kvar i listan går filmen ändå inte att dela efter följden.
  const fraga = uppgift && { ...uppgift, foljd: idFor(uppgift.foljd) ?? [] };
  return { jobb: { ...jobbuppgift(jobb), fraga }, fil: jobb.mal.slice(start.length) };
}

/**
 * Den senaste läsningen som tog slut utan att säga något om filmen: avbruten, eller fel av något annat. Så länge den filmen inte är
 * läst nekas knytningen av dealern till en person, och en ny film ändrar inte det. Därför måste den gå att hitta och läsa igen.
 */
async function lasOlast(db: Las, dealer: string): Promise<Last | null> {
  let senast: Last | null = null;
  for (const { jobb: id, lage } of await lasInlamnade(db, dealer)) {
    const jobbet = lage === 'vantar' ? await lasJobbet(db, id, dealer) : null;
    if (jobbet && arSlut(jobbet.jobb.lage) && (senast === null || jobbet.jobb.skapad > senast.jobb.skapad)) senast = jobbet;
  }
  return senast;
}

async function oppna(db: Las, id: string | null, dealerId: string): Promise<Tagningssida['oppnad']> {
  if (id === null) return null;
  const tagning = await lasTagning(db, { id, dealerId });
  if (tagning === null || tagning.borttagen !== null) return 'saknas';
  const version = await lasSnitt(db, { tagningId: id });
  const snitt = version && version.snitt.led.map(({ forsta, sista, handling, plats, hand, franHand = null, kort, riktning, fran, till }): Ledrad =>
    ({ forsta, sista, handling, plats, hand, ...(franHand !== null && { franHand }), kort, riktning, fran: fran.namn, till: till.namn }));
  return {
    ...raden(tagning), film: tagning.original, stillbilder: await lasStillbilder(db, id), snitt,
    version: version?.version ?? 0, kanter: version && ledkanter(version.snitt), klipp: await lasTagningensKlipp(db, { id, dealerId }),
    kapning: await lasKapning(db, tagning, version?.version ?? null),
  };
}

/**
 * Ett spår kan ha kommit sedan jobbet räknade. Har delen både ett klipp och ett skäl saknas klippets fil, utom när någon annan hann
 * före: en rad räknas aldrig som ett gjort klipp bara för att den finns.
 */
const garAttGora = (skal: Kapskal, harKlipp: boolean): boolean => skal === 'utan-spar' || (harKlipp && skal !== 'annan-fil');

/**
 * Räknas på ett ställe, så att sidan och rutten alltid säger samma sak. `version` är snittets senaste, och null utan snitt. Klipp,
 * skäl och ett klart jobb ur en äldre version eller ett annat räknesätt är inte med.
 */
export async function lasKapning(db: Las, tagning: Tagning, version: number | null): Promise<Kapning> {
  const { id, dealerId } = tagning;
  const hinder = kaphinder(tagning, version !== null);
  const senast = (await lasJobb(db, { typ: 'kapa-tagning', mal: kapmal({ dealer: dealerId, tagning: id }) })).at(-1);
  const galler = senast !== undefined && version !== null && lasKapjobb(await lasPayload(db, senast.id))?.version === version;
  const raknat = galler ? lasTal(senast.framsteg?.tal) : null;
  const annatSatt = raknat !== null && raknat.satt !== KAPSATT;
  const laget = annatSatt ? null : raknat;
  const gjorda = (await lasKapadeKlipp(db, { id, dealerId })).filter((ett) => ett.version === version && ett.generation === kapgeneration(id));
  const granskningar = new Map(gjorda.map(({ led, granskning }) => [led, granskning]));
  const skalen = laget?.skal ?? {};
  const leden = [...new Set([...granskningar.keys(), ...Object.keys(skalen).map(Number)])].sort((a, b) => a - b);
  return {
    hinder,
    jobb: senast && ((galler && !annatSatt) || !arSlut(senast.lage)) ? jobbuppgift(senast) : null,
    // Saknas ett klipp som jobbet räknade finns det också mer att göra.
    klart: hinder === null && senast?.lage === 'succeeded' && laget !== null && granskningar.size >= laget.klara
      && !Object.entries(skalen).some(([led, skal]) => garAttGora(skal, granskningar.has(Number(led)))),
    rader: leden.map((led) => ({ led, granskning: granskningar.get(led) ?? null, skal: skalen[led] ?? null })),
  };
}

/** Grinden före jaet, som i rutterna: med stängd grind spelar det ingen roll vad personen har sagt. */
export async function personlaget(db: Las, personId: string | null, nu: Date): Promise<Personlage> {
  if (personId === null) return { lage: 'ingen' };
  if (!personfilerOppna()) return { lage: 'stangd' };
  const person = (await lasPersoner(db, nu)).find(({ id }) => id === personId);
  return person?.lage === 'klar' ? { lage: 'klar', id: personId } : { lage: 'ja-saknas' };
}
