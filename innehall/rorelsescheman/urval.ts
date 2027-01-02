// Urvalet: dealerns val och direktiv lagda över en lista. Kartan och låsningen använder samma kod, så kartan visar det som låses.
// Listan är standardlistan för en docka och en tidigare version för en filmdealer. Får läsas av webbläsaren, så här läses aldrig
// paketets lista.
import { KRAVDA } from './blackjack/krav.ts';
import type {
  Granskning, Kartklipp, Klippfoljd, Klippkort, Klippref, Klipptider, Klippuppgift, Klippval, Kortbrist, Kortrad, Schemarad, Uppgift, Valrad,
} from './format.ts';
import { forLanga, ospelbara, saknas, uppgiftnyckel, vagen } from './kontroll.ts';

/** Det som en rad i listan säger om sitt klipp. */
export type Listval = Pick<Schemarad, 'val' | 'hurOfta' | 'slutord' | 'beskrivning' | 'stamning' | 'styrs' | 'lugn'>;

/** Ett klipp som dealern kan använda. */
export type Urvalsklipp = {
  readonly klipp: Klippref;
  readonly uppgift: Klippuppgift;
  /** Källans SHA-256 i dag, som i `Valrad`. Null när källan är utbytt: då räknas inget val på klippet, bara listans. */
  readonly avtryck: string | null;
  readonly granskning: Granskning;
  readonly niva: number;
  /** Null när klippet inte står i listan. */
  readonly listans: Listval | null;
};
export type Dealernsval = { readonly kort: readonly Kortrad[]; readonly val: readonly Valrad[] };

export type Urvalsrad = Schemarad & { readonly klipp: Klippref; readonly bilderPerSekund: number };
export type Urval = {
  /** Alla klipp i underlaget, i samma ordning. */
  readonly klipp: readonly Kartklipp[];
  /** De som följer med en låst version, i samma ordning. Alltid förval eller variant. */
  readonly rader: readonly Urvalsrad[];
  /** Listans rader på de kort där inget klipp är kvar. */
  readonly tomma: readonly Urvalsrad[];
};

/** Två likadana nycklar är samma klipp. */
export const klippnyckel = (klipp: Klippref): string => JSON.stringify([klipp.slag, klipp.id, klipp.slag === 'rorelse' ? klipp.version : null]);
const egetKort = ({ handling, mal, fran, till }: Klippuppgift): Klippkort => ({ handling, mal, fran: fran.namn, till: till.namn });
/** Samma nyckel som `vagen` ger raden på kortet. */
const kortnyckel = ({ handling, mal, fran, till }: Klippkort): string =>
  vagen({ handling, mal, fran: { namn: fran, version: '' }, till: { namn: till, version: '' } });

/**
 * Går klippet att välja med den här raden? `avtryck` är källans i dag. Inte när raden är tillbakadragen eller raderad, eller när
 * källan är utbytt. En rad som vilar går bra: valet väcker den. Kartan och `sparaKlippval` räknar med samma funktion.
 */
export const radenGarAttValja = (avtryck: string | null, rad: Valrad | null): boolean =>
  avtryck !== null && (rad === null || (rad.lage === 'kvar' && rad.avtryck === avtryck));

/** Filmerna i en kedja står inte i databasen, så hela klippet blir en enda bit. */
function raden(
  { klipp, uppgift, avtryck, niva, listans }: Urvalsklipp,
  { kort: { handling, mal }, val, egen, direktiv }: { kort: Klippkort; val: Klippval; egen: Valrad | null; direktiv: Kortrad | undefined },
): Urvalsrad {
  const { fran, till, rutor, bilderPerSekund } = uppgift;
  const valet = egen ?? listans;
  return {
    klipp, bilderPerSekund, handling, mal, niva, kravs: KRAVDA.has(handling), fran, till, rutor, val,
    kedja: [{ avtryck: avtryck ?? klipp.id, start: 0, rutor, fran, till }],
    hurOfta: val === 'variant' ? valet?.hurOfta ?? null : null,
    slutord: val === 'variant' ? valet?.slutord ?? null : null,
    beskrivning: egen?.beskrivning ?? direktiv?.beskrivning ?? listans?.beskrivning ?? null,
    stamning: egen?.stamning ?? direktiv?.stamning ?? listans?.stamning ?? null,
    styrs: valet?.styrs ?? false,
    lugn: direktiv?.lugn ?? listans?.lugn ?? false,
  };
}

