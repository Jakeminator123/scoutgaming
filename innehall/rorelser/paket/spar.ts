// Läser paketets spår som rörelser: ett klipps rutor, eller klipp i följd som en hel giv. Listan säger vilka klipp som finns
// och vad de gör, och rutorna kommer ur mappen med det uppackade paketet.
import { MATT } from '@scout/innehall-bord/matt';
import type { Ankare, Rorelse, Spar } from '../format.ts';
import type { NyRorelse } from '../harled.ts';
import type { Kvitto, Lista, Rad } from './format.ts';
import { SKON } from './graf.ts';
import { lasPaket, Paketfel, type Paketfilm } from './las.ts';
import { posten } from './rader.ts';

/** Kortet har lämnat skon när det är så här långt från sitt läge där. Samma gräns som i kontroll.ts. */
const UR_SKON = 0.05;

const HEL_GIV = 'En hel giv börjar och slutar vid skon.';

export type Paketspar = {
  klipp(avtryck: string): Spar;
  /**
   * Klipp i ordning, från skon till skon. Skarvrutan räknas en gång. Går det sista klippet vidare förbi skon, som dealerns
   * kort från nummer 3, slutar given i första rutan där det är tillbaka vid skon efter landningen. Bara det sista klippet
   * kapas, och aldrig det första. Handbytet är dragets sista ruta, och saknas för ett kort till dealern som läggs utan eget
   * drag. Paketet säger inte vad som är framräknat, så `gjordUr` är alltid null.
   */
  helGiv(kedja: readonly string[], ny: NyRorelse): Rorelse;
};

type Klipp = { readonly rad: Rad; readonly film: Paketfilm };

/** Rutorna där filmen lägger ett kort: följder som slutar innan filmen gör det. */
const landningar = ({ kort = [], rutor }: Rad): number[] => kort.map(({ rutor: [, sista] }) => sista).filter((sista) => sista < rutor - 1);

/**
 * Antalet rutor i klippet fram till och med skon: hela klippet när det slutar där, annars till den första rutan i första
 * skarven där efter rutan `efter`, som en bit i graf.ts. Bilden avgör, inte ställningens namn: en bild kan ha två.
 */
function tillSkon({ rad: { skarvar = [] }, film: { bilder } }: Klipp, skon: number, efter: number): number | undefined {
  if (bilder.at(-1) === skon) return bilder.length;
  const skarv = skarvar.find(([forsta]) => forsta > efter && bilder[forsta] === skon);
  return skarv && skarv[0] + 1;
}

const sammaUnderlag = (a: Kvitto['underlag'], b: Kvitto['underlag']): boolean =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([namn, avtryck]) => b[namn] === avtryck);

export async function lasSpar(mapp: string, lista: Lista, kvitto: Kvitto): Promise<Paketspar> {
  const paket = await lasPaket(mapp);
  if (paket.avtryck !== kvitto.paket || !sammaUnderlag(paket.underlag, kvitto.underlag)) {
    throw new Paketfel('Mappen har ett annat paket än det som listan är gjord ur.');
  }
  const rader = new Map(lista.rader.map((rad) => [rad.avtryck, rad]));
  const filmer = new Map(paket.filmer.map((film) => [film.sha256, film]));

  const hitta = (avtryck: string): Klipp => {
    const [rad, film] = [rader.get(avtryck), filmer.get(avtryck)];
    if (!rad || !film) throw new Paketfel('Klippet finns inte i paketet.');
    return { rad, film };
  };
  const sparUr = (bilder: readonly number[]) => {
    const poster = bilder.map((bild) => posten(paket, bild));
    return { hip: [...paket.hoft], frames: poster.map(({ ruta }) => ruta), synligt: poster.map(({ synlig }) => synlig) };
  };
  const ankare = (pos: string): Ankare => {
    const { ankare: namn, version } = lista.poser[pos]!;
    return { namn, version };
  };

  return {
    klipp(avtryck) {
      const { rad, film } = hitta(avtryck);
      const [landning, ...fler] = landningar(rad);
      // En tagning kan lägga flera kort, och då finns ingen ruta som är klippets landning.
      return { ...sparUr(film.bilder), ...(landning === undefined || fler.length ? {} : { rests: landning }) };
    },

    helGiv(kedja, ny) {
      const klippen = kedja.map(hitta);
      const bilder: number[] = [];
      const starter: number[] = [];
      for (const { film } of klippen) {
        if (bilder.length && bilder.at(-1) !== film.bilder[0]) throw new Paketfel('klippet börjar inte i samma bild som klippet före slutar i.', film);
        starter.push(Math.max(0, bilder.length - 1));
        bilder.push(...film.bilder.slice(bilder.length ? 1 : 0));
      }
      const skon = paket.poser.get(SKON)?.bild;
      if (skon === undefined) throw new Paketfel('Paketet saknar ställningen vid skon.');
      const [forsta, sista] = [klippen[0], klippen.at(-1)];
      if (!forsta || !sista || bilder[0] !== skon) throw new Paketfel(HEL_GIV);

      const givar = klippen.flatMap(({ rad }, i) => (rad.handling === 'ge-kort' ? [i] : []));
      const nr = givar[0];
      if (nr === undefined || givar.length > 1) throw new Paketfel('En hel giv ska ha ett klipp som ger ett kort, varken fler eller färre.');
      const { rad: giv, film } = klippen[nr]!;
      const { plats = null, hand = null, kort = null } = giv.mal ?? {};
      const [lagt] = landningar(giv);
      if (lagt === undefined) throw new Paketfel('klippet lägger inget kort.', film);
      const drag = klippen[nr - 1]?.rad.handling === 'dra-kort';
      if (plats !== null && !drag) throw new Paketfel('klippet ger ett kort till en plats och behöver draget ur skon före sig.', film);

      const slut = klippen.length - 1;
      const kvar = tillSkon(sista, skon, nr === slut ? lagt : -1);
      const hela = kvar === sista.film.bilder.length;
      if (kvar === undefined || (!hela && slut === 0)) throw new Paketfel(HEL_GIV);

      const spar = sparUr(bilder.slice(0, starter[slut]! + kvar));
      const landning = starter[nr]! + lagt;
      const leavesShoe = lamnarSkon(spar, starter[drag ? nr - 1 : nr]!, landning);
      if (leavesShoe === undefined) throw new Paketfel('kortet lämnar aldrig skon före landningen.', film);
      return {
        id: ny.id,
        version: ny.version,
        namn: ny.namn,
        handling: 'ge-kort',
        plats,
        hand,
        kort,
        riktning: null,
        bordsform: MATT.form,
        fran: ankare(forsta.rad.fran),
        till: ankare(hela ? sista.rad.till : SKON),
        bilderPerSekund: lista.bilderPerSekund,
        landning,
        handbyte: drag ? starter[nr]! : null,
        gjordUr: null,
        spar: { ...spar, rests: landning, leavesShoe },
      };
    },
  };
}

/**
 * Första rutan där kortet är borta från skon. Läget där är kortets första synliga från rutan `fran`. Ett kort som spåret säger
 * inte syns räknas som borta, som i harled.ts: var det står i rutan säger inget.
 */
function lamnarSkon({ frames, synligt }: Spar, fran: number, landning: number): number | undefined {
  let iSkon: readonly number[] | undefined;
  for (let n = fran; n <= landning; n++) {
    const c = synligt?.[n] === false ? undefined : frames[n]?.card?.c;
    if (!c) continue;
    iSkon ??= c;
    if (Math.hypot(...c.map((x, i) => x - iSkon![i]!)) > UR_SKON) return n;
  }
  return undefined;
}
