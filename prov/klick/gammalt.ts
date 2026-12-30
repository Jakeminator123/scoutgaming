// Läser den äldre frysningen av games: registret över klippen, filmerna, spåren och kamerorna. Mappen ligger utanför repot, och
// ingen kod i den körs.
//
// Felen skrivs ut i terminalen, som i paketet.ts: aldrig ett filnamn, en sökväg eller ett id, bara de tolv första tecknen.
import { readFile, realpath } from 'node:fs/promises';
import type { Kamera, KortId } from '@scout/innehall-bord/format';
import type { Ruta } from '@scout/innehall-rorelser/format';
import type { Pos, Rad } from '@scout/innehall-rorelser/paket/format';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { givsida, landar } from './given.ts';
import type { Givsida } from './kontrakt.ts';
import { type Filmpaket, inneIMappen, lasUtpekad } from './paketet.ts';

/** Registret, och mappen som dess sökvägar räknas från. */
const MATERIALET = 'material';
const REGISTRET = 'bas/grunddocka.json';

type Klipp = {
  readonly niva: number;
  readonly film: string;
  readonly sha256: string;
  readonly spar: string;
  readonly sparSha256: string;
  readonly fps: number;
  /** Ställningarna som klippet börjar och slutar i, med samma namn som i listan. */
  readonly fran: string;
  readonly till: string;
};
type Register = { readonly filmer: readonly { readonly niva: number; readonly film: string }[]; readonly klipp: readonly Klipp[] };

/** Kameran så som den står bredvid en nivås film. Vinklarna är i radianer. */
type Projektion = {
  readonly focalPx: number;
  readonly pitch: number;
  readonly roll: number;
  readonly height: number;
  readonly centre: { readonly x: number; readonly y: number };
  readonly film: { readonly width: number; readonly height: number };
  readonly bakatM: number;
};

/** `giv` letar bland `givar` efter den första som har en motsvarighet i mappen, och säger vilken det blev. */
export type Gammalt = {
  readonly film: Filmpaket;
  giv(kort: KortId, drag: Rad, givar: readonly Rad[]): Promise<{ sida: Givsida; ny: Rad }>;
};

const ORD = { plats: 'den gamla mappen', sedan: 'registret skrevs' };

/** Innehållet i en JSON-fil i mappen, eller null när den saknas eller inte går att läsa. Felet från JSON.parse bär text ur filen. */
async function lasJson(rot: string, fil: string | undefined): Promise<unknown> {
  const sokvag = await inneIMappen(rot, fil);
  if (sokvag === null) return null;
  return readFile(sokvag, 'utf8').then(JSON.parse).catch(() => null);
}

const grader = (radianer: number): number => (radianer * 180) / Math.PI;

function kameraUr({ focalPx, pitch, roll, height, centre, film, bakatM }: Projektion): Kamera & { bakat: number } {
  return {
    brannvidd: focalPx,
    lutning: grader(pitch),
    roll: grader(roll),
    hojd: height,
    mitt: { x: centre.x, y: centre.y },
    bild: { bredd: film.width, hojd: film.height },
    bakat: bakatM,
  };
}

async function harFilmer(rot: string, klipp: readonly Klipp[]): Promise<boolean> {
  for (const { film } of klipp) if ((await inneIMappen(rot, film)) !== null) return true;
  return false;
}

export async function oppnaGammalt(mapp: string, poser: Readonly<Record<string, Pick<Pos, 'ankare'>>> = LISTA.poser): Promise<Gammalt> {
  const hela = await realpath(mapp).catch(() => null);
  const rot = hela === null ? null : await inneIMappen(hela, MATERIALET);
  const register = rot === null ? null : ((await lasJson(rot, REGISTRET)) as Register | null);
  if (rot === null || !Array.isArray(register?.klipp) || !Array.isArray(register.filmer)) {
    throw new Error('Mappen i --gammal finns inte, eller så har den inget register över färdiga klipp.');
  }
  const { klipp, filmer }: Register = register;
  if (!(await harFilmer(rot, klipp))) throw new Error('Mappen i --gammal har inga färdiga filmer. Välj en äldre kopia av games.');
  const paTecken = new Map(klipp.map((ett) => [ett.sha256.slice(0, 12), ett]));

  const rutorna = async ({ spar, sparSha256 }: Klipp): Promise<readonly Ruta[]> => {
    const bytes = await lasUtpekad(rot, spar, sparSha256, { vad: 'Spåret', ...ORD });
    return (JSON.parse(Buffer.from(bytes).toString('utf8')) as { frames: readonly Ruta[] }).frames;
  };
  const kameran = async ({ niva }: Klipp): Promise<Kamera & { bakat: number }> => {
    const fil = filmer.find((film) => film.niva === niva)?.film.replace(/\.mp4$/, '.json');
    const last = (await lasJson(rot, fil)) as { projektion?: Projektion } | null;
    if (!last?.projektion) throw new Error('Kameran till de gamla filmerna går inte att läsa.');
    return kameraUr(last.projektion);
  };
  const mellan = ({ fran, till }: Rad): Klipp[] =>
    klipp.filter((ett) => ett.fran === poser[fran]?.ankare && ett.till === poser[till]?.ankare);

  /** Given har samma ställningar som `ny`, och kortet landar på samma kortplats. */
  const motsvarighet = async (kort: KortId, ny: Rad): Promise<{ ett: Klipp; rutor: readonly Ruta[] } | null> => {
    for (const ett of mellan(ny)) {
      const rutor = await rutorna(ett);
      if (landar(rutor, kort) >= 0) return { ett, rutor };
    }
    return null;
  };

  return {
    async film(tecken) {
      const ett = paTecken.get(tecken);
      return ett === undefined ? null : lasUtpekad(rot, ett.film, ett.sha256, { vad: 'Filmen', ...ORD });
    },

    async giv(kort, drag, givar) {
      const [draget] = mellan(drag);
      for (const ny of draget ? givar : []) {
        const given = await motsvarighet(kort, ny);
        if (!draget || !given) continue;
        const kamera = await kameran(given.ett);
        // Sidan har en kamera och en takt för hela given.
        if (draget.fps !== given.ett.fps || JSON.stringify(await kameran(draget)) !== JSON.stringify(kamera)) {
          throw new Error(`De gamla filmerna av given till ${kort} har olika kamera eller takt.`);
        }
        const leden = [
          { avtryck: draget.sha256, rutor: await rutorna(draget) },
          { avtryck: given.ett.sha256, rutor: given.rutor },
        ];
        return { sida: givsida(leden, kort, kamera, given.ett.fps), ny };
      }
      throw new Error(`Den gamla mappen har ingen giv som motsvarar ${kort}.`);
    },
  };
}
