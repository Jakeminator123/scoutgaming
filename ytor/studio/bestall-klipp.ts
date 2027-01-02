// Beställningen av ett klipp från kartan: kortets läge hos en docka, planen och själva beställningen. Bara för servern.
//
// Ordningen för en rörelse som räknas fram: först räknas den ur spåren, sedan sparas filens rad och filen (`forbered`, före ruttens
// transaktion), och sist sparas beställningen, rörelsen och jobbet tillsammans (`bestallKlipp`), där allt prövas igen under låsen.
// Skärmens plan är bara ett förslag: servern räknar alltid om.
//
// Direktivet läses ur kortet och sparas bara som beställningens notering. Receptet och jobbet bär id:n, tal och koder.
import { type Databaspool, type Las, STUDIOGRANSER, transaktion, type Tx } from '@scout/grund-databas';
import { FilFel, type PrivatLager } from '@scout/grund-filer';
import { bestall, JobbFel, koa, lasJobb } from '@scout/grund-jobb';
import type { Koder } from '@scout/grund-jobb/typer';
import { KontoFel } from '@scout/grund-konton';
import { bakmal } from '@scout/innehall-dockor/bakjobb';
import { lasBakade, lasDockansPerson, lasDockor, lasRorelselage } from '@scout/innehall-dockor/lagring';
import { dealerbevis } from '@scout/innehall-personer/lagring';
import type { Rorelse } from '@scout/innehall-rorelser/format';
import { type Egenrorelse, laggEgenfil, sparaEgen } from '@scout/innehall-rorelser/lagring';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { lasSparUrLagret } from '@scout/innehall-rorelser/paket/lagret';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { provaFramrakning } from '@scout/innehall-rorelser/rakna-fram';
import { vagarna } from '@scout/innehall-rorelser/vagar';
import type { Klippkort, Schemarad } from '@scout/innehall-rorelsescheman/format';
import { lasDealernsRorelser, lasKlippval } from '@scout/innehall-rorelsescheman/lagring';
import { lasDockansLista } from '@scout/innehall-scener/lagring';
import { kortnyckel } from './app/(studion)/3-rorelser/karta.ts';
import { tasEmot } from './app/(studion)/3-rorelser/underlag.ts';
import { kravGrind } from './app/api/filregler.ts';
import type { Bestallfraga, Bestallsatt, Bestallsvar, Planfraga, Plansvar, Rorelseref } from './bestallningsrutter.ts';
import { arSlut } from './delar/jobblage.ts';
import { lasListan } from './gor-klara.ts';

/** Sätten som rutten tar emot. Ett nytt sätt läggs till här och i kontraktet. */
export const SATTEN: readonly Bestallsatt[] = ['gor-klar', 'rakna-fram'];
/** Samma tal som spärren på beställningens notering. */
const LANGSTA_NOTERING = 500;

type Lager = Pick<PrivatLager, 'medProvadFil' | 'spara' | 'provaMetadata' | 'provaInnehall' | 'taBort'>;
/** `lager` är null när studion saknar fillager. Då går inget att räkna fram. */
export type Underlag = { readonly pool: Databaspool; readonly lager: Lager | null };

/** En rörelse på kortet. `egen` är dealerns egen, och `koder` det som receptet får säga om kortet. */
type Pakortet = Rorelseref & { readonly bakad: boolean; readonly egen: boolean; readonly koder: Koder };
type Kortlage = {
  /** Dockans senaste version, och null innan hon har någon. */
  readonly version: number | null;
  readonly medPerson: boolean;
  readonly kanGoras: boolean;
  /** Ett jobb gör rörelser för versionen just nu. */
  readonly gors: boolean;
  /** Rörelserna som ligger på kortet hos dealern, hennes egna först. */
  readonly pa: readonly Pakortet[];
  /** Listans rörelser som har en rad i dagens paket. Ur dem räknas ett kort som saknas. */
  readonly kallor: readonly (Rorelseref & { readonly rad: Schemarad })[];
};

type Kortuppgift = Pick<Rorelse, 'handling' | 'plats' | 'hand' | 'kort' | 'riktning'> & { readonly fran: string; readonly till: string };
/** Handlingen och ankarna är koder ur databasen eller listan, aldrig text ur en begäran. */
const koderUr = ({ handling, plats, hand, kort, riktning, fran, till }: Kortuppgift): Koder => ({ handling, plats, hand, kort, riktning, ankare: [fran, till] });

