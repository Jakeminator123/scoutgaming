// Prövar ett rörelseschema, och räknar vad det täcker och vad som är för långt. Varje brist är en mening, och en tom lista
// betyder godkänt. Får läsas av webbläsaren, så här läses aldrig paketets lista.
import { text, type Prov } from '@scout/innehall-bord/kontroll';
import type { Ankare } from '@scout/innehall-rorelser/format';
import { arRattKallhand, sparadKallhand } from '@scout/innehall-rorelser/paket/delning';
import { SKON, VILAN } from '@scout/innehall-rorelser/paket/graf';
import { HANDLINGARNAS_MAL, KRAVDA, STAMNINGAR } from './blackjack/krav.ts';
import type { Besked, Klippkort, Klippmal, Klipptider, Klippuppgift, Klippval, Kortkrav, Schemarad, Uppgift } from './format.ts';
import { SLUTORD } from './lasbar-rad.ts';

/** Ställningen där kortet går över till andra handen. Där slutar en giv som drar nästa kort på hemvägen. */
const HANDBYTET = 'A2M';
/** Handlingarna som sker före korten. */
const FORE_KORTEN: ReadonlySet<string> = new Set(['till-skon', 'vand-kort', 'dela']);
/** Handlingarna som utan mål bara flyttar handen mellan två andra. Samma som `spela` i innehall/rorelser binder ihop steg med. */
const FORBINDELSER: ReadonlySet<string> = new Set(['till-skon', 'fran-skon', 'dra-kort']);

/** Källhanden står sist, och bara när den finns: nyckeln blir ett id i databasen, och alla andra mål har kvar sin. */
function malnyckel(mal: Klippmal): readonly unknown[] {
  const ur = sparadKallhand(mal);
  return [mal.plats ?? null, mal.hand ?? null, mal.kort ?? null, mal.riktning ?? null, ...(ur === null ? [] : [ur])];
}
export const uppgiftnyckel = ({ handling, mal }: Uppgift): string => JSON.stringify([handling, malnyckel(mal)]);
/**
 * Vägens nyckel: handling, mål, från och till. En väg har högst ett förval, och varianterna byts inom den. Ankarna står med
 * bara namnet: två förval som skiljer sig i ankarets version är fortfarande ett för mycket. Versionen prövas mot förvalet.
 */
export const vagen = ({ handling, mal, fran, till }: Pick<Schemarad, 'handling' | 'mal' | 'fran' | 'till'>): string =>
  JSON.stringify([handling, malnyckel(mal), fran.namn, till.namn]);

const heltal = (v: number, minst: number, hogst: number = Number.MAX_SAFE_INTEGER): boolean => Number.isInteger(v) && v >= minst && v <= hogst;
const ankarnyckel = ({ namn, version }: Ankare): string => JSON.stringify([namn, version]);
const sammaAnkare = (a: Ankare, b: Ankare): boolean => a.namn === b.namn && a.version === b.version;

function malbrister(uppgift: Uppgift): string[] {
  const { plats, hand, kort, riktning } = uppgift.mal;
  return [
    ...(plats === undefined || heltal(plats, 1, 7) ? [] : ['platsen ska vara 1 till 7']),
    ...(hand === undefined || heltal(hand, 1, 4) ? [] : ['handen ska vara 1 till 4']),
    ...(hand !== undefined && plats === undefined ? ['en hand kräver en plats'] : []),
    ...(kort === undefined || heltal(kort, 1) ? [] : ['kortets nummer ska vara ett heltal från 1']),
    ...(riktning === undefined || riktning === 'ut' || riktning === 'in' ? [] : ['riktningen ska vara ut eller in']),
    ...(arRattKallhand(uppgift) ? [] : ['bara en delning tar kortet från en annan hand, och den ska vara lägre än handen som får det']),
  ];
}

