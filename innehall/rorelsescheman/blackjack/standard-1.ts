// Standardschemat för blackjack, räknat ur rörelsepaketets lista. Först varje korts hela giv från skon till skon, sedan en
// rad per tolkad film, också delarna. Inget skrivs för hand, så ett nytt paket ger ett nytt schema.
import type { KortId } from '@scout/innehall-bord/format';
import type { Lista, Mal, Rad } from '@scout/innehall-rorelser/paket/format';
import { grafUr, kedja, SKON } from '@scout/innehall-rorelser/paket/graf';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import type { Kedjebit, Schemarad } from '../format.ts';
import { vagen } from '../kontroll.ts';

type Film = Rad & { readonly handling: string };
type Ankaret = (pos: string) => Schemarad['fran'];
type Utkast = Omit<Schemarad, 'val' | 'kravs' | 'hurOfta' | 'slutord' | 'beskrivning' | 'stamning' | 'styrs'>;

/**
 * Handlingarna som en runda inte går att spela utan. Speltypens kontrakt äger kravet, men innehall läser aldrig spel. Provet
 * i spel/blackjack/prov/standard-1.test.ts faller när de två skiljer sig.
 */
export const KRAVDA: ReadonlySet<string> = new Set(['vila', 'till-skon', 'dra-kort', 'ge-kort', 'vand-kort', 'samla-in']);

/** Nivå 1 till 3 går att spela. En film utan nivå, eller med en annan, är parkerad. */
const nivan = ({ niva }: Rad): Schemarad['niva'] => (niva === 1 || niva === 2 || niva === 3 ? niva : 4);
const arTolkad = (rad: Rad): rad is Film => rad.handling !== undefined;

/** Varje korts hela giv. Slutar filmen någon annanstans än vid skon kapas den i skarven där. Utan väg blir det ingen rad. */
function helaGivar(lista: Lista, ankaret: Ankaret): Utkast[] {
  const spelbara = lista.rader.filter((rad) => nivan(rad) < 4);
  const graf = grafUr({ ...lista, rader: spelbara });
  const filmer = new Map(spelbara.map((rad) => [rad.avtryck, rad]));
  const kort = new Map<string, { mal: Mal; lagger: KortId | undefined }>();
  for (const { handling, mal = {}, kort: foljder = [] } of spelbara) {
    const nyckel = JSON.stringify([mal.plats, mal.hand, mal.kort]);
    if (handling === 'ge-kort' && !kort.has(nyckel)) kort.set(nyckel, { mal, lagger: foljder.find(({ lagger }) => lagger)?.lagger });
  }
  return [...kort.values()].flatMap(({ mal, lagger }): Utkast[] => {
    const steg = { handling: 'ge-kort', mal, ...(lagger ? { lagger } : {}) };
    const { led, rutor, luckor, stopp } = kedja(graf, { fran: SKON, till: SKON, steg });
    const film = led.find((ett) => ett.steg === 0)?.film;
    if (!film || luckor.length > 0 || stopp !== null) return [];
    const bitar = led.map(({ kant, film: { avtryck, start } }): Kedjebit =>
      ({ avtryck, start, rutor: kant.rutor, fran: ankaret(kant.fran), till: ankaret(kant.till) }));
    return [{
      handling: 'ge-kort', mal, niva: nivan(filmer.get(film.avtryck)!), fran: ankaret(SKON), till: ankaret(SKON), kedja: bitar, rutor,
    }];
  });
}

/** Hela filmen som en egen rad. */
function filmrad(film: Film, ankaret: Ankaret): Utkast {
  const [fran, till] = [ankaret(film.fran), ankaret(film.till)];
  const { avtryck, rutor, handling, mal = {} } = film;
  return { handling, mal, niva: nivan(film), fran, till, kedja: [{ avtryck, start: 0, rutor, fran, till }], rutor };
}

/**
 * Den första spelbara raden på en väg blir förval, och de andra bortvalda tills studion väljer. En parkerad film är alltid
 * bortvald. En film utan handling får ingen rad.
 */
export function standardUr(lista: Lista): readonly Schemarad[] {
  const ankaret: Ankaret = (pos) => {
    const { ankare: namn, version } = lista.poser[pos]!;
    return { namn, version };
  };
  const givar = helaGivar(lista, ankaret);
  // Är hela given en enda film är filmens egen rad densamma.
  const redan = new Set(givar.map((giv) => `${[...new Set(giv.kedja.map(({ avtryck }) => avtryck))].join(' ')} ${vagen(giv)}`));
  const filmer = lista.rader.filter(arTolkad).map((film) => filmrad(film, ankaret))
    .filter((rad) => !redan.has(`${rad.kedja[0]!.avtryck} ${vagen(rad)}`));
  const tagna = new Set<string>();
  return [...givar, ...filmer].map((rad): Schemarad => {
    const vag = vagen(rad);
    const forval = rad.niva < 4 && !tagna.has(vag);
    if (forval) tagna.add(vag);
    return {
      ...rad, val: forval ? 'forval' : 'bortvald', kravs: KRAVDA.has(rad.handling),
      hurOfta: null, slutord: null, beskrivning: null, stamning: null, styrs: false,
    };
  });
}

export const STANDARD_1: readonly Schemarad[] = standardUr(LISTA);
