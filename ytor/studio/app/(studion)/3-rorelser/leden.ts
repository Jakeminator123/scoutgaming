// Från valda klipp till leden som dockan spelar: filens namn, korten som läggs och tas, och korten som redan ligger. Ren kod.
// Valörerna är påhittade och lika varje gång.
import type { KortId } from '@scout/innehall-bord/format';
import { VILAN } from '@scout/innehall-rorelser/paket/graf';
import type { Klippmal } from '@scout/innehall-rorelsescheman/format';
import type { Bordsbild, Bordskort, Dockled } from '@scout/visning-scen3d';
import { valoren } from '../../../spelplan.ts';
import { rutnamn } from '../../../texter/kartan.ts';
import type { Vald } from './grannar.ts';
import { type Klipp, vagensKlipp } from './karta.ts';

/** Filen med dockans vila. */
export const VILANS_FIL: string = 'vila.A1-A1';

/** Namnet på vägens bakade fil, till exempel `ge-kort.p2.h1.k3.A2.3-A2.3`. */
export const filnamn = ({ ruta, vag }: Vald): string => `${ruta.id}.${vag.fran}-${vag.till}`;

/** Filen som klippet spelas ur: dess egen, som följer med när det flyttas till ett annat kort. Utan en egen är det vägens. */
export const klippfil = (vald: Vald, klipp: Klipp | null | undefined): string => klipp?.rad?.fil ?? filnamn(vald);

export type Led = { readonly fil: string; readonly namn: string; readonly lagger: Bordskort | null; readonly tar: readonly KortId[] };

/** Dealerns andra kort. Det ligger med baksidan upp tills det vänds. */
const DOLT: KortId = 'DC2';
const kortet = (id: KortId, dolt = false): Bordskort => ({ id, motiv: dolt ? null : valoren(id) });

/** Kort `fran` till `till` i målets hand. Utan plats är det dealerns. */
const handens = ({ plats, hand = 1 }: Klippmal, fran: number, till: number): readonly KortId[] =>
  Array.from({ length: Math.max(0, till - fran + 1) }, (_, i) => (plats === undefined ? `DC${fran + i}` : `P${plats}H${hand}C${fran + i}`) as KortId);

/** Korten som måste ligga när klippet börjar. */
function behover({ ruta: { handling, mal }, vag }: Vald): readonly KortId[] {
  const { plats, hand = 1, kort = 1 } = mal;
  switch (handling) {
    case 'ge-kort': return handens(mal, 1, kort - 1);
    case 'hand-hem': case 'ratta-kort': return handens(mal, 1, kort);
    case 'titta': case 'vand-kort': return handens({}, 1, 2);
    // Den andra handen får den förstas andra kort. För hand 3 och 4 säger klippet inte vilket kort som flyttas.
    case 'dela': return hand === 2 ? handens({ ...mal, hand: 1 }, 1, 2) : Array.from({ length: hand - 1 }, (_, i) => handens({ ...mal, hand: i + 1 }, 1, 1)[0]!);
    case 'samla-in': return plats !== undefined || vag.till === VILAN ? handens(mal, 1, 2) : [];
    default: return [];
  }
}

/** Kortet som klippet lägger, och korten det tar av dem som ligger. */
function kortenI({ ruta: { handling, mal }, vag }: Vald, ligger: ReadonlyMap<KortId, Bordskort>): Pick<Led, 'lagger' | 'tar'> {
  const { plats, hand = 1, kort = 1 } = mal;
  if (handling === 'ge-kort') {
    const [id] = handens(mal, kort, kort);
    return { lagger: kortet(id!, id === DOLT), tar: [] };
  }
  if (handling === 'vand-kort') return { lagger: kortet(DOLT), tar: [DOLT] };
  if (handling === 'dela') {
    const [id] = handens(mal, 1, 1);
    const [flyttat] = hand === 2 ? handens({ ...mal, hand: 1 }, 2, 2) : [];
    // Kortet behåller sin valör när det flyttas.
    return { lagger: { id: id!, motiv: (flyttat && ligger.get(flyttat)?.motiv) ?? valoren(id!) }, tar: flyttat ? [flyttat] : [] };
  }
  if (handling !== 'samla-in') return { lagger: null, tar: [] };
  // Platsens kort, eller allt som är kvar när dealern går hem till vilan.
  const platsens = (id: KortId): boolean => (plats === undefined ? vag.till === VILAN : id.startsWith(`P${plats}H`));
  return { lagger: null, tar: [...ligger.keys()].filter(platsens) };
}

/** Leden i ordning, och korten som redan ligger när det första börjar. */
export function planera(folj: readonly Vald[]): { readonly led: readonly Led[]; readonly bord: Bordsbild } {
  const tomt: ReadonlyMap<KortId, Bordskort> = new Map();
  /** Korten som är nya på bordet i följden. Vändningen lägger tillbaka ett som redan låg. */
  const nya = new Set(folj.flatMap((vald) => {
    const { lagger, tar } = kortenI(vald, tomt);
    return lagger && !tar.includes(lagger.id) ? [lagger.id] : [];
  }));
  const fore = new Map<KortId, Bordskort>();
  for (const vald of folj) {
    const { handling, mal: { kort = 1 } } = vald.ruta;
    // Dealern drar sitt tredje kort, och bordet samlas in, först när det dolda är vänt.
    const vant = handling === 'samla-in' || (handling !== 'vand-kort' && kort > 2);
    for (const id of behover(vald)) if (!nya.has(id) && !fore.has(id)) fore.set(id, kortet(id, id === DOLT && !vant));
  }

  const ligger = new Map(fore);
  const led = folj.map((vald): Led => {
    const { lagger, tar } = kortenI(vald, ligger);
    for (const id of tar) ligger.delete(id);
    if (lagger) ligger.set(lagger.id, lagger);
    return { fil: vald.fil ?? klippfil(vald, vagensKlipp(vald.vag)), namn: rutnamn(vald.ruta), lagger, tar };
  });
  return { led, bord: { kort: [...fore.values()] } };
}

/** Delar där två bakade led i följd inte möts. Ett led utan bakning delar aldrig. Samma regel som `kravMoten` i dockspelaren. */
export function delaDarDeInteMots(led: readonly Dockled[]): readonly (readonly Dockled[])[] {
  const delar: Dockled[][] = [];
  for (const [nr, ett] of led.entries()) {
    const slut = led[nr - 1]?.bakning?.huvud.till;
    const start = ett.bakning?.huvud.fran;
    const mots = !slut || !start || (slut.namn === start.namn && slut.version === start.version);
    if (nr > 0 && mots) delar.at(-1)!.push(ett);
    else delar.push([ett]);
  }
  return delar;
}