/**
 * Det som gäller för kortet hos dealern just nu. En okänd dealer, en filmdealer, en som är tagen ur bruk och en vars person raderas
 * ger samma saknas, och det gör också ett kort som spelet inte har: regeln är den som valen och direktiven prövas mot. Standarddockan
 * får aldrig nya rörelser: hennes ligger som färdiga filer bredvid appen.
 *
 * Ett klipp som är tillbakadraget eller raderat hos dealern räknas inte som kortets rörelse. Kortet är då ett hål igen.
 */
async function lasKortlage(db: Las, dealerId: string, kort: Klippkort): Promise<Kortlage> {
  const docka = (await lasDockor(db)).find(({ id }) => id === dealerId);
  if (!docka) throw new KontoFel('saknas');
  const sparat = await lasKlippval(db, dealerId);
  const sparade = new Set([...sparat.kort, ...sparat.val].flatMap((rad) => (rad.kort ? [kortnyckel(rad.kort)] : [])));
  if (!tasEmot(kort, sparade)) throw new KontoFel('saknas');
  const { version, medPerson } = docka;
  const dockans = await lasDockansLista(db);
  const utan = { version, medPerson, kanGoras: false, gors: false, pa: [], kallor: [] } as const;
  if (version === null || dockans === null || dockans.dealerId === dealerId) return utan;

  const lista = await lasListan(db);
  const laget = await lasRorelselage(db, { dealerId, version, lista });
  if (!laget) return utan;
  const { rader: bakade } = await lasBakade(db, { dealerId, version });
  const nyckel = kortnyckel(kort);
  const pa = (await lasDealernsRorelser(db, { dealerId, lista: dockans.lista })).flatMap(({ klipp, kort: ligger, listans, uppgift, rad }): Pakortet[] => {
    if (klipp.slag !== 'rorelse' || ligger === null || kortnyckel(ligger) !== nyckel || (rad !== null && rad.lage !== 'kvar')) return [];
    const { handling, mal: { plats = null, hand = null, kort: nr = null, riktning = null } } = uppgift;
    return [{
      id: klipp.id, version: klipp.version, egen: listans === null,
      bakad: bakade.some((rad) => rad.id === klipp.id && rad.version === klipp.version),
      koder: koderUr({ handling, plats, hand, kort: nr, riktning, fran: uppgift.fran.namn, till: uppgift.till.namn } as Kortuppgift),
    }];
  });
  return {
    version, medPerson, kanGoras: laget.kanGoras, gors: laget.jobb?.gar === true,
    pa: pa.toSorted((a, b) => Number(b.egen) - Number(a.egen)),
    kallor: lista.flatMap(({ id, version: rorelsens, rad }) => (rad ? [{ id, version: rorelsens, rad }] : [])),
  };
}

const lasLaget = ({ pool }: Underlag, { dealerId, kort }: Planfraga): Promise<Kortlage> =>
  transaktion(pool, (tx) => lasKortlage(tx, dealerId, kort), { lage: 'las', granser: STUDIOGRANSER });

/** Rörelsen som Gör klar gäller: den första som inte är färdig. Är alla färdiga är kortet inget hål. */
const kortets = (pa: readonly Pakortet[]): Pakortet | null => pa.find(({ bakad }) => !bakad) ?? pa[0] ?? null;

/**
 * Kortet med ankarnas versioner, som listans rörelser på samma plats har dem. Null när ingen av dem går mellan samma ankare: då
 * finns inget att räkna ur. Ett kort som går in räknas ur det som går ut, baklänges.
 */
function saknat(kort: Klippkort, kallor: Kortlage['kallor']): Pick<Schemarad, 'handling' | 'mal' | 'fran' | 'till'> | null {
  const in_ = kort.mal.riktning === 'in';
  const [borjar, slutar] = in_ ? [kort.till, kort.fran] : [kort.fran, kort.till];
  const lik = kallor.find(({ rad }) => rad.handling === kort.handling && rad.mal.plats === kort.mal.plats && rad.fran.namn === borjar && rad.till.namn === slutar
    && (!in_ || rad.mal.riktning === 'ut'));
  if (!lik) return null;
  const { fran, till } = lik.rad;
  return { handling: kort.handling, mal: kort.mal, fran: in_ ? till : fran, till: in_ ? fran : till };
}

