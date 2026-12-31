// Filerna som följer med ett köp, lästa ur det privata lagret innan köpet görs. Här prövas filen. Vems den är prövar skicka.ts.
import { type Fil, FilFel, type FilFelKod, lasFil } from '@scout/grund-filer';
import { type Jobbkod, Jobbstopp } from '../typer.ts';
import type { Underlagsfil } from './typer.ts';

const TYPER: ReadonlySet<string> = new Set(['image/png', 'image/jpeg', 'image/webp', 'video/mp4']);
/** 50 MB för alla filer tillsammans. De ligger i minnet på en gång. */
const STORST = 50 * 1024 * 1024;

/** Felen som säger något om filen. Resten säger att lagret inte svarar eller att jobbet ska sluta, och går ut som de är. */
const FILENS: ReadonlySet<FilFelKod> = new Set<FilFelKod>(['felformad', 'saknas', 'inaktuell', 'for_stor', 'fel_typ', 'ogiltigt']);
const somStopp = (fel: unknown): unknown => (fel instanceof FilFel && FILENS.has(fel.kod) ? new Jobbstopp('underlag') : fel);

/** Alla filerna prövas innan den första läses. En fil som inte duger ger Jobbstopp underlag, och då är inget köp gjort. */
export async function lasUnderlag(
  { db, privat, avbryt }: Pick<Parameters<Jobbkod>[0], 'db' | 'privat' | 'avbryt'>,
  filer: readonly string[],
): Promise<ReadonlyMap<string, Underlagsfil>> {
  try {
    const poster: Fil[] = [];
    for (const id of new Set(filer)) poster.push(await lasFil(db, id));
    if (poster.some(({ store, contentType }) => store !== 'blob' || !TYPER.has(contentType))) throw new Jobbstopp('underlag');
    if (poster.reduce((summa, { bytes }) => summa + bytes, 0) > STORST) throw new Jobbstopp('underlag');

    const lasta = new Map<string, Underlagsfil>();
    for (const post of poster) {
      const innehall = await privat.medProvadFil({ ...post, store: 'blob' }, (fil) => fil.readFile({ signal: avbryt }), avbryt);
      lasta.set(post.id, { id: post.id, typ: post.contentType, innehall });
    }
    return lasta;
  } catch (fel) {
    throw somStopp(fel);
  }
}