/** En hand tar inget mer kort på 21, så den har aldrig fler än 21. */
const FLEST_KORT = 21;
/** Något som dealern kan göra i spelet, också när listan saknar klipp för det: kontraktets handling med rätt mål. */
export function arUppgift({ handling, mal }: Uppgift): boolean {
  if (!Object.hasOwn(HANDLINGARNAS_MAL, handling)) return false;
  const { ska = [], kan = [] } = HANDLINGARNAS_MAL[handling]!;
  // Källhanden är aldrig något som målet ska ha, och `malbrister` säger när den är rätt.
  const har = (Object.keys(mal) as (keyof Klippmal)[]).filter((falt) => mal[falt] !== undefined && falt !== 'franHand');
  return ska.every((falt) => har.includes(falt)) && har.every((falt) => ska.includes(falt) || kan.includes(falt)) &&
    malbrister({ handling, mal }).length === 0 && (mal.kort ?? 1) <= FLEST_KORT;
}

/** En stämning som en regissör kan önska. Ett annat ord är fri text: det styr inget och når aldrig spelaren. */
export const arStamning = (ord: unknown): boolean => STAMNINGAR.has(ord as string);

/** Två filmer i följd ska mötas i samma ställning, annars hoppar dealern. */
function kedjebrister({ kedja, fran, till, rutor }: Schemarad): string[] {
  if (kedja.length === 0) return ['kedjan är tom'];
  const moten = [fran, ...kedja.map((bit) => bit.till)];
  return [
    ...(kedja.every(({ avtryck, start, rutor: antal }) => avtryck !== '' && heltal(start, 0) && heltal(antal, 1)) ? [] : ['en bit i kedjan saknar film eller rutor']),
    ...kedja.flatMap((bit, i) => (sammaAnkare(moten[i]!, bit.fran) ? [] : [i === 0 ? 'kedjan börjar i en annan ställning än raden' : `bit ${i + 1} i kedjan börjar inte där förra biten slutade`])),
    ...(sammaAnkare(moten.at(-1)!, till) ? [] : ['kedjan slutar i en annan ställning än raden']),
    ...(rutor === kedja.reduce((summa, bit) => summa + bit.rutor - 1, 1) ? [] : ['antalet rutor stämmer inte med kedjan']),
  ];
}

/** `forval` är förvalen på radens väg. En variant spelas i förvalets ställe, så båda ankarna ska ha samma version. */
function valbrister({ val, hurOfta, slutord, fran, till }: Schemarad, forval: readonly Schemarad[]): string[] {
  if (val === 'variant') {
    return [
      ...(forval.some((en) => sammaAnkare(en.fran, fran) && sammaAnkare(en.till, till)) ? [] : ['en variant kräver ett förval på samma väg']),
      ...(slutord === null || SLUTORD.test(slutord) ? [] : ['slutordet ska vara a till z, siffror och bindestreck, högst 40 tecken']),
    ];
  }
  return [
    ...(hurOfta === null ? [] : ['hur ofta får bara stå på en variant']),
    ...(slutord === null ? [] : ['slutordet får bara stå på en variant']),
  ];
}

const textbrist = (vad: string, prov: Prov, v: string): string[] => {
  const fel = prov(v);
  return fel === null ? [] : [`${vad} ${fel}`];
};

/** Bristerna med radens nummer, räknat från 1. */
export function provaSchema(rader: readonly Schemarad[]): readonly string[] {
  if (rader.length === 0) return ['Schemat har inga rader.'];
  const forval = Map.groupBy(rader.filter(({ val }) => val === 'forval'), vagen);
  return rader.flatMap((rad, i) => {
    const pa = forval.get(vagen(rad)) ?? [];
    return [
      ...(heltal(rad.niva, 1) ? [] : ['nivån ska vara ett heltal från 1']),
      ...textbrist('handlingen', text(80), rad.handling),
      ...(rad.kravs === KRAVDA.has(rad.handling) ? [] : ['kravet stämmer inte med handlingen']),
      ...[rad.fran, rad.till].flatMap(({ namn, version }) => [...textbrist('ankaret', text(40), namn), ...textbrist('ankarets version', text(100), version)]),
      ...malbrister(rad),
      ...kedjebrister(rad),
      ...valbrister(rad, pa),
      ...(rad.val === 'forval' && pa[0] !== rad ? ['vägen har redan ett förval'] : []),
      ...(rad.beskrivning === null ? [] : textbrist('beskrivningen', text(500), rad.beskrivning)),
      ...(rad.stamning === null ? [] : textbrist('stämningen', text(40), rad.stamning)),
    ].map((brist) => `Rad ${i + 1}: ${brist}.`);
  });
}