/** Prövar på riktigt, ur spåren i det privata lagret. Null när kortet inte är ett hål, eller när ingen källa finns att pröva. */
async function raknaFram({ pool, lager }: Underlag, laget: Kortlage, kort: Klippkort, avbryt?: AbortSignal): Promise<Awaited<ReturnType<typeof provaFramrakning>> | null> {
  if (laget.pa.length > 0 || !laget.kanGoras) return null;
  const onskat = saknat(kort, laget.kallor);
  if (!onskat) return null;
  return provaFramrakning({
    kort: onskat, kallor: laget.kallor, lista: LISTA,
    // Utan lager är svaret detsamma som när spåren saknas.
    spar: (klipp) => (lager ? lasSparUrLagret({ db: pool, lager }, LISTA, KVITTO, { klipp, ...(avbryt && { avbryt }) }) : Promise.reject(new FilFel('lagring'))),
  });
}

/** Det som en beställning skulle ge just nu. Skriver inget. */
export async function planera(underlag: Underlag, fraga: Planfraga, avbryt?: AbortSignal): Promise<Plansvar> {
  const laget = await lasLaget(underlag, fraga);
  // Som beställningen: med stängd grind sägs inget om en docka som visar en person.
  kravGrind(laget.medPerson ? fraga.dealerId : null);
  const rorelse = kortets(laget.pa);
  const framrakning = await raknaFram(underlag, laget, fraga.kort, avbryt);
  const { vagar, stangda } = vagarna({
    slag: 'docka', hand: fraga.kort.mal.hand ?? null, kanGoras: laget.kanGoras,
    rorelse: rorelse && { id: rorelse.id, version: rorelse.version, bakad: rorelse.bakad },
    framrakning: framrakning && (framrakning.lage === 'gar' ? { lage: 'gar', ur: framrakning.ur } : framrakning),
  });
  const satt = (vag: string): Bestallsatt | null => SATTEN.find((ett) => ett === vag) ?? null;
  return {
    version: laget.version, stangda, gors: laget.gors,
    vagar: vagar.flatMap(({ vag, ur }) => {
      const ett = satt(vag);
      return ett && ur ? [{ satt: ett, ur: { id: ur.id, version: ur.version } }] : [];
    }),
  };
}

/**
 * Före ruttens transaktion. För Räkna fram: rörelsen räknas om ur spåren, och filens rad och filen sparas. Svaret går till
 * `bestallKlipp`. Samma nyckel en gång till ger samma fil. Null för Gör klar, och när kortet redan har en rörelse: då är det ett
 * omförsök, eller så hann en annan beställning före, och transaktionen avgör vilket.
 *
 * Grinden prövas här och personens ja av `laggEgenfil`, så en fil med en person sparas aldrig utan dem.
 */
export async function forbered(underlag: Underlag, fraga: Bestallfraga, nu: Date, avbryt?: AbortSignal): Promise<Egenrorelse | null> {
  if (fraga.satt !== 'rakna-fram') return null;
  const { nyckel, dealerId, kort, version, ur } = fraga;
  const { laget, person } = await transaktion(underlag.pool, async (tx) => ({
    laget: await lasKortlage(tx, dealerId, kort), person: await lasDockansPerson(tx, dealerId),
  }), { lage: 'las', granser: STUDIOGRANSER });
  if (!person) throw new KontoFel('saknas');
  if (laget.pa.length > 0) return null;
  kravGrind(person.personId);
  if (laget.version !== version) throw new KontoFel('inaktuell');
  const svar = await raknaFram(underlag, laget, kort, avbryt);
  if (svar?.lage !== 'gar' || svar.ur.id !== ur.id || svar.ur.version !== ur.version) throw new KontoFel('inaktuell');
  if (!underlag.lager) throw new FilFel('lagring');
  return laggEgenfil({ pool: underlag.pool, lager: underlag.lager }, { nyckel, dealerId, personId: person.personId, rorelse: svar.rorelse, nu }, avbryt);
}

/** Det ägaren har skrivit på kortet, som beställningens notering. Aldrig någon annanstans. */
async function lasDirektivet(db: Las, dealerId: string, kort: Klippkort): Promise<string | null> {
  const nyckel = kortnyckel(kort);
  const text = (await lasKlippval(db, dealerId)).kort.find((rad) => kortnyckel(rad.kort) === nyckel)?.beskrivning?.trim() ?? '';
  return text === '' ? null : [...text].slice(0, LANGSTA_NOTERING).join('');
}

