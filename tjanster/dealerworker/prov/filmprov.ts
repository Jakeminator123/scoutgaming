// Prövar att FFmpeg i containern räcker för dealerworkerns filmer:
//   node tjanster/dealerworker/prov/filmprov.ts <tom mapp>
//
// Skriver en liten film med samma kod som jobben, läser tillbaka den och räknar rutorna. Svaret är Filmbesked som en rad
// JSON, och den som startar provet jämför versionen med den låsta.
import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { type Korning, lasFilm, medRutor, skrivFilm } from '../film/ffmpeg.ts';
import { textUr } from '../steg.ts';

export type Filmbesked = { version: string; rutor: number };

const ANTAL = 48;
const MATT = { bredd: 64, hojd: 48, form: 'rgb24' } as const;

/** Varje ruta är lite ljusare än den förra. */
async function* rutorna(): AsyncGenerator<Uint8Array> {
  for (let i = 0; i < ANTAL; i++) yield new Uint8Array(MATT.bredd * MATT.hojd * 3).fill(40 + i * 4);
}

async function prova(mapp: string): Promise<Filmbesked> {
  const korning: Korning = { mapp, tid: 60_000 };
  const text = await textUr({ ...korning, program: 'ffmpeg', argument: ['-version'] });
  const version = /^ffmpeg version (\S+)/.exec(text)?.[1];
  if (!version) throw new Error('FFmpeg säger inte sin version.');

  const fil = join(mapp, 'filmprov.mp4');
  try {
    const skrivna = await skrivFilm(fil, { ...MATT, takt: { taljare: 24, namnare: 1 }, crf: 18 }, rutorna(), korning);
    const { rutor } = await lasFilm(fil, korning);
    // medRutor kastar när filmen ger färre eller fler rutor än den bad om.
    const lasta = await medRutor(fil, { ...MATT, fran: 0, till: ANTAL - 1 }, korning, async (bitar) => {
      let antal = 0;
      for await (const bit of bitar) if (bit.length > 0) antal += 1;
      return antal;
    });
    if (new Set([ANTAL, skrivna, rutor, lasta]).size > 1) {
      throw new Error(`Filmen skulle ha ${ANTAL} rutor: ${skrivna} skrevs, ${rutor} räknades och ${lasta} gick att läsa.`);
    }
    return { version, rutor };
  } finally {
    await rm(fil, { force: true });
  }
}

if (import.meta.main) {
  try {
    const [mapp] = process.argv.slice(2);
    if (!mapp) throw new Error('Skriv: node tjanster/dealerworker/prov/filmprov.ts <tom mapp>');
    console.log(JSON.stringify(await prova(resolve(mapp))));
  } catch (fel) {
    console.error(fel instanceof Error ? fel.message : fel);
    process.exitCode = 1;
  }
}
