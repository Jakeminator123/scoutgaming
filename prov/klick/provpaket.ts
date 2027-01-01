// Påhittade spår för rörelseprovets sex filmer, räknade ur provdockans spår. Ägarens rörelsepaket ligger aldrig i Git, så här är
// det bara listan som är den riktiga: vilka filmer det är, hur många rutor de har och när kortet syns.
//
// Innehållet har samma form som spårfilerna i det privata lagret (paket/klippfil.ts i innehall/rorelser). `lasSparUrLagret` läser
// det med `LISTA` och `KVITTO`, och lagret får det med `sparfil(KVITTO, film, innehall)`.
import { skomynning } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { RORELSEPROVET } from '@scout/innehall-dockor/format';
import type { Arm, Ruta, Spelkort } from '@scout/innehall-rorelser/format';
import type { Rad } from '@scout/innehall-rorelser/paket/format';
import { SKON } from '@scout/innehall-rorelser/paket/graf';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { PROVSPAR, type Provhand, type Provspar } from './provdocka/index.ts';

/** Höjs i innehall/rorelser/paket/klippfil.ts. Då nekar läsningen filerna härifrån tills talet är detsamma. */
const SPARFORMAT = 1;

const { vila: VILAN, 'ge-kort': GIVEN } = PROVSPAR;
/** Rutor i `GIVEN`: hemma, vid skon, kortet fäster i handen, kortet är draget, kortet ligger på filten, och handen går hem. */
const [HEMMA, VID_SKON, TAGET, I_HANDEN, LAGT, HEMAT] = [0, 12, 14, 20, 30, 32];
/** Mitt i vilan har provdockan andats in. Det är den andra vilan, A1.2. */
const INANDAD = 30;

// Filmerna ---------------------------------------------------------------------------------------------------------------

/** Filmerna bakom provets rörelser, var och en en gång. En film som är kapad i en skarv står två gånger i kedjan. */
const FILMERNA: readonly Rad[] = [...new Set(RORELSEPROVET.flatMap(({ handling, plats, hand, kort, fran, till }) =>
  FORSTA_RADERNA.find(({ mal, ...rad }) =>
    rad.handling === handling && rad.fran.namn === fran && rad.till.namn === till
    && (mal.plats ?? null) === plats && (mal.hand ?? null) === hand && (mal.kort ?? null) === kort)!.kedja.map(({ avtryck }) => avtryck),
))].map((film) => LISTA.rader.find(({ avtryck }) => avtryck === film)!);

/** Hållpunkter i stigande ordning: rutan i filmen, och rutan i provspåret. Däremellan går det jämnt. */
type Vag = { readonly ur: Provspar; readonly tider: readonly (readonly [ruta: number, tid: number])[] };

function vagen({ handling, fran, rutor, kort = [], skarvar = [] }: Rad): Vag {
  const sist = rutor - 1;
  const rakt = (ur: Provspar, start: number, slut: number): Vag => ({ ur, tider: [[0, start], [sist, slut]] });
  switch (handling) {
    case 'vila':
      return fran === 'A1' ? rakt(VILAN, 0, INANDAD) : rakt(VILAN, INANDAD, VILAN.rutor.length - 1);
    case 'till-skon':
      return rakt(GIVEN, HEMMA, VID_SKON);
    case 'fran-skon':
      return rakt(GIVEN, VID_SKON, HEMMA);
    case 'dra-kort':
      return rakt(GIVEN, VID_SKON, I_HANDEN);
    case 'ge-kort':
      // Kortet landar i kortföljdens sista ruta, och i skarven efter den lämnar handen platsen.
      return { ur: GIVEN, tider: [[0, I_HANDEN], [kort[0]!.rutor[1], LAGT], [skarvar[0]![0], HEMAT], [sist, VID_SKON]] };
    default:
      throw new Error(`Provdockan kan inte rörelsen ${handling}.`);
  }
}

function tidVid({ tider }: Vag, ruta: number): number {
  const nasta = Math.max(1, tider.findIndex(([vid]) => vid >= ruta));
  const [[fran, start], [till, slut]] = [tider[nasta - 1]!, tider[nasta]!];
  return start + ((slut - start) * (ruta - fran)) / (till - fran);
}

// Rutorna ----------------------------------------------------------------------------------------------------------------

type Tal = readonly number[];
const mellan = (a: Tal, b: Tal, del: number): number[] => a.map((x, i) => x + (b[i]! - x) * del);
const enhet = (v: Tal): number[] => v.map((x) => x / Math.hypot(...v));

function armen(a: Provhand, b: Provhand, del: number): Arm {
  return {
    s: mellan(a.axel, b.axel, del), e: mellan(a.armbage, b.armbage, del), w: mellan(a.handled, b.handled, del),
    p: a.punkter.map((punkt, i) => mellan(punkt, b.punkter[i]!, del)),
  };
}

