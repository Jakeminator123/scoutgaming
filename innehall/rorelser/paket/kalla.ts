// Räknar rörelser ur ett spår: ett klipps rutor, eller klipp i följd som en hel giv. Rutorna kommer ur en `Sparkalla`, mappen
// med det uppackade paketet (spar.ts) eller det privata lagret (lagret.ts), och räkningen är densamma.
//
// `Klippruta` bär bildens nummer ur paketet. Det behövs för att pröva skarvarna, och når aldrig ett svar eller ett fel.
import { MATT } from '@scout/innehall-bord/matt';
import type { Ankare, Rorelse, Spar } from '../format.ts';
import type { NyRorelse } from '../harled.ts';
import type { Kvitto, Lista, Rad } from './format.ts';
import { SKON } from './graf.ts';
import { Paketfel, type Filmpekare, type Paket, type Paketpost } from './las.ts';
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

/** En ruta i ett klipp. `bild` är bildens nummer i paketet: två klipp går att skarva när de möts i samma bild. */
export type Klippruta = Paketpost & { readonly bild: number };

/** Var rutorna kommer ifrån. */
export type Sparkalla = {
  readonly hoft: readonly number[];
  /** Numret på bilden där handen är redo vid skon. Null när paketet saknar ställningen. */
  readonly skon: number | null;
  /** Klippets rutor i ordning, minst en. Kastar Paketfel när källan inte har filmen. */
  klipp(film: string): readonly Klippruta[];
};

/** Det som får stå i ett fel om filmen: listans uppgifter, aldrig en sökväg eller ett id. */
export const filmpekare = ({ avtryck, kategori, fran, till }: Rad): Filmpekare => ({ sha256: avtryck, kategori, fran, till });

const sammaUnderlag = (a: Kvitto['underlag'], b: Kvitto['underlag']): boolean =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([namn, avtryck]) => b[namn] === avtryck);

export function kravSammaPaket(paket: Paket, kvitto: Kvitto): void {
  if (paket.avtryck !== kvitto.paket || !sammaUnderlag(paket.underlag, kvitto.underlag)) {
    throw new Paketfel('Mappen har ett annat paket än det som listan är gjord ur.');
  }
}

export function sparkallaUr(paket: Paket): Sparkalla {
  const filmer = new Map(paket.filmer.map((film) => [film.sha256, film]));
  return {
    hoft: paket.hoft,
    skon: paket.poser.get(SKON)?.bild ?? null,
    klipp(avtryck) {
      const film = filmer.get(avtryck);
      if (!film) throw new Paketfel('Klippet finns inte i paketet.');
      return film.bilder.map((bild) => ({ bild, ...posten(paket, bild) }));
    },
  };
}

type Klipp = { readonly rad: Rad; readonly rutor: readonly Klippruta[] };

/** Rutorna där filmen lägger ett kort: följder som slutar innan filmen gör det. */
const landningar = ({ kort = [], rutor }: Rad): number[] => kort.map(({ rutor: [, sista] }) => sista).filter((sista) => sista < rutor - 1);

/**
 * Antalet rutor i klippet fram till och med skon: hela klippet när det slutar där, annars till den första rutan i första
 * skarven där efter rutan `efter`, som en bit i graf.ts. Bilden avgör, inte ställningens namn: en bild kan ha två.
 */
function tillSkon({ rad: { skarvar = [] }, rutor }: Klipp, skon: number, efter: number): number | undefined {
  if (rutor.at(-1)?.bild === skon) return rutor.length;
  const skarv = skarvar.find(([forsta]) => forsta > efter && rutor[forsta]?.bild === skon);
  return skarv && skarv[0] + 1;
}

export function paketsparUr(kalla: Sparkalla, lista: Lista): Paketspar {
  const rader = new Map(lista.rader.map((rad) => [rad.avtryck, rad]));

  const hitta = (avtryck: string): Klipp => {
    const rad = rader.get(avtryck);
    if (!rad) throw new Paketfel('Klippet finns inte i paketet.');
    return { rad, rutor: kalla.klipp(avtryck) };
  };
  const sparUr = (rutor: readonly Klippruta[]) => ({
    hip: [...kalla.hoft],
    frames: rutor.map(({ ruta }) => ruta),
    synligt: rutor.map(({ synlig }) => synlig),
  });
  const ankare = (pos: string): Ankare => {
    const { ankare: namn, version } = lista.poser[pos]!;
    return { namn, version };
  };

  return {
    klipp(avtryck) {
      const { rad, rutor } = hitta(avtryck);
      const [landning, ...fler] = landningar(rad);
      // En tagning kan lägga flera kort, och då finns ingen ruta som är klippets landning.
      return { ...sparUr(rutor), ...(landning === undefined || fler.length ? {} : { rests: landning }) };
    },

    helGiv(kedja, ny) {
      const klippen = kedja.map(hitta);
      const alla: Klippruta[] = [];
      const starter: number[] = [];
      for (const { rad, rutor } of klippen) {
        if (alla.length && alla.at(-1)!.bild !== rutor[0]?.bild) throw new Paketfel('klippet börjar inte i samma bild som klippet före slutar i.', filmpekare(rad));
        starter.push(Math.max(0, alla.length - 1));
        alla.push(...rutor.slice(alla.length ? 1 : 0));
      }
      const { skon } = kalla;
      if (skon === null) throw new Paketfel('Paketet saknar ställningen vid skon.');
      const [forsta, sista] = [klippen[0], klippen.at(-1)];
      if (!forsta || !sista || alla[0]?.bild !== skon) throw new Paketfel(HEL_GIV);

      const givar = klippen.flatMap(({ rad }, i) => (rad.handling === 'ge-kort' ? [i] : []));
      const nr = givar[0];
      if (nr === undefined || givar.length > 1) throw new Paketfel('En hel giv ska ha ett klipp som ger ett kort, varken fler eller färre.');
      const giv = klippen[nr]!.rad;
      const { plats = null, hand = null, kort = null } = giv.mal ?? {};
      const [lagt] = landningar(giv);
      if (lagt === undefined) throw new Paketfel('klippet lägger inget kort.', filmpekare(giv));
      const drag = klippen[nr - 1]?.rad.handling === 'dra-kort';
      if (plats !== null && !drag) throw new Paketfel('klippet ger ett kort till en plats och behöver draget ur skon före sig.', filmpekare(giv));

      const slut = klippen.length - 1;
      const kvar = tillSkon(sista, skon, nr === slut ? lagt : -1);
      const hela = kvar === sista.rutor.length;
      if (kvar === undefined || (!hela && slut === 0)) throw new Paketfel(HEL_GIV);

      const spar = sparUr(alla.slice(0, starter[slut]! + kvar));
      const landning = starter[nr]! + lagt;
      const leavesShoe = lamnarSkon(spar, starter[drag ? nr - 1 : nr]!, landning);
      if (leavesShoe === undefined) throw new Paketfel('kortet lämnar aldrig skon före landningen.', filmpekare(giv));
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
