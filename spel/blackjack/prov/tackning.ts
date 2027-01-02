// Räknar provrundorna mot paketets lista: hur mycket som har film, vad som saknas, vilka handlingar som behövs och hur få
// filmer som räcker.
import { arAlternativ } from '@scout/innehall-rorelser/paket/delning';
import type { Lista, Rad } from '@scout/innehall-rorelser/paket/format';
import { grafUr, spela } from '@scout/innehall-rorelser/paket/graf';
import type { Graf, Spelning, Steg } from '@scout/innehall-rorelser/paket/graf';
import { steg } from './provrundor.ts';
import type { Runda } from './provrundor.ts';

export type Tackning = {
  readonly namn: string;
  /** Alla steg, också väntan. Spelningens index pekar hit. */
  readonly steg: readonly Steg[];
  readonly spelning: Spelning;
  /** Stegen som dealern ska göra, utan väntan, och hur många av dem som har film. */
  readonly antal: number;
  readonly medFilm: number;
  /** Stegen som ingen film gör. */
  readonly luckor: readonly Steg[];
  /** Varför spelningen stannade, eller null när den gick hela vägen. */
  readonly stoppskal: string | null;
};

function stoppskal(graf: Graf, alla: readonly Steg[], { led, stopp }: Spelning): string | null {
  if (stopp === null) return null;
  const { sedan, ...ett } = alla[stopp]!;
  if (led.some((l) => l.steg === stopp)) return `filmen finns men handen når inte ${sedan} efteråt`;
  // Från vilan är ett steg utan film alltid en lucka, aldrig ett stopp.
  return spela(graf, [ett]).luckor.length > 0 ? 'ingen film, och handen når inte vilan' : 'filmen finns men går inte att nå';
}

export function tackning(graf: Graf, runda: Runda): Tackning {
  const alla = steg(runda.handelser), spelning = spela(graf, alla), saknas = new Set(spelning.luckor);
  const ska = alla.flatMap((s, i) => (s.vantar ? [] : [i]));
  return {
    namn: runda.namn,
    steg: alla,
    spelning,
    antal: ska.length,
    medFilm: ska.filter((i) => !saknas.has(i) && (spelning.stopp === null || i < spelning.stopp)).length,
    luckor: spelning.luckor.map((i) => alla[i]!),
    stoppskal: stoppskal(graf, alla, spelning),
  };
}

/** Steget med våra ord, till exempel "marker, plats 2, ut" eller "dela, plats 4, hand 3, ur hand 1". */
export const medOrd = ({ handling, mal = {} }: Steg): string => [
  handling, ...(['plats', 'hand', 'kort'] as const).flatMap((f) => (mal[f] === undefined ? [] : `${f} ${mal[f]}`)),
  ...(mal.riktning ? [mal.riktning] : []), ...(mal.franHand ? [`ur hand ${mal.franHand}`] : []),
].join(', ');

/** Det enda som reservtrappan tar: marker, försäkringsmarker, och en delning från en annan hand än den närmast före. */
export const tarReserven = (steg: Steg): boolean => steg.handling === 'marker' || steg.handling === 'forsakring' || arAlternativ(steg);

/** Varför rundan inte går att spela, med rundan och steget. Tomt betyder att den går. */
export function brister({ namn, steg: alla, spelning: { luckor, stopp }, stoppskal: skal }: Tackning, godtas: (lucka: Steg) => boolean = () => false): string[] {
  const vid = (i: number): string => `${namn}, steg ${i + 1} (${medOrd(alla[i]!)})`;
  return [
    ...luckor.filter((i) => !godtas(alla[i]!)).map((i) => `${vid(i)}: ingen film`),
    ...(stopp === null ? [] : [`${vid(stopp)}: ${skal}`]),
  ];
}

/**
 * Handlingarna som någon runda behöver: utan deras filmer stannar den, eller får en lucka till. Filmerna tas ur listan och
 * grafen byggs på nytt, för samma bilder kan finnas i en film med en annan handling.
 */
export function behovs(lista: Lista, rundor: readonly Runda[]): string[] {
  const alla = rundor.map((runda) => steg(runda.handelser)), hel = grafUr(lista);
  const luckor = alla.map((s) => spela(hel, s).luckor.length);
  return [...new Set(lista.rader.flatMap(({ handling }) => handling ?? []))].filter((borta) => {
    const utan = grafUr({ ...lista, rader: lista.rader.filter(({ handling }) => handling !== borta) });
    return alla.some((s, i) => {
      const { stopp, luckor: nu } = spela(utan, s);
      return stopp !== null || nu.length > luckor[i]!;
    });
  });
}

/**
 * En mängd hela filmer som räcker till rundorna, där ingen film går att ta bort. En film i taget prövas bort, högsta nivån
 * först. Bara rundor vars kedja går genom något av filmens segment spelas om: de andra kedjorna finns kvar och är lika korta.
 */
export function minsta(lista: Lista, rundor: readonly Runda[]): Lista {
  const alla = rundor.map((runda) => steg(runda.handelser));
  const gar = (s: Spelning): boolean => s.stopp === null && s.luckor.length === 0;
  let kvar: Lista = { ...lista, rader: lista.rader.filter((r) => r.niva !== undefined && r.handling !== undefined && r.ur === undefined) };
  const forsta = grafUr(kvar);
  let spelade = alla.map((s) => spela(forsta, s));
  if (!spelade.every(gar)) throw Error('Rundorna går inte att spela ens med alla filmer.');
  for (const film of kvar.rader.toSorted((a, b) => b.niva! - a.niva!)) {
    const utan: Lista = { ...kvar, rader: kvar.rader.filter((r) => r !== film) };
    const berord = (s: Spelning): boolean => s.led.some(({ kant }) => kant.filmer.some(({ avtryck }) => avtryck === film.avtryck));
    if (!spelade.some(berord)) {
      kvar = utan;
      continue;
    }
    const graf = grafUr(utan), nya: Spelning[] = [];
    if (alla.every((s, i) => gar(nya[i] = berord(spelade[i]!) ? spela(graf, s) : spelade[i]!))) [kvar, spelade] = [utan, nya];
  }
  return kvar;
}

/** Pekar ut en film utan paketets id: tolv tecken av avtrycket, kategorin och ställningarna. */
export const pekaUt = ({ avtryck, kategori, fran, till }: Rad): string => `${avtryck.slice(0, 12)} (${kategori}, ${fran} till ${till})`;