/** Kortets långsida går att läsa åt två håll. Det som är närmast `mot` ger ingen vändning på vägen. */
const atSammaHall = (v: Tal, mot: Tal): number[] => (v.reduce((summa, x, i) => summa + x * mot[i]!, 0) < 0 ? v.map((x) => -x) : [...v]);

/** Kortet som provdockan håller det. */
function iHanden(tid: number): Spelkort {
  const [fore, efter] = [GIVEN.rutor[Math.floor(tid)]!.kort!, GIVEN.rutor[Math.ceil(tid)]!.kort!];
  const del = tid % 1;
  return { c: mellan(fore.mitt, efter.mitt, del), l: mellan(fore.langs, efter.langs, del), n: mellan(fore.normal, efter.normal, del) };
}
const [NAR_DET_TAS, NAR_DET_SLAPPS] = [iHanden(TAGET), iHanden(LAGT)];

const { mitt, lang, ut } = skomynning(MATT);
const I_SKON: Spelkort = { c: [...mitt], l: atSammaHall(lang, NAR_DET_TAS.l), n: [...ut] };

/** Kortets plats på filten, ur filmen som lägger det. */
const PA_PLATSEN: Spelkort = (() => {
  const { lagger } = FILMERNA.flatMap(({ kort = [] }) => kort).find((foljd) => foljd.lagger)!;
  const { mitt: c, vridning } = kortplats(lagger!);
  const vinkel = (vridning * Math.PI) / 180;
  return { c: [...c], l: atSammaHall([Math.sin(vinkel), 0, Math.cos(vinkel)], NAR_DET_SLAPPS.l), n: [0, 1, 0] };
})();

/** Från 0 till 1, mjukt i båda ändar. */
function jamnt(tid: number, fran: number, till: number): number {
  const t = Math.min(1, Math.max(0, (tid - fran) / (till - fran)));
  return t * t * (3 - 2 * t);
}

/** Provdockans hand når varken skon eller platsen. Kortet börjar i skon, glider in i handen och ur den, och landar på sin plats. */
function kortet(tid: number): Spelkort {
  const nu = iHanden(Math.min(LAGT, Math.max(TAGET, tid)));
  const [skon, platsen] = [1 - jamnt(tid, TAGET, I_HANDEN), jamnt(tid, I_HANDEN, LAGT)];
  const flyttat = (falt: 'c' | 'l' | 'n'): number[] => nu[falt].map((x, i) =>
    x + (I_SKON[falt][i]! - NAR_DET_TAS[falt][i]!) * skon + (PA_PLATSEN[falt][i]! - NAR_DET_SLAPPS[falt][i]!) * platsen);
  return { c: flyttat('c'), l: enhet(flyttat('l')), n: enhet(flyttat('n')) };
}

/** I en ruta där inget kort syns ligger nästa kort i skon, som i ägarens paket. */
function rutan({ rutor }: Provspar, tid: number, synlig: boolean): Ruta {
  const [fore, efter, del] = [rutor[Math.floor(tid)]!, rutor[Math.ceil(tid)]!, tid % 1];
  return {
    R: armen(fore.hoger, efter.hoger, del), L: armen(fore.vanster, efter.vanster, del),
    h: mellan(fore.huvud, efter.huvud, del), g: mellan(fore.blick, efter.blick, del),
    card: synlig ? kortet(tid) : I_SKON,
  };
}

// Filerna ----------------------------------------------------------------------------------------------------------------

/** Ställningens bild. Två filmer som möts i samma ställning har samma bild, och det är så `helGiv` ser att de går ihop. */
const bilden = (pos: string): number => Object.keys(LISTA.poser).indexOf(pos);

/** En tusendels millimeter räcker, och filen blir mycket mindre. */
const avrundat = (_: string, v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v);

function skriv(film: Rad, nr: number): Uint8Array {
  const { avtryck, fran, till, rutor, kort = [] } = film;
  const vag = vagen(film);
  const huvud = JSON.stringify({ format: SPARFORMAT, film: avtryck, hoft: GIVEN.hoft, skon: bilden(SKON), rutor: [] }, avrundat).slice(0, -2);
  // En rad per ruta: läsningen nekar en rad som är för lång.
  const rader = Array.from({ length: rutor }, (_, n) => {
    const synlig = kort.some(({ rutor: [forsta, sista] }) => n >= forsta && n <= sista);
    const id = n === 0 ? bilden(fran) : n === rutor - 1 ? bilden(till) : (nr + 1) * 10_000 + n;
    return JSON.stringify({ id, f: rutan(vag.ur, tidVid(vag, n), synlig), synlig }, avrundat);
  });
  return Buffer.from(`${huvud}\n${rader.join(',\n')}\n]}\n`);
}

/** Ett innehåll per film. `film` är filmens avtryck i listan. Samma varje gång, så att samma film alltid blir samma fil. */
export function provpaket(): readonly { film: string; innehall: Uint8Array }[] {
  return FILMERNA.map((film, nr) => ({ film: film.avtryck, innehall: skriv(film, nr) }));
}