/**
 * Det som gäller för varje klipp. Dealerns rad går före listans.
 *
 * - **Aldrig med:** ett klipp som är bortvalt, underkänt, vilande, tillbakadraget eller raderat. Det står som bortvalt.
 * - **En rad med ett annat avtryck** gäller en källa som är utbytt. Då gäller listans val, men klippet kommer inte tillbaka om det
 *   var borta.
 * - **Listans förval** blir variant när dealern har ett eget förval på kortet, och förval igen när det försvinner.
 * - **Beskrivning och stämning** är klippets egna, annars kortets, annars listans. Lugn är kortets.
 */
export function urvalet(underlag: readonly Urvalsklipp[], dealerns: Dealernsval): Urval {
  const valen = new Map(dealerns.val.map((rad) => [klippnyckel(rad.klipp), rad]));
  const direktiven = new Map(dealerns.kort.map((rad) => [kortnyckel(rad.kort), rad]));
  const egna = underlag.map((ett) => {
    const rad = valen.get(klippnyckel(ett.klipp)) ?? null;
    const egen = rad?.avtryck === ett.avtryck ? rad : null;
    const kort = egen ? egen.kort : egetKort(ett.uppgift);
    const borta = kort === null || ett.granskning === 'underkand' ||
      (rad !== null && (rad.val === 'bortvald' || rad.vilande || rad.lage !== 'kvar'));
    const val: Klippval = borta ? 'bortvald' : (egen ?? ett.listans)?.val ?? 'bortvald';
    return { ett, rad, egen, kort, nyckel: kort && kortnyckel(kort), val };
  });
  const egnaForval = new Set(egna.flatMap(({ egen, nyckel, val }) => (egen && val === 'forval' ? [nyckel] : [])));
  const gallande = egna.map((det) => {
    const viker = !det.egen && det.val === 'forval' && egnaForval.has(det.nyckel);
    return { ...det, viker, val: viker ? 'variant' as const : det.val };
  });

  const rader = gallande.flatMap(({ ett, egen, kort, nyckel, val }) =>
    (val === 'bortvald' || !kort ? [] : [raden(ett, { kort, val, egen, direktiv: direktiven.get(nyckel!) })]));
  const fyllda = new Set(rader.map(vagen));
  return {
    klipp: gallande.map(({ ett: { klipp, uppgift, avtryck, granskning, listans }, rad, kort, val, viker }) => ({
      klipp, uppgift, kort, granskning, val, listans: listans?.val ?? null, viker, rad, foljerMed: val !== 'bortvald', garAttValja: radenGarAttValja(avtryck, rad),
    })),
    rader,
    tomma: underlag.flatMap((ett) => (!ett.listans || ett.listans.val === 'bortvald' || fyllda.has(vagen(ett.uppgift)) ? []
      : [raden(ett, { kort: egetKort(ett.uppgift), val: ett.listans.val, egen: null, direktiv: undefined })])),
  };
}

/**
 * Det som händer med förvalet på kortet när klippet dras tillbaka eller raderas. Förkontrollen och `taBortKlipp` räknar med samma
 * funktion, så det som visas före trycket är det som händer. Listans eget förval går före, när det bara viker: det kommer tillbaka.
 * Annars tar den första varianten i kartans ordning över, om den är godkänd, går att välja och inte är spärrad.
 */
