// Provdockans rörelser, gjorda i kod. De används när --docka saknas: `provrorelser` på provsidan, med Ge ett kort delad i dra, ge
// och hem, och `provfiler` på studions karta, med hela givar från skon till skon. `provsparen` är kartans rörelser som spår, för
// Justera: där räknas rörelsen om, och det går inte ur en bakad fil.
import type { HandNr, KortId, Plats } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { bakningUr, type Bakhuvud, packaBakning, type Stallning } from '@scout/innehall-rigg/bakfil';
import type { Arm, Rorelse, Ruta } from '@scout/innehall-rorelser/format';
import { PROVSPAR, type Provhand, type Provspar, type Punkt } from './provdocka/index.ts';
import { rorelsenamn } from './rorelsenamn.ts';

const GIV = PROVSPAR['ge-kort'];
/** Rutorna i `GIV`: handen är vid skon, handen har kortet, kortet ligger på filten, och handen börjar gå hem. */
const [VID_SKON, I_HANDEN, LAGT, HEMAT] = [12, 20, 30, 32];
const KORTET = { plats: 4, hand: 1, kort: 1 } as const;

const ankare = (namn: string): Bakhuvud['fran'] => ({ namn, version: 'prov-1' });
/** Samma namn som i de riktiga filerna. */
const [VILAN, SKON, HANDEN, PLATSEN] = [ankare('A1'), ankare('A2.3'), ankare('A2M'), ankare('A3')];

/**
 * Provdockan släpper kortet där handen råkar vara. Här glider det i stället på vägen till kortets plats, så att kortlagret kan
 * ta över utan hopp. Efter landningen ligger det still.
 */
function kortet(ruta: number, id: KortId = `P${KORTET.plats}H${KORTET.hand}C${KORTET.kort}`): Stallning['kort'] {
  const spar = GIV.rutor[Math.min(ruta, LAGT)]!.kort;
  if (!spar) return null;
  const { mitt, vridning } = kortplats(id);
  const vinkel = (vridning * Math.PI) / 180;
  const jamnt = Math.min(1, Math.max(0, (ruta - I_HANDEN) / (LAGT - I_HANDEN)));
  const andel = jamnt * jamnt * (3 - 2 * jamnt);
  const slapp = GIV.rutor[LAGT]!.kort!;
  const flyttad = (nu: Punkt, slutet: Punkt, malet: Punkt): number[] => nu.map((x, i) => x + (malet[i]! - slutet[i]!) * andel);
  return {
    c: flyttad(spar.mitt, slapp.mitt, mitt),
    l: flyttad(spar.langs, slapp.langs, [Math.sin(vinkel), 0, Math.cos(vinkel)]),
    n: [...spar.normal],
  };
}

type Del = Pick<Bakhuvud, 'handling' | 'fran' | 'till'> & Partial<Pick<Bakhuvud, 'plats' | 'hand' | 'kort' | 'landning'>>;

function baka(del: Del, { rutor, bilderPerSekund }: Provspar, [forsta, sista]: readonly [number, number], kort: (ruta: number) => Stallning['kort'] = () => null): Promise<Uint8Array> {
  const urvalet = rutor.slice(forsta, sista + 1);
  const stallningar = urvalet.map(({ vridningar }, i): Stallning => ({
    leder: Object.fromEntries(Object.entries(vridningar).map(([led, vridning]) => [led, { vridning: [...vridning] }])),
    kort: kort(forsta + i),
    former: {},
  }));
  const huvud = { plats: null, hand: null, kort: null, landning: null, ...del, nyckel: `prov-${del.handling}`, riktning: null, handbyte: null, bilderPerSekund, docka: 'prov', lage: 'docka', kodversion: 'prov', tider: urvalet.map((_, i) => i) } as const;
  return packaBakning(bakningUr(huvud, stallningar));
}

/** De packade filerna, som i en mapp. */
export function provrorelser(): Promise<Uint8Array[]> {
  const slut = GIV.rutor.length - 1;
  return Promise.all([
    baka({ handling: 'vila', fran: VILAN, till: VILAN }, PROVSPAR.vila, [0, PROVSPAR.vila.rutor.length - 1]),
    baka({ handling: 'dra-kort', fran: SKON, till: HANDEN }, GIV, [VID_SKON, I_HANDEN], kortet),
    baka({ handling: 'ge-kort', fran: HANDEN, till: PLATSEN, ...KORTET, landning: LAGT - I_HANDEN }, GIV, [I_HANDEN, HEMAT], kortet),
    baka({ handling: 'hand-hem', fran: PLATSEN, till: VILAN, ...KORTET }, GIV, [HEMAT, slut]),
  ]);
}

