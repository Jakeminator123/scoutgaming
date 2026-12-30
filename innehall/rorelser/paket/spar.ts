// Läser paketets spår som rörelser: ett klipps rutor, eller klipp i följd som en hel giv. Listan säger vilka klipp som finns
// och vad de gör, och rutorna kommer ur mappen med det uppackade paketet.
import { MATT } from '@scout/innehall-bord/matt';
import type { Ankare, Rorelse, Ruta, Spar } from '../format.ts';
import type { NyRorelse } from '../harled.ts';
import type { Kvitto, Lista, Rad } from './format.ts';
import { lasPaket, Paketfel, type Paketfilm } from './las.ts';
import { posten } from './rader.ts';

/** Kortet har lämnat skon när det är så här långt från sitt läge där. Samma gräns som i kontroll.ts. */
const UR_SKON = 0.05;

export type Paketspar = {
  klipp(avtryck: string): Spar;
  /**
   * Klipp i ordning, från skon till skon. Skarvrutan räknas en gång. Handbytet är dragets sista ruta, och saknas för ett kort
   * till dealern som läggs utan eget drag. Paketet säger inte vad som är framräknat, så `gjordUr` är alltid null.
   */
  helGiv(kedja: readonly string[], ny: NyRorelse): Rorelse;
};

type Klipp = { readonly rad: Rad; readonly film: Paketfilm };

/** Rutorna där filmen lägger ett kort: följder som slutar innan filmen gör det. */
const landningar = ({ kort = [], rutor }: Rad): number[] => kort.map(({ rutor: [, sista] }) => sista).filter((sista) => sista < rutor - 1);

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
      const [forsta, sista] = [klippen[0], klippen.at(-1)];
      if (!forsta || !sista || bilder[0] !== bilder.at(-1)) throw new Paketfel('En hel giv slutar i samma bild som den börjar i, vid skon.');

      const givar = klippen.flatMap(({ rad }, i) => (rad.handling === 'ge-kort' ? [i] : []));
      const nr = givar[0];
      if (nr === undefined || givar.length > 1) throw new Paketfel('En hel giv ska ha ett klipp som ger ett kort, varken fler eller färre.');
      const { rad: giv, film } = klippen[nr]!;
      const { plats = null, hand = null, kort = null } = giv.mal ?? {};
      const [lagt] = landningar(giv);
      if (lagt === undefined) throw new Paketfel('klippet lägger inget kort.', film);
      const drag = klippen[nr - 1]?.rad.handling === 'dra-kort';
      if (plats !== null && !drag) throw new Paketfel('klippet ger ett kort till en plats och behöver draget ur skon före sig.', film);

      const spar = sparUr(bilder);
      const landning = starter[nr]! + lagt;
      const leavesShoe = lamnarSkon(spar.frames, starter[drag ? nr - 1 : nr]!, landning);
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
        till: ankare(sista.rad.till),
        bilderPerSekund: lista.bilderPerSekund,
        landning,
        handbyte: drag ? starter[nr]! : null,
        gjordUr: null,
        spar: { ...spar, rests: landning, leavesShoe },
      };
    },
  };
}

/** Första rutan där kortet är borta från skon. I rutan `fran` ligger det kvar där. */
function lamnarSkon(rutor: readonly Ruta[], fran: number, landning: number): number | undefined {
  const iSkon = rutor[fran]?.card?.c;
  if (!iSkon) return undefined;
  const borta = (c: readonly number[]): boolean => Math.hypot(...c.map((x, i) => x - iSkon[i]!)) > UR_SKON;
  const n = rutor.findIndex(({ card }, i) => i > fran && i <= landning && !!card && borta(card.c));
  return n < 0 ? undefined : n;
}
