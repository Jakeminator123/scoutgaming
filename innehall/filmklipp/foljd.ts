// Vilka klipp som går att spela efter varandra, och i vilken ordning. Klipp som inte möts spelas aldrig i följd.
import { VILAN } from '@scout/innehall-rorelser/paket/graf';
import type { Filmklipp } from './format.ts';

/** `dealer` jämförs när klippen har den. En film ur rörelsepaketet har ingen. `handling` säger var i handen klippet hör hemma. */
export type Motesklipp = Pick<Filmklipp, 'fran' | 'till' | 'generation' | 'kamera' | 'bordsform' | 'plats' | 'hand' | 'franHand' | 'kort'> &
  Partial<Pick<Filmklipp, 'dealer' | 'handling'>>;

/** Bilden som klippet börjar eller slutar i. Två klipp med samma bild möts där. */
const bilden = (klipp: Motesklipp, ande: 'fran' | 'till'): string =>
  JSON.stringify([klipp[ande].namn, klipp[ande].version, klipp.generation, klipp.kamera, klipp.bordsform, klipp.dealer]);

/** Om `b` börjar i just den bild som `a` slutar i: samma ankare och version, i samma generation, kamera, bordsform och dealer. */
export const motas = (a: Motesklipp, b: Motesklipp): boolean => bilden(a, 'till') === bilden(b, 'fran');

type Tur = readonly number[];
/** Ett klipp utan tur, som vägen till skon, spelas när det leder till nästa klipp som har en. */
const SIST: Tur = [Infinity];

/**
 * Klippets tur i handen: de två första korten till varje plats med dealern sist, försäkringen, platsernas spel en plats i taget,
 * vändningen, dealerns fler kort, markerna och insamlingen.
 */
function turen({ handling, plats, hand, kort }: Motesklipp): Tur {
  const [p, h] = [plats ?? 8, hand ?? 1];
  switch (handling) {
    case 'titta':
      return [2];
    case 'erbjud-forsakring':
      return [3];
    case 'forsakring':
      return [4, p];
    case 'peka':
      return [5, p, 0];
    case 'dela':
      return [5, p, 1, h];
    case 'vand-kort':
      return [6];
    case 'marker':
      return [8, p];
    case 'samla-in':
      return [9, plats ?? 0];
  }
  if (kort === null) return SIST;
  // Handen hem och ett rättat kort kommer efter att kortet har lagts.
  const efter = handling === undefined || handling === 'ge-kort' ? 0 : 1;
  if (kort <= 2 && h === 1) return [1, kort, p, efter];
  return plats === null ? [7, kort, efter] : [5, p, 2, h, kort, efter];
}

function jamfor(a: Tur, b: Tur): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const [x, y] = [a[i] ?? -1, b[i] ?? -1];
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/** Skiljer två klipp med samma tur på vad de är, så att filernas ordning inte avgör. */
const kannetecken = (klipp: Motesklipp): string => JSON.stringify([bilden(klipp, 'till'), bilden(klipp, 'fran'), klipp.handling, klipp.plats, klipp.hand, klipp.kort, klipp.franHand]);

/** Så många lägen får sökningen efter den längsta följden pröva. Sidan ordnar klippen varje gång den ritas. */
const FLEST_LAGEN = 5000;

/**
 * Klippen i en följd där varje klipp möter nästa, och de som blev utanför, i den ordning de kom. Varje klipp spelas högst en
 * gång. Den längsta följden gäller. Är flera lika långa börjar den i vilan om inget annat ställe når fler klipp, som när klippen
 * går runt. Sedan tas alltid ett klipp som lämnar så många som möjligt kvar att nå, och bland dem det som leder till nästa tur i
 * handen. Kräver sökningen fler lägen än FLEST_LAGEN kan en ännu längre följd finnas. Klippens ordning in spelar ingen roll.
 */