const uppgiften = ({ handling, mal }: Uppgift): Uppgift => ({ handling, mal });
/** Varje uppgift en gång, i ordning. */
const unika = (alla: readonly Uppgift[]): readonly Uppgift[] => [...Map.groupBy(alla, uppgiftnyckel).values()].map(([en]) => en!);

/**
 * Det som schemat låter dealern göra: förvalens mål, för hand 1 och för det som inte har någon hand. Hand 2 till 4 finns bara
 * efter en delning och krävs inte.
 */
export function uppgifter(rader: readonly Schemarad[]): readonly Uppgift[] {
  return unika(rader.filter(({ val, mal }) => val === 'forval' && (mal.hand ?? 1) === 1).map(uppgiften));
}

/** Uppgifterna i `ska` som inte finns i `har`. */
export function saknas(har: readonly Uppgift[], ska: readonly Uppgift[]): readonly Uppgift[] {
  const finns = new Set(har.map(uppgiftnyckel));
  return unika(ska).filter((en) => !finns.has(uppgiftnyckel(en)));
}

/** Raderna som får stå mellan vilan och uppgiften. Insamlingens början och slut saknar mål och går runt platserna. */
const binder = (handling: string) => (rad: Schemarad): boolean =>
  rad.handling === 'hand-hem' ||
  (Object.keys(rad.mal).length === 0 && (FORBINDELSER.has(rad.handling) || (handling === 'samla-in' && rad.handling === handling)));

/** Ställningarna som går att nå från `start`. Med `bakat` de som det går att komma till `start` från. */
function naddaFran(start: string, rader: readonly Schemarad[], bakat = false): ReadonlySet<string> {
  const nadda = new Set([start]);
  // En mängd går igenom också det som läggs till under tiden.
  for (const har of nadda) {
    for (const { fran, till } of rader) {
      const [ut, fram] = bakat ? [till, fran] : [fran, till];
      if (ankarnyckel(ut) === har) nadda.add(ankarnyckel(fram));
    }
  }
  return nadda;
}

/**
 * Uppgifterna som schemat har men som gör att dealern blir stående mitt i rundan, med schemats egna förval. En uppgift som
 * schemat inte har alls finns i `saknas`. Vad som krävs avgör `KRAVDA`, aldrig radens egen `kravs`: annars kunde ett schema
 * stänga av kontrollen.
 *
 * **Det som krävs** ska gå att spela från vilan och tillbaka dit:
 * - Vilan spelas medan dealern väntar, så den ska börja och sluta där.
 * - Efter ett kort väntar handen ibland vid skon, så också därifrån ska den komma hem.
 * - Drag och vägar till skon behöver bara gå att nå. Vägen vidare prövas med korten.
 *
 * **Det som inte krävs** ska ha en väg hem till vilan, varje förval för sig och för alla händer. Går det inte att nå är det
 * ingen brist, för då spelas det aldrig. `fran-skon` och `hand-hem` är själva vägar hem och prövas med det de binder ihop.
 */
export function ospelbara(rader: readonly Schemarad[]): readonly Uppgift[] {
  const forval = rader.filter(({ val }) => val === 'forval');
  const kravda = uppgifter(forval.filter(({ handling }) => KRAVDA.has(handling)));
  const frivilliga = forval.filter(({ handling }) => !KRAVDA.has(handling) && !FORBINDELSER.has(handling) && handling !== 'hand-hem');
  const vilan = forval.find(({ fran }) => fran.namn === VILAN)?.fran;
  const skon = forval.find(({ till }) => till.namn === SKON)?.till;
  if (!vilan) return unika([...kravda, ...frivilliga.map(uppgiften)]);
  const vagar = new Map([...new Set([...kravda, ...frivilliga].map(({ handling }) => handling))].map((handling) => {
    const mellan = forval.filter(binder(handling));
    return [handling, { ut: naddaFran(ankarnyckel(vilan), mellan), hem: naddaFran(ankarnyckel(vilan), mellan, true) }];
  }));
  const gar = ({ handling, fran, till }: Schemarad): boolean => {
    const { ut, hem } = vagar.get(handling)!;
    if (handling === 'vila') return sammaAnkare(fran, vilan) && sammaAnkare(till, vilan);
    if (!ut.has(ankarnyckel(fran))) return false;
    if (FORBINDELSER.has(handling)) return true;
    return hem.has(ankarnyckel(till)) && (handling !== 'ge-kort' || (skon !== undefined && hem.has(ankarnyckel(skon))));
  };
  const stannar = frivilliga.filter(({ handling, till }) => !vagar.get(handling)!.hem.has(ankarnyckel(till)));
  return unika([
    ...kravda.filter((uppgift) => !forval.some((rad) => uppgiftnyckel(rad) === uppgiftnyckel(uppgift) && gar(rad))), ...stannar.map(uppgiften),
  ]);
}