/** Till filten och samma väg tillbaka till skon. */
const FRAM_OCH_TER = [...GIV.rutor.slice(VID_SKON, HEMAT + 1), ...GIV.rutor.slice(VID_SKON, HEMAT).reverse()];
const TILL_SKON = GIV.rutor.slice(0, VID_SKON + 1);
const SJU = [1, 2, 3, 4, 5, 6, 7] as const;

/** `kort` säger var kortet är i en ruta, räknat i `rutor`. */
type Provrorelse = { readonly del: Del; readonly rutor: Provspar['rutor']; readonly hoft: Punkt; readonly kort?: (ruta: number) => Stallning['kort'] };

/**
 * Rörelserna på studions karta: vila, till och från skon, och kort 1 till 7 till hand 1 på varje plats och till dealern. Handen
 * går alltid till samma ställe, men kortet landar på sin plats.
 */
function kartans(): readonly Provrorelse[] {
  const { hoft } = GIV;
  const ge = (id: KortId, mal: { plats?: Plats; hand?: HandNr; kort: number }): Provrorelse => ({
    del: { handling: 'ge-kort', fran: SKON, till: SKON, ...mal, landning: LAGT - VID_SKON },
    rutor: FRAM_OCH_TER, hoft, kort: (ruta) => kortet(Math.min(VID_SKON + ruta, LAGT), id),
  });
  return [
    { del: { handling: 'vila', fran: VILAN, till: VILAN }, rutor: PROVSPAR.vila.rutor, hoft: PROVSPAR.vila.hoft },
    { del: { handling: 'till-skon', fran: VILAN, till: SKON }, rutor: TILL_SKON, hoft },
    { del: { handling: 'fran-skon', fran: SKON, till: VILAN }, rutor: TILL_SKON.toReversed(), hoft },
    ...SJU.flatMap((kort) => [...SJU.map((plats) => ge(`P${plats}H1C${kort}`, { plats, hand: 1, kort })), ge(`DC${kort}`, { kort })]),
  ];
}

/** Kartans bakade filer, efter sina namn. En fil görs först när någon hämtar den, för en packning tar omkring 60 ms, och sedan är den kvar. */
export function provfiler(): ReadonlyMap<string, () => Promise<Uint8Array>> {
  return new Map(kartans().map(({ del, rutor, kort }) => {
    let fil: Promise<Uint8Array> | undefined;
    return [rorelsenamn(del), () => (fil ??= baka(del, { ...GIV, rutor }, [0, rutor.length - 1], kort))];
  }));
}

/** Vänster hand tar kortet ur skon, och lämnar över det till höger hand en ruta före landningen. Räknat från skon. */
const [UR_SKON, BYTET] = [I_HANDEN - VID_SKON, LAGT - VID_SKON - 1];

/** På väg till sin plats blandas två riktningar, och då blir långsidan lite kort. Bakfilen rättar det själv. */
const enhet = (v: readonly number[]): number[] => v.map((x) => x / Math.hypot(...v));
const armen = ({ axel, armbage, handled, punkter }: Provhand): Arm => ({ s: [...axel], e: [...armbage], w: [...handled], p: punkter.map((p) => [...p]) });

/**
 * Samma rörelser som i `provfiler`, med samma namn, som spår. Varje anrop ger en ny rörelse. Dealerns kort läggs av vänster hand
 * och har inget handbyte. Ett kort till en plats måste ha det, annars nekar `provaRorelse` spåret.
 */
export function provsparen(): ReadonlyMap<string, () => Rorelse> {
  return new Map(kartans().map(({ del, rutor, hoft, kort }) => {
    const namn = rorelsenamn(del);
    const { handling, fran, till, plats = null, hand = null, kort: nummer = null, landning = null } = del;
    const rutan = ({ hoger, vanster, huvud, blick }: Provspar['rutor'][number], nr: number): Ruta => {
      const lage = kort?.(nr);
      return { R: armen(hoger), L: armen(vanster), h: [...huvud], g: [...blick], card: lage ? { c: [...lage.c], l: enhet(lage.l), n: [...lage.n] } : null };
    };
    return [namn, (): Rorelse => ({
      // Ett id har bara små bokstäver, siffror och bindestreck.
      id: `prov-${namn.toLowerCase().replaceAll('.', '-')}`, version: 1, namn: `Provdockan: ${namn}`, handling, plats, hand, kort: nummer, riktning: null,
      bordsform: MATT.form, fran, till, bilderPerSekund: GIV.bilderPerSekund, landning, handbyte: landning !== null && plats !== null ? BYTET : null, gjordUr: null,
      spar: { hip: [...hoft], frames: rutor.map(rutan), ...(landning === null ? {} : { rests: landning, leavesShoe: UR_SKON }) },
    })];
  }));
}