export function iFoljd<K extends Motesklipp>(klipp: readonly K[]): { readonly foljd: readonly K[]; readonly utanfor: readonly K[] } {
  const alla = klipp
    .map((ett) => ({ ett, fran: bilden(ett, 'fran'), till: bilden(ett, 'till'), tur: turen(ett), tecken: kannetecken(ett) }))
    .sort((a, b) => jamfor(a.tur, b.tur) || (a.tecken < b.tecken ? -1 : Number(a.tecken > b.tecken)));
  type Post = (typeof alla)[number];
  const franBild = Map.groupBy(alla, ({ fran }) => fran);
  const vidare = (bild: string, kvar: ReadonlySet<Post>): readonly Post[] => (franBild.get(bild) ?? []).filter((ett) => kvar.has(ett));

  /** Hur många av klippen i `kvar` som går att nå från bilden. */
  const nabara = (bild: string, kvar: ReadonlySet<Post>): number => {
    const bilder = new Set([bild]);
    let antal = 0;
    for (const denna of bilder) {
      for (const { till } of vidare(denna, kvar)) {
        antal++;
        bilder.add(till);
      }
    }
    return antal;
  };
  /** Den tidigaste turen som klippet leder till utan att ta någon annan tur på vägen, och hur många klipp bort den är. */
  const leder = (forst: Post, kvar: ReadonlySet<Post>): Tur => {
    if (forst.tur !== SIST) return [...forst.tur, 0];
    const bilder = new Map([[forst.till, 1]]);
    let bast = SIST;
    for (const [bild, bort] of bilder) {
      for (const { tur, till } of vidare(bild, kvar)) {
        if (tur === SIST) {
          if (!bilder.has(till)) bilder.set(till, bort + 1);
        } else if (jamfor([...tur, bort], bast) < 0) bast = [...tur, bort];
      }
    }
    return bast;
  };
  // Klipp mellan samma två bilder är lika långa vägar. Ett läge är därför en bild och hur många som är kvar av varje slag.
  const slagen = [...Map.groupBy(alla, ({ fran, till }) => `${fran} ${till}`).values()].map((lika) => ({ fran: lika[0]!.fran, till: lika[0]!.till, lika }));
  const lagen = new Map<string, number>();
  let provade = 0;
  /** Den längsta följden från bilden. Gäller bara så länge `provade` är inom gränsen. */
  const langst = (bild: string, antal: readonly number[]): number => {
    const lage = `${antal} ${bild}`;
    const kant = lagen.get(lage);
    if (kant !== undefined) return kant;
    if (++provade > FLEST_LAGEN) return 0;
    // Ett klipp som slutar där det börjar kostar inget att ta genast.
    const runt = slagen.findIndex(({ fran, till }, i) => fran === bild && till === bild && antal[i]! > 0);
    const langd =
      runt >= 0
        ? antal[runt]! + langst(bild, antal.with(runt, 0))
        : Math.max(0, ...slagen.map(({ fran, till }, i) => (fran === bild && antal[i]! > 0 ? 1 + langst(till, antal.with(i, antal[i]! - 1)) : 0)));
    lagen.set(lage, langd);
    return langd;
  };
  const kvarAv = (kvar: ReadonlySet<Post>): readonly number[] => slagen.map(({ lika }) => lika.filter((ett) => kvar.has(ett)).length);

  const foljdFran = (bild: string, sok: boolean): readonly Post[] => {
    const kvar = new Set(alla);
    const foljd: Post[] = [];
    for (let nu = bild; ; ) {
      const [nasta] = vidare(nu, kvar)
        .map((ett) => {
          const sedan = new Set(kvar);
          sedan.delete(ett);
          return { ett, langd: sok ? langst(ett.till, kvarAv(sedan)) : 0, nar: nabara(ett.till, sedan), mal: leder(ett, sedan) };
        })
        .sort((a, b) => b.langd - a.langd || b.nar - a.nar || jamfor(a.mal, b.mal));
      if (!nasta) return foljd;
      foljd.push(nasta.ett);
      kvar.delete(nasta.ett);
      nu = nasta.ett.till;
    }
  };

  const borja = (sok: boolean) =>
    [...franBild].map(([bild, [forst]]) => ({ namn: forst!.ett.fran.namn, nar: nabara(bild, new Set(alla)), foljd: foljdFran(bild, sok) }));
  const sokta = borja(true);
  // Över gränsen gäller följden utan sökning, om sökningen inte ändå hann hitta en längre.
  const starter = provade > FLEST_LAGEN ? [...borja(false), ...sokta] : sokta;
  const flest = Math.max(...starter.map(({ nar }) => nar));
  const iVilan = ({ namn, nar, foljd: { length } }: (typeof starter)[number]): number => Number(namn === VILAN && nar === flest && length > 1);
  const [bast] = starter.sort((a, b) => b.foljd.length - a.foljd.length || iVilan(b) - iVilan(a) || jamfor(a.foljd[0]!.tur, b.foljd[0]!.tur));
  const foljd = (bast?.foljd ?? []).map(({ ett }) => ett);
  return { foljd, utanfor: klipp.filter((ett) => !foljd.includes(ett)) };
}