export function eftertradaren(kartan: readonly Kartklipp[], klipp: Klippref): Klippfoljd {
  const nyckel = klippnyckel(klipp);
  const ut = kartan.find((ett) => klippnyckel(ett.klipp) === nyckel);
  if (!ut?.kort || ut.val !== 'forval') return { slag: 'inget' };
  const kortet = kortnyckel(ut.kort);
  const pa = kartan.filter((ett) => ett !== ut && ett.kort !== null && kortnyckel(ett.kort) === kortet);
  const ny = pa.find(({ viker }) => viker) ?? pa.find(({ val, granskning, garAttValja, uppgift }) =>
    val === 'variant' && granskning === 'godkand' && garAttValja && uppgift.rattighet !== 'blocked');
  return ny ? { slag: 'tar-over', klipp: ny.klipp } : { slag: 'hal' };
}

/** Samma regel som kartan och `uppgifter`: hand 2 till 4 finns bara efter en delning och krävs inte. */
const kravs = ({ handling, mal }: Uppgift): boolean => KRAVDA.has(handling) && (mal.hand ?? 1) === 1;
const medVersioner = (rad: Schemarad): string => JSON.stringify([vagen(rad), rad.fran.version, rad.till.version]);
const uppgiften = ({ handling, mal }: Uppgift): Uppgift => ({ handling, mal });
/** Varje brist en gång, också när flera klipp har den. */
const unika = (brister: readonly Kortbrist[]): readonly Kortbrist[] =>
  [...new Map(brister.map((brist) => [JSON.stringify([brist.slag, uppgiftnyckel(brist.uppgift), brist.vag]), brist])).values()];

/**
 * Bristerna som dealerns val ger, och de frivilliga uppgifterna som inte har något klipp. Räknas som kartans hål: uppgiften är tom
 * först när ingen av dess vägar har ett klipp. Är en enda väg tom är det en brist bara när vägen hem behöver den.
 *
 * Vägen hem prövas bara när inget som krävs är tomt eller utan förval. Annars räknas varje uppgift som inte kommer hem, fast felet
 * är ett enda. Av samma skäl blir den tomma väg som behövs, som den från skon, bristen i de andras ställe.
 */
export function provaUrvalet({ rader, tomma }: Urval, tider: Klipptider): { readonly brister: readonly Kortbrist[]; readonly tomma: readonly Uppgift[] } {
  const forval = new Set(rader.filter(({ val }) => val === 'forval').map(medVersioner));
  const utanForval = rader.filter((rad) => !forval.has(medVersioner(rad)));
  const tomda = saknas(rader, tomma).map(uppgiften);
  const kravda = tomda.filter(kravs);
  const stannar = kravda.length + utanForval.length > 0 ? [] : ospelbara(rader);
  const behovs = stannar.length === 0 ? [] : tomma.filter((rad) => ospelbara([...rader, rad]).length < stannar.length);

  const perUppgift = Map.groupBy(rader, uppgiftnyckel);
  const pa = (slag: Kortbrist['slag']) => (rad: Urvalsrad): Kortbrist => {
    const annanVag = (perUppgift.get(uppgiftnyckel(rad)) ?? []).some((en) => vagen(en) !== vagen(rad));
    return { slag, uppgift: uppgiften(rad), ...(annanVag && { vag: { fran: rad.fran.namn, till: rad.till.namn } }) };
  };
  return {
    brister: unika([
      ...kravda.map((uppgift) => ({ slag: 'utan-klipp' as const, uppgift })), ...behovs.map(pa('utan-klipp')),
      ...utanForval.map(pa('utan-forval')),
      ...(behovs.length > 0 ? [] : stannar).map((uppgift) => ({ slag: 'gar-inte-hem' as const, uppgift })),
      ...rader.filter((rad) => forLanga([rad], tider, rad.bilderPerSekund).length > 0).map(pa('for-langt')),
    ]),
    tomma: saknas(behovs, tomda.filter((uppgift) => !kravs(uppgift))),
  };
}