/**
 * Beställningen, rörelsen och jobbet i ruttens transaktion. `egen` är svaret från `forbered`. Samma nyckel en gång till ger samma
 * beställning och samma jobb. Visar dockan en person krävs grinden och personens ja, och låsen tas i ordningen person, dealer.
 *
 * - saknas: dealern finns inte, eller så ligger rörelsen inte på kortet hos henne.
 * - inaktuell: dockan har en nyare version, går inte att göra rörelser för, eller så är kortet inte längre ett hål.
 * - pagar_redan och avbryts (ur kön): ett annat klipp görs för samma docka. Då är inget sparat, och samma ruta går att skicka igen.
 * - annan_bestallning: nyckeln har redan använts till något annat.
 *
 * En rörelse som redan är färdig ger `klar`, och inget köas. En nyckel vars jobb är slut utan att rörelsen blev färdig ger
 * inaktuell: en beställning får aldrig ett andra jobb, så nästa försök ska ha en ny nyckel.
 */
export async function bestallKlipp(
  tx: Tx, { fraga, egen, kontoId, nu }: { readonly fraga: Bestallfraga; readonly egen: Egenrorelse | null; readonly kontoId: string; readonly nu: Date },
): Promise<Bestallsvar> {
  const { nyckel, dealerId, kort, satt, ur } = fraga;
  // Grinden frågar bara om dockan visar en person, inte vem. Före låsen: nejet säger då inget om personens ja.
  const fore = await lasKortlage(tx, dealerId, kort);
  kravGrind(fore.medPerson ? dealerId : null);
  const bevis = await dealerbevis(tx, { dealerId, andamal: 'bygga', nu });
  // En gång till: dockan kan ha fått sin person emellan.
  kravGrind(bevis === null ? null : dealerId);
  // Efter låsen räknas allt om. Det som skärmen visade är bara ett förslag.
  const laget = await lasKortlage(tx, dealerId, kort);

  let rorelse: Rorelseref & { readonly koder: Koder };
  if (satt === 'gor-klar') {
    const vald = laget.pa.find(({ id, version }) => id === ur.id && version === ur.version);
    if (!vald) throw new KontoFel('saknas');
    if (vald.bakad) return { utfall: 'klar' };
    rorelse = vald;
  } else {
    // Utan `egen` är det här ett omförsök, och då ligger rörelsen redan på kortet.
    const sparad = laget.pa.find(({ egen: hennes }) => hennes);
    const ny = egen && { id: egen.id, version: egen.version, koder: koderUr({ ...egen.rorelse, fran: egen.rorelse.fran.namn, till: egen.rorelse.till.namn }) };
    const den = ny ?? sparad;
    if (!den) throw new KontoFel('inaktuell');
    rorelse = den;
  }

  const recept: Koder = { rorelse: rorelse.id, rorelseversion: rorelse.version, version: fraga.version, ur: ur.id, urversion: ur.version, ...rorelse.koder };
  const notering = await lasDirektivet(tx, dealerId, kort);
  const { bestallning, ny } = await bestall(tx, { nyckel, dealerId, metod: satt, recept, notering, person: bevis, skapadAv: kontoId, nu });
  if (!ny) {
    const jobb = (await lasJobb(tx, { bestallningId: bestallning.id })).at(-1);
    // En beställning sparas aldrig utan sitt jobb. Gick jobbet inte, eller avbröts det, är nyckeln förbrukad: fliken kan ha den kvar
    // efter ett tappat svar, och ett ja här hade sett ut som ett nytt försök fast inget köas.
    const fardig = laget.pa.some(({ id, version, bakad }) => bakad && id === rorelse.id && version === rorelse.version);
    if (!jobb || (arSlut(jobb.lage) && !fardig)) throw new KontoFel('inaktuell');
    return { utfall: 'bestalld', nummer: bestallning.nummer, jobb: { id: jobb.id } };
  }

  // Ett nej härifrån rullar tillbaka beställningen.
  if (laget.version === null || laget.version !== fraga.version || !laget.kanGoras) throw new KontoFel('inaktuell');
  if (satt === 'rakna-fram') {
    // Kortet har redan en rörelse: en annan beställning hann före. Görs den än är svaret det som kön ger.
    if (laget.pa.length > 0 || !egen) throw laget.gors ? new JobbFel('pagar_redan') : new KontoFel('inaktuell');
    await sparaEgen(tx, egen, nu);
  }
  const payload = { dealer: dealerId, version: laget.version, rorelser: [rorelse.id] };
  const { jobb } = await koa(tx, { typ: 'baka-rorelser', payload, bestallning: bestallning.id, mal: bakmal(payload), person: bevis, efter: null, skapadAv: kontoId, nu });
  return { utfall: 'bestalld', nummer: bestallning.nummer, jobb: { id: jobb.id } };
}
