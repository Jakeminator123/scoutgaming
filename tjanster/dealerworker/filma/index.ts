// Filmar dockan i en enda tagning, kapar den vid ankarna och skriver filmmappen. Den som ritar skickas in: dealerworkern når
// aldrig webbläsaren, och proven ritar sina rutor själva.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { maskbild } from '@scout/innehall-filmklipp/maskbild';
import { type Korning, medRutor, skrivFilm } from '../film/ffmpeg.ts';
import type { Dockfiler } from '../jobb/startinnehall/dockan.ts';
import { type Filmpost, skrivFilmmapp, somJson, TAGNING } from './mapp.ts';
import { planeraTagning, type Ritruta } from './plan.ts';

export { Stopp } from '../jobb/startinnehall/rad.ts';
export { type Filmklippsfil, type Filmpost, lasFilmmapp } from './mapp.ts';
export { planeraTagning, type Ritruta, type Tagningsplan } from './plan.ts';

/** Ger RGBA i tagningens storlek, den översta raden först och färgen gånger täckningen. Väntar aldrig utan gräns. */
export type Ritare = (ruta: Ritruta) => Promise<Uint8Array>;

/** x264: lägre är bättre och större. Tagningen är källan till klippen och ska inte synas i dem. */
const KVALITET = { tagning: 10, klipp: 18 } as const;

async function filavtryck(fil: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const bit of createReadStream(fil)) hash.update(bit as Buffer);
  return hash.digest('hex');
}

/**
 * Filmar och skriver mappen `ut`, hel eller inte alls. En mapp som finns skrivs bara över om den är en filmmapp. `korning.tid` är
 * gränsen för varje program, så den ska räcka till hela tagningen. Samma docka ger samma filer på samma dator.
 */
export async function filmaDockan(val: {
  docka: Pick<Dockfiler, 'docka' | 'bakade'>; ut: string; rita: Ritare; korning: Korning; vidRuta?(klara: number, alla: number): void;
}): Promise<Filmpost> {
  const { docka, ut, rita, korning, vidRuta } = val;
  const { uppgift, snitt, rutor, klipp } = await planeraTagning(docka);
  const { bild, bilderPerSekund } = uppgift;
  const film = { bredd: bild.bredd, hojd: bild.hojd * 2, form: 'rgb24', takt: { taljare: bilderPerSekund, namnare: 1 } } as const;

  async function* ritade(): AsyncGenerator<Uint8Array> {
    for (const [nr, ruta] of rutor.entries()) {
      korning.avbryt?.throwIfAborted();
      yield maskbild(await rita(ruta), bild);
      vidRuta?.(nr + 1, rutor.length);
    }
  }

  return skrivFilmmapp(ut, async (mapp) => {
    const tagningen = join(mapp, `${TAGNING}.mp4`);
    await skrivFilm(tagningen, { ...film, crf: KVALITET.tagning }, ritade(), korning);
    const filer: Filmpost['klipp'][number][] = [];
    for (const { namn, uppgift: klippets } of klipp) {
      const { forsta, sista } = klippets.klipp.tagning!;
      const fil = join(mapp, `${namn}.mp4`);
      await medRutor(tagningen, { ...film, fran: forsta, till: sista }, korning, (bitar) => skrivFilm(fil, { ...film, crf: KVALITET.klipp }, bitar, korning));
      await writeFile(join(mapp, `${namn}.json`), somJson(klippets), { flush: true });
      filer.push({ namn, avtryck: await filavtryck(fil) });
    }
    return { form: 1, uppgift, snitt, avtryck: await filavtryck(tagningen), klipp: filer };
  });
}
