// Gör klippen ur en tagning: en film in, ett frilagt klipp per led ut, utan kö och databas. Filmen läses en enda gång, och ett klipp i
// taget friläggs, kodas och lämnas till mottagaren innan nästa börjar.
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { type Frilagd, type RentGront, skapaFrilaggning, type Storlek } from '@scout/innehall-filmklipp/frilagg';
import { overTaket } from '@scout/innehall-filmklipp/kontroll';
import type { Snittled } from '@scout/innehall-filmklipp/tagning';
import { Stegfel } from '../steg.ts';
import { Jobbstopp } from '../typer.ts';
import { type Korning, medRutor, skrivFilm } from './ffmpeg.ts';
import { somStopp } from './tagningen.ts';

/** `nr` är ledets nummer i snittet, från 1. */
export type Kapled = Pick<Snittled, 'forsta' | 'sista'> & { readonly nr: number };
export type Kapval = {
  readonly gront: RentGront;
  /** Klippens storlek utan masken, ur `kapstorlek`. */
  readonly bild: Storlek;
  readonly bilderPerSekund: number;
  /** I filmens ordning. Två led i följd får dela en ruta. */
  readonly led: readonly Kapled[];
};
/** Får klippets fil, eller null när friläggningen hade gjort ett hål i dealern. Nästa klipp börjar först när svaret har kommit. */
export type Mottagare = (nr: number, film: Uint8Array | null) => Promise<void>;

const BREDAST = 1280;
/** Så mycket smalare blir bilden i varje försök att komma under taket: ett makroblock. */
const STEG = 16;
/** x264: lägre är bättre och större. Ändras talet, eller något annat i räkningen här, ska KAPSATT i innehall/filmklipp höjas. */
const KVALITET = 18;
/** Samma klipp ska bli samma byte i ett nytt försök, och det blir det bara med ett fast antal trådar i kodningen. */
const TRADAR = 1;

const jamnt = (tal: number): number => 2 * Math.floor(tal / 2);

/** Klippens storlek, lika för hela tagningen: högst 1280 bred, aldrig förstorad, jämna mått, och liten nog för en telefon med masken under. */
export function kapstorlek({ bredd, hojd }: Storlek): Storlek {
  for (let smal = jamnt(Math.min(BREDAST, bredd)); ; smal -= STEG) {
    const bild = { bredd: smal, hojd: jamnt((smal * hojd) / bredd) };
    if (!overTaket({ bild, genomskinlighet: 'mask' })) return bild;
  }
}

/** Ledet går inte att frilägga. De andra leden fortsätter. */
class Halfel extends Error {}

/** Filmen är redan läst en gång, så ett fel när klippet skrivs gäller datorn och inte filmen. */
const somSkrivfel = (fel: unknown): unknown =>
  (fel instanceof Halfel || fel instanceof Jobbstopp || (fel instanceof Stegfel && fel.skal !== 'slutkod') ? fel : new Jobbstopp('lagring', { omtag: true }));

/** Kastar Jobbstopp('underlag') för en film som inte går att läsa. Mottagarens egna fel går ut som de är. Felet bär aldrig en sökväg. */
export async function kapaFilmen(fil: string, { gront, bild, bilderPerSekund, led }: Kapval, korning: Korning, klart: Mottagare): Promise<void> {
  const [forst, sist] = [led[0], led.at(-1)];
  if (!forst || !sist) return;
  const frilagg = skapaFrilaggning(gront, bild);
  const klippet = { bredd: bild.bredd, hojd: bild.hojd * 2, takt: { taljare: bilderPerSekund, namnare: 1 }, form: 'rgb24', crf: KVALITET, tradar: TRADAR } as const;
  let mottagarens: unknown;
  try {
    await medRutor(fil, { ...bild, fran: forst.forsta, till: sist.sista, form: 'rgb24', tradar: TRADAR }, korning, async (rutor) => {
      const strom = rutor[Symbol.asyncIterator]();
      let plats = forst.forsta - 1;
      let senast: { readonly plats: number; readonly frilagd: Frilagd } | null = null;
      /** Läser fram till rutan. En skarvruta frågas av båda leden och är då redan läst och frilagd. */
      const rutan = async (mal: number): Promise<Frilagd> => {
        if (senast?.plats === mal) return senast.frilagd;
        let ruta: Uint8Array | null = null;
        for (; plats < mal; plats += 1) {
          const nasta = await strom.next().catch((fel: unknown) => {
            throw somStopp(fel);
          });
          ruta = nasta.done ? null : nasta.value;
        }
        if (!ruta) throw new Jobbstopp('underlag');
        senast = { plats: mal, frilagd: frilagg(ruta) };
        return senast.frilagd;
      };
      async function* frilagda({ forsta, sista }: Kapled): AsyncGenerator<Uint8Array> {
        for (let nr = forsta; nr <= sista; nr += 1) {
          const { ruta, hal } = await rutan(nr);
          if (hal) throw new Halfel();
          yield ruta;
        }
      }

      for (const ett of led) {
        const ut = join(korning.mapp, `klipp-${ett.nr}.mp4`);
        let film: Uint8Array | null = null;
        try {
          await skrivFilm(ut, klippet, frilagda(ett), korning);
          film = await readFile(ut);
        } catch (fel) {
          if (!(fel instanceof Halfel)) throw somSkrivfel(fel);
        } finally {
          await rm(ut, { force: true });
        }
        await klart(ett.nr, film).catch((fel: unknown) => {
          mottagarens = fel;
          throw fel;
        });
      }
      // Stoppades det sista klippet finns rutor kvar. Stängs inte strömmen får läsaren aldrig skriva klart.
      await strom.return?.();
    });
  } catch (fel) {
    throw fel === mottagarens ? fel : somStopp(fel);
  }
}
