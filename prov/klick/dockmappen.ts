// Mappen i --docka: en lätt docka och bakade rörelser. Den ligger utanför repot, och bara filerna i listan lämnas ut.
//
// Allt läses en gång, vid starten. Därefter pekas en rörelse ut med sitt löpnummer. Ett filnamn, en sökväg eller filens nyckel
// syns aldrig, varken i listan, i en adress eller i ett fel. Felen är därför egna meningar utan orsak.
import { readdir, readFile, realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import type { KortId } from '@scout/innehall-bord/format';
import { kortplats } from '@scout/innehall-bord/platser';
import { type Bakhuvud, lasBakning } from '@scout/innehall-rigg/bakfil';
import { HANDLINGAR, type Handling } from '@scout/spel-blackjack/kontrakt/handlingar';
import type { Klipprad } from '@scout/visning-klippvaljare';
import { provrorelser } from './provbakning.ts';
import { provdocka } from './provdocka/index.ts';
import { rorelsenamn } from './rorelsenamn.ts';

/** En rad i listan på sidan. Leden spelas i följd, och `lagger` är kortet som ledet lägger på bordet. */
export type Dockrad = {
  readonly namn: string;
  readonly led: readonly { readonly nr: number; readonly lagger: KortId | null }[];
};

/** En rörelse som scenen En hand kan välja, i rörelseschemats form. `nr` är löpnumret i adressen. */
export type Klippfil = Klipprad & { readonly nr: number };

export type Dockmapp = {
  /** Provdockan, gjord i kod. */
  readonly prov: boolean;
  readonly rader: readonly Dockrad[];
  /** Rörelserna vars handling spelet känner. Den första på en väg är förvalet, och de andra varianter. */
  readonly klipp: readonly Klippfil[];
  /** Numren på rörelserna som slutar i vilan. Alla slutar i samma ställning, så sidan tar den första som går att läsa. */
  readonly vilor: readonly number[];
  /**
   * Löpnumret för varje läst rörelse efter sitt namn, också dem som varken listan eller klippen visar. Den första på en väg
   * gäller. Namnen kommer ur filerna: slå bara upp i tabellen, och skicka den aldrig vidare.
   */
  readonly nummer: ReadonlyMap<string, number>;
  /** Så många bakade filer gick inte att läsa. */
  readonly trasiga: number;
  docka(): Promise<Uint8Array>;
  /** Den bakade filen, eller null när listan inte har numret. */
  bakad(nr: number): Promise<Uint8Array | null>;
};

/** Ankaret där dealern står i vila. */
const VILANS_ANKARE = 'A1';
/** Ankaret mellan draget och given, där kortet är i handen. */
const KORT_I_HANDEN = 'A2M';

type Bakad = { readonly nr: number; readonly fil: Uint8Array; readonly huvud: Bakhuvud; readonly lagger: KortId | null };

const mots = (a: Bakhuvud['till'], b: Bakhuvud['fran']): boolean => a.namn === b.namn && a.version === b.version;

/** Kortet som rörelsen lägger. Kastar när bordet inte har någon plats för det. */
function lagtKort({ handling, plats, hand, kort, landning }: Bakhuvud): KortId | null {
  if (handling !== 'ge-kort' || kort === null || landning === null) return null;
  const id: KortId = plats === null ? `DC${kort}` : `P${plats}H${hand ?? 1}C${kort}`;
  kortplats(id);
  return id;
}

const platsen = ({ plats, hand }: Bakhuvud): string => `plats ${plats}${(hand ?? 1) > 1 ? `, hand ${hand}` : ''}`;
const hela = (huvud: Bakhuvud): string => (huvud.plats === null ? `Dealerns kort ${huvud.kort}` : `Kort ${huvud.kort} till ${platsen(huvud)}`);

/** Namnet på en rörelse för sig. Bara tal kommer ur filen: en handling som vi inte känner skrivs aldrig ut. */
function delnamn(huvud: Bakhuvud): string {
  const { handling, plats, kort } = huvud;
  if (handling === 'vila') return 'Vila';
  if (handling === 'dra-kort') return 'Dra kort';
  if (handling === 'hand-hem') return plats === null ? 'Handen hem' : `Handen hem från ${platsen(huvud)}`;
  if (handling === 'ge-kort') return `Ge kort ${kort ?? ''} till ${plats === null ? 'dealern' : platsen(huvud)}`.replace('  ', ' ');
  return 'En annan rörelse';
}

/**
 * Hela kort i tre delar först, sedan i ett svep, kort med draget, och sist delarna var för sig. En del som börjar eller slutar med
 * kortet i handen står inte för sig när den redan finns i en längre rad: mot vilan dyker kortet upp ur luften.
 */
function gorLista(filer: readonly Bakad[]): readonly Dockrad[] {
  const ordning = ({ huvud: { plats, hand, kort } }: Bakad): number => (plats ?? 9) * 10_000 + (hand ?? 0) * 1000 + (kort ?? 0);
  const alla = [...filer].sort((a, b) => ordning(a) - ordning(b));
  const med = (handling: string): Bakad[] => alla.filter(({ huvud }) => huvud.handling === handling);
  const [dragen, givar, hemmen] = [med('dra-kort'), med('ge-kort'), med('hand-hem')];
  const rad = (namn: string, ...led: readonly Bakad[]): Dockrad => ({ namn, led: led.map(({ nr, lagger }) => ({ nr, lagger })) });

  const [kedjor, svep, medDraget]: [Dockrad[], Dockrad[], Dockrad[]] = [[], [], []];
  const delar = [...dragen];
  for (const giv of givar) {
    const { huvud } = giv;
    if (mots(huvud.till, huvud.fran)) {
      svep.push(rad(`${hela(huvud)}, i ett svep`, giv));
      continue;
    }
    delar.push(giv);
    const drag = dragen.find((ett) => mots(ett.huvud.till, huvud.fran));
    const hem = hemmen.find((ett) => mots(huvud.till, ett.huvud.fran));
    if (drag && hem && huvud.plats !== null) kedjor.push(rad(`${hela(huvud)}, i tre delar`, drag, giv, hem));
    else if (drag) medDraget.push(rad(`${hela(huvud)}, med draget`, drag, giv));
  }
  delar.push(...hemmen, ...alla.filter((ett) => ![dragen, givar, hemmen].some((slag) => slag.includes(ett))));

  const langre = [...kedjor, ...svep, ...medDraget];
  const visade = new Set(langre.flatMap(({ led }) => led.map(({ nr }) => nr)));
  const medKort = ({ huvud: { fran, till } }: Bakad): boolean => [fran.namn, till.namn].includes(KORT_I_HANDEN);
  const egna = delar.filter((ett) => !(medKort(ett) && visade.has(ett.nr)));

  const antal = new Map<string, number>();
  return [...langre, ...egna.map((ett) => rad(delnamn(ett.huvud), ett))].map(({ namn, led }) => {
    const nummer = (antal.get(namn) ?? 0) + 1;
    antal.set(namn, nummer);
    return { namn: nummer === 1 ? namn : `${namn}, nummer ${nummer}`, led };
  });
}

/** Ankarna som handlingarna går mellan. Ett annat namn kommer ur filen och lämnas aldrig ut. */
const ANKARE: ReadonlySet<string> = new Set([VILANS_ANKARE, 'A2.3', KORT_I_HANDEN, 'A3', 'S1']);
/** Så många rutor per sekund räknar ett rörelseschema med. */
const SCHEMATS_TAKT = 30;

/** Raderna som väljaren läser. Bara tal, kända ord och ett nummer per ankarversion lämnar filen. */
function gorKlipp(filer: readonly Bakad[]): readonly Klippfil[] {
  const versioner = new Map<string, string>();
  const ankaret = ({ namn, version }: Bakhuvud['fran']): Klipprad['fran'] => {
    const nyckel = `${namn} ${version}`;
    if (!versioner.has(nyckel)) versioner.set(nyckel, String(versioner.size + 1));
    return { namn, version: versioner.get(nyckel)! };
  };
  const tagna = new Set<string>();
  return filer.flatMap(({ nr, huvud }): Klippfil[] => {
    const { handling, plats, hand, kort, riktning, tider, bilderPerSekund } = huvud;
    if (!Object.hasOwn(HANDLINGAR, handling) || !ANKARE.has(huvud.fran.namn) || !ANKARE.has(huvud.till.namn)) return [];
    const mal = { ...(plats !== null && { plats }), ...(hand !== null && { hand }), ...(kort !== null && { kort }), ...(riktning !== null && { riktning }) };
    const [fran, till] = [ankaret(huvud.fran), ankaret(huvud.till)];
    const vag = JSON.stringify([handling, mal, fran, till]);
    const variant = tagna.has(vag);
    tagna.add(vag);
    const rutor = Math.round(((tider.at(-1)! - tider[0]!) * SCHEMATS_TAKT) / bilderPerSekund) + 1;
    return [{
      nr, handling, mal, kravs: HANDLINGAR[handling as Handling].kravs, fran, till, rutor,
      val: variant ? 'variant' : 'forval', hurOfta: variant ? 'ibland' : null, slutord: variant ? `nummer-${nr}` : null, stamning: null, styrs: false,
    }];
  });
}

/** Listan och filerna. En bakad fil som är null eller inte går att läsa räknas och får inget nummer. */
async function dockmappUr(docka: Uint8Array, bakade: readonly (Uint8Array | null)[], prov: boolean): Promise<Dockmapp> {
  const lasta = await Promise.all(
    bakade.map(async (fil) => {
      try {
        if (!fil) return null;
        const { huvud } = await lasBakning(fil);
        return { fil, huvud, lagger: lagtKort(huvud) };
      } catch {
        return null;
      }
    }),
  );
  const filer = lasta.filter((ett) => ett !== null).map((ett, i): Bakad => ({ nr: i + 1, ...ett }));
  return {
    prov,
    rader: gorLista(filer),
    klipp: gorKlipp(filer),
    nummer: new Map(filer.toReversed().map(({ nr, huvud }) => [rorelsenamn(huvud), nr])),
    vilor: filer.filter(({ huvud }) => huvud.till.namn === VILANS_ANKARE).map(({ nr }) => nr),
    trasiga: bakade.length - filer.length,
    docka: async () => docka,
    bakad: async (nr) => filer.find((ett) => ett.nr === nr)?.fil ?? null,
  };
}

export async function oppnaDockmapp(mapp: string): Promise<Dockmapp> {
  const rot = await realpath(mapp).catch(() => null);
  const namnen = rot === null ? null : await readdir(rot).catch(() => null);
  if (rot === null || namnen === null) throw new Error('Mappen i --docka finns inte, eller så går den inte att läsa.');
  const med = (slut: string): string[] => namnen.filter((namn) => namn.toLowerCase().endsWith(slut)).sort();
  const [dockan, ...fler] = med('.glb');
  if (dockan === undefined || fler.length > 0) {
    throw new Error(`Mappen i --docka ska ha precis en 3D-fil, och den har ${dockan === undefined ? 'ingen' : fler.length + 1}.`);
  }
  /** Null när filen inte går att läsa, eller när en länk leder ut ur mappen. */
  const las = async (namn: string): Promise<Uint8Array | null> => {
    const sokvag = await realpath(join(rot, namn)).catch(() => null);
    if (!sokvag?.startsWith(rot.endsWith(sep) ? rot : rot + sep)) return null;
    return readFile(sokvag).catch(() => null);
  };
  const docka = await las(dockan);
  if (docka === null) throw new Error('3D-filen i --docka går inte att läsa, eller så ligger den i en annan mapp.');
  return dockmappUr(docka, await Promise.all(med('.bakad').map(las)), false);
}

/** Samma sak utan --docka, med provdockan och hennes rörelser. */
export const provmapp = async (): Promise<Dockmapp> => dockmappUr(provdocka(), await provrorelser(), true);