/** Tiden som ett klipp på kortet ska rymmas i, eller null när bordet inte väntar på det för sig. */
export function hogstMs({ handling, till }: Klippkort, { ledMs, kortMs }: Klipptider): number | null {
  if (handling === 'ge-kort') return till === SKON || till === HANDBYTET ? kortMs : null;
  return FORE_KORTEN.has(handling) ? ledMs : null;
}

/** Räknat i heltal, så att ett klipp på exakt gränsen ryms. */
const ryms = (rutor: number, bilderPerSekund: number, ms: number): boolean => rutor * 1000 <= ms * bilderPerSekund;

/** Raderna som är längre än bordet väntar. En bortvald rad spelas aldrig och räknas inte. Hela rundor mäts i speltypens prov. */
export function forLanga(rader: readonly Schemarad[], tider: Klipptider, bilderPerSekund: number): readonly Schemarad[] {
  return rader.filter((rad) => {
    const grans = rad.val === 'bortvald' ? null : hogstMs({ ...rad, fran: rad.fran.namn, till: rad.till.namn }, tider);
    return grans !== null && !ryms(rad.rutor, bilderPerSekund, grans);
  });
}

/**
 * Varför klippet inte får ligga på kortet, ett besked per fel. En tom lista betyder att det passar. Ett filmklipp visar sin
 * handling, så den ska vara kortets. Dockans rörelse får kortets handling. Målet är alltid klippets eget.
 */
export function passar(uppgift: Klippuppgift, krav: Kortkrav): readonly Besked[] {
  const { slag, handling, mal, fran, till, rutor, bilderPerSekund, bordsform, kamera, rattighet } = uppgift;
  // Versionen prövas bara där namnet stämmer, så att ett fel inte ger två besked.
  const annanVersion = krav.versioner !== null &&
    ((fran.namn === krav.fran && fran.version !== krav.versioner.fran) || (till.namn === krav.till && till.version !== krav.versioner.till));
  const fel: Readonly<Record<Besked, boolean>> = {
    fel_handling: slag === 'film' && handling !== krav.handling,
    fel_mal: JSON.stringify(malnyckel(mal)) !== JSON.stringify(malnyckel(krav.mal)),
    fel_ankare: fran.namn !== krav.fran || till.namn !== krav.till,
    fel_ankarversion: annanVersion,
    for_langt: krav.hogstMs !== null && !ryms(rutor, bilderPerSekund, krav.hogstMs),
    fel_bordsform: bordsform !== krav.bordsform,
    fel_kamera: krav.kamera !== null && kamera !== krav.kamera,
    sparrad: rattighet === 'blocked',
  };
  return (Object.keys(fel) as Besked[]).filter((besked) => fel[besked]);
}

/** Ett klipp på ett kort och valet det har. `klipp` är vilken nyckel som helst som skiljer kortets klipp åt. */
export type Kortval = { readonly klipp: string; readonly val: Klippval };

/**
 * Klicket på ett val: bara det som ändras, det gamla förvalet först. Samma val igen tar bort det (null), och ett annat ersätter
 * det. Kortet har högst ett förval, så ett nytt gör det gamla till variant. `pa` är alla val på kortet.
 */
export function nyttVal(pa: readonly Kortval[], klick: Kortval): readonly { readonly klipp: string; readonly val: Klippval | null }[] {
  if (pa.some(({ klipp, val }) => klipp === klick.klipp && val === klick.val)) return [{ klipp: klick.klipp, val: null }];
  const gamla = klick.val === 'forval' ? pa.filter(({ klipp, val }) => val === 'forval' && klipp !== klick.klipp) : [];
  return [...gamla.map(({ klipp }) => ({ klipp, val: 'variant' as const })), { klipp: klick.klipp, val: klick.val }];
}
